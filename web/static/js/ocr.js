// 원재료 촬영 화면 (OCR)
// 사진 찍기/고르기 → 줄여서 보내기 → "읽는 중…" → 인식된 글자 확인·수정 → 알레르기 성분 확인
// 화면 전환(showView)과 결과 그리기(showResult)는 app.js에 있다

const ocrEls = {
  preview: document.getElementById("ocr-preview"),
  reading: document.getElementById("ocr-reading"),
  cameraInput: document.getElementById("ocr-camera-input"),
  fileInput: document.getElementById("ocr-file-input"),
  status: document.getElementById("ocr-status"),
  review: document.getElementById("ocr-review"),
  text: document.getElementById("ocr-text"),
  analyzeBtn: document.getElementById("ocr-analyze-btn"),
  manualBtn: document.getElementById("ocr-manual-btn"),
  entryBtn: document.getElementById("ocr-entry-btn"),
};

// 어떤 제품의 원재료인지 (결과 화면에서 넘어오면 바코드·제품명이 들어 있음)
let ocrContext = { barcode: null, productName: null };
let previewUrl = null;

// 원재료 촬영 화면 열기
function openOcr(context = {}) {
  ocrContext = { barcode: context.barcode ?? null, productName: context.productName ?? null };
  resetOcr();
  showView("ocr");
}

function resetOcr() {
  if (previewUrl) URL.revokeObjectURL(previewUrl); // 예전 사진이 쓰던 메모리 정리
  previewUrl = null;
  ocrEls.preview.hidden = true;
  ocrEls.preview.removeAttribute("src");
  ocrEls.reading.hidden = true;
  ocrEls.review.hidden = true;
  ocrEls.manualBtn.hidden = false;
  ocrEls.text.value = "";
  setOcrStatus("");
  setOcrBusy(false);
}

function setOcrStatus(message, type) {
  ocrEls.status.textContent = message;
  ocrEls.status.classList.toggle("error", type === "error");
}

// 읽는 동안에는 다른 사진을 고르거나 확인을 누르지 못하게
function setOcrBusy(busy) {
  ocrEls.cameraInput.disabled = busy;
  ocrEls.fileInput.disabled = busy;
  ocrEls.analyzeBtn.disabled = busy;
  ocrEls.reading.hidden = !busy;
}

function showReview(text) {
  ocrEls.text.value = text;
  ocrEls.review.hidden = false;
  ocrEls.manualBtn.hidden = true;
}

// 사진을 골랐을 때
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
  ocrEls.review.hidden = true;
  setOcrStatus("");
  setOcrBusy(true);

  const small = await shrinkImage(file);
  const res = await recognizeIngredients(small);
  setOcrBusy(false);

  if (res.status === "ok" && res.text.trim()) {
    showReview(res.text.trim());
    setOcrStatus("");
  } else {
    // 실패해도 직접 입력해서 끝까지 확인할 수 있게 빈 칸을 열어 둔다
    const message = res.status === "ok" ? "글자를 찾지 못했어요." : res.error.message;
    showReview("");
    setOcrStatus(`확인 필요: ${message}`, "error");
  }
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

// 알레르기 성분 확인
async function analyzeOcrText() {
  const text = ocrEls.text.value.trim();
  if (!text) {
    setOcrStatus("원재료를 입력해 주세요.", "error");
    ocrEls.text.focus();
    return;
  }
  setOcrStatus("알레르기 성분을 확인하는 중…");
  setOcrBusy(true);
  ocrEls.reading.hidden = true; // 사진 위 "읽는 중" 표시는 끄고 버튼만 막는다
  const data = await analyzeIngredients(text, ocrContext.barcode);
  setOcrBusy(false);
  setOcrStatus("");

  if (data.status === "ok" && !data.product) {
    data.product = { name: ocrContext.productName ?? "촬영한 원재료" };
  }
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
ocrEls.analyzeBtn.addEventListener("click", analyzeOcrText);
ocrEls.manualBtn.addEventListener("click", () => {
  showReview("");
  setOcrStatus("");
  ocrEls.text.focus();
});
ocrEls.entryBtn.addEventListener("click", () => openOcr());
