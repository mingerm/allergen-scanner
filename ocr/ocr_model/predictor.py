"""모델 로딩과 이미지 추론.

서비스와 평가 스크립트가 같은 추론 코드를 사용하도록 구성한다.
모델 객체는 한 번 로딩한 뒤 재사용하고, HTTP 요청·응답 처리는 포함하지 않는다.
기본 설정은 `configs/serving.json`이며 실험 기준선(P0, B_image_ocr)과 같다.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import json
import os
from pathlib import Path
import threading
import time
from typing import Any, Callable, Mapping

DEFAULT_CONFIG_PATH = Path(__file__).resolve().parent.parent / "configs" / "serving.json"
_CONFIG_KEYS = {"device", "env", "pipeline", "predict"}


@dataclass(frozen=True)
class OCRSettings:
    """PaddleOCRVL 생성 인자(pipeline)와 predict 인자(predict)."""

    device: str = "cpu"
    pipeline: Mapping[str, Any] = field(default_factory=dict)
    predict: Mapping[str, Any] = field(default_factory=dict)
    env: Mapping[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class OCRResult:
    text: str
    elapsed_seconds: float


def load_settings(path: str | Path | None = None, device: str | None = None) -> OCRSettings:
    """설정 파일을 읽는다. device를 주면 파일의 값을 덮어쓴다."""
    data = json.loads(Path(path or DEFAULT_CONFIG_PATH).read_text(encoding="utf-8"))
    unknown = set(data) - _CONFIG_KEYS
    if unknown:
        raise ValueError(f"알 수 없는 설정 키: {sorted(unknown)}")
    pipeline = dict(data.get("pipeline", {}))
    if "device" in pipeline:
        raise ValueError("device는 pipeline 안이 아니라 최상위 키로 지정한다.")
    return OCRSettings(device=device or data.get("device", "cpu"), pipeline=pipeline,
                       predict=dict(data.get("predict", {})),
                       env={k: str(v) for k, v in data.get("env", {}).items()})


def extract_text(result: Any) -> str:
    """PaddleOCR-VL 결과 하나에서 블록 전사를 위→아래 순서로 이어 붙인다."""
    payload = result.json
    if callable(payload):
        payload = payload()
    if isinstance(payload, str):
        payload = json.loads(payload)
    payload = payload.get("res", payload)
    blocks = payload.get("parsing_res_list")
    if not isinstance(blocks, list) or any(not isinstance(b.get("block_content"), str) for b in blocks):
        raise ValueError("PaddleOCR-VL parsing_res_list 형식 오류")
    return "\n".join(b["block_content"] for b in blocks)


def _paddle_pipeline(**kwargs: Any) -> Any:
    from paddleocr import PaddleOCRVL

    return PaddleOCRVL(**kwargs)


class OCRPredictor:
    """모델을 한 번 로딩해 재사용한다. 추론은 한 번에 하나씩 실행한다."""

    def __init__(self, settings: OCRSettings, pipeline_factory: Callable[..., Any] | None = None):
        self.settings = settings
        self._factory = pipeline_factory or _paddle_pipeline
        self._pipeline: Any = None
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self._pipeline is not None

    def load(self) -> None:
        with self._lock:
            if self._pipeline is not None:
                return
            # Paddle 플래그는 paddle을 처음 import하기 전에만 적용된다. 이미 지정한 환경변수가 우선한다.
            for key, value in self.settings.env.items():
                os.environ.setdefault(key, value)
            self._pipeline = self._factory(device=self.settings.device, **self.settings.pipeline)

    def predict(self, image: Any) -> OCRResult:
        """image는 BGR numpy 배열 또는 이미지 경로다."""
        if self._pipeline is None:
            raise RuntimeError("모델이 로딩되지 않았습니다.")
        with self._lock:
            started = time.perf_counter()
            results = list(self._pipeline.predict(input=image, **self.settings.predict))
            elapsed = time.perf_counter() - started
        if len(results) != 1:
            raise RuntimeError(f"이미지 한 장에 결과 {len(results)}개 반환")
        return OCRResult(text=extract_text(results[0]), elapsed_seconds=elapsed)
