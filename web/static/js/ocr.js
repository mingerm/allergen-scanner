// 원재료 촬영 화면 (OCR)
// 사진 찍기/고르기 → 원본 보내기(서버가 못 받을 때만 다시 저장) → "읽는 중…" → 인식된 원재료 칩(내 알레르기 성분은 노랑) → 알레르기 성분 확인
// 칩의 노랑 강조는 브라우저에서 간단히 하고, 진짜 판정은 '알레르기 성분 확인'을 누를 때 서버(/api/confirm)가 한다.
// (서버는 그때 글자를 그 바코드의 원재료로 저장하니까, 사용자가 확인하기 전에는 부르지 않는다)
// 화면 전환(showView)과 결과 그리기(showResult)는 app.js에 있다

const ocrEls = {
  preview: document.getElementById("ocr-preview"),
  reading: document.getElementById("ocr-reading"),
  capture: document.getElementById("ocr-capture"),
  cameraInput: document.getElementById("ocr-camera-input"),
  fileInput: document.getElementById("ocr-file-input"),
  manualBtn: document.getElementById("ocr-manual-btn"),
  status: document.getElementById("ocr-status"),
  sheet: document.getElementById("ocr-sheet"),
  chips: document.getElementById("ocr-chips"),
  notes: document.getElementById("ocr-notes"),
  editBtn: document.getElementById("ocr-edit-btn"),
  editor: document.getElementById("ocr-editor"),
  text: document.getElementById("ocr-text"),
  applyBtn: document.getElementById("ocr-apply-btn"),
  analyzeBtn: document.getElementById("ocr-analyze-btn"),
  retakeBtn: document.getElementById("ocr-retake-btn"),
  entryBtn: document.getElementById("ocr-entry-btn"),
};

let ocrContext = { barcode: null, productName: null }; // 결과 화면에서 넘어오면 바코드·제품명
let ocrText = "";         // 지금 확정된 원재료 글자
let previewUrl = null;

// 원재료 촬영 화면 열기
function openOcr(context = {}) {
  ocrContext = { barcode: context.barcode ?? null, productName: context.productName ?? null };
  resetOcr();
  showView("ocr");
}

// 처음 상태로 (사진 없음, 시트 닫힘)
function resetOcr() {
  if (previewUrl) URL.revokeObjectURL(previewUrl); // 예전 사진이 쓰던 메모리 정리
  previewUrl = null;
  ocrEls.preview.hidden = true;
  ocrEls.preview.removeAttribute("src");
  ocrText = "";
  ocrEls.text.value = "";
  ocrEls.sheet.hidden = true;
  ocrEls.capture.hidden = false;
  views.ocr.classList.remove("has-sheet");
  setOcrStatus("");
  setOcrBusy(false);
}

function setOcrStatus(message, type) {
  ocrEls.status.textContent = message;
  ocrEls.status.classList.toggle("error", type === "error");
}

// 기다리는 동안에는 다른 버튼을 막는다. showOverlay면 사진 위에 "읽는 중…"
function setOcrBusy(busy, showOverlay = busy) {
  ocrEls.cameraInput.disabled = busy;
  ocrEls.fileInput.disabled = busy;
  ocrEls.analyzeBtn.disabled = busy;
  ocrEls.applyBtn.disabled = busy;
  ocrEls.reading.hidden = !showOverlay;
}

// 시트 열기. editing: true면 글자 수정 칸을, false면 칩을 보여준다
function openSheet(editing) {
  ocrEls.capture.hidden = true; // 시트가 열리면 촬영 버튼은 숨기고 '다시 찍기'로
  ocrEls.sheet.hidden = false;
  views.ocr.classList.add("has-sheet"); // 사진 칸을 줄여서 버튼까지 한 화면에 보이게
  setEditing(editing);
}

function setEditing(editing) {
  ocrEls.editor.hidden = !editing;
  ocrEls.chips.hidden = editing;
  ocrEls.notes.hidden = editing || !ocrEls.notes.textContent;
  ocrEls.editBtn.hidden = editing;
  if (editing) {
    ocrEls.text.value = ocrText;
    ocrEls.text.focus();
  }
}

