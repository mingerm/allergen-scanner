// 결과 화면 그리기
// 화면에 넣는 글자는 서버에서 온 값이라 esc()로 감싸서 넣는다 (HTML로 해석되지 않게)

const VERDICTS = {
  red: {
    badge: "위험",
    title: "알레르기 성분이 들어 있어요",
    desc: "등록한 알레르기 성분이 원재료에서 확인됐어요.",
  },
  yellow: {
    badge: "주의",
    title: "확인이 필요해요",
    desc: "알레르기 성분이 들어 있을 수 있어요. 포장 표시를 꼭 확인하세요.",
  },
  green: {
    badge: "미검출",
    title: "등록한 알레르기 성분을 찾지 못했어요",
    desc: "그래도 포장의 원재료 표시를 한 번 더 확인하세요.",
  },
  unknown: {
    badge: "확인 불가",
    title: "원재료 정보를 확인할 수 없어요",
    desc: "포장의 원재료명을 직접 확인해주세요. (원재료 촬영 기능은 준비 중이에요)",
  },
};

function esc(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function verdictBox(color, title, desc) {
  const v = VERDICTS[color];
  return `
    <div class="verdict verdict-${color}">
      <span class="verdict-badge">${v.badge}</span>
      <p class="verdict-title">${esc(title ?? v.title)}</p>
      <p class="verdict-desc">${esc(desc ?? v.desc)}</p>
    </div>`;
}

const RESCAN_BUTTON = `<button type="button" data-action="rescan">다른 제품 스캔</button>`;

// 조회 중
function renderLoading(el, barcode) {
  el.innerHTML = `<p class="muted">바코드 ${esc(barcode)}의 제품 정보를 찾는 중…</p>`;
}

// 오류 (제품 없음 포함)
function renderError(el, error, barcode) {
  if (error.code === "PRODUCT_NOT_FOUND") {
    el.innerHTML = `
      ${verdictBox("unknown", "등록되지 않은 제품이에요")}
      <p class="muted">바코드 ${esc(barcode)}</p>
      <div class="row">${RESCAN_BUTTON}</div>`;
    return;
  }
  const canRetry = error.code !== "INVALID_BARCODE";
  el.innerHTML = `
    <p class="error-text">${esc(error.message)}</p>
    <p class="muted">바코드 ${esc(barcode)} · 오류 코드 ${esc(error.code)}</p>
    <div class="row">
      ${canRetry ? `<button type="button" data-action="retry">다시 시도</button>` : ""}
      ${RESCAN_BUTTON}
    </div>`;
}

// 제품 결과
function renderProduct(el, data, verdict, myIds) {
  const p = data.product ?? {};
  const meta = [p.maker, p.category, `바코드 ${data.barcode}`].filter(Boolean);
  const basis = myIds.length > 0
    ? `판정 기준: 내 알레르기 (${myIds.map(allergenName).join(", ")})`
    : "판정 기준: 22종 전체 (내 알레르기를 등록하지 않음)";

  el.innerHTML = `
    ${verdictBox(verdict.color)}
    <h2 class="product-name">${esc(p.name ?? "이름 없는 제품")}</h2>
    <p class="muted">${meta.map(esc).join(" · ")}</p>
    ${foundSection(verdict)}
    ${cautionSection(verdict.cautions)}
    ${ingredientSection(data.ingredients, verdict)}
    ${othersSection(verdict.others)}
    <p class="muted small">${esc(basis)}</p>
    <div class="row">${RESCAN_BUTTON}</div>`;
}

// 내 알레르기 중 검출된 것 + 근거 원재료
function foundSection(verdict) {
  const items = [
    ...verdict.confirmed.map((a) => ({ ...a, label: "" })),
    ...verdict.possible.map((a) => ({ ...a, label: " (가능성)" })),
  ];
  if (items.length === 0) return "";
  return `
    <h3>내 알레르기 중 검출</h3>
    <ul class="found-list">
      ${items.map((a) => `
        <li class="found-${a.level}">
          <strong>${esc(a.name)}${a.label}</strong>
          <span class="muted">← ${a.matched.map(esc).join(", ")}</span>
        </li>`).join("")}
    </ul>`;
}

function cautionSection(cautions) {
  if (cautions.length === 0) return "";
  return `
    <h3>혼입 주의</h3>
    <ul class="caution-list">
      ${cautions.map((c) => `<li>${esc(c.text)}</li>`).join("")}
    </ul>`;
}

// 원재료 목록. 내 알레르기의 근거가 된 원재료는 강조
function ingredientSection(ingredients, verdict) {
  if (!ingredients?.available) return "";
  const hits = new Set([...verdict.confirmed, ...verdict.possible].flatMap((a) => a.matched));
  return `
    <h3>원재료</h3>
    <p class="ingredients">
      ${ingredients.list.map((item) =>
        `<span class="${hits.has(item) ? "ing hit" : "ing"}">${esc(item)}</span>`).join("")}
    </p>`;
}

// 내 알레르기는 아니지만 들어 있는 성분 (참고용)
function othersSection(others) {
  if (others.length === 0) return "";
  return `
    <details class="others">
      <summary>그 밖의 알레르기 성분 ${others.length}종</summary>
      <p>${others.map((a) => esc(a.name)).join(", ")}</p>
    </details>`;
}