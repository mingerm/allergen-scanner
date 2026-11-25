// 프론트 판정 로직 테스트 (직접 추가한 알레르기 + 검사 범위)
// 브라우저 스크립트를 Node vm에 그대로 불러온다. 패키지 설치 없이: node --test tests/js/
// app.js(화면 이벤트)는 DOM이 필요해서 여기서는 뺀다.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const STATIC = path.join(__dirname, "..", "..", "static");
const SCRIPTS = ["js/allergens.js", "js/api.js", "js/judge.js", "js/result.js"];

// 스크립트마다 새 환경. saved: localStorage 처음 값, fetchLog: 서버로 보낸 요청
function load({ saved = {}, myAllergens = [], fetchImpl } = {}) {
  const store = { ...saved };
  const fetchLog = [];
  const ctx = vm.createContext({
    console,
    setTimeout,
    clearTimeout,
    AbortController,
    globalThis: {},
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
    },
    fetch: async (url, opts) => {
      fetchLog.push({ url, method: opts.method, body: opts.body ? JSON.parse(opts.body) : null });
      return fetchImpl ? fetchImpl(url, opts) : { status: 200, json: async () => ({ ok: true }) };
    },
  });
  for (const file of SCRIPTS) {
    vm.runInContext(fs.readFileSync(path.join(STATIC, file), "utf8"), ctx, { filename: file });
  }
  ctx.myAllergens = myAllergens; // app.js에 있는 전역
  const run = (code) => vm.runInContext(code, ctx);
  // vm 안에서 만든 배열·객체는 다른 realm이라 deepEqual 전에 평범한 값으로
  const val = (code) => JSON.parse(JSON.stringify(run(code)));
  return { ctx, run, val, store, fetchLog };
}

const jsonStr = (v) => JSON.stringify(v);

// ---------- allergens.js ----------

test("allergenKey: 22종 이름·id·별칭은 id, 그 밖은 정리한 이름, 못 쓰면 null", () => {
  const { val } = load();
  const cases = {
    우유: "milk", milk: "milk", 계란: "egg", "달 걀": "egg", 소고기: "beef", 조개: "shellfish",
    키위: "키위", "  키위 ": "키위", "망고   스틴": "망고 스틴", Kiwi: "Kiwi", ["가".repeat(20)]: "가".repeat(20),
    "": null, "   ": null, "<b>": null, "키위!": null, ["가".repeat(21)]: null, "키위.*": null,
  };
  for (const [input, expected] of Object.entries(cases)) {
    assert.equal(val(`allergenKey(${jsonStr(input)})`), expected, `입력: ${jsonStr(input)}`);
  }
  assert.equal(val(`allergenKey(${jsonStr("키위".normalize("NFD"))})`), "키위", "자모로 나뉜 입력");
});

test("allergenName / isCustomAllergen / sameAllergen", () => {
  const { val } = load();
  assert.equal(val(`allergenName("milk")`), "우유");
  assert.equal(val(`allergenName("키위")`), "키위");
  assert.equal(val(`isCustomAllergen("milk")`), false);
  assert.equal(val(`isCustomAllergen("키위")`), true);
  assert.equal(val(`sameAllergen("kiwi", "K I W I")`), true);
  assert.equal(val(`sameAllergen("키위", "kiwi")`), false);
  assert.equal(val(`sameAllergen("milk", "MILK")`), false, "22종 id는 정확히 같아야");
});

test("loadMyAllergens: 직접 추가한 항목을 남기고 쓸 수 없는 값·중복만 뺀다", () => {
  const saved = { myAllergens: jsonStr(["milk", "키위", "bogus<", "KIWI", "kiwi", "계란", "egg", 3]) };
  const { val } = load({ saved });
  assert.deepEqual(val("loadMyAllergens()"), ["milk", "키위", "KIWI", "egg"]);
});

test("loadMyAllergens: 예전 22종 id 목록은 그대로", () => {
  const { val } = load({ saved: { myAllergens: jsonStr(["milk", "soybean"]) } });
  assert.deepEqual(val("loadMyAllergens()"), ["milk", "soybean"]);
});