// 사진을 골랐을 때: 글자 읽기 → 칩으로 보여주기
async function onPhotoSelected(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    setOcrStatus("사진 파일만 올릴 수 있어요.", "error");
    return;
  }
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(file);
  ocrEls.preview.src = previewUrl;
  ocrEls.preview.hidden = false;
  ocrEls.sheet.hidden = true;
  views.ocr.classList.remove("has-sheet");
  setOcrStatus("");
  setOcrBusy(true);

  const upload = await prepareImage(file);
  const res = await recognizeIngredients(upload);
  setOcrBusy(false);

  if (res.status === "ok" && res.text.trim()) {
    applyText(res.text.trim());
    openSheet(false);
  } else {
    // 실패해도 직접 입력해서 끝까지 확인할 수 있게 수정 칸을 연다
    const message = res.status === "ok" ? "글자를 찾지 못했어요." : res.error.message;
    applyText("");
    openSheet(true);
    setOcrStatus(`확인 필요: ${message}`, "error");
  }
}

// 글자를 확정하고 칩을 다시 그린다
function applyText(text) {
  ocrText = text;
  renderOcrChips();
}

// 인식된 원재료를 칩으로. 내 알레르기(없으면 22종)에 걸릴 것 같은 원재료는 노랑으로 강조
// 브라우저의 간단한 단어 목록으로 미리 보여주는 것이고, 판정은 서버가 한다
function renderOcrChips() {
  if (!ocrText) {
    ocrEls.chips.innerHTML = `<span class="muted">아직 원재료가 없어요.</span>`;
    ocrEls.notes.textContent = "";
    return;
  }
  const { list, notes } = parseLabelText(ocrText);
  const targets = myAllergens.length > 0 ? myAllergens : ALLERGENS.map((a) => a.id);
  const isHit = (item) => targets.some((key) => hasAllergen(item, key)); // 직접 추가한 항목은 이름으로
  ocrEls.chips.innerHTML = list.length > 0
    ? list.map((item) => `<span class="ocr-chip${isHit(item) ? " hit" : ""}">${esc(item)}</span>`)
        .join(`<span class="ocr-sep" aria-hidden="true">·</span>`)
    : `<span class="muted">원재료를 찾지 못했어요. '수정'에서 직접 입력해 주세요.</span>`;
  // 원재료 목록에 안 들어간 줄(…함유, 같은 제조시설 문구)은 아래에 작게
  ocrEls.notes.textContent = notes.join(" / ");
  ocrEls.notes.hidden = !ocrEls.editor.hidden || notes.length === 0;
}

// 서버로 보낼 사진을 고른다. 기본은 원본 그대로 보낸다.
// OCR 설정은 원본 해상도로 검증했고, 실험에서 축소된 사진일수록 작은 원재료 글씨를 놓쳤다.
// 크기 조정과 EXIF 회전은 서버·모델이 처리하므로 브라우저에서 줄이거나 다시 저장하지 않는다.
// 서버가 받을 수 없는 경우에만 다시 저장한다 (서버 제한: 20MB, 6400만 픽셀, JPEG·PNG·WebP·BMP)
const UPLOAD_MAX_BYTES = 15 * 1024 * 1024;  // 서버 20MB보다 여유 있게
const UPLOAD_MAX_PIXELS = 64_000_000;
const UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp", "image/bmp"];
const RESIZE_MAX_SIDE = 4000;               // 줄여야 할 때도 서버가 받는 범위에서 크게 (4:3 기준 약 1200만 화소)

async function prepareImage(file) {
  if (UPLOAD_TYPES.includes(file.type)) {
    if (file.size <= UPLOAD_MAX_BYTES) {
      const size = await imageSize(file);
      if (!size || size.width * size.height <= UPLOAD_MAX_PIXELS) return file;
    }
    return (await reencodeJpeg(file, RESIZE_MAX_SIDE)) ?? file; // 서버 제한을 넘는 큰 사진
  }
  // 서버가 못 읽는 형식(예: HEIC): 크기는 그대로 JPEG로만 바꾸고, 그래도 크면 줄인다
  const converted = await reencodeJpeg(file, Infinity);
  if (converted && converted.size <= UPLOAD_MAX_BYTES) return converted;
  return (await reencodeJpeg(file, RESIZE_MAX_SIDE)) ?? file;
}

