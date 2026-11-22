// 알레르기 유발물질 22종 + '내 알레르기' 저장 + 사용자 번호(uid)
// 이름은 백엔드(app/schemas.py의 ALLERGENS)와 글자까지 같다. 서버와는 한글 이름으로 주고받는다.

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

const MY_ALLERGENS_KEY = "myAllergens"; // 브라우저 저장소(localStorage)에 쓸 이름
const UID_KEY = "uid";

// 저장된 내 알레르기 id 목록을 읽는다. 없거나 읽을 수 없으면 빈 배열
function loadMyAllergens() {
  try {
    const saved = JSON.parse(localStorage.getItem(MY_ALLERGENS_KEY)) ?? [];
    const validIds = ALLERGENS.map((a) => a.id);
    return Array.isArray(saved) ? saved.filter((id) => validIds.includes(id)) : [];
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

// "milk" → "우유"
function allergenName(id) {
  return ALLERGENS.find((a) => a.id === id)?.name ?? id;
}

// "우유" → "milk" (서버가 보낸 이름을 화면용 id로)
function allergenIdByName(name) {
  return ALLERGENS.find((a) => a.name === name || a.id === name)?.id ?? null;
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

// 글자에 들어 있는 알레르기 id (단어가 들어 있는지만 본다)
function findAllergenIds(text, keywords = ALLERGEN_KEYWORDS) {
  return ALLERGENS
    .filter((a) => (keywords[a.id] ?? []).some((word) => text.includes(word)))
    .map((a) => a.id);
}
