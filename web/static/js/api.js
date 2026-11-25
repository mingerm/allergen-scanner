// 서버(백엔드)와 주고받기
// 백엔드 주소와 응답 모양은 feature/web-BE의 app/main.py를 따른다.
//   POST /api/scan     {barcode, uid}                    → result(판정) / need_ocr(사진 필요)
//   POST /api/ocr      사진 파일(file)                    → confirm(읽은 글자) / check_needed(확인 필요)
//   POST /api/confirm  {barcode, name, ingredients, uid} → result(판정)
//   PUT  /api/users/{uid}  {allergens: ["우유", …]}      → 내 알레르기 저장
// 서버 응답은 여기서 화면용 모양(아래 viewData)으로 바꿔서 넘긴다. 다른 파일은 서버 모양을 몰라도 된다.

const USE_MOCK = false;     // true: 바코드 조회를 서버 대신 아래 mock 서버로 (서버 없이 화면만 볼 때)
const USE_MOCK_OCR = false; // true: 사진 읽기·원재료 판정을 mock 서버로
const OCR_TIMEOUT_MS = 330000; // 서버의 OCR_TIMEOUT_SECONDS(300초)보다 조금 길게. 서버가 먼저 '확인 필요'를 돌려주게

const NETWORK_MESSAGE = "서버에 연결할 수 없어요. 서버가 켜져 있는지 확인해 주세요.";


// ---------- 화면에서 부르는 함수 ----------

// 바코드 → 화면용 결과 (viewData 또는 오류)
async function fetchProduct(barcode) {
  try {
    const syncError = await syncMyAllergens(USE_MOCK);
    if (syncError) return syncError; // 기준이 서버와 다르면 판정을 보여주지 않는다
    const { httpStatus, body } = USE_MOCK
      ? await mockScan(barcode, getUid())
      : await callServer("POST", "/api/scan", { json: { barcode, uid: getUid() } });
    if (httpStatus === 400 || httpStatus === 422) {
      return apiError("INVALID_BARCODE", "바코드 형식이 올바르지 않아요. 다시 스캔해 주세요.");
    }
    if (httpStatus !== 200) return httpError(httpStatus, body);
    return toViewData(body, "api", barcode);
  } catch (e) {
    return apiError("NETWORK_ERROR", NETWORK_MESSAGE);
  }
}

// 사진 → { status: "ok", text } 또는 오류
async function recognizeIngredients(file) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OCR_TIMEOUT_MS);
  try {
    let httpStatus, body;
    if (USE_MOCK_OCR) {
      ({ httpStatus, body } = await mockOcr(file));
    } else {
      const form = new FormData();
      form.append("file", file);
      ({ httpStatus, body } = await callServer("POST", "/api/ocr", { form, signal: controller.signal }));
    }
    if (httpStatus === 200 && body?.status === "confirm") {
      return { status: "ok", text: String(body.text ?? "") };
    }
    if (httpStatus === 200 && body?.status === "check_needed") {
      console.warn("OCR 확인 필요:", body.message); // 서버가 알려준 이유는 콘솔에만
      return apiError("OCR_UNAVAILABLE", "지금은 글자를 읽을 수 없어요. 다시 찍거나 직접 입력해 주세요.");
    }
    if (httpStatus === 422) return apiError("INVALID_IMAGE", "사진을 읽을 수 없어요. 다른 사진으로 해 주세요.");
    return httpError(httpStatus, body);
  } catch (e) {
    if (e.name === "AbortError") {
      return apiError("OCR_TIMEOUT", "글자를 읽는 데 너무 오래 걸려요. 다시 찍거나 직접 입력해 주세요.");
    }
    return apiError("NETWORK_ERROR", NETWORK_MESSAGE);
  } finally {
    clearTimeout(timer);
  }
}

// 사용자가 확인·수정한 원재료 글자 → 화면용 결과
// 서버는 이때 이 글자를 그 바코드의 원재료로 저장한다. 그래서 '알레르기 성분 확인'을 누를 때만 부른다
async function analyzeIngredients(text, barcode, name) {
  try {
    const syncError = await syncMyAllergens(USE_MOCK_OCR);
    if (syncError) return syncError;
    const payload = { barcode: barcode ?? "", name: name ?? "", ingredients: text, uid: getUid() };
    const { httpStatus, body } = USE_MOCK_OCR
      ? await mockConfirm(payload)
      : await callServer("POST", "/api/confirm", { json: payload });
    if (httpStatus === 400 || httpStatus === 422) {
      return apiError("EMPTY_INGREDIENTS", "원재료를 입력해 주세요.");
    }
    if (httpStatus !== 200) return httpError(httpStatus, body);
    return toViewData(body, "ocr", barcode);
  } catch (e) {
    return apiError("NETWORK_ERROR", NETWORK_MESSAGE);
  }
}