// 디코딩 없이 크기만 읽는다. 못 읽으면 null (서버가 판단하게 원본을 보낸다)
function imageSize(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = () => { resolve(null); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

// 긴 변 maxSide 이하, 서버 픽셀 제한 이하의 JPEG(품질 0.92)로 다시 저장한다. 실패하면 null
async function reencodeJpeg(file, maxSide) {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height),
      Math.sqrt(UPLOAD_MAX_PIXELS / (bitmap.width * bitmap.height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!blob) return null;
    const name = (file.name || "label").replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg" });
  } catch (e) {
    return null;
  }
}

// '수정 완료': 고친 글자로 칩을 다시
function applyEdit() {
  const text = ocrEls.text.value.trim();
  if (!text) {
    setOcrStatus("원재료를 입력해 주세요.", "error");
    ocrEls.text.focus();
    return;
  }
  setOcrStatus("");
  applyText(text);
  setEditing(false);
}

// '알레르기 성분 확인': 서버가 판정한 결과를 결과 화면으로
async function showOcrResult() {
  if (!ocrEls.editor.hidden) {
    applyText(ocrEls.text.value.trim()); // 수정 중이면 고친 글자를 먼저 반영
  }
  if (!ocrText) {
    setOcrStatus("원재료를 입력해 주세요.", "error");
    if (!ocrEls.editor.hidden) ocrEls.text.focus();
    return;
  }
  setOcrStatus("알레르기 성분을 확인하는 중…");
  setOcrBusy(true, false);
  const requestId = ++lastRequest; // 진행 중이던 다른 조회가 있으면 그 응답은 버리게
  const data = await analyzeIngredients(ocrText, ocrContext.barcode, ocrContext.productName);
  setOcrBusy(false);
  if (requestId !== lastRequest) return;
  if (data.status !== "ok") {
    setOcrStatus(data.error.message, "error"); // 촬영 화면에 남아서 다시 시도할 수 있게
    return;
  }
  setOcrStatus("");
  lastResult = {
    barcode: ocrContext.barcode, data: withName(data, ocrContext.productName), from: "ocr",
    text: ocrText, productName: ocrContext.productName,
  };
  showResult();
  showView("result");
}

// 내 알레르기를 바꿨을 때: 마지막 원재료 결과를 새 기준으로 다시 판정 (화면은 옮기지 않음)
async function recheckOcrResult() {
  const { barcode, text, productName } = lastResult;
  const requestId = ++lastRequest;
  renderLoading(els.result, barcode, "바뀐 내 알레르기로 다시 확인하는 중…");
  const data = await analyzeIngredients(text, barcode, productName);
  if (requestId !== lastRequest) return;
  lastResult = { ...lastResult, data: withName(data, productName) };
  showResult();
}

// 제품명이 없으면 결과 화면 제목을 '촬영한 원재료'로
function withName(data, productName) {
  if (data.status === "ok" && !data.product?.name) {
    data.product = { ...data.product, name: productName ?? "촬영한 원재료" };
  }
  return data;
}

// ---------- 이벤트 연결 ----------

ocrEls.cameraInput.addEventListener("change", () => {
  onPhotoSelected(ocrEls.cameraInput.files[0]);
  ocrEls.cameraInput.value = ""; // 같은 사진을 다시 골라도 동작하게
});
ocrEls.fileInput.addEventListener("change", () => {
  onPhotoSelected(ocrEls.fileInput.files[0]);
  ocrEls.fileInput.value = "";
});
ocrEls.manualBtn.addEventListener("click", () => {
  setOcrStatus("");
  renderOcrChips();
  openSheet(true);
});
ocrEls.editBtn.addEventListener("click", () => setEditing(true));
ocrEls.applyBtn.addEventListener("click", applyEdit);
ocrEls.analyzeBtn.addEventListener("click", showOcrResult);
ocrEls.retakeBtn.addEventListener("click", resetOcr);
ocrEls.entryBtn.addEventListener("click", () => openOcr());
