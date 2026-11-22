"""모델 없이 서빙 경로를 검증한다. 실행(ocr/ 에서): python -m pytest tests"""
import io
import json
import threading
import time

from fastapi.testclient import TestClient
import numpy as np
from PIL import Image
import pytest

from ocr_model.predictor import DEFAULT_CONFIG_PATH, OCRPredictor, OCRSettings, extract_text, load_settings
from ocr_model.preprocessing import InvalidImageError, decode_image
from ocr_service.main import create_app


class FakeResult:
    def __init__(self, blocks):
        self.json = {"res": {"parsing_res_list": [{"block_label": "text", "block_content": b} for b in blocks]}}


class FakePipeline:
    def __init__(self, blocks=("원재료명: 밀가루", "대두"), error=None, delay=0.0, **kwargs):
        self.kwargs, self.blocks, self.error, self.delay = kwargs, blocks, error, delay
        self.calls, self.active, self.max_active = [], 0, 0
        self._guard = threading.Lock()

    def predict(self, input, **kwargs):
        with self._guard:
            self.active += 1
            self.max_active = max(self.max_active, self.active)
        try:
            self.calls.append((input, kwargs))
            time.sleep(self.delay)
            if self.error:
                raise self.error
            yield FakeResult(self.blocks)
        finally:
            with self._guard:
                self.active -= 1


def png_bytes(width=40, height=20):
    buffer = io.BytesIO()
    Image.new("RGB", (width, height), (255, 255, 255)).save(buffer, format="PNG")
    return buffer.getvalue()


def make_predictor(pipeline=None, fail_load=False):
    settings = load_settings()
    holder = {}

    def factory(**kwargs):
        if fail_load:
            raise RuntimeError("load failed")
        holder["pipeline"] = pipeline or FakePipeline()
        holder["pipeline"].kwargs = kwargs
        return holder["pipeline"]

    return OCRPredictor(settings, pipeline_factory=factory), holder


def client_for(predictor, **kwargs):
    return TestClient(create_app(predictor=predictor, **kwargs))


# --- 설정 ---

def test_default_config_is_p0_baseline():
    settings = load_settings()
    assert settings.device == "cpu"
    assert settings.pipeline == dict(pipeline_version="v1.6", format_block_content=False,
                                     use_doc_orientation_classify=False, use_doc_unwarping=False,
                                     use_layout_detection=True, use_ocr_for_image_block=True)
    assert settings.predict == dict(use_queues=False, max_new_tokens=2048, min_pixels=112896, max_pixels=1003520)
    assert settings.env == {"FLAGS_allocator_strategy": "naive_best_fit"}
    assert load_settings(device="gpu:0").device == "gpu:0"


def test_config_rejects_unknown_keys_and_nested_device(tmp_path):
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps({"device": "cpu", "pipelines": {}}))
    with pytest.raises(ValueError):
        load_settings(bad)
    bad.write_text(json.dumps({"pipeline": {"device": "cpu"}}))
    with pytest.raises(ValueError):
        load_settings(bad)


# --- 모델 ---

def test_predictor_passes_settings_and_joins_blocks(monkeypatch):
    monkeypatch.delenv("FLAGS_allocator_strategy", raising=False)
    predictor, holder = make_predictor()
    assert not predictor.loaded
    with pytest.raises(RuntimeError):
        predictor.predict(np.zeros((2, 2, 3), np.uint8))
    predictor.load()
    predictor.load()  # 두 번 불러도 한 번만 로딩
    pipeline = holder["pipeline"]
    assert pipeline.kwargs == dict(device="cpu", **load_settings().pipeline)
    import os
    assert os.environ["FLAGS_allocator_strategy"] == "naive_best_fit"
    result = predictor.predict("image.png")
    assert result.text == "원재료명: 밀가루\n대두"
    assert pipeline.calls == [("image.png", dict(load_settings().predict))]


def test_existing_env_flag_wins(monkeypatch):
    monkeypatch.setenv("FLAGS_allocator_strategy", "auto_growth")
    predictor, _ = make_predictor()
    predictor.load()
    import os
    assert os.environ["FLAGS_allocator_strategy"] == "auto_growth"


