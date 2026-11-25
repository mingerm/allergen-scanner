"""
사진을 OCR 서버에 보내는 파트

POST {OCR_BASE_URL}/recognize 에 file로 이미지 보내고 {"text": ...} 받음
- OCR 서버가 422(이미지가 아님, 너무 큼) -> InvalidImage -> /api/ocr도 422
- 그 밖에 서버 없음, 시간 초과, 503(모델 못씀), 빈 글자 -> OcrError -> 화면에 '확인 필요'
화면에 보여줄 수 있는 짧은 이유만 예외 메시지에 담고, 주소 같은 자세한 내용은 로그로만 남김
"""
import logging

import httpx

from app import config

logger = logging.getLogger(__name__)


class OcrError(Exception):
    pass


class InvalidImage(OcrError):
    pass


def recognize(image, filename="label.jpg"):
    if not config.OCR_BASE_URL:
        raise OcrError("OCR 서버 주소가 설정 안 됨")
    url = config.OCR_BASE_URL.rstrip("/") + "/recognize"
    # 연결은 빨리 실패하고, 추론(응답 대기)은 OCR_TIMEOUT_SECONDS까지 기다림
    timeout = httpx.Timeout(config.OCR_TIMEOUT_SECONDS, connect=5.0)

    try:
        r = httpx.post(url, files={"file": (filename, image)}, timeout=timeout)
    except httpx.TimeoutException as e:
        logger.warning("OCR 시간 초과 (%s초): %r", config.OCR_TIMEOUT_SECONDS, e)
        raise OcrError("글자 읽는 시간이 너무 오래 걸림")
    except httpx.HTTPError as e:
        logger.warning("OCR 서버 연결 실패 %s: %r", url, e)
        raise OcrError("OCR 서버에 연결 안 됨")

    if r.status_code == 422:
        logger.info("OCR 서버가 이미지 거부: %s", r.text[:200])
        raise InvalidImage("사진을 읽을 수 없음")
    if r.status_code != 200:
        logger.warning("OCR 서버 오류 %s: %s", r.status_code, r.text[:200])
        raise OcrError("OCR 서버를 지금 쓸 수 없음")
    try:
        text = str(r.json().get("text") or "").strip()
    except (ValueError, AttributeError) as e:
        logger.warning("OCR 응답 형식 오류: %r", e)
        raise OcrError("OCR 응답을 이해할 수 없음")

    if not text:
        raise OcrError("읽은 글자가 없음")
    return text
