"""업로드 이미지의 검증과 디코딩.

추론과 평가에 같은 입력 처리를 적용한다. 크기 조정은 모델(min_pixels/max_pixels)에 맡기며,
타일 분할 등 추가 전처리는 실험 결과가 확정된 뒤 이곳에 추가한다.
"""
from __future__ import annotations

import io

# 휴대폰 원본(약 1200만~5000만 픽셀)은 허용하고, 디코딩 폭탄은 헤더 단계에서 거부한다.
MAX_IMAGE_PIXELS = 64_000_000


class InvalidImageError(ValueError):
    """이미지로 읽을 수 없거나 허용 범위를 벗어난 입력."""


def decode_image(data: bytes, max_pixels: int = MAX_IMAGE_PIXELS):
    """이미지 바이트를 BGR numpy 배열로 디코딩한다. EXIF 회전 정보는 적용된다."""
    if not data:
        raise InvalidImageError("빈 파일입니다.")
    from PIL import Image, UnidentifiedImageError

    try:
        with Image.open(io.BytesIO(data)) as header:
            width, height = header.size
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise InvalidImageError("이미지 파일이 아니거나 지원하지 않는 형식입니다.") from exc
    if width < 1 or height < 1:
        raise InvalidImageError("이미지 크기가 올바르지 않습니다.")
    if width * height > max_pixels:
        raise InvalidImageError(f"이미지가 너무 큽니다 ({width}x{height}).")

    import cv2
    import numpy as np

    image = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise InvalidImageError("이미지를 디코딩할 수 없습니다.")
    return image
