// 서버에서 제품 정보 가져오기 
// 백엔드 API가 준비되기 전에는 USE_MOCK = true 로 두고 mock 파일을 읽는다

const USE_MOCK = true;

// mock 바코드 → 파일 
const MOCK_FILES = {
  "8800000000015": "product-allergen.json",
  "8800000000022": "product-many-allergens.json",
  "8800000000039": "product-no-allergen.json",
  "8800000000046": "product-no-ingredients.json",
  "8800000000053": "product-possible.json",
  "8800000000091": "error-upstream.json",
};

// 항상 { status: "ok", ... } 또는 { status: "error", error: { code, message } } 를 돌려준다
async function fetchProduct(barcode) {
  try {
    if (USE_MOCK) {
      return await fetchMock(barcode);
    }
    const res = await fetch(`/api/product?barcode=${encodeURIComponent(barcode)}`);
    return await readBody(res);
  } catch (e) {
    return apiError("NETWORK_ERROR", "서버에 연결할 수 없어요. 서버가 켜져 있는지 확인해주세요.");
  }
}

async function fetchMock(barcode) {
  await new Promise((resolve) => setTimeout(resolve, 400)); // 실제 서버처럼 잠깐 기다림
  let file = "error-not-found.json";
  if (!/^\d{8,14}$/.test(barcode)) {
    file = "error-invalid-barcode.json";
  } else if (MOCK_FILES[barcode]) {
    file = MOCK_FILES[barcode];
  }
  const res = await fetch(`/static/mock/${file}`);
  return await readBody(res);
}

// 응답을 JSON으로 읽는다. 우리가 정한 형식이 아니면 SERVER_ERROR로 바꾼다
// (예: 백엔드에 아직 API가 없으면 FastAPI가 {"detail":"Not Found"}를 보냄)
async function readBody(res) {
  try {
    const body = await res.json();
    if (body?.status === "ok" || body?.status === "error") {
      return body;
    }
  } catch (e) {
    // JSON이 아님 → 아래로
  }
  return apiError("SERVER_ERROR", `서버 응답을 이해할 수 없어요. (HTTP ${res.status})`);
}

function apiError(code, message) {
  return { status: "error", error: { code, message } };
}


// ---------- 원재료 촬영 (OCR) ----------
// 아직 팀에서 확정 전인 "제안" 형식이다. 정해지면 아래 주소와 모양만 맞추면 된다.
//   POST /api/ocr      multipart/form-data, 필드 file  → { status: "ok", text: "인식된 글자" }
//   POST /api/analyze  JSON { text, barcode }          → /api/product와 같은 형식 (source: "ocr")
// 실패 코드: INVALID_IMAGE(422), OCR_UNAVAILABLE(503), OCR_TIMEOUT(504) + 위의 공통 코드

const USE_MOCK_OCR = true;
const OCR_TIMEOUT_MS = 30000; // OCR은 오래 걸릴 수 있어서 넉넉하게

// 사진 → 인식된 글자
async function recognizeIngredients(file) {
  if (USE_MOCK_OCR) return mockRecognize(file);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OCR_TIMEOUT_MS);
  try {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/ocr", { method: "POST", body: form, signal: controller.signal });
    return await readBody(res);
  } catch (e) {
    if (e.name === "AbortError") {
      return apiError("OCR_TIMEOUT", "글자를 읽는 데 너무 오래 걸려요. 다시 찍거나 직접 입력해 주세요.");
    }
    return apiError("NETWORK_ERROR", "서버에 연결할 수 없어요. 서버가 켜져 있는지 확인해주세요.");
  } finally {
    clearTimeout(timer);
  }
}

// 사용자가 확인·수정한 글자 → 알레르기 분석 결과
async function analyzeIngredients(text, barcode) {
  if (USE_MOCK_OCR) return mockAnalyze(text, barcode);
  try {
    const res = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, barcode: barcode ?? null }),
    });
    return await readBody(res);
  } catch (e) {
    return apiError("NETWORK_ERROR", "서버에 연결할 수 없어요. 서버가 켜져 있는지 확인해주세요.");
  }
}


