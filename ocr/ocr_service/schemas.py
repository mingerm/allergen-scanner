"""OCR API 요청·응답 스키마.

요청은 multipart/form-data의 file 필드다. 성공 응답은 {"text": "인식된 원재료명"}이며,
오류 응답은 FastAPI 기본 형식 {"detail": "..."}을 따른다.
"""
from pydantic import BaseModel


class RecognizeResponse(BaseModel):
    text: str


class HealthResponse(BaseModel):
    status: str


class ErrorResponse(BaseModel):
    detail: str
