// 알레르기 유발물질 22종 + '내 알레르기' 저장
// 목록은 API 명세 5번 표와 같다. 백엔드 응답의 id·name도 이 표를 따른다.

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

const MY_ALLERGENS_KEY = "myAllergens"; // 브라우저 저장소(localStorage)에 쓸 이름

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