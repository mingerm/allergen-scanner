import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import config, matching, ocr_client, products
from app.main import app

FIXTURES = Path(__file__).parent / "fixtures"
SAMPLES = {p["barcode"]: p for p in json.loads((FIXTURES / "products.json").read_text(encoding="utf-8"))}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATABASE_PATH", str(tmp_path / "test.sqlite3"))
    # 실제 API 대신 가짜 제품
    monkeypatch.setattr(products, "fetch", lambda barcode: dict(SAMPLES[barcode]) if barcode in SAMPLES else None)
    # matching은 아직 없어서 '우유' 들어있으면 빨강인 가짜로
    def fake_check(text, allergens):
        found = [a for a in allergens if a in text]
        return {"level": "red" if found else "green", "hits": found}
    monkeypatch.setattr(matching, "check", fake_check, raising=False)

    c = TestClient(app)
    c.put("/api/users/u1", json={"allergens": ["우유"]})
    return c


def no_ocr(*args, **kwargs):
    raise AssertionError("OCR을 부르면 안 됨")


def test_원재료_있으면_OCR_안부르고_바로_비교(client, monkeypatch):
    monkeypatch.setattr(ocr_client, "recognize", no_ocr)
    r = client.post("/api/scan", json={"barcode": "8800000000016", "uid": "u1"}).json()
    assert r["status"] == "result"
    assert r["result"]["level"] == "red"


def test_원재료_없으면_OCR로(client):
    r = client.post("/api/scan", json={"barcode": "8800000000023", "uid": "u1"}).json()
    assert r["status"] == "need_ocr" and r["reason"] == "no_ingredients"
    assert r["product"]["name"].startswith("샘플")


def test_없는_바코드도_OCR로(client):
    r = client.post("/api/scan", json={"barcode": "8800000000999", "uid": "u1"}).json()
    assert r["status"] == "need_ocr" and r["reason"] == "not_found"


def test_OCR_못쓰면_확인필요(client, monkeypatch):
    monkeypatch.setattr(config, "OCR_BASE_URL", "")
    r = client.post("/api/ocr", files={"file": ("a.jpg", b"x")}).json()
    assert r["status"] == "check_needed"
    assert "확인 필요" in r["message"]


def test_OCR_결과는_확인하고_수정한뒤_비교(client, monkeypatch):
    ocr_text = json.loads((FIXTURES / "ocr_response.json").read_text(encoding="utf-8"))["text"]
    monkeypatch.setattr(ocr_client, "recognize", lambda image, filename: ocr_text)
    r = client.post("/api/ocr", files={"file": ("a.jpg", b"x")}).json()
    assert r == {"status": "confirm", "text": ocr_text}  # 바로 비교 안 함

    fixed = ocr_text.replace("우유, ", "")  # 사용자가 고침
    r = client.post("/api/confirm", json={"barcode": "8800000000023", "name": "샘플", "ingredients": fixed,
                                          "uid": "u1"}).json()
    assert r["result"]["level"] == "yellow"  # 사진으로 읽은 건 초록 안 줌

    # 저장돼서 다음엔 바로 비교
    r = client.post("/api/scan", json={"barcode": "8800000000023", "uid": "u1"}).json()
    assert r["status"] == "result"


def test_알레르기_저장(client):
    assert client.get("/api/users/u1").json() == {"allergens": ["우유"]}
    # 22종 밖의 항목도 저장. 공백 정리, 별칭은 22종 이름으로, 중복은 한 번만
    r = client.put("/api/users/u1", json={"allergens": [" 키위 ", "계란", "알류", "kiwi", "KIWI"]})
    assert r.status_code == 200 and r.json()["allergens"] == ["키위", "알류", "kiwi"]
    assert client.get("/api/users/u1").json() == {"allergens": ["키위", "알류", "kiwi"]}
    # 이름으로 쓸 수 없는 값, 너무 긴 이름, 너무 많은 항목은 거절
    assert client.put("/api/users/u1", json={"allergens": ["<b>"]}).status_code == 400
    assert client.put("/api/users/u1", json={"allergens": ["가" * 21]}).status_code == 400
    assert client.put("/api/users/u1", json={"allergens": [f"항목{i}" for i in range(31)]}).status_code == 400
    assert client.get("/api/users/u1").json() == {"allergens": ["키위", "알류", "kiwi"]}
    assert client.post("/api/scan", json={"barcode": "abc", "uid": "u1"}).status_code == 400
