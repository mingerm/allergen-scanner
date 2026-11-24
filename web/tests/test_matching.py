import pytest
from fastapi.testclient import TestClient

from app import config, products
from app.main import app
from app.matching import TERMS, check
from app.schemas import ALLERGENS

# 실제 OCR 결과(ocr/output/smoke)에서 원재료와 알레르기 안내 부분
LABEL = ("스낵쌀 [소맥분(미국산, 호주산), 자색고구마 분말(중국산), 쌀가루(국산), 대두유], 단호박 스낵쌀 [소맥분, 쌀가루, 대두유], "
         "태움용융소금, 스테비아잎 대두, 밀 함유\n"
         "본제품은 알류, 우유, 메밀, 땅콩, 새우, 호두, 토마토, 돼지고기를 사용한 제품과 같은 제조 시설에서 제조하고 있습니다.")


def by_allergen(result):
    return {h["allergen"]: h for h in result["hits"]}


def test_사전은_22종과_같다():
    assert list(TERMS) == ALLERGENS


def test_들어있으면_빨강_근거는_원재료_단어():
    r = check("밀가루(밀:미국산), 탈지분유, 설탕, 대두유", ["우유", "밀", "땅콩"])
    assert r["level"] == "red"
    hits = by_allergen(r)
    assert set(hits) == {"우유", "밀"}  # 고른 알레르기만
    assert hits["우유"] == {"allergen": "우유", "matched": ["탈지분유"], "type": "contains"}
    assert hits["밀"]["matched"] == ["밀가루", "밀"]


def test_없으면_초록():
    assert check("쌀, 설탕, 정제소금", ["우유", "밀"]) == {"level": "green", "hits": []}


def test_고른게_없으면_22종_전체():
    assert set(by_allergen(check("우유, 새우", []))) == {"우유", "새우"}


def test_같은_제조시설_문구는_노랑_문장을_근거로():
    r = check(LABEL, ["우유", "땅콩"])
    assert r["level"] == "yellow"
    hits = by_allergen(r)
    assert hits["우유"]["type"] == "facility" and "같은 제조 시설" in hits["우유"]["matched"][0]
    assert hits["땅콩"]["type"] == "facility"


def test_원재료에_있으면_시설문구보다_우선():
    hits = by_allergen(check(LABEL, ["대두", "밀", "메밀"]))
    assert hits["대두"]["type"] == "contains" and hits["밀"]["type"] == "contains"
    assert hits["메밀"]["type"] == "facility"  # 메밀은 시설 문구에만, 밀과 헷갈리지 않음


@pytest.mark.parametrize("text, allergen", [
    ("메밀가루", "밀"), ("밀감농축액", "밀"), ("호밀", "밀"), ("밀크초콜릿", "밀"),
    ("굴비", "굴"), ("게랑드소금", "게"), ("게르마늄", "게"),
    ("강낭콩, 완두콩, 땅콩", "대두"), ("땅콩버터, 코코아버터", "우유"), ("락토바실러스", "우유"),
])
def test_비슷한_다른_단어는_안잡음(text, allergen):
    assert check(text, [allergen])["hits"] == []


@pytest.mark.parametrize("text, allergen", [
    ("굴소스", "굴"), ("게살", "게"), ("잣가루", "잣"), ("닭가슴살", "닭고기"), ("콩기름", "대두"),
    ("소맥분", "밀"), ("난백분", "알류"), ("유청단백분말", "우유"), ("돈지", "돼지고기"), ("케첩", "토마토"),
    ("무수아황산", "아황산류"), ("바지락추출물", "조개류"), ("우리밀", "밀"),
])
def test_원료로_쓴_형태도_잡음(text, allergen):
    r = check(text, [allergen])
    assert r["level"] == "red" and r["hits"][0]["matched"] == [text]


def test_들어있을수있는_원료는_노랑():
    hits = by_allergen(check("젤라틴, 난각칼슘, 양조간장", ["돼지고기", "알류", "대두", "밀"]))
    assert hits["돼지고기"]["type"] == "possible" and hits["알류"]["type"] == "possible"
    assert hits["대두"]["type"] == "contains"  # 간장은 대두
    assert hits["밀"]["type"] == "possible"  # 간장에 밀이 들어가는 경우가 많음


def test_OCR_오타로_보이는_단어는_노랑():
    r = check("토마트페이스트", ["토마토"])
    assert r["level"] == "yellow"
    assert r["hits"] == [{"allergen": "토마토", "matched": ["토마트페이스트(토마토?)"], "type": "possible"}]
    assert check("쌀가루, 옥수수유, 현미유", ["밀", "대두"])["hits"] == []  # 비슷하지만 다른 원료


def test_API에서_실제_matching으로_판정(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATABASE_PATH", str(tmp_path / "t.sqlite3"))
    monkeypatch.setattr(products, "fetch", lambda barcode: {
        "barcode": barcode, "name": "샘플", "report_number": "", "ingredients": "밀가루, 우유, 설탕"})
    client = TestClient(app)
    client.put("/api/users/u1", json={"allergens": ["우유"]})
    r = client.post("/api/scan", json={"barcode": "8800000000016", "uid": "u1"}).json()
    assert r["status"] == "result" and r["result"]["level"] == "red"
    assert r["result"]["hits"] == [{"allergen": "우유", "matched": ["우유"], "type": "contains"}]

    # OCR로 읽은 원재료는 안 걸려도 초록 대신 노랑
    r = client.post("/api/confirm", json={"ingredients": "쌀, 설탕", "uid": "u1"}).json()
    assert r["result"] == {"level": "yellow", "hits": []}
