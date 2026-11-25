"""
22종 밖의 알레르기(직접 추가한 항목)와 검사 범위(coverage) 테스트

test_backend.py의 client는 matching을 가짜로 바꾸지만, 여기서는 실제 matching.check로 끝까지 확인한다.
"""
import shutil
import subprocess
import unicodedata
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import config, products, storage
from app.main import app
from app.matching import check
from app.schemas import ALLERGENS, MAX_ALLERGENS, normalize_allergen, normalize_allergens

WEB_DIR = Path(__file__).resolve().parent.parent
PRODUCTS = {
    "8800000000016": "밀가루, 키위농축액, 설탕",
    "8800000000023": "쌀, 설탕, 정제소금",
    "8800000000030": "쌀, 설탕\n이 제품은 키위를 사용한 제품과 같은 제조시설에서 제조하고 있습니다.",
}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATABASE_PATH", str(tmp_path / "t.sqlite3"))
    monkeypatch.setattr(products, "fetch", lambda barcode: {
        "barcode": barcode, "name": "샘플", "report_number": "", "ingredients": PRODUCTS[barcode],
    } if barcode in PRODUCTS else None)
    return TestClient(app)


def scan(client, barcode, uid="u1"):
    r = client.post("/api/scan", json={"barcode": barcode, "uid": uid})
    assert r.status_code == 200
    return r.json()


def scopes(result):
    return {c["allergen"]: c["scope"] for c in result["coverage"]}


# ---------- 이름 정리 (schemas.normalize_allergens) ----------

@pytest.mark.parametrize("raw, expected", [
    ("우유", "우유"),
    ("  키위  ", "키위"), ("키위\n", "키위"),
    ("망고   스틴", "망고 스틴"),             # 안쪽 공백은 하나로
    ("계란", "알류"), ("달걀", "알류"), ("달 걀", "알류"),
    ("소고기", "쇠고기"), ("돼지", "돼지고기"), ("닭", "닭고기"),
    ("콩", "대두"), ("아황산염", "아황산류"), ("조개", "조개류"),
    ("Kiwi", "Kiwi"),
    ("가" * 20, "가" * 20),                   # 20자까지
])
def test_이름_정리(raw, expected):
    assert normalize_allergen(raw) == expected


@pytest.mark.parametrize("raw", ["", "   ", "<b>", "키위!", "가" * 21, "키@위", " -키위"])
def test_쓸수없는_이름(raw):
    assert normalize_allergen(raw) is None


def test_자모로_나뉜_입력도_같은_이름():
    assert normalize_allergen(unicodedata.normalize("NFD", "키위")) == "키위"


def test_22종_이름은_그대로_22종():
    assert [normalize_allergen(a) for a in ALLERGENS] == ALLERGENS


def test_중복은_한번만_순서는_처음_나온대로():
    names, wrong = normalize_allergens(["키위", "계란", "알류", "kiwi", "KIWI", "키 위", "<b>"])
    assert names == ["키위", "알류", "kiwi"]
    assert wrong == ["<b>"]


# ---------- 저장 API ----------

def test_직접_추가한_항목_저장_후_조회(client):
    r = client.put("/api/users/u1", json={"allergens": ["우유", " 키위 ", "계란"]})
    assert r.status_code == 200 and r.json() == {"ok": True, "allergens": ["우유", "키위", "알류"]}
    assert client.get("/api/users/u1").json() == {"allergens": ["우유", "키위", "알류"]}


def test_30개까지_저장(client):
    names = [f"항목{i}" for i in range(MAX_ALLERGENS)]
    assert client.put("/api/users/u1", json={"allergens": names}).status_code == 200
    assert client.put("/api/users/u1", json={"allergens": names + ["하나더"]}).status_code == 400


def test_중복을_빼고_30개면_저장(client):
    names = [f"항목{i}" for i in range(MAX_ALLERGENS)] + ["항목0", "항목 1"]
    r = client.put("/api/users/u1", json={"allergens": names})
    assert r.status_code == 200 and len(r.json()["allergens"]) == MAX_ALLERGENS


def test_잘못된_이름이_하나라도_있으면_아무것도_안바뀜(client):
    client.put("/api/users/u1", json={"allergens": ["키위"]})
    r = client.put("/api/users/u1", json={"allergens": ["우유", "<b>"]})
    assert r.status_code == 400 and "<b>" in r.json()["detail"]
    assert client.get("/api/users/u1").json() == {"allergens": ["키위"]}


def test_빈_목록_저장(client):
    assert client.put("/api/users/u1", json={"allergens": []}).status_code == 200
    assert client.get("/api/users/u1").json() == {"allergens": []}


# ---------- 바코드 조회 → 판정 (실제 matching) ----------

def test_바코드_조회에서_직접_추가한_항목이_있으면_빨강(client):
    client.put("/api/users/u1", json={"allergens": ["우유", "키위"]})
    r = scan(client, "8800000000016")["result"]
    assert r["level"] == "red"
    assert r["hits"] == [{"allergen": "키위", "matched": ["키위농축액"], "type": "contains"}]
    assert scopes(r) == {"우유": "dictionary", "키위": "name_only"} and r["limited"] is True


def test_직접_추가한_항목만_등록하고_못찾으면_초록이지만_범위가_좁다(client):
    # 예전에는 22종 밖이라 비교 대상에서 빠지고 아무 표시 없이 초록이었다
    client.put("/api/users/u1", json={"allergens": ["키위"]})
    r = scan(client, "8800000000023")["result"]
    assert (r["level"], r["hits"]) == ("green", [])
    assert r["coverage"] == [{"allergen": "키위", "scope": "name_only"}] and r["limited"] is True


