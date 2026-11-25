"""
API에서 주고받을 데이터 형태
"""
import re
import unicodedata

from pydantic import BaseModel

# 식품 표시기준 22종 (조개류에서 굴, 전복, 홍합 따로)
ALLERGENS = [
    "알류", "우유", "메밀", "땅콩", "대두", "밀", "고등어", "게", "새우", "돼지고기", "복숭아",
    "토마토", "아황산류", "호두", "닭고기", "쇠고기", "오징어", "조개류", "굴", "전복", "홍합", "잣",
]

# 22종을 다른 이름으로 입력했을 때 22종으로 바꿔서 관련 원료 사전까지 쓰게 한다
# 프론트(static/js/allergens.js의 ALLERGEN_ALIASES)와 같게 맞출 것
ALIASES = {
    "계란": "알류", "달걀": "알류", "난류": "알류", "알": "알류",
    "소고기": "쇠고기", "돼지": "돼지고기", "닭": "닭고기",
    "콩": "대두", "아황산": "아황산류", "아황산염": "아황산류", "조개": "조개류",
}

# 사용자가 직접 추가하는 알레르기 이름: 한글·영문·숫자·공백, 20자까지, 모두 30개까지
CUSTOM_NAME = re.compile(r"[0-9A-Za-z가-힣](?:[0-9A-Za-z가-힣 ]{0,18}[0-9A-Za-z가-힣])?")
MAX_ALLERGENS = 30


def normalize_allergen(name):
    """공백·유니코드 정리 후 22종 별칭은 22종 이름으로. 쓸 수 없는 이름이면 None"""
    name = re.sub(r"\s+", " ", unicodedata.normalize("NFC", str(name))).strip()
    name = ALIASES.get(name.replace(" ", ""), name)
    return name if CUSTOM_NAME.fullmatch(name) else None


def normalize_allergens(names):
    """(정리한 목록, 쓸 수 없는 입력 목록). 같은 항목은 한 번만"""
    result, wrong = [], []
    for raw in names:
        name = normalize_allergen(raw)
        if name is None:
            wrong.append(raw)
        elif name.replace(" ", "").casefold() not in {n.replace(" ", "").casefold() for n in result}:
            result.append(name)
    return result, wrong


def is_custom(name):
    return name not in ALLERGENS


class UserAllergens(BaseModel):
    allergens: list[str]


class ScanReq(BaseModel):
    barcode: str
    uid: str


class ConfirmReq(BaseModel):
    # 사용자가 OCR 결과를 확인하고 고친 원재료
    barcode: str = ""
    name: str = ""
    ingredients: str
    uid: str