// ---------- OCR mock (백엔드·OCR 서버가 준비되기 전까지만 사용) ----------

const MOCK_OCR_TEXT =
  "원재료명: 밀가루, 설탕, 유청단백, 대두레시틴, 정제소금, 합성향료\n" +
  "우유, 대두, 밀 함유\n" +
  "이 제품은 땅콩, 호두를 사용한 제품과 같은 제조시설에서 제조하고 있습니다.";

async function mockRecognize(file) {
  await new Promise((resolve) => setTimeout(resolve, 1200)); // OCR은 시간이 걸리는 척
  // 파일 이름에 fail이 들어가면 실패 화면을 볼 수 있게
  if (file.name.toLowerCase().includes("fail")) {
    return apiError("OCR_UNAVAILABLE", "지금은 글자를 읽을 수 없어요. 다시 찍거나 직접 입력해 주세요.");
  }
  return { status: "ok", text: MOCK_OCR_TEXT };
}

// 백엔드의 matching.py를 아주 단순하게 흉내 낸 것 (단어가 들어 있는지만 본다)
const MOCK_KEYWORDS = {
  egg: ["계란", "달걀", "난백", "난황", "전란", "알류"],
  milk: ["우유", "유청", "카제인", "탈지분유", "버터", "치즈", "유당"],
  buckwheat: ["메밀"],
  peanut: ["땅콩"],
  soybean: ["대두", "간장", "된장", "두유"],
  wheat: ["밀", "소맥", "글루텐"],
  mackerel: ["고등어"],
  crab: ["게살", "꽃게", "게"],
  shrimp: ["새우"],
  pork: ["돼지", "돈육"],
  peach: ["복숭아"],
  tomato: ["토마토"],
  sulfite: ["아황산", "이산화황"],
  walnut: ["호두"],
  chicken: ["닭", "계육"],
  beef: ["쇠고기", "소고기", "우육"],
  squid: ["오징어"],
  shellfish: ["조개", "바지락", "가리비"],
  oyster: ["굴"],
  abalone: ["전복"],
  mussel: ["홍합"],
  pine_nut: ["잣"],
};

async function mockAnalyze(text, barcode) {
  await new Promise((resolve) => setTimeout(resolve, 400));
  const lines = text.split("\n").map((l) => l.replace(/^원재료명\s*[:：]?\s*/, "").trim()).filter(Boolean);
  const cautionLines = lines.filter((l) => l.includes("제조시설") || l.includes("혼입"));
  const containsLines = lines.filter((l) => l.endsWith("함유")); // "우유, 대두, 밀 함유" 같은 표시 문구
  const ingredientText = lines.filter((l) => !cautionLines.includes(l) && !containsLines.includes(l)).join(", ");
  const list = splitIngredients(ingredientText);

  const has = (str, id) => MOCK_KEYWORDS[id].some((w) => str.includes(w));
  const allergens = [];
  for (const a of ALLERGENS) {
    const matched = list.filter((item) => has(item, a.id));
    containsLines.forEach((line) => { if (has(line, a.id) && matched.length === 0) matched.push(line); });
    if (matched.length > 0) {
      allergens.push({ id: a.id, name: a.name, level: "confirmed", matched });
    }
  }
  const cautions = cautionLines.map((line) => ({
    text: line,
    allergenIds: ALLERGENS.filter((a) => has(line, a.id)).map((a) => a.id),
  }));

  return {
    status: "ok",
    source: "ocr",
    barcode: barcode ?? null,
    product: null,
    ingredients: { available: list.length > 0, raw: text, list },
    allergenStatus: list.length === 0 ? "unknown" : allergens.length > 0 ? "detected" : "none",
    allergens,
    cautions,
  };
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