// 내 알레르기를 서버에 맞춘다. 바뀐 게 없으면 다시 보내지 않는다
// 성공하면 null, 실패하면 오류 응답
let syncedKey = null;
async function syncMyAllergens(useMock) {
  const uid = getUid();
  const names = myAllergenNames(myAllergens); // myAllergens는 app.js에 있다
  const key = `${useMock}|${uid}|${names.join(",")}`;
  if (key === syncedKey) return null;
  const { httpStatus, body } = useMock
    ? await mockPutUser(uid, names)
    : await callServer("PUT", `/api/users/${encodeURIComponent(uid)}`, { json: { allergens: names } });
  if (httpStatus !== 200) {
    console.warn("내 알레르기 저장 실패:", httpStatus, body);
    return apiError("ALLERGEN_SYNC_FAILED", "내 알레르기를 서버에 저장하지 못했어요. 다시 시도해 주세요.");
  }
  syncedKey = key;
  return null;
}


// ---------- 서버 응답 → 화면용 모양 ----------

function apiError(code, message) {
  return { status: "error", error: { code, message } };
}

// fetch 한 번. JSON이 아니어도 멈추지 않게 body는 null로
async function callServer(method, url, { json, form, signal } = {}) {
  const res = await fetch(url, {
    method,
    signal,
    headers: json ? { "Content-Type": "application/json" } : undefined,
    body: json ? JSON.stringify(json) : form,
  });
  let body = null;
  try {
    body = await res.json();
  } catch (e) {
    // JSON이 아님
  }
  return { httpStatus: res.status, body };
}

// 200이 아닌 응답 (FastAPI는 오류를 {"detail": "..."}로 보낸다)
function httpError(httpStatus, body) {
  const detail = typeof body?.detail === "string" ? body.detail : "";
  if (httpStatus === 503) {
    return apiError("SERVICE_UNAVAILABLE", `서버 기능이 아직 준비 중이에요.${detail ? ` (${detail})` : ""}`);
  }
  if (httpStatus === 404) {
    return apiError("SERVER_ERROR", "서버에 이 주소가 없어요. 백엔드 코드를 받아 왔는지 확인해 주세요. (HTTP 404)");
  }
  return apiError("SERVER_ERROR", `서버 응답을 이해할 수 없어요. (HTTP ${httpStatus})`);
}

// /api/scan, /api/confirm 응답 → 화면용
function toViewData(body, source, barcode) {
  if (body?.status === "need_ocr") {
    const reason = body.reason ?? guessReason(body);
    if (reason === "api_error") {
      return apiError("UPSTREAM_ERROR", "식품안전나라에서 제품 정보를 가져오지 못했어요. 다시 시도하거나 원재료를 찍어 주세요.");
    }
    if (reason === "no_ingredients" && body.product) {
      return viewData(source, barcode, body.product, null); // 제품은 있지만 원재료 없음 → 회색
    }
    return apiError("PRODUCT_NOT_FOUND", "등록된 제품 정보가 없어요.");
  }
  if (body?.status === "result" && body.result) {
    return viewData(source, barcode, body.product ?? {}, body.result);
  }
  return apiError("SERVER_ERROR", "서버 응답을 이해할 수 없어요.");
}

// reason이 없는 예전 서버 응답용
function guessReason(body) {
  if (body.product) return "no_ingredients";
  return /오류/.test(body.message ?? "") ? "api_error" : "not_found";
}