def test_predictor_serializes_inference():
    pipeline = FakePipeline(delay=0.05)
    predictor, _ = make_predictor(pipeline)
    predictor.load()
    threads = [threading.Thread(target=predictor.predict, args=("x",)) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(pipeline.calls) == 4 and pipeline.max_active == 1


def test_extract_text_accepts_callable_and_string_json():
    class CallableResult:
        def json(self):
            return json.dumps({"parsing_res_list": [{"block_content": "a"}, {"block_content": ""}]})
    assert extract_text(CallableResult()) == "a\n"
    with pytest.raises(ValueError):
        extract_text(type("R", (), {"json": {"res": {"parsing_res_list": [{"block_content": None}]}}})())


# --- 전처리 ---

def test_decode_image_returns_bgr_array():
    image = decode_image(png_bytes(40, 20))
    assert image.shape == (20, 40, 3) and image.dtype == np.uint8


def test_decode_image_applies_exif_orientation():
    buffer = io.BytesIO()
    exif = Image.Exif()
    exif[0x0112] = 6  # 90도 회전
    Image.new("RGB", (40, 20)).save(buffer, format="JPEG", exif=exif)
    assert decode_image(buffer.getvalue()).shape[:2] == (40, 20)


@pytest.mark.parametrize("data", [b"", b"not an image", png_bytes()[:30]])
def test_decode_image_rejects_invalid(data):
    with pytest.raises(InvalidImageError):
        decode_image(data)


def test_decode_image_rejects_too_many_pixels():
    with pytest.raises(InvalidImageError):
        decode_image(png_bytes(100, 100), max_pixels=9999)


# --- API ---

def test_recognize_returns_text():
    predictor, holder = make_predictor()
    with client_for(predictor) as client:
        assert client.get("/health").json() == {"status": "ok"}
        response = client.post("/recognize", files={"file": ("label.png", png_bytes(), "image/png")})
    assert response.status_code == 200
    assert response.json() == {"text": "원재료명: 밀가루\n대두"}
    image = holder["pipeline"].calls[0][0]
    assert isinstance(image, np.ndarray) and image.shape == (20, 40, 3)


def test_recognize_empty_text_is_success():
    predictor, _ = make_predictor(FakePipeline(blocks=()))
    with client_for(predictor) as client:
        response = client.post("/recognize", files={"file": ("label.png", png_bytes(), "image/png")})
    assert response.status_code == 200 and response.json() == {"text": ""}


@pytest.mark.parametrize("files", [None, {"other": ("a.png", png_bytes(), "image/png")},
                                   {"file": ("a.txt", b"hello", "text/plain")},
                                   {"file": ("a.png", b"", "image/png")}])
def test_recognize_rejects_bad_input_with_422(files):
    predictor, holder = make_predictor()
    with client_for(predictor) as client:
        response = client.post("/recognize", files=files) if files else client.post("/recognize")
    assert response.status_code == 422
    assert holder["pipeline"].calls == []


def test_recognize_rejects_large_upload_with_422():
    predictor, holder = make_predictor()
    data = png_bytes()
    with client_for(predictor, max_upload_bytes=len(data) - 1) as client:
        response = client.post("/recognize", files={"file": ("a.png", data, "image/png")})
    assert response.status_code == 422 and holder["pipeline"].calls == []


def test_model_load_failure_returns_503():
    predictor, _ = make_predictor(fail_load=True)
    with client_for(predictor) as client:
        assert client.get("/health").status_code == 503
        response = client.post("/recognize", files={"file": ("a.png", png_bytes(), "image/png")})
    assert response.status_code == 503 and "detail" in response.json()


def test_inference_failure_returns_503():
    predictor, _ = make_predictor(FakePipeline(error=RuntimeError("boom")))
    with client_for(predictor) as client:
        response = client.post("/recognize", files={"file": ("a.png", png_bytes(), "image/png")})
    assert response.status_code == 503
    assert response.json() == {"detail": "OCR 추론에 실패했습니다."}


def test_bad_config_stops_startup(monkeypatch, tmp_path):
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps({"unknown": 1}))
    monkeypatch.setenv("OCR_CONFIG", str(bad))
    with pytest.raises(ValueError):
        with TestClient(create_app()):
            pass


def test_default_config_path_exists():
    assert DEFAULT_CONFIG_PATH.is_file()
    assert OCRSettings().device == "cpu"
