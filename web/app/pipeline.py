"""
제품 조회부터 성분 비교까지 이어주는 코드

1. scan: 바코드 조회 -> 원재료 있으면 바로 비교, 없으면 need_ocr
2. read_label: 사진 -> OCR 글자 (실패하면 check_needed = 확인 필요)
3. confirm: 사용자가 고친 원재료로 비교 + 저장
"""
from app import matching, ocr_client, products, storage


def compare(ingredients, allergens, from_ocr):
    # matching.check(원재료, 알레르기 목록) -> {"level": red/yellow/green, ...} 형식으로 맞추기로 함
    check = getattr(matching, "check", None)
    if check is None:
        raise NotImplementedError("성분 비교 아직 없음")
    result = check(ingredients, allergens)
    # 사진으로 읽은 건 줄을 통째로 놓칠 수도 있어서 초록 안 줌
    if from_ocr and result.get("level") == "green":
        result["level"] = "yellow"
    return result


def scan(barcode, uid):
    try:
        product = products.find(barcode)
    except products.ApiError:
        return {"status": "need_ocr", "reason": "api_error", "product": None,
                "message": "제품 조회 중 오류, 원재료 사진을 찍어주세요"}

    if product is None:
        return {"status": "need_ocr", "reason": "not_found", "product": None,
                "message": "등록 안 된 바코드, 원재료 사진을 찍어주세요"}
    if not product["ingredients"]:
        return {"status": "need_ocr", "reason": "no_ingredients", "product": product,
                "message": "원재료 정보가 없어요, 원재료 사진을 찍어주세요"}

    result = compare(product["ingredients"], storage.get_allergens(uid), from_ocr=False)
    return {"status": "result", "product": product, "result": result}


def read_label(image, filename="label.jpg"):
    try:
        text = ocr_client.recognize(image, filename)
    except ocr_client.InvalidImage:
        raise  # 사진 자체 문제는 main에서 422로
    except ocr_client.OcrError as e:
        return {"status": "check_needed", "text": "", "message": f"확인 필요: {e}"}
    # 바로 비교하지 않고 사용자가 확인/수정하게 돌려줌
    return {"status": "confirm", "text": text}


def confirm(barcode, name, ingredients, uid):
    ingredients = ingredients.strip()
    if barcode.isdigit():
        # 다음에 같은 바코드면 사진 안 찍어도 되게 저장
        storage.save_product({"barcode": barcode, "name": name, "ingredients": ingredients}, "ocr")
    result = compare(ingredients, storage.get_allergens(uid), from_ocr=True)
    return {"status": "result", "product": {"barcode": barcode, "name": name, "ingredients": ingredients},
            "result": result}
