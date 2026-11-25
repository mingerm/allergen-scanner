"""OCR API 앱.

POST /recognize에서 file 필드의 이미지를 받아 {"text": "인식된 원재료명"}을 반환한다.
서버 시작 시 ocr_model.predictor의 모델을 한 번 로딩하고 요청 간 재사용한다.

- 422: 파일이 없거나, 이미지가 아니거나, 크기 제한을 넘음
- 503: 모델을 로딩하지 못했거나 추론에 실패함

실행(ocr/ 에서): python scripts/serve.py [--config configs/serving-gpu.yaml]
또는 uvicorn ocr_service.main:app --host 0.0.0.0 --port 8001 (설정은 OCR_CONFIG·OCR_DEVICE·OCR_CHECKPOINT)
"""
from __future__ import annotations

from contextlib import asynccontextmanager
import logging
import os

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from ocr_model.predictor import OCRPredictor, load_settings
from ocr_model.preprocessing import InvalidImageError, decode_image
from ocr_service.schemas import ErrorResponse, HealthResponse, RecognizeResponse

logger = logging.getLogger("ocr_service")

DEFAULT_MAX_UPLOAD_BYTES = 20 * 1024 * 1024


def _predictor_from_env() -> OCRPredictor:
    return OCRPredictor(load_settings(os.environ.get("OCR_CONFIG"), os.environ.get("OCR_DEVICE"),
                                      os.environ.get("OCR_CHECKPOINT")))


def create_app(predictor: OCRPredictor | None = None, max_upload_bytes: int | None = None) -> FastAPI:
    if max_upload_bytes is None:
        max_upload_bytes = int(os.environ.get("OCR_MAX_UPLOAD_BYTES", DEFAULT_MAX_UPLOAD_BYTES))

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # 설정 파일 오류는 배포 문제이므로 서버 시작을 중단한다.
        app.state.predictor = predictor or _predictor_from_env()
        try:
            await run_in_threadpool(app.state.predictor.load)
            settings = app.state.predictor.settings
            logger.info("OCR 모델 로딩 완료 (device=%s, models=%s)", settings.device,
                        {k: v for k, v in settings.models.items() if v is not None} or "공식 모델")
        except Exception:
            # 모델을 못 불러와도 서버는 띄우고 503으로 응답한다.
            logger.exception("OCR 모델 로딩 실패")
        yield

    app = FastAPI(title="OCR API", version="0.1.0", lifespan=lifespan)
    errors = {422: {"model": ErrorResponse}, 503: {"model": ErrorResponse}}

    @app.get("/health", response_model=HealthResponse, responses={503: {"model": HealthResponse}})
    def health(request: Request):
        if request.app.state.predictor.loaded:
            return HealthResponse(status="ok")
        return JSONResponse(status_code=503, content={"status": "unavailable"})

    @app.post("/recognize", response_model=RecognizeResponse, responses=errors)
    def recognize(request: Request, file: UploadFile = File(...)):
        predictor = request.app.state.predictor
        if not predictor.loaded:
            raise HTTPException(status_code=503, detail="OCR 모델을 사용할 수 없습니다.")
        data = file.file.read(max_upload_bytes + 1)
        if len(data) > max_upload_bytes:
            raise HTTPException(status_code=422, detail=f"파일이 너무 큽니다 (최대 {max_upload_bytes} 바이트).")
        try:
            image = decode_image(data)
        except InvalidImageError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        try:
            result = predictor.predict(image)
        except Exception as exc:
            logger.exception("OCR 추론 실패: %s", file.filename)
            raise HTTPException(status_code=503, detail="OCR 추론에 실패했습니다.") from exc
        logger.info("OCR 완료: %dx%d, %.2f초, %d자 (원본 %d자)", image.shape[1], image.shape[0],
                    result.elapsed_seconds, len(result.text), len(result.raw_text))
        return RecognizeResponse(text=result.text)

    return app


app = create_app()
