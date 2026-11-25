// 알레르기 유발물질 22종 + 직접 추가한 항목 + '내 알레르기' 저장 + 사용자 번호(uid)
// 이름은 백엔드(app/schemas.py의 ALLERGENS)와 글자까지 같다. 서버와는 한글 이름으로 주고받는다.
// 내 알레르기 목록의 값('키')은 22종이면 id("milk"), 직접 추가한 항목이면 그 이름("키위")이다.
// 직접 추가한 항목은 원재료에서 이름만 찾는다 (서버 coverage: name_only)

const ALLERGENS = [
  { id: "egg", name: "알류" },
  { id: "milk", name: "우유" },
  { id: "buckwheat", name: "메밀" },
  { id: "peanut", name: "땅콩" },
  { id: "soybean", name: "대두" },
  { id: "wheat", name: "밀" },
  { id: "mackerel", name: "고등어" },
  { id: "crab", name: "게" },
  { id: "shrimp", name: "새우" },
  { id: "pork", name: "돼지고기" },
  { id: "peach", name: "복숭아" },
  { id: "tomato", name: "토마토" },
  { id: "sulfite", name: "아황산류" },
  { id: "walnut", name: "호두" },
  { id: "chicken", name: "닭고기" },
  { id: "beef", name: "쇠고기" },
  { id: "squid", name: "오징어" },
  { id: "shellfish", name: "조개류" },
  { id: "oyster", name: "굴" },
  { id: "abalone", name: "전복" },
  { id: "mussel", name: "홍합" },
  { id: "pine_nut", name: "잣" },
];

// 원재료 글자에서 알레르기 성분을 찾을 때 쓰는 간단한 단어 목록
// 원재료 촬영 화면의 노랑 강조와 mock 서버만 쓴다. 실제 판정은 서버(matching.py)가 한다.
const ALLERGEN_KEYWORDS = {
  egg: ["계란", "달걀", "난백", "난황", "전란", "알류"],
  milk: ["우유", "유청", "카제인", "분유", "버터", "치즈", "유당"],
  buckwheat: ["메밀"],
  peanut: ["땅콩"],
  soybean: ["대두", "간장", "된장", "두유"],
  wheat: ["밀", "소맥", "글루텐"],
  mackerel: ["고등어"],
  crab: ["게살", "꽃게", "게"],
  shrimp: ["새우"],
  pork: ["돼지", "돈육", "돈골"],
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

// 확실하지는 않고 "들어 있을 수 있는" 원재료 (예: 난각칼슘 → 알류)
const POSSIBLE_KEYWORDS = {
  egg: ["난각"],
};

// 22종을 다른 이름으로 입력하면 22종으로 (백엔드 app/schemas.py의 ALIASES와 같게)
const ALLERGEN_ALIASES = {
  계란: "egg", 달걀: "egg", 난류: "egg", 알: "egg",
  소고기: "beef", 돼지: "pork", 닭: "chicken",
  콩: "soybean", 아황산: "sulfite", 아황산염: "sulfite", 조개: "shellfish",
};

// 직접 추가하는 이름: 한글·영문·숫자·공백, 20자까지. 모두 30개까지 (백엔드와 같게)
const CUSTOM_NAME = /^[0-9A-Za-z가-힣](?:[0-9A-Za-z가-힣 ]{0,18}[0-9A-Za-z가-힣])?$/;
const MAX_ALLERGENS = 30;

const MY_ALLERGENS_KEY = "myAllergens"; // 브라우저 저장소(localStorage)에 쓸 이름
const UID_KEY = "uid";

// 저장된 내 알레르기 키 목록을 읽는다. 없거나 읽을 수 없으면 빈 배열
// 22종 id와 직접 추가한 이름을 모두 남긴다 (쓸 수 없는 값만 뺀다)
function loadMyAllergens() {
  try {
    const saved = JSON.parse(localStorage.getItem(MY_ALLERGENS_KEY)) ?? [];
    if (!Array.isArray(saved)) return [];
    const keys = [];
    saved.filter((v) => typeof v === "string").map(allergenKey).forEach((key) => {
      if (key && !keys.some((k) => sameAllergen(k, key))) keys.push(key);
    });
    return keys.slice(0, MAX_ALLERGENS);
  } catch (e) {
    return []; // 시크릿 창처럼 저장소를 못 쓰는 경우
  }
}

// 브라우저에 저장한다. 서버 저장은 api.js가 조회하기 직전에 맞춘다(syncMyAllergens)
function saveMyAllergens(ids) {
  try {
    localStorage.setItem(MY_ALLERGENS_KEY, JSON.stringify(ids));
  } catch (e) {
    console.warn("내 알레르기를 저장하지 못했어요", e);
  }
}

// "milk" → "우유", 직접 추가한 "키위" → "키위"
function allergenName(key) {
  return ALLERGENS.find((a) => a.id === key)?.name ?? key;
}

// "우유" → "milk" (22종이 아니면 null)
function allergenIdByName(name) {
  return ALLERGENS.find((a) => a.name === name || a.id === name)?.id ?? null;
}

// 입력·서버 이름 → 화면용 키. 22종(별칭 포함)이면 id, 아니면 정리한 이름. 쓸 수 없으면 null
function allergenKey(text) {
  const name = String(text ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  const id = allergenIdByName(name) ?? ALLERGEN_ALIASES[name.replaceAll(" ", "")];
  if (id) return id;
  return CUSTOM_NAME.test(name) ? name : null;
}

function isCustomAllergen(key) {
  return !ALLERGENS.some((a) => a.id === key);
}

// 같은 항목인지 (직접 추가한 이름은 대소문자·공백 무시)
function sameAllergen(a, b) {
  const fold = (k) => k.replaceAll(" ", "").toLowerCase();
  return a === b || (isCustomAllergen(a) && isCustomAllergen(b) && fold(a) === fold(b));
}

// 서버에 보낼 이름 목록. 아무것도 안 골랐으면 22종 전체 (화면의 '22종 전체 기준'과 맞추려고)
function myAllergenNames(ids) {
  return (ids.length > 0 ? ids : ALLERGENS.map((a) => a.id)).map(allergenName);
}

// 이 브라우저의 사용자 번호. 서버가 내 알레르기를 이 번호로 저장한다
let memoryUid = null;
function getUid() {
  try {
    let uid = localStorage.getItem(UID_KEY);
    if (!uid) {
      uid = makeUid();
      localStorage.setItem(UID_KEY, uid);
    }
    return uid;
  } catch (e) {
    memoryUid ??= makeUid(); // 저장소를 못 쓰면 이번 방문 동안만 쓴다
    return memoryUid;
  }
}

function makeUid() {
  // crypto.randomUUID는 https·localhost에서만 있다. 같은 Wi-Fi(http)로 열었을 때를 위한 대체
  return globalThis.crypto?.randomUUID?.()
    ?? `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// 글자에 그 알레르기 단어가 들어 있는지 (단어가 들어 있는지만 본다)
// 직접 추가한 항목은 이름 자체를 공백·대소문자 무시하고 찾는다 (possible 단어는 없음)
function hasAllergen(text, key, keywords = ALLERGEN_KEYWORDS) {
  if (isCustomAllergen(key)) {
    if (keywords !== ALLERGEN_KEYWORDS) return false;
    return String(text).replace(/\s+/g, "").toLowerCase().includes(key.replaceAll(" ", "").toLowerCase());
  }
  return (keywords[key] ?? []).some((word) => text.includes(word));
}
