// 결과 화면 그리기
// 화면에 넣는 글자는 서버에서 온 값이라 esc()로 감싸서 넣는다 (HTML로 해석되지 않게)

// 간단한 선 아이콘 (SVG)
const ICONS = {
  red: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.5v.5"/>',
  yellow: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16v.5"/>',
  green: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/>',
  unknown: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5v.4M12 16.8v.2"/>',
  document: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h4"/>',
  box: '<path d="M3 7.5l9-4.5 9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5l9 4.5 9-4.5M12 12v9"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8v.2"/>',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
}

const VERDICTS = {
  red: { title: "알레르기 성분 포함", desc: "" },
  yellow: { title: "확인이 필요해요", desc: "들어 있을 수 있어요. 포장 표시를 꼭 확인하세요." },
  green: { title: "알레르기 성분을 찾지 못했어요", desc: "포장의 원재료 표시를 한 번 더 확인하세요." },
  unknown: { title: "원재료 정보를 확인할 수 없어요", desc: "포장의 원재료명을 직접 확인해 주세요." },
};

function esc(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function pill(text, tone) {
  return `<span class="pill pill-${tone}">${esc(text)}</span>`;
}

// 가운데 큰 판정 상자. pills: 판정 아래에 보여줄 알레르기 이름표
function verdictBox(color, { title, desc, iconName, pills = "" } = {}) {
  const v = VERDICTS[color];
  const d = desc ?? v.desc;
  return `
    <div class="verdict verdict-${color}">
      <span class="verdict-icon">${icon(iconName ?? color)}</span>
      <p class="verdict-title">${esc(title ?? v.title)}</p>
      ${pills ? `<div class="pills">${pills}</div>` : ""}
      ${d ? `<p class="verdict-desc">${esc(d)}</p>` : ""}
    </div>`;
}

function productCard(name, subtitle) {
  return `
    <div class="product">
      <div class="product-thumb">${icon("box")}</div>
      <div>
        <h2 class="product-name">${esc(name)}</h2>
        <p class="muted">${esc(subtitle)}</p>
      </div>
    </div>`;
}

function actions(...buttons) {
  return `<div class="result-actions">${buttons.join("")}</div>`;
}

const RESCAN_BUTTON = `<button type="button" class="btn" data-action="rescan">다른 제품 스캔</button>`;
const RESCAN_OUTLINE = `<button type="button" class="btn btn-outline" data-action="rescan">다른 제품 스캔</button>`;
const RETRY_BUTTON = `<button type="button" class="btn" data-action="retry">다시 시도</button>`;
const OCR_BUTTON = `<button type="button" class="btn" data-action="ocr">원재료 촬영하기</button>`;
const OCR_OUTLINE = `<button type="button" class="btn btn-outline" data-action="ocr">원재료 촬영하기</button>`;
const OCR_EDIT_BUTTON = `<button type="button" class="btn btn-outline" data-action="ocr-edit">원재료 다시 고치기</button>`;
const FINAL_CHECK = `<p class="note">${icon("info")}<span>제품 포장의 알레르기 표시를 최종 확인해 주세요.</span></p>`;

// 조회 중
function renderLoading(el, barcode, message) {
  el.innerHTML = `<p class="loading">${esc(message ?? `바코드 ${barcode}의 제품 정보를 찾는 중…`)}</p>`;
}

// 오류 (제품 없음 포함)
function renderError(el, error, barcode) {
  if (error.code === "PRODUCT_NOT_FOUND") {
    el.innerHTML = `
      ${verdictBox("unknown", {
        iconName: "document",
        title: "등록된 제품 정보가 없어요",
        desc: "원재료를 촬영하면 확인할 수 있어요.",
      })}
      <p class="muted small center">바코드 ${esc(barcode)}</p>
      ${actions(OCR_BUTTON, RESCAN_OUTLINE)}`;
    return;
  }
  const canRetry = error.code !== "INVALID_BARCODE";
  const where = barcode ? `바코드 ${esc(barcode)} · ` : "";
  // 식품안전나라 오류면 다시 시도와 원재료 촬영 둘 다 고를 수 있게
  const buttons = error.code === "UPSTREAM_ERROR" ? actions(RETRY_BUTTON, OCR_OUTLINE)
    : canRetry ? actions(RETRY_BUTTON, RESCAN_OUTLINE)
    : actions(RESCAN_BUTTON);
  el.innerHTML = `
    <div class="card">
      <p class="error-text">${esc(error.message)}</p>
      <p class="muted small">${where}오류 코드 ${esc(error.code)}</p>
    </div>
    ${buttons}`;
}

// 제품 결과
function renderProduct(el, data, verdict, myIds) {
  const p = data.product ?? {};
  const fromOcr = data.source === "ocr";
  const barcodeText = data.barcode ? `바코드 ${data.barcode}` : null;
  const subtitle = (fromOcr ? ["원재료 사진으로 확인", barcodeText] : [p.maker, p.category, barcodeText])
    .filter(Boolean).join(" · ");
  const basis = myIds.length > 0
    ? `판정 기준: 내 알레르기 (${myIds.map(allergenName).join(", ")})`
    : "판정 기준: 22종 전체 (내 알레르기를 등록하지 않음)";

  if (verdict.color === "unknown") {
    el.innerHTML = `
      ${productCard(p.name ?? "이름 없는 제품", subtitle)}
      ${verdictBox("unknown")}
      ${actions(fromOcr ? OCR_EDIT_BUTTON : OCR_BUTTON, RESCAN_OUTLINE)}`;
    return;
  }

  const pills = verdictPills(verdict, myIds);
  let desc; // 서버가 근거 없이 색만 보냈을 때의 안내 (undefined면 기본 문구)
  if (!pills && verdict.color === "red") desc = "내 알레르기 성분이 들어 있어요. 원재료를 확인해 주세요.";
  if (!pills && verdict.color === "yellow" && fromOcr) {
    desc = "사진으로 읽은 결과라 빠진 글자가 있을 수 있어요. 포장 표시를 꼭 확인하세요.";
  }
  // 초록이어도 이름만 찾은 항목이 있으면 '없다'고 읽히지 않게
  if (verdict.color === "green" && verdict.limited) {
    desc = "직접 추가한 항목은 이름만 찾았어요. 아래 검사 범위를 확인하세요.";
  }

  el.innerHTML = `
    ${productCard(p.name ?? "이름 없는 제품", subtitle)}
    ${verdictBox(verdict.color, { pills, desc })}
    ${scopeSection(verdict)}
    ${evidenceSection(verdict)}
    ${cautionSection(verdict.cautions)}
    ${ingredientSection(data.ingredients, verdict)}
    ${FINAL_CHECK}
    <p class="muted small">${esc(basis)}</p>
    ${fromOcr ? actions(RESCAN_BUTTON, OCR_EDIT_BUTTON) : actions(RESCAN_BUTTON)}`;
}

// 판정 상자 아래 이름표: 확정은 빨강, 가능성·혼입 주의는 노랑
function verdictPills(verdict, myIds) {
  const isTarget = (id) => myIds.length === 0 || myIds.includes(id);
  const names = new Map(); // 같은 알레르기가 두 번 나오지 않게
  verdict.confirmed.forEach((a) => names.set(a.id, pill(a.name, "red")));
  verdict.possible.forEach((a) => names.has(a.id) || names.set(a.id, pill(a.name, "yellow")));
  if (verdict.color === "yellow") {
    verdict.cautions.flatMap((c) => c.allergenIds).forEach((id) => {
      if (!names.has(id) && isTarget(id)) names.set(id, pill(allergenName(id), "yellow"));
    });
  }
  return [...names.values()].join("");
}

// 검사 범위: 이름만 찾은(또는 비교 못 한) 항목이 있을 때 알레르기마다 무엇을 확인했는지
// '찾지 못함'은 주어진 표시 정보에서 못 찾았다는 뜻이지, 먹어도 된다는 뜻이 아니다
function scopeSection(verdict) {
  if (!verdict.limited) return "";
  const has = (list, id) => list.some((a) => a.id === id);
  const rows = verdict.coverage.map((c) => {
    let status;
    let tone = "";
    if (has(verdict.confirmed, c.id)) {
      [status, tone] = ["원재료에서 확인됨", "red"];
    } else if (has(verdict.possible, c.id)) {
      [status, tone] = ["들어 있을 수 있음", "yellow"];
    } else if (verdict.cautions.some((x) => x.allergenIds.includes(c.id))) {
      [status, tone] = ["같은 제조시설 안내에 있음", "yellow"];
    } else if (c.scope === "dictionary") {
      status = "찾지 못함 (관련 원료까지 확인)";
    } else if (c.scope === "name_only") {
      [status, tone] = ["이름은 찾지 못함 · 관련 원료까지 확인하는 기능은 아직 없음", "yellow"];
    } else {
      [status, tone] = ["확인하지 못함", "yellow"];
    }
    return `
      <li>
        <span class="scope-name">${esc(c.name)}</span>
        <span class="scope-status${tone ? ` scope-${tone}` : ""}">${esc(status)}</span>
      </li>`;
  });
  return `
    <div class="card">
      <h3 class="section-title">검사 범위</h3>
      <ul class="scope-list">${rows.join("")}</ul>
      <p class="muted small">직접 추가한 항목은 원재료에서 그 이름만 찾아요. 이름 없이 다른 원료에 들어 있는 경우는 포장 표시나 제조사에 확인해 주세요.</p>
    </div>`;
}

// 검출 근거: 원재료 → 알레르기
function evidenceSection(verdict) {
  const rows = [
    ...verdict.confirmed.map((a) => ({ a, tone: "red", label: a.name })),
    ...verdict.possible.map((a) => ({ a, tone: "yellow", label: `${a.name} (가능성)` })),
  ].flatMap(({ a, tone, label }) => a.matched.map((ing) => `
      <li>
        <span class="ing-name">${esc(ing)}</span>
        <span class="arrow">→</span>
        ${pill(label, tone)}
      </li>`));
  if (rows.length === 0) return "";
  return `
    <div class="card">
      <h3 class="section-title">검출 근거</h3>
      <ul class="evidence">${rows.join("")}</ul>
      ${othersSection(verdict.others)}
    </div>`;
}

function cautionSection(cautions) {
  if (cautions.length === 0) return "";
  return `
    <div class="card">
      <h3 class="section-title">혼입 주의</h3>
      <ul class="caution-list">
        ${cautions.map((c) => `<li>${esc(c.text)}</li>`).join("")}
      </ul>
    </div>`;
}

// 원재료 목록. 내 알레르기의 근거가 된 원재료는 강조
function ingredientSection(ingredients, verdict) {
  if (!ingredients?.available) return "";
  const hits = new Set([...verdict.confirmed, ...verdict.possible].flatMap((a) => a.matched));
  const hasEvidence = hits.size > 0;
  return `
    <div class="card">
      <h3 class="section-title">원재료</h3>
      <p class="ingredients">
        ${ingredients.list.map((item) =>
          `<span class="${hits.has(item) ? "ing hit" : "ing"}">${esc(item)}</span>`).join("")}
      </p>
      ${hasEvidence ? "" : othersSection(verdict.others)}
    </div>`;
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