// 화면용 결과 모양 (judge.js, result.js가 읽는다)
function viewData(source, barcode, product, result) {
  const raw = String(product.ingredients ?? "").trim();
  const { list } = parseLabelText(raw);
  const { allergens, cautions } = readHits(result?.hits);
  const coverage = readCoverage(result?.coverage);
  const level = ["red", "yellow", "green"].includes(result?.level) ? result.level : null;
  return {
    status: "ok",
    source,                                   // "api" 또는 "ocr"
    barcode: product.barcode || barcode || null,
    product: { name: product.name || null, reportNo: product.report_number || null },
    ingredients: { available: list.length > 0, raw, list },
    allergenStatus: list.length === 0 ? "unknown" : allergens.length > 0 ? "detected" : "none",
    allergens,                                // [{ id(키), name, level: confirmed|possible, matched: [원재료] }]
    cautions,                                 // [{ text: 같은 제조시설 문구, allergenIds }]
    serverLevel: level,                       // 서버 판정 색. 없으면 judge.js가 직접 계산
    coverage,                                 // [{ id(키), name, scope: dictionary|name_only|unsupported }] 또는 null(예전 서버)
  };
}

// 서버의 검사 범위 → 화면용. 없으면 null (judge.js가 내 알레르기로 채운다)
function readCoverage(coverage) {
  if (!Array.isArray(coverage)) return null;
  return coverage.map((c) => {
    const id = allergenKey(c?.allergen) ?? String(c?.allergen ?? "");
    const scope = ["dictionary", "name_only"].includes(c?.scope) ? c.scope : "unsupported";
    return { id, name: allergenName(id), scope };
  });
}

// 서버 판정 근거(hits) → 화면용. 형식은 팀에 제안한 모양이고, 이름만 와도 동작한다
//   [{ allergen: "우유", matched: ["유청단백"], type: "contains" | "possible" | "facility" }] 또는 ["우유", …]
function readHits(hits) {
  const allergens = [];
  const cautions = [];
  for (const hit of Array.isArray(hits) ? hits : []) {
    // 22종이면 id, 직접 추가한 항목이면 이름이 키 (모르는 이름이라고 버리지 않는다)
    const id = allergenKey(typeof hit === "string" ? hit : hit?.allergen);
    if (!id) continue;
    const matched = Array.isArray(hit?.matched) ? hit.matched.map(String) : [];
    const type = hit?.type ?? "contains";
    if (type === "facility") {
      const text = matched[0] ?? `${allergenName(id)} 사용 제품과 같은 제조시설`;
      const same = cautions.find((c) => c.text === text);
      if (same) same.allergenIds.push(id);
      else cautions.push({ text, allergenIds: [id] });
    } else {
      allergens.push({ id, name: allergenName(id), level: type === "possible" ? "possible" : "confirmed", matched });
    }
  }
  return { allergens, cautions };
}

// 원재료 글자를 나눈다
//   list: 원재료 목록, notes: 목록에 넣지 않은 줄 (…함유, 같은 제조시설 문구)
function parseLabelText(text) {
  const lines = String(text ?? "").split("\n")
    .map((line) => line.replace(/^원재료명\s*[:：]?\s*/, "").trim())
    .filter(Boolean);
  const isNote = (line) => /제조시설|혼입/.test(line) || /함유\s*$/.test(line);
  const notes = lines.filter(isNote);
  const list = splitIngredients(lines.filter((line) => !isNote(line)).join(", "));
  return { list, notes };
}

