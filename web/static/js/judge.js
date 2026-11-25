// 판정 규칙 (안전 우선)
// data: 화면용 결과 (api.js의 viewData), myIds: 내 알레르기 id 목록
// 돌려주는 값: { color, confirmed, possible, cautions, others, coverage, limited }
//   color: "red" | "yellow" | "green" | "unknown"
//   coverage: 알레르기별 검사 범위 [{ id, name, scope: dictionary | name_only | unsupported }]
//   limited: 이름만 찾은(또는 비교 못 한) 항목이 있음 → 색과 별도로 화면에서 안내
// 색은 서버가 정한 것(data.serverLevel)을 쓴다. 서버 판정이 없을 때만 여기서 계산한다.
// 색은 찾은 근거로만 정하고, 검사 범위가 좁다는 이유로 바꾸지 않는다 (서버와 같은 규칙)

function judge(data, myIds) {
  // 원재료를 모르면 절대 "안전"으로 보여주지 않는다
  if (data.allergenStatus === "unknown" || !data.ingredients?.available) {
    return { color: "unknown", confirmed: [], possible: [], cautions: [], others: [], coverage: [], limited: false };
  }

  const allergens = data.allergens ?? [];
  const targets = myIds.length > 0 ? myIds : ALLERGENS.map((a) => a.id);
  // 서버가 범위를 안 보냈으면(예전 서버) 내 알레르기로 채운다
  const coverage = data.coverage ?? targets.map((id) => ({
    id, name: allergenName(id), scope: isCustomAllergen(id) ? "name_only" : "dictionary",
  }));
  const limited = coverage.some((c) => c.scope !== "dictionary");

  // 서버 판정: 서버는 내 알레르기만 보고 근거(hits)를 주니까 그대로 나눠 담는다
  if (data.serverLevel) {
    return {
      color: data.serverLevel,
      confirmed: allergens.filter((a) => a.level === "confirmed"),
      possible: allergens.filter((a) => a.level === "possible"),
      cautions: data.cautions ?? [],
      others: [],
      coverage,
      limited,
    };
  }

  // 서버 판정이 없을 때: 등록한 알레르기가 없으면 22종 전체를 기준으로 직접 계산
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
  return { color, confirmed, possible, cautions, others, coverage, limited };
}
