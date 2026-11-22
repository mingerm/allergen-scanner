"""
사진을 OCR 서버에 보내는 파트

POST {OCR_BASE_URL}/recognize 에 file로 이미지 보내고 {"text": ...} 받음
서버가 없거나 응답을 못 받으면 OcrError -> 화면에 '확인 필요'
"""
import httpx

from app import config


class OcrError(Exception):
    pass


def recognize(image, filename="label.jpg"):
    if not config.OCR_BASE_URL:
        raise OcrError("OCR 서버 주소가 설정 안 됨")
    url = config.OCR_BASE_URL.rstrip("/") + "/recognize"

    try:
        r = httpx.post(url, files={"file": (filename, image)}, timeout=config.OCR_TIMEOUT_SECONDS)
        r.raise_for_status()  # 422(이미지 문제), 503(모델 못씀)도 여기서 걸림
        text = r.json().get("text", "").strip()
    except (httpx.HTTPError, ValueError) as e:
        raise OcrError(str(e))

    if not text:
        raise OcrError("읽은 글자가 없음")
    return text
