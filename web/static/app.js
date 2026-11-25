// 바코드 스캔 화면
// - 카메라 스캔 / 사진 파일 스캔 / 직접 입력 → 셋 다 handleBarcode()로 모인다
// - 바코드 인식은 html5-qrcode (static/vendor/html5-qrcode.min.js)
// - 다음 단계: handleBarcode() 안에서 서버에 제품 조회 요청

const READER_ID = "reader";

// 식품 바코드는 대부분 EAN-13 (국내 제품은 880으로 시작)
// 읽을 형식을 좁힐수록 인식이 빠르고 정확해진다. QR이 필요해지면 QR_CODE 추가
const FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
];

const els = {
  reader: document.getElementById(READER_ID),
  startBtn: document.getElementById("start-btn"),
  stopBtn: document.getElementById("stop-btn"),
  status: document.getElementById("status"),
  fileInput: document.getElementById("file-input"),
  manualForm: document.getElementById("manual-form"),
  manualInput: document.getElementById("manual-input"),
  result: document.getElementById("result"),
};

let scanner = null;    // Html5Qrcode 인스턴스 (하나만 만들어서 재사용)
let handling = false;  // 같은 바코드가 연속으로 여러 번 잡히는 것 방지


// ---------- 바코드 번호 검사 ----------

function normalize(text) {
  return String(text).trim().replace(/[\s-]/g, ""); // 공백, 하이픈 제거
}

// 문제가 없으면 null, 있으면 화면에 보여줄 메시지를 돌려준다.
// 바코드 마지막 자리는 앞자리들로 계산되는 '체크디지트'라서,
// 카메라가 숫자를 잘못 읽었거나 손으로 잘못 친 경우를 대부분 걸러준다.
function checkBarcode(code) {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) {
    return "바코드는 8·12·13자리 숫자예요.";
  }
  const digits = code.split("").map(Number);
  const check = digits.pop();
  let sum = 0;
  digits.reverse().forEach((d, i) => {
    sum += d * (i % 2 === 0 ? 3 : 1); // 오른쪽부터 3, 1, 3, 1… 가중치
  });
  if ((10 - (sum % 10)) % 10 !== check) {
    return "바코드 번호가 맞지 않아요. 한 자리씩 다시 확인해주세요.";
  }
  return null;
}


// ---------- 카메라 스캔 ----------

function getScanner() {
  if (scanner) return scanner;
  try {
    // 크롬(안드로이드·맥)에 내장된 바코드 감지기가 있으면 사용 → 1D 바코드 인식이 훨씬 잘 됨
    scanner = new Html5Qrcode(READER_ID, {
      formatsToSupport: FORMATS,
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      verbose: false,
    });
  } catch (e) {
    // 내장 감지기에서 문제가 나면 기본 방식(ZXing)으로
    scanner = new Html5Qrcode(READER_ID, { formatsToSupport: FORMATS, verbose: false });
  }
  return scanner;
}

// 스캔 영역: 바코드는 가로로 길어서 넓고 낮은 사각형
function scanBox(viewWidth, viewHeight) {
  const width = Math.floor(Math.min(viewWidth * 0.9, 400));
  const height = Math.floor(Math.min(width * 0.5, viewHeight * 0.9));
  return { width, height };
}

async function startCamera() {
  // 카메라는 localhost 또는 https 주소에서만 켜진다
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    setStatus("이 주소에서는 카메라를 쓸 수 없어요. localhost나 https로 접속하거나 아래 사진 스캔·직접 입력을 이용하세요.", "error");
    return;
  }
  const s = getScanner();
  if (s.isScanning) return;

  handling = false;
  setStarting(true);
  // 카메라 화면 칸은 start() 전에 보여야 한다. 숨겨진 채로 시작하면 크기가 0으로 잡혀서 인식이 안 됨
  els.reader.hidden = false;
  setStatus("카메라를 켜는 중…");
  try {
    await s.start(
      { facingMode: "environment" }, // 휴대폰이면 후면 카메라
      { fps: 10, qrbox: scanBox },
      onScanSuccess,
      () => {} // 바코드를 못 찾은 프레임마다 호출됨 → 무시
    );
    // start()는 영상이 실제로 나오기 전에 끝난다. 이 틈에 끄면 라이브러리가 꼬여서
    // 스캔이 진짜 시작될 때까지 기다린 뒤에 끄기 버튼을 보여준다
    await waitUntilScanning(s);
    if (handling) return; // 켜지자마자 바로 읽어서 이미 꺼진 경우
    setStatus(""); // 안내는 카메라 화면 위 힌트로 보여준다
    els.startBtn.hidden = true;
    els.stopBtn.hidden = false;
  } catch (err) {
    els.reader.hidden = true;
    setStatus(cameraErrorMessage(err), "error");
  } finally {
    setStarting(false);
  }
}

