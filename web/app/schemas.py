"""
API에서 주고받을 데이터 형태
"""
from pydantic import BaseModel

# 식품 표시기준 22종 (조개류에서 굴, 전복, 홍합 따로)
ALLERGENS = [
    "알류", "우유", "메밀", "땅콩", "대두", "밀", "고등어", "게", "새우", "돼지고기", "복숭아",
    "토마토", "아황산류", "호두", "닭고기", "쇠고기", "오징어", "조개류", "굴", "전복", "홍합", "잣",
]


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
