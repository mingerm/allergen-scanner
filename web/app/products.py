"""
바코드로 제품 정보 가져오기

식품안전나라 C005(바코드 -> 품목보고번호) 다음 C002, C006에서 원재료 찾음
제품 이름이 나와도 원재료가 없을 수 있음 -> ingredients가 ""로 나감
"""
import json
import urllib.parse
import urllib.request

from app import config, storage

API_BASE = "http://openapi.foodsafetykorea.go.kr/api"


class ApiError(Exception):
    pass


def call_api(service, **params):
    q = "&".join(f"{k}={urllib.parse.quote(str(v))}" for k, v in params.items())
    url = f"{API_BASE}/{config.FOOD_SAFETY_API_KEY}/{service}/json/1/5/{q}"
    with urllib.request.urlopen(url, timeout=10) as r:
        data = json.load(r)
    return data.get(service, {}).get("row", [])


def fetch(barcode):
    """API에서 찾기. 바코드가 아예 없으면 None"""
    try:
        info = call_api("C005", BAR_CD=barcode)
        if not info:
            return None
        report_no = info[0]["PRDLST_REPORT_NO"]
        name = info[0]["PRDLST_NM"]

        ingredients = ""
        for service in ["C002", "C006"]:
            rows = call_api(service, PRDLST_REPORT_NO=report_no)
            if rows and rows[0].get("RAWMTRL_NM"):
                ingredients = rows[0]["RAWMTRL_NM"].strip()
                break
    except (OSError, ValueError, KeyError) as e:  # 네트워크 오류, 응답 형식 이상
        raise ApiError(str(e))

    return {"barcode": barcode, "name": name, "report_number": report_no, "ingredients": ingredients}


def find(barcode):
    # 한번 조회한 건 DB에서 바로
    product = storage.get_product(barcode)
    if product:
        return product

    product = fetch(barcode)
    if product and product["ingredients"]:
        storage.save_product(product, "api")
    return product