async function waitUntilScanning(s, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!s.isScanning && !handling) {
    if (Date.now() > deadline) throw new Error("카메라 영상이 시작되지 않았어요.");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

// 카메라가 켜지는 동안에는 다른 버튼을 막아둔다
function setStarting(on) {
  els.startBtn.disabled = on;
  els.fileInput.disabled = on;
}

async function stopCamera() {
  if (scanner?.isScanning) {
    try {
      await scanner.stop();
    } catch (e) {
      console.warn("카메라 끄기 실패", e);
    }
  }
  els.reader.hidden = true;
  els.startBtn.hidden = false;
  els.stopBtn.hidden = true;
}

async function onScanSuccess(decodedText) {
  if (handling) return;
  const code = normalize(decodedText);
  if (checkBarcode(code)) return; // 잘못 읽은 값 → 무시하고 계속 스캔
  handling = true;
  await stopCamera();
  handleBarcode(code, "카메라");
}

function cameraErrorMessage(err) {
  const text = `${err?.name ?? ""} ${err?.message ?? err}`;
  if (/NotAllowed|Permission/i.test(text)) {
    return "카메라 권한이 거부됐어요. 주소창 왼쪽 아이콘에서 카메라를 허용한 뒤 다시 눌러주세요.";
  }
  if (/NotFound|DevicesNotFound|device not found/i.test(text)) {
    return "카메라를 찾을 수 없어요. 아래 사진 스캔이나 직접 입력을 이용하세요.";
  }
  if (/NotReadable|TrackStart|Could not start video/i.test(text)) {
    return "다른 프로그램이 카메라를 쓰고 있어요. 줌·카메라 앱을 끄고 다시 시도해주세요.";
  }
  return `카메라를 켜지 못했어요. (${text.trim()})`;
}


// ---------- 사진 파일 스캔 ----------

async function scanImageFile(file) {
  if (!file) return;
  await stopCamera(); // 카메라가 켜져 있으면 파일 스캔이 안 됨
  setStatus("사진에서 바코드를 찾는 중…");
  try {
    const code = normalize(await getScanner().scanFile(file, false)); // false: 사진은 화면에 안 띄움
    const problem = checkBarcode(code);
    if (problem) {
      setStatus(`읽은 값(${code})이 올바른 바코드가 아니에요. 더 선명한 사진으로 다시 해보세요.`, "error");
      return;
    }
    handleBarcode(code, "사진");
  } catch (err) {
    setStatus("사진에서 바코드를 찾지 못했어요. 바코드가 크고 선명하게, 가로로 나오게 찍어보세요.", "error");
  } finally {
    els.fileInput.value = ""; // 같은 파일을 다시 골라도 동작하게
  }
}


// ---------- 공통 ----------

let lastRequest = 0;    // 요청 번호. 늦게 도착한 옛 응답을 버리는 데 씀
let lastResult = null;  // 마지막 결과 { barcode, data, from: "barcode" | "ocr" }. 내 알레르기를 바꾸면 서버에 다시 요청

// 카메라·사진·직접 입력이 모두 여기로 모인다
async function handleBarcode(code, source) {
  setStatus("");
  const requestId = ++lastRequest;
  renderLoading(els.result, code);
  showView("result");

  const data = await fetchProduct(code);
  if (requestId !== lastRequest) return; // 그사이 다른 바코드를 읽었으면 이 응답은 버림
  lastResult = { barcode: code, data, from: "barcode" };
  showResult();
}

// 내 알레르기를 바꿨을 때: 판정은 서버가 하니까 바뀐 기준으로 다시 요청한다 (화면은 옮기지 않음)
async function refreshResult() {
  if (!lastResult) return;
  if (lastResult.from === "ocr") {
    recheckOcrResult();
    return;
  }
  if (lastResult.data.status !== "ok") return; // 오류 화면은 '다시 시도' 버튼으로
  const requestId = ++lastRequest;
  renderLoading(els.result, lastResult.barcode, "바뀐 내 알레르기로 다시 확인하는 중…");
  const data = await fetchProduct(lastResult.barcode);
  if (requestId !== lastRequest) return;
  lastResult = { ...lastResult, data };
  showResult();
}

// 마지막 결과를 그린다 (색은 서버 판정, 근거·원재료는 judge.js가 정리)
function showResult() {
  const { barcode, data } = lastResult;
  if (data.status === "error") {
    renderError(els.result, data.error, barcode);
  } else {
    renderProduct(els.result, data, judge(data, myAllergens), myAllergens);
  }
}

// 결과 화면 안의 버튼 (다시 시도 / 다른 제품 스캔)
els.result.addEventListener("click", (e) => {
  const action = e.target.closest("[data-action]")?.dataset.action;
  if (action === "retry") {
    if (lastResult.from === "ocr") showView("ocr"); // 원재료 분석이 실패했으면 수정 화면으로
    else handleBarcode(lastResult.barcode, "다시 시도");
  } else if (action === "rescan") {
    showView("scan");
    startCamera();
  } else if (action === "ocr") {
    openOcr({ barcode: lastResult.barcode, productName: lastResult.data.product?.name });
  } else if (action === "ocr-edit") {
    showView("ocr"); // 고친 글자가 그대로 남아 있다
  }
});

function setStatus(message, type) {
  els.status.textContent = message;
  els.status.classList.toggle("error", type === "error");
}


// ---------- 화면 전환 ----------

const views = {
  scan: document.getElementById("view-scan"),
  result: els.result,
  allergens: document.getElementById("view-allergens"),
  ocr: document.getElementById("view-ocr"),
};
const VIEW_TITLES = { scan: "제품 스캔", result: "확인 결과", allergens: "내 알레르기", ocr: "원재료 촬영" };
const appbarTitle = document.getElementById("appbar-title");
const backBtn = document.getElementById("back-btn");
const tabs = document.querySelectorAll(".tab");

let currentView = "scan";
const returnTo = {}; // 내 알레르기·원재료 촬영 화면을 닫으면 돌아갈 화면

// 화면 하나만 보이게 하고, 제목·뒤로 버튼·탭 표시를 맞춘다
function showView(name) {
  if (name !== "scan") stopCamera(); // 스캔 화면을 떠나면 카메라 끄기
  if ((name === "allergens" || name === "ocr") && currentView !== name) returnTo[name] = currentView;
  for (const [key, el] of Object.entries(views)) {
    el.hidden = key !== name;
  }
  appbarTitle.textContent = VIEW_TITLES[name];
  backBtn.hidden = name === "scan";
  const activeTab = name === "allergens" ? "allergens" : "scan";
  tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.tab === activeTab));
  currentView = name;
  window.scrollTo(0, 0);
}