def test_22종만_등록하면_범위_안내_없음(client):
    client.put("/api/users/u1", json={"allergens": ["우유", "밀"]})
    r = scan(client, "8800000000023")["result"]
    assert r["level"] == "green" and r["limited"] is False


def test_아무것도_등록안하면_22종_전체_사전으로(client):
    r = scan(client, "8800000000023", uid="new-user")["result"]
    assert list(scopes(r)) == ALLERGENS and set(scopes(r).values()) == {"dictionary"}
    assert r["limited"] is False


def test_직접_추가한_항목도_제조시설_문구는_노랑(client):
    client.put("/api/users/u1", json={"allergens": ["키위"]})
    r = scan(client, "8800000000030")["result"]
    assert r["level"] == "yellow"
    assert r["hits"][0]["allergen"] == "키위" and r["hits"][0]["type"] == "facility"


def test_별칭으로_저장해도_사전으로_검사(client):
    client.put("/api/users/u1", json={"allergens": ["계란"]})
    r = client.post("/api/confirm", json={"ingredients": "마요네즈, 설탕", "uid": "u1"}).json()["result"]
    assert r["level"] == "red" and r["hits"][0]["allergen"] == "알류"
    assert scopes(r) == {"알류": "dictionary"}


# ---------- 사진으로 읽은 원재료 (confirm) ----------

def test_사진으로_읽은_원재료는_못찾아도_노랑_범위정보는_유지(client):
    client.put("/api/users/u1", json={"allergens": ["키위"]})
    r = client.post("/api/confirm", json={"ingredients": "쌀, 설탕", "uid": "u1"}).json()["result"]
    assert r["level"] == "yellow" and r["hits"] == []
    assert r["coverage"] == [{"allergen": "키위", "scope": "name_only"}] and r["limited"] is True


def test_OCR이_글자_사이를_띄워_읽어도_찾음(client):
    client.put("/api/users/u1", json={"allergens": ["키위"]})
    r = client.post("/api/confirm", json={"ingredients": "쌀, 키 위 퓨레", "uid": "u1"}).json()["result"]
    assert r["level"] == "red" and r["hits"][0]["allergen"] == "키위"


# ---------- 저장소에 이미 들어 있던 값 ----------

def test_예전에_저장된_쓸수없는_값은_빼지않고_확인못함으로(client):
    storage.save_allergens("old", ["우유", "<옛값>"])  # API 검사 전에 저장된 값이라고 가정
    r = scan(client, "8800000000023", uid="old")["result"]
    assert r["level"] == "yellow"  # 비교 못 한 항목이 있으면 초록 금지
    assert scopes(r) == {"우유": "dictionary", "<옛값>": "unsupported"}


def test_예전에_별칭으로_저장된_값도_22종으로(client):
    storage.save_allergens("old", ["달걀"])
    r = scan(client, "8800000000023", uid="old")["result"]
    assert scopes(r) == {"알류": "dictionary"} and r["limited"] is False


# ---------- matching.check 세부 ----------

def test_직접_추가한_항목에는_22종의_제외단어를_쓰지_않음():
    # '땅콩버터'는 우유 검사에서는 빼지만, 직접 추가한 '버터'는 이름 그대로 찾는다
    assert check("땅콩버터", ["우유"])["hits"] == []
    assert check("땅콩버터", ["버터"])["hits"][0]["type"] == "contains"


def test_직접_추가한_항목은_오타추정을_하지_않음():
    # 22종은 OCR 오타로 보이는 단어를 노랑으로 잡지만, 직접 추가한 항목은 정확한 이름만
    assert check("크랜베리", ["블루베리"])["hits"] == []


def test_자모로_나뉜_원재료도_찾음():
    assert check(unicodedata.normalize("NFD", "키위농축액"), ["키위"])["level"] == "red"


def test_원재료에_있으면_제조시설_문구는_덧붙이지_않음():
    r = check("키위, 설탕\n이 제품은 키위를 사용한 제품과 같은 제조시설에서 제조", ["키위"])
    assert r["hits"] == [{"allergen": "키위", "matched": ["키위"], "type": "contains"}]


def test_한글자_직접_추가는_제조시설_문구에서도_단어일때만():
    text = "쌀\n이 제품은 배합유를 사용한 제품과 같은 제조시설에서 제조"
    assert check(text, ["배"])["hits"] == []
    text = "쌀\n이 제품은 배, 사과를 사용한 제품과 같은 제조시설에서 제조"
    assert check(text, ["배"])["hits"][0]["type"] == "facility"


def test_정규식_특수문자처럼_보이는_입력은_애초에_막힘():
    assert normalize_allergen("키위.*") is None
    assert check("쌀", ["키위.*"])["coverage"] == [{"allergen": "키위.*", "scope": "unsupported"}]


def test_빨강_노랑_초록_결정_순서():
    assert check("키위, 배합유", ["키위", "배"])["level"] == "red"       # contains가 하나라도 있으면 빨강
    assert check("배합유", ["배"])["level"] == "yellow"                 # possible만
    assert check("쌀", ["배"])["level"] == "green"                      # 근거 없음 (limited로 따로 안내)


# ---------- 프론트 판정 로직 (Node 내장 테스트) ----------

@pytest.mark.skipif(shutil.which("node") is None, reason="node가 없음 (Docker 이미지 등)")
def test_프론트_JS():
    r = subprocess.run(["node", "--test", "tests/js/"], cwd=WEB_DIR, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stdout + r.stderr
