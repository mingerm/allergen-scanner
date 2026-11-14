// 서버에서 제품 정보 가져오기 (API 명세 2~4번)
// 백엔드 API가 준비되기 전에는 USE_MOCK = true 로 두고 mock 파일을 읽는다

const USE_MOCK = true;

// mock 바코드 → 파일 (API 명세 7번 표)
const MOCK_FILES = {
  "8800000000015": "product-allergen.json",
  "8800000000022": "product-many-allergens.json",
  "8800000000039": "product-no-allergen.json",
  "8800000000046": "product-no-ingredients.json",
  "8800000000053": "product-possible.json",
  "8800000000091": "error-upstream.json",
};

// 항상 { status: "ok", ... } 또는 { status: "error", error: { code, message } } 를 돌려준다
async function fetchProduct(barcode) {
  try {
    if (USE_MOCK) {
      return await fetchMock(barcode);
    }
    const res = await fetch(`/api/product?barcode=${encodeURIComponent(barcode)}`);
    return await readBody(res);
  } catch (e) {
    return apiError("NETWORK_ERROR", "서버에 연결할 수 없어요. 서버가 켜져 있는지 확인해주세요.");
  }
}

async function fetchMock(barcode) {
  await new Promise((resolve) => setTimeout(resolve, 400)); // 실제 서버처럼 잠깐 기다림
  let file = "error-not-found.json";
  if (!/^\d{8,14}$/.test(barcode)) {
    file = "error-invalid-barcode.json";
  } else if (MOCK_FILES[barcode]) {
    file = MOCK_FILES[barcode];
  }
  const res = await fetch(`/static/mock/${file}`);
  return await readBody(res);
}

// 응답을 JSON으로 읽는다. 우리가 정한 형식이 아니면 SERVER_ERROR로 바꾼다
// (예: 백엔드에 아직 API가 없으면 FastAPI가 {"detail":"Not Found"}를 보냄)
async function readBody(res) {
  try {
    const body = await res.json();
    if (body?.status === "ok" || body?.status === "error") {
      return body;
    }
  } catch (e) {
    // JSON이 아님 → 아래로
  }
  return apiError("SERVER_ERROR", `서버 응답을 이해할 수 없어요. (HTTP ${res.status})`);
}

function apiError(code, message) {
  return { status: "error", error: { code, message } };
}