backBtn.addEventListener("click", () => {
  if (currentView === "allergens") showMyAllergens(); // 저장하지 않고 나가면 원래대로
  showView(returnTo[currentView] ?? "scan");
});

tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    if (tab.dataset.tab === "allergens") {
      showView("allergens");
    } else {
      if (currentView === "allergens") showMyAllergens();
      showView("scan");
    }
  });
});


// ---------- 이벤트 연결 ----------

if (typeof Html5Qrcode === "undefined") {
  setStatus("바코드 인식 라이브러리를 불러오지 못했어요. static/vendor/html5-qrcode.min.js가 있는지 확인하세요.", "error");
  els.startBtn.disabled = true;
} else {
  els.startBtn.addEventListener("click", startCamera);
  els.stopBtn.addEventListener("click", async () => {
    await stopCamera();
    setStatus("카메라를 껐어요.");
  });
  els.fileInput.addEventListener("change", () => scanImageFile(els.fileInput.files[0]));
}

els.manualForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const code = normalize(els.manualInput.value);
  const problem = checkBarcode(code);
  if (problem) {
    setStatus(problem, "error");
    return;
  }
  handleBarcode(code, "직접 입력");
});


// ---------- 내 알레르기 ----------

const pickerEls = {
  summaries: document.querySelectorAll(".my-allergen-pills"),  // 스캔·원재료 촬영 화면의 이름표 칸
  editLinks: document.querySelectorAll(".edit-allergens-link"), // 그 옆의 '변경' 버튼들
  options: document.getElementById("allergen-options"),
  saveBtn: document.getElementById("save-allergens-btn"),
  customForm: document.getElementById("custom-allergen-form"),
  customInput: document.getElementById("custom-allergen-input"),
  customMsg: document.getElementById("custom-allergen-msg"),
  customList: document.getElementById("custom-allergen-list"),
};