test("loadMyAllergens: 배열이 아니거나 깨진 값이면 빈 목록, 30개까지", () => {
  assert.deepEqual(load({ saved: { myAllergens: "{}" } }).val("loadMyAllergens()"), []);
  assert.deepEqual(load({ saved: { myAllergens: "not json" } }).val("loadMyAllergens()"), []);
  const many = Array.from({ length: 40 }, (_, i) => `항목${i}`);
  assert.equal(load({ saved: { myAllergens: jsonStr(many) } }).val("loadMyAllergens().length"), 30);
});

test("saveMyAllergens → loadMyAllergens 왕복", () => {
  const { run, val } = load();
  run(`saveMyAllergens(["milk", "키위"])`);
  assert.deepEqual(val("loadMyAllergens()"), ["milk", "키위"]);
});

test("myAllergenNames: 직접 추가한 이름도 서버로 보낸다, 비어 있으면 22종 전체", () => {
  const { val } = load();
  assert.deepEqual(val(`myAllergenNames(["milk", "키위"])`), ["우유", "키위"]);
  assert.equal(val(`myAllergenNames([]).length`), 22);
});

test("hasAllergen: 직접 추가한 항목은 이름을 공백·대소문자 무시하고 찾는다", () => {
  const { val } = load();
  assert.equal(val(`hasAllergen("키위농축액", "키위")`), true);
  assert.equal(val(`hasAllergen("키 위 퓨레", "키위")`), true);
  assert.equal(val(`hasAllergen("KIWI juice", "kiwi")`), true);
  assert.equal(val(`hasAllergen("사과", "키위")`), false);
  assert.equal(val(`hasAllergen("키위", "키위", POSSIBLE_KEYWORDS)`), false, "직접 추가한 항목은 possible 단어 없음");
  assert.equal(val(`hasAllergen("탈지분유 아님, 유청", "milk")`), true);
  assert.equal(val(`hasAllergen("난각칼슘", "egg", POSSIBLE_KEYWORDS)`), true);
});

// ---------- api.js: 서버 응답 → 화면용 ----------

test("readHits: 22종 밖의 이름도 버리지 않는다", () => {
  const { val } = load();
  const hits = [
    { allergen: "키위", matched: ["키위농축액"], type: "contains" },
    { allergen: "우유", matched: ["유청"], type: "possible" },
    { allergen: "배", matched: ["같은 제조시설 문장"], type: "facility" },
    { allergen: "<b>", matched: ["x"], type: "contains" },
  ];
  const r = val(`readHits(${jsonStr(hits)})`);
  assert.deepEqual(r.allergens, [
    { id: "키위", name: "키위", level: "confirmed", matched: ["키위농축액"] },
    { id: "milk", name: "우유", level: "possible", matched: ["유청"] },
  ]);
  assert.deepEqual(r.cautions, [{ text: "같은 제조시설 문장", allergenIds: ["배"] }]);
});

test("readCoverage: 키·이름으로 바꾸고 모르는 scope는 unsupported, 없으면 null", () => {
  const { val } = load();
  const cov = [
    { allergen: "우유", scope: "dictionary" },
    { allergen: "키위", scope: "name_only" },
    { allergen: "<옛값>", scope: "unsupported" },
    { allergen: "망고", scope: "weird" },
  ];
  assert.deepEqual(val(`readCoverage(${jsonStr(cov)})`), [
    { id: "milk", name: "우유", scope: "dictionary" },
    { id: "키위", name: "키위", scope: "name_only" },
    { id: "<옛값>", name: "<옛값>", scope: "unsupported" },
    { id: "망고", name: "망고", scope: "unsupported" },
  ]);
  assert.equal(val("readCoverage(undefined)"), null);
});

test("viewData: coverage를 화면용 결과에 담는다", () => {
  const { val } = load();
  const result = { level: "green", hits: [], coverage: [{ allergen: "키위", scope: "name_only" }], limited: true };
  const d = val(`viewData("api", "880", { name: "x", ingredients: "쌀, 설탕" }, ${jsonStr(result)})`);
  assert.equal(d.serverLevel, "green");
  assert.deepEqual(d.coverage, [{ id: "키위", name: "키위", scope: "name_only" }]);
});

// ---------- judge.js ----------

function judged(result, myIds, ingredients = "쌀, 설탕") {
  const t = load();
  t.run(`var data = viewData("api", "880", { name: "x", ingredients: ${jsonStr(ingredients)} }, ${jsonStr(result)});
         var v = judge(data, ${jsonStr(myIds)});`);
  return t;
}

