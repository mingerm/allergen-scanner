// 판정 규칙 (API 명세 6번, 안전 우선)
// data: 성공 응답 (status: "ok"), myIds: 내 알레르기 id 목록
// 돌려주는 값: { color, confirmed, possible, cautions, others }
//   color: "red" | "yellow" | "green" | "unknown"

function judge(data, myIds) {
  // 등록한 알레르기가 없으면 22종 전체를 기준으로
  const targets = myIds.length > 0 ? myIds : ALLERGENS.map((a) => a.id);
  const isMine = (id) => targets.includes(id);

  // 원재료를 모르면 절대 "안전"으로 보여주지 않는다
  if (data.allergenStatus === "unknown" || !data.ingredients?.available) {
    return { color: "unknown", confirmed: [], possible: [], cautions: [], others: [] };
  }

  const allergens = data.allergens ?? [];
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