// "밀가루(밀:미국산), 설탕" → ["밀가루(밀:미국산)", "설탕"]  (괄호 안의 쉼표는 나누지 않음)
function splitIngredients(text) {
  const items = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if ("([{".includes(ch)) depth++;
    if (")]}".includes(ch)) depth = Math.max(0, depth - 1);
    if ((ch === "," || ch === "\n") && depth === 0) {
      items.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  items.push(current);
  return items.map((s) => s.trim()).filter(Boolean);
}


// ---------- mock 서버 (백엔드가 없을 때 백엔드처럼 대답한다) ----------
// 응답 모양은 실제 백엔드와 같고, 위의 변환 코드를 똑같이 거친다.
// mock 제품: static/mock/products.json. 8800000000091은 식품안전나라 오류, 목록에 없는 숫자는 '등록 안 됨'

const MOCK_API_ERROR_BARCODE = "8800000000091";
const mockUsers = new Map();     // uid → 알레르기 이름 목록 (백엔드 users 테이블 흉내)
const mockSaved = new Map();     // OCR로 확인한 제품 (백엔드 products 테이블 흉내, 새로고침하면 사라짐)
let mockProducts = null;

const MOCK_OCR_TEXT =
  "원재료명: 밀가루, 설탕, 유청단백, 대두레시틴, 정제소금, 합성향료\n" +
  "우유, 대두, 밀 함유\n" +
  "이 제품은 땅콩, 호두를 사용한 제품과 같은 제조시설에서 제조하고 있습니다.";

const mockWait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const mockOk = (body) => ({ httpStatus: 200, body });

async function mockPutUser(uid, names) {
  await mockWait(100);
  const keys = names.map(allergenKey);
  if (keys.some((k) => !k)) return { httpStatus: 400, body: { detail: "쓸 수 없는 이름" } };
  if (keys.length > MAX_ALLERGENS) return { httpStatus: 400, body: { detail: "알레르기는 30개까지" } };
  const saved = keys.filter((k, i) => keys.findIndex((o) => sameAllergen(o, k)) === i).map(allergenName);
  mockUsers.set(uid, saved);
  return mockOk({ ok: true, allergens: saved });
}

async function mockScan(barcode, uid) {
  await mockWait(400);
  if (!/^\d+$/.test(barcode)) return { httpStatus: 400, body: { detail: "바코드는 숫자만" } };
  if (barcode === MOCK_API_ERROR_BARCODE) {
    return mockOk({ status: "need_ocr", product: null, message: "제품 조회 중 오류, 원재료 사진을 찍어주세요" });
  }
  mockProducts ??= await (await fetch("/static/mock/products.json")).json();
  const product = mockSaved.get(barcode) ?? mockProducts.find((p) => p.barcode === barcode);
  if (!product) {
    return mockOk({ status: "need_ocr", product: null, message: "등록 안 된 바코드, 원재료 사진을 찍어주세요" });
  }
  if (!product.ingredients) {
    return mockOk({ status: "need_ocr", product, message: "원재료 정보가 없어요, 원재료 사진을 찍어주세요" });
  }
  return mockOk({ status: "result", product, result: mockCheck(product.ingredients, mockUsers.get(uid) ?? [], false) });
}

async function mockOcr(file) {
  await mockWait(1200); // OCR은 시간이 걸리는 척
  // 파일 이름에 fail이 들어가면 실패 화면을 볼 수 있게
  if (file.name.toLowerCase().includes("fail")) {
    return mockOk({ status: "check_needed", text: "", message: "확인 필요: OCR 서버 주소가 설정 안 됨" });
  }
  return mockOk({ status: "confirm", text: MOCK_OCR_TEXT });
}

async function mockConfirm({ barcode, name, ingredients, uid }) {
  await mockWait(400);
  if (!ingredients.trim()) return { httpStatus: 400, body: { detail: "원재료가 비어있음" } };
  const product = { barcode, name, ingredients: ingredients.trim() };
  if (/^\d+$/.test(barcode)) mockSaved.set(barcode, product); // 다음에 같은 바코드면 사진 없이 바로 판정
  return mockOk({ status: "result", product, result: mockCheck(product.ingredients, mockUsers.get(uid) ?? [], true) });
}

// 백엔드 matching.check를 아주 단순하게 흉내 낸 것 (단어가 들어 있는지만 본다)
function mockCheck(text, names, fromOcr) {
  const { list, notes } = parseLabelText(text);
  const hits = [];
  const targets = names.length > 0 ? names : ALLERGENS.map((a) => a.name);
  const coverage = targets.map((name) => ({
    allergen: name, scope: isCustomAllergen(allergenKey(name)) ? "name_only" : "dictionary",
  }));
  for (const name of targets) {
    const id = allergenKey(name);
    const matched = list.filter((item) => hasAllergen(item, id));
    notes.filter((l) => !/제조시설|혼입/.test(l) && hasAllergen(l, id)).forEach((l) => matched.push(l));
    if (matched.length > 0) {
      hits.push({ allergen: name, matched, type: "contains" });
      continue;
    }
    const maybe = list.filter((item) => hasAllergen(item, id, POSSIBLE_KEYWORDS));
    if (maybe.length > 0) {
      hits.push({ allergen: name, matched: maybe, type: "possible" });
      continue;
    }
    const facility = notes.find((l) => /제조시설|혼입/.test(l) && hasAllergen(l, id));
    if (facility) hits.push({ allergen: name, matched: [facility], type: "facility" });
  }
  let level = hits.some((h) => h.type === "contains") ? "red" : hits.length > 0 ? "yellow" : "green";
  if (fromOcr && level === "green") level = "yellow"; // 백엔드 규칙: 사진으로 읽은 건 초록 안 줌
  return { level, hits, coverage, limited: coverage.some((c) => c.scope !== "dictionary") };
}