test("judge: 서버 색과 범위를 그대로 쓴다 (범위가 좁아도 색은 안 바꿈)", () => {
  const result = { level: "green", hits: [], limited: true,
    coverage: [{ allergen: "우유", scope: "dictionary" }, { allergen: "키위", scope: "name_only" }] };
  const { val } = judged(result, ["milk", "키위"]);
  assert.equal(val("v.color"), "green");
  assert.equal(val("v.limited"), true);
  assert.deepEqual(val("v.coverage.map((c) => c.scope)"), ["dictionary", "name_only"]);
});

test("judge: 22종만이면 limited=false", () => {
  const result = { level: "green", hits: [], coverage: [{ allergen: "우유", scope: "dictionary" }], limited: false };
  assert.equal(judged(result, ["milk"]).val("v.limited"), false);
});

test("judge: 예전 서버(coverage 없음)면 내 알레르기로 범위를 채운다", () => {
  const { val } = judged({ level: "green", hits: [] }, ["milk", "키위"]);
  assert.deepEqual(val("v.coverage"), [
    { id: "milk", name: "우유", scope: "dictionary" },
    { id: "키위", name: "키위", scope: "name_only" },
  ]);
  assert.equal(val("v.limited"), true);
});

test("judge: 서버 판정이 없을 때 직접 추가한 항목의 근거로 빨강", () => {
  const result = { hits: [{ allergen: "키위", matched: ["키위농축액"], type: "contains" }] };
  const { val } = judged(result, ["키위"], "키위농축액");
  assert.equal(val("v.color"), "red");
  assert.deepEqual(val("v.confirmed.map((a) => a.id)"), ["키위"]);
});

test("judge: 원재료를 모르면 unknown, 범위 안내 없음", () => {
  const { val } = judged(null, ["키위"], "");
  assert.equal(val("v.color"), "unknown");
  assert.equal(val("v.limited"), false);
});

// ---------- result.js: 화면 ----------

function rendered(result, myIds, ingredients = "쌀, 설탕", source = "api") {
  const t = judged(result, myIds, ingredients);
  t.run(`var el = { innerHTML: "" }; data.source = ${jsonStr(source)}; renderProduct(el, data, v, ${jsonStr(myIds)});`);
  return t.val("el.innerHTML");
}

const COV_MILK_KIWI = [{ allergen: "우유", scope: "dictionary" }, { allergen: "키위", scope: "name_only" }];

test("화면: 초록 + 이름만 찾은 항목 → 검사 범위 카드와 바뀐 설명", () => {
  const html = rendered({ level: "green", hits: [], coverage: COV_MILK_KIWI, limited: true }, ["milk", "키위"]);
  assert.match(html, /검사 범위/);
  assert.match(html, /우유<\/span>\s*<span class="scope-status">찾지 못함 \(관련 원료까지 확인\)/);
  assert.match(html, /키위<\/span>\s*<span class="scope-status scope-yellow">이름은 찾지 못함 · 관련 원료까지 확인하는 기능은 아직 없음/);
  assert.match(html, /직접 추가한 항목은 이름만 찾았어요/);
  assert.doesNotMatch(html, /포장의 원재료 표시를 한 번 더 확인하세요/, "기본 초록 설명 대신");
});

test("화면: 22종만이면 검사 범위 카드 없음, 기본 초록 설명", () => {
  const html = rendered({ level: "green", hits: [], coverage: [COV_MILK_KIWI[0]], limited: false }, ["milk"]);
  assert.doesNotMatch(html, /검사 범위/);
  assert.match(html, /포장의 원재료 표시를 한 번 더 확인하세요/);
});