let myAllergens = loadMyAllergens(); // 예: ["milk", "soybean", "키위"] (22종은 id, 직접 추가한 건 이름)
let draftCustom = [];                // 저장 전 화면에서 고치는 중인 직접 추가 항목

// 22종 체크박스를 만든다 (처음 한 번)
function renderAllergenOptions() {
  pickerEls.options.innerHTML = ALLERGENS.map((a) => `
    <label class="chip">
      <input type="checkbox" value="${a.id}">
      <span>${a.name}</span>
    </label>`).join("");
}

// 직접 추가한 항목 칩 (× 버튼으로 삭제)
function renderCustomList() {
  pickerEls.customList.innerHTML = draftCustom.map((name) => `
    <span class="chip chip-custom">
      <span>${esc(name)}<button type="button" class="chip-remove" data-name="${esc(name)}"
        aria-label="${esc(name)} 삭제">×</button></span>
    </span>`).join("");
}

// 저장된 값대로 체크 상태와 스캔 화면의 이름표를 맞춘다
function showMyAllergens() {
  pickerEls.options.querySelectorAll("input").forEach((input) => {
    input.checked = myAllergens.includes(input.value);
  });
  draftCustom = myAllergens.filter(isCustomAllergen);
  renderCustomList();
  pickerEls.customInput.value = "";
  pickerEls.customMsg.textContent = "";
  const pills = myAllergens.length > 0
    ? myAllergens.map((id) => `<span class="pill">${esc(allergenName(id))}</span>`).join("")
    : `<span class="muted">없음 · 22종 전체 기준</span>`;
  pickerEls.summaries.forEach((el) => { el.innerHTML = pills; });
  pickerEls.editLinks.forEach((btn) => { btn.textContent = myAllergens.length > 0 ? "변경" : "등록"; });
}

pickerEls.editLinks.forEach((btn) => btn.addEventListener("click", () => showView("allergens")));

// 직접 추가: 22종의 다른 이름(예: 계란)이면 목록에서 골라 주고, 아니면 이름만 찾는 항목으로
pickerEls.customForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const typed = pickerEls.customInput.value.trim();
  if (!typed) return;
  const say = (text) => { pickerEls.customMsg.textContent = text; };
  const key = allergenKey(typed);
  if (!key) {
    say("한글·영문·숫자로 20자까지 입력해 주세요.");
    return;
  }
  if (!isCustomAllergen(key)) {
    const box = pickerEls.options.querySelector(`input[value="${key}"]`);
    if (box) box.checked = true;
    say(`'${typed}'은(는) 목록의 '${allergenName(key)}'(으)로 골랐어요. 관련 원료까지 확인해요.`);
    pickerEls.customInput.value = "";
    return;
  }
  if (draftCustom.some((name) => sameAllergen(name, key))) {
    say("이미 추가한 성분이에요.");
    return;
  }
  const count = pickerEls.options.querySelectorAll("input:checked").length + draftCustom.length;
  if (count >= MAX_ALLERGENS) {
    say(`알레르기는 ${MAX_ALLERGENS}개까지 등록할 수 있어요.`);
    return;
  }
  draftCustom.push(key);
  renderCustomList();
  pickerEls.customInput.value = "";
  say(key.replaceAll(" ", "").length === 1
    ? "한 글자 이름은 다른 단어 첫머리에도 나와서 '확인 필요'가 자주 나올 수 있어요. 저장을 눌러야 반영돼요."
    : "저장을 눌러야 반영돼요.");
});

pickerEls.customList.addEventListener("click", (e) => {
  const name = e.target.closest(".chip-remove")?.dataset.name;
  if (name === undefined) return;
  draftCustom = draftCustom.filter((n) => n !== name);
  renderCustomList();
  pickerEls.customMsg.textContent = "저장을 눌러야 반영돼요.";
});

pickerEls.saveBtn.addEventListener("click", () => {
  const checked = pickerEls.options.querySelectorAll("input:checked");
  myAllergens = [...[...checked].map((input) => input.value), ...draftCustom].slice(0, MAX_ALLERGENS);
  saveMyAllergens(myAllergens); // 브라우저에 저장. 서버에는 다음 요청 직전에 맞춘다
  showMyAllergens();
  renderOcrChips();             // 원재료 촬영 화면의 노랑 강조도 다시
  showView(returnTo.allergens ?? "scan");
  refreshResult();              // 결과가 있으면 바뀐 기준으로 서버에 다시 요청
});

renderAllergenOptions();
showMyAllergens();
showView("scan");
