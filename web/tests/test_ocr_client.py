"""OCR 서버 응답별로 /api/ocr가 어떻게 답하는지. 실제 OCR 서버 없이 httpx.post를 가짜로 바꿈"""
import httpx
import pytest
from fastapi.testclient import TestClient

from app import config, ocr_client
from app.main import app

URL = "http://ocr.internal:8001"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(config, "OCR_BASE_URL", URL)
    return TestClient(app)


def fake_server(monkeypatch, status=200, body=None, error=None):
    calls = []

    def post(url, files, timeout):
        calls.append((url, timeout))
        if error:
            raise error
        return httpx.Response(status, json=body if body is not None else {}, request=httpx.Request("POST", url))

    monkeypatch.setattr(ocr_client.httpx, "post", post)
    return calls


def post_photo(client, data=b"jpeg"):
    return client.post("/api/ocr", files={"file": ("a.jpg", data, "image/jpeg")})


def test_성공하면_confirm과_글자(client, monkeypatch):
    calls = fake_server(monkeypatch, body={"text": " 밀가루, 우유 \n"})
    r = post_photo(client)
    assert r.status_code == 200 and r.json() == {"status": "confirm", "text": "밀가루, 우유"}
    url, timeout = calls[0]
    assert url == URL + "/recognize"
    assert timeout.read == config.OCR_TIMEOUT_SECONDS and timeout.connect == 5.0


def test_OCR_서버가_이미지_거부하면_422(client, monkeypatch):
    fake_server(monkeypatch, status=422, body={"detail": "이미지 파일이 아니거나..."})
    r = post_photo(client)
    assert r.status_code == 422 and r.json() == {"detail": "사진을 읽을 수 없음"}


@pytest.mark.parametrize("kwargs, reason", [
    (dict(status=503, body={"detail": "모델"}), "OCR 서버를 지금 쓸 수 없음"),
    (dict(error=httpx.ReadTimeout("timed out")), "글자 읽는 시간이 너무 오래 걸림"),
    (dict(error=httpx.ConnectError("refused")), "OCR 서버에 연결 안 됨"),
    (dict(body={"text": "  "}), "읽은 글자가 없음"),
    (dict(body=["not", "object"]), "OCR 응답을 이해할 수 없음"),
])
def test_나머지_실패는_확인필요_주소는_안보임(client, monkeypatch, kwargs, reason):
    fake_server(monkeypatch, **kwargs)
    r = post_photo(client)
    assert r.status_code == 200
    assert r.json() == {"status": "check_needed", "text": "", "message": f"확인 필요: {reason}"}
    assert URL not in r.text


def test_빈_파일과_큰_파일은_OCR_안부르고_422(client, monkeypatch):
    calls = fake_server(monkeypatch, body={"text": "x"})
    monkeypatch.setattr(config, "OCR_MAX_UPLOAD_BYTES", 10)
    assert post_photo(client, b"").status_code == 422
    assert post_photo(client, b"x" * 11).status_code == 422
    assert post_photo(client, b"x" * 10).status_code == 200
    assert len(calls) == 1

