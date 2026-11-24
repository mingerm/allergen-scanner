"""실제 PaddleOCR-VL 모델을 CPU에 올려 서빙 경로 전체를 확인한다.

모델 로딩(첫 실행은 다운로드 포함)과 추론에 시간이 걸리므로 기본으로는 건너뛴다.
실행(ocr/ 에서):

    OCR_RUN_MODEL_TESTS=1 python -m pytest tests/test_cpu_model.py -v

입력 이미지는 공식 샘플(third_party/PaddleOCR/tests/test_files/textline.png)이며,
OCR_TEST_IMAGE로 다른 이미지를 지정할 수 있다. 인식 정확도가 아니라 동작 여부만 본다.
"""
import os
from pathlib import Path
import runpy

from fastapi.testclient import TestClient
import pytest

from ocr_model.predictor import DEFAULT_CONFIG_PATH, OCRPredictor, load_settings
from ocr_service.main import create_app

OCR_DIR = DEFAULT_CONFIG_PATH.parents[1]
SAMPLE_IMAGE = OCR_DIR / "third_party" / "PaddleOCR" / "tests" / "test_files" / "textline.png"
IMAGE = Path(os.environ.get("OCR_TEST_IMAGE", SAMPLE_IMAGE))

pytestmark = [
    pytest.mark.skipif(os.environ.get("OCR_RUN_MODEL_TESTS") != "1",
                       reason="실제 모델 테스트는 OCR_RUN_MODEL_TESTS=1일 때만 실행"),
    pytest.mark.skipif(not IMAGE.is_file(), reason=f"테스트 이미지가 없음: {IMAGE}"),
]


@pytest.fixture(scope="module")
def client():
    """모델을 모듈당 한 번만 올린다."""
    pytest.importorskip("paddleocr")
    predictor = OCRPredictor(load_settings(device="cpu"))
    with TestClient(create_app(predictor=predictor)) as test_client:
        if not predictor.loaded:
            pytest.fail("CPU 모델 로딩 실패 (서버 로그 참고)")
        yield test_client


def test_serve_check_on_cpu():
    serve = runpy.run_path(str(OCR_DIR / "scripts" / "serve.py"))
    assert serve["main"](["--check", "--device", "cpu"]) == 0


def test_health_ok(client):
    response = client.get("/health")
    assert response.status_code == 200 and response.json() == {"status": "ok"}


def test_recognize_real_image(client):
    response = client.post("/recognize", files={"file": (IMAGE.name, IMAGE.read_bytes(), "image/png")})
    assert response.status_code == 200
    text = response.json()["text"]
    assert isinstance(text, str) and text.strip(), "인식 결과가 비어 있음"
    print(f"\n인식 결과: {text!r}")


def test_recognize_rejects_non_image(client):
    response = client.post("/recognize", files={"file": ("a.txt", b"hello", "text/plain")})
    assert response.status_code == 422
