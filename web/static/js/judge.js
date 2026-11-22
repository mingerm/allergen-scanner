// 판정 규칙 (안전 우선)
// data: 화면용 결과 (api.js의 viewData), myIds: 내 알레르기 id 목록
// 돌려주는 값: { color, confirmed, possible, cautions, others }
//   color: "red" | "yellow" | "green" | "unknown"
// 색은 서버가 정한 것(data.serverLevel)을 쓴다. 서버 판정이 없을 때만 여기서 계산한다.

function judge(data, myIds) {
  // 원재료를 모르면 절대 "안전"으로 보여주지 않는다
  if (data.allergenStatus === "unknown" || !data.ingredients?.available) {
    return { color: "unknown", confirmed: [], possible: [], cautions: [], others: [] };
  }

  const allergens = data.allergens ?? [];

  // 서버 판정: 서버는 내 알레르기만 보고 근거(hits)를 주니까 그대로 나눠 담는다
  if (data.serverLevel) {
    return {
      color: data.serverLevel,
      confirmed: allergens.filter((a) => a.level === "confirmed"),
      possible: allergens.filter((a) => a.level === "possible"),
      cautions: data.cautions ?? [],
      others: [],
    };
  }

  // 서버 판정이 없을 때: 등록한 알레르기가 없으면 22종 전체를 기준으로 직접 계산
  const targets = myIds.length > 0 ? myIds : ALLERGENS.map((a) => a.id);
  const isMine = (id) => targets.includes(id);
  const mine = allergens.filter((a) => isMine(a.id));
  const confirmed = mine.filter((a) => a.level === "confirmed");
  const possible = mine.filter((a) => a.level === "possible");
  const cautions = (data.cautions ?? []).filter((c) => c.allergenIds.some(isMine));
  const others = allergens.filter((a) => !isMine(a.id));

  let color = "green";
  if (confirmed.length > 0) {
    color = "red";
  } else if (possible.length > 0 || cautions.length > 0) {
    color = "yellow";
  }
  return { color, confirmed, possible, cautions, others };
}
