// 원재료 촬영 화면 (OCR)
// 사진 찍기/고르기 → 줄여서 보내기 → "읽는 중…" → 인식된 원재료 칩(내 알레르기 성분은 노랑) → 알레르기 성분 확인
// 틀린 글자는 '수정'에서 고친다. 화면 전환(showView)과 결과 그리기(showResult)는 app.js에 있다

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
let ocrAnalysis = null;   // ocrText를 분석한 결과 (서버 /api/analyze 응답)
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
  ocrAnalysis = null;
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

// 읽는 동안에는 다른 버튼을 막고 사진 위에 "읽는 중…"을 띄운다
function setOcrBusy(busy, showOverlay = busy) {
  ocrEls.cameraInput.disabled = busy;
  ocrEls.fileInput.disabled = busy;
  ocrEls.analyzeBtn.disabled = busy;
  ocrEls.applyBtn.disabled = busy;
  ocrEls.reading.hidden = !showOverlay;
}

// 시트 열기. editing: true면 글자 수정 칸을, false면 칩을 보여준다
function openSheet(editing) {
  ocrEls.capture.hidden = true; // 그림처럼 시트가 열리면 촬영 버튼은 숨기고 '다시 찍기'로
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

// 사진을 골랐을 때: 글자 읽기 → 바로 분석까지 해서 칩에 강조 표시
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

  const small = await shrinkImage(file);
  const res = await recognizeIngredients(small);

  if (res.status === "ok" && res.text.trim()) {
    await applyText(res.text.trim()); // 분석까지 끝난 뒤 칩을 보여준다
    setOcrBusy(false);
    openSheet(false);
  } else {
    // 실패해도 직접 입력해서 끝까지 확인할 수 있게 수정 칸을 연다
    setOcrBusy(false);
    const message = res.status === "ok" ? "글자를 찾지 못했어요." : res.error.message;
    ocrText = "";
    ocrAnalysis = null;
    renderOcrChips();
    openSheet(true);
    setOcrStatus(`확인 필요: ${message}`, "error");
  }
}

// 글자를 확정하고 분석한다 (칩 강조와 결과 화면에 같은 분석 결과를 쓴다)
async function applyText(text) {
  ocrText = text;
  ocrAnalysis = text ? await analyzeIngredients(text, ocrContext.barcode) : null;
  renderOcrChips();
}

// 인식된 원재료를 칩으로. 내 알레르기(없으면 22종)에 걸린 원재료는 노랑으로 강조
function renderOcrChips() {
  const data = ocrAnalysis;
  if (!data || data.status !== "ok") {
    ocrEls.chips.innerHTML = `<span class="muted">${ocrText ? "분석하지 못했어요. 다시 시도해 주세요." : "아직 원재료가 없어요."}</span>`;
    ocrEls.notes.textContent = "";
    return;
  }
  const verdict = judge(data, myAllergens);
  const hits = new Set([...verdict.confirmed, ...verdict.possible].flatMap((a) => a.matched));
  const list = data.ingredients?.list ?? [];
  ocrEls.chips.innerHTML = list.length > 0
    ? list.map((item) => `<span class="ocr-chip${hits.has(item) ? " hit" : ""}">${esc(item)}</span>`)
        .join(`<span class="ocr-sep" aria-hidden="true">·</span>`)
    : `<span class="muted">원재료를 찾지 못했어요. '수정'에서 직접 입력해 주세요.</span>`;
  // 원재료 목록에 안 들어간 줄(함유 표시, 같은 제조시설 문구 등)은 아래에 작게
  const notes = ocrText.split("\n").map((l) => l.trim()).filter((l) => l && /함유|제조시설|혼입/.test(l));
  ocrEls.notes.textContent = notes.join(" / ");
  ocrEls.notes.hidden = !ocrEls.editor.hidden || notes.length === 0;
}

// 큰 사진은 긴 변 1600px의 JPEG로 줄여서 보낸다 (휴대폰 사진은 수 MB라 올리는 데 오래 걸림)
async function shrinkImage(file, maxSide = 1600) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) return file;
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg" });
  } catch (e) {
    return file; // 줄이기에 실패하면 원본 그대로
  }
}

// '수정 완료': 고친 글자로 다시 분석
async function applyEdit() {
  const text = ocrEls.text.value.trim();
  if (!text) {
    setOcrStatus("원재료를 입력해 주세요.", "error");
    ocrEls.text.focus();
    return;
  }
  setOcrStatus("");
  setOcrBusy(true, false);
  await applyText(text);
  setOcrBusy(false);
  setEditing(false);
}

// '알레르기 성분 확인': 분석 결과를 결과 화면으로
async function showOcrResult() {
  if (!ocrEls.editor.hidden) {
    // 수정 중이면 고친 글자를 먼저 반영
    const text = ocrEls.text.value.trim();
    if (!text) {
      setOcrStatus("원재료를 입력해 주세요.", "error");
      ocrEls.text.focus();
      return;
    }
    if (text !== ocrText || !ocrAnalysis) {
      setOcrBusy(true, false);
      await applyText(text);
      setOcrBusy(false);
    }
  }
  if (!ocrAnalysis) return;

  const data = structuredClone(ocrAnalysis); // 결과 화면용 복사본
  if (data.status === "ok" && !data.product) {
    data.product = { name: ocrContext.productName ?? "촬영한 원재료" };
  }
  setOcrStatus("");
  lastRequest++; // 진행 중이던 바코드 조회가 있으면 그 응답은 버리게
  lastResult = { barcode: ocrContext.barcode, data, from: "ocr" };
  showResult();
  showView("result");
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