test("화면: 직접 추가한 항목이 들어 있으면 빨강 이름표와 '원재료에서 확인됨'", () => {
  const result = { level: "red", hits: [{ allergen: "키위", matched: ["키위농축액"], type: "contains" }],
    coverage: COV_MILK_KIWI, limited: true };
  const html = rendered(result, ["milk", "키위"], "밀가루, 키위농축액");
  assert.match(html, /pill-red">키위</);
  assert.match(html, /키위<\/span>\s*<span class="scope-status scope-red">원재료에서 확인됨/);
  assert.match(html, /class="ing hit">키위농축액</);
});

test("화면: possible·제조시설·확인 못 함 상태", () => {
  const result = {
    level: "yellow",
    hits: [
      { allergen: "배", matched: ["배합유"], type: "possible" },
      { allergen: "키위", matched: ["이 제품은 키위를 사용한 제품과 같은 제조시설"], type: "facility" },
    ],
    coverage: [
      { allergen: "배", scope: "name_only" },
      { allergen: "키위", scope: "name_only" },
      { allergen: "<옛값>", scope: "unsupported" },
    ],
    limited: true,
  };
  const html = rendered(result, ["배", "키위"], "쌀, 배합유");
  assert.match(html, /배<\/span>\s*<span class="scope-status scope-yellow">들어 있을 수 있음/);
  assert.match(html, /키위<\/span>\s*<span class="scope-status scope-yellow">같은 제조시설 안내에 있음/);
  assert.match(html, /&lt;옛값&gt;<\/span>\s*<span class="scope-status scope-yellow">확인하지 못함/);
  assert.doesNotMatch(html, /<옛값>/, "서버에서 온 이름은 HTML로 해석되지 않게");
});

test("화면: 판정 기준 줄에 직접 추가한 이름도 나온다", () => {
  const html = rendered({ level: "green", hits: [], coverage: COV_MILK_KIWI, limited: true }, ["milk", "키위"]);
  assert.match(html, /판정 기준: 내 알레르기 \(우유, 키위\)/);
});

// ---------- api.js: 서버와 맞추기, mock 서버 ----------

test("syncMyAllergens: 직접 추가한 이름을 서버로 보내고, 같으면 다시 안 보낸다", async () => {
  const t = load({ myAllergens: ["milk", "키위"] });
  assert.equal(await t.run("syncMyAllergens(false)"), null);
  assert.equal(await t.run("syncMyAllergens(false)"), null);
  assert.equal(t.fetchLog.length, 1);
  assert.equal(t.fetchLog[0].method, "PUT");
  assert.deepEqual(t.fetchLog[0].body, { allergens: ["우유", "키위"] });
});

test("syncMyAllergens: 서버가 거절하면 오류를 돌려준다", async () => {
  const t = load({ myAllergens: ["키위"], fetchImpl: () => ({ status: 400, json: async () => ({ detail: "x" }) }) });
  const r = JSON.parse(JSON.stringify(await t.run("syncMyAllergens(false)")));
  assert.equal(r.error.code, "ALLERGEN_SYNC_FAILED");
});

test("mock 저장: 정리·중복 제거, 쓸 수 없는 이름·30개 초과는 400", async () => {
  const { run } = load();
  const ok = JSON.parse(JSON.stringify(await run(`mockPutUser("u", ["키위", "K I W I", "kiwi", "계란", "알류"])`)));
  assert.deepEqual(ok, { httpStatus: 200, body: { ok: true, allergens: ["키위", "K I W I", "알류"] } }); // 먼저 나온 표기를 남김 (서버와 같음)
  assert.equal((await run(`mockPutUser("u", ["<b>"])`)).httpStatus, 400);
  const many = jsonStr(Array.from({ length: 31 }, (_, i) => `항목${i}`));
  assert.equal((await run(`mockPutUser("u", ${many})`)).httpStatus, 400);
});

test("mock 판정: 실제 서버와 같은 모양 (coverage, limited, 사진이면 초록 대신 노랑)", () => {
  const { val } = load();
  const red = val(`mockCheck("밀가루, 키위농축액", ["우유", "키위"], false)`);
  assert.equal(red.level, "red");
  assert.deepEqual(red.hits, [{ allergen: "키위", matched: ["키위농축액"], type: "contains" }]);
  assert.deepEqual(red.coverage, COV_MILK_KIWI);
  assert.equal(red.limited, true);

  const green = val(`mockCheck("쌀, 설탕", ["키위"], false)`);
  assert.deepEqual([green.level, green.limited], ["green", true]);
  assert.equal(val(`mockCheck("쌀, 설탕", ["키위"], true).level`), "yellow");

  const facility = val(`mockCheck("쌀\\n이 제품은 키위를 사용한 제품과 같은 제조시설에서 제조", ["키위"], false)`);
  assert.equal(facility.hits[0].type, "facility");

  const all = val(`mockCheck("쌀", [], false)`);
  assert.equal(all.coverage.length, 22);
  assert.equal(all.limited, false);
});
