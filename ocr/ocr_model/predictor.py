"""모델 로딩과 이미지 추론.

서비스와 평가 스크립트가 같은 추론 코드를 사용하도록 구성한다.
모델 객체는 한 번 로딩한 뒤 재사용하고, HTTP 요청·응답 처리는 포함하지 않는다.
기본 설정은 `configs/serving.yaml`이며 실험 기준선(P0, B_image_ocr)과 같다.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import json
import os
from pathlib import Path
import threading
import time
from typing import Any, Callable, Mapping

import yaml

from ocr_model import postprocess

DEFAULT_CONFIG_PATH = Path(__file__).resolve().parent.parent / "configs" / "serving.yaml"
_CONFIG_KEYS = {"base", "device", "env", "models", "pipeline", "predict", "postprocess"}
_POSTPROCESS_KEYS = {"ingredients_only", "collapse_repeats"}
# PaddleOCRVL이 받는 가중치 인자. 값이 경로인 *_model_dir은 존재 여부를 시작 시점에 확인한다.
_MODEL_KEYS = {"vl_rec_model_dir", "vl_rec_model_name", "layout_detection_model_dir", "layout_detection_model_name"}
_MAX_BASE_DEPTH = 5


@dataclass(frozen=True)
class OCRSettings:
    """PaddleOCRVL 생성 인자(models, pipeline)와 predict 인자(predict)."""

    device: str = "cpu"
    models: Mapping[str, Any] = field(default_factory=dict)
    pipeline: Mapping[str, Any] = field(default_factory=dict)
    predict: Mapping[str, Any] = field(default_factory=dict)
    env: Mapping[str, str] = field(default_factory=dict)
    postprocess: Mapping[str, bool] = field(default_factory=dict)

    def pipeline_kwargs(self) -> dict[str, Any]:
        """PaddleOCRVL(...)에 넘길 인자. 값이 null인 모델 인자는 빼서 공식 모델을 쓰게 한다."""
        models = {k: v for k, v in self.models.items() if v is not None}
        return dict(device=self.device, **models, **self.pipeline)


@dataclass(frozen=True)
class OCRResult:
    text: str  # 웹에 보낼 글자 (postprocess 적용)
    elapsed_seconds: float
    raw_text: str = ""  # 모델 블록을 그대로 이어 붙인 글자


def _deep_merge(base: dict, override: Mapping) -> dict:
    merged = dict(base)
    for key, value in override.items():
        if isinstance(value, Mapping) and isinstance(merged.get(key), Mapping):
            merged[key] = _deep_merge(dict(merged[key]), value)
        else:
            merged[key] = value
    return merged


def _read_config(path: Path, depth: int = 0) -> dict:
    """설정 파일 하나를 읽고 base를 재귀적으로 합친다. 모델 경로는 정의한 파일 기준으로 푼다."""
    if depth > _MAX_BASE_DEPTH:
        raise ValueError(f"base 상속이 너무 깊거나 순환합니다: {path}")
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict):
        raise ValueError(f"설정 파일의 최상위는 매핑이어야 합니다: {path}")
    unknown = set(data) - _CONFIG_KEYS
    if unknown:
        raise ValueError(f"알 수 없는 설정 키 {sorted(unknown)}: {path}")
    for section in ("env", "models", "pipeline", "predict", "postprocess"):
        if not isinstance(data.get(section) or {}, dict):
            raise ValueError(f"{section}는 매핑이어야 합니다: {path}")
    unknown = set(data.get("postprocess") or {}) - _POSTPROCESS_KEYS
    if unknown:
        raise ValueError(f"알 수 없는 postprocess 키 {sorted(unknown)} (허용: {sorted(_POSTPROCESS_KEYS)}): {path}")
    models = dict(data.get("models") or {})
    unknown = set(models) - _MODEL_KEYS
    if unknown:
        raise ValueError(f"알 수 없는 models 키 {sorted(unknown)} (허용: {sorted(_MODEL_KEYS)}): {path}")
    for key, value in models.items():
        if key.endswith("_model_dir") and value is not None:
            models[key] = str((path.parent / Path(value).expanduser()).resolve())
    data["models"] = models

    base = data.pop("base", None)
    if base is None:
        return data
    return _deep_merge(_read_config((path.parent / base).resolve(), depth + 1), data)


def validate_model_dir(key: str, value: str) -> None:
    """PaddleX는 모델 디렉터리의 inference.yml에서 모델 이름을 읽는다. 없으면 로딩 단계에서 늦게 실패한다."""
    directory = Path(value)
    if not directory.is_dir():
        raise ValueError(f"{key} 디렉터리가 없습니다: {directory}")
    if not (directory / "inference.yml").is_file():
        raise ValueError(f"{key}에 inference.yml이 없습니다: {directory} "
                         "(파인튜닝 결과라면 공식 모델 디렉터리의 inference.yml을 복사한다)")


def load_settings(path: str | Path | None = None, device: str | None = None,
                  checkpoint: str | Path | None = None) -> OCRSettings:
    """설정 파일(YAML, JSON도 가능)을 읽는다.

    device, checkpoint를 주면 파일 값을 덮어쓴다. checkpoint는 인식 VLM(vl_rec_model_dir)
    디렉터리이며 현재 작업 디렉터리 기준으로 푼다.
    """
    data = _read_config(Path(path or DEFAULT_CONFIG_PATH).expanduser().resolve())
    pipeline = dict(data.get("pipeline") or {})
    if "device" in pipeline:
        raise ValueError("device는 pipeline 안이 아니라 최상위 키로 지정한다.")
    misplaced = set(pipeline) & _MODEL_KEYS
    if misplaced:
        raise ValueError(f"{sorted(misplaced)}는 pipeline이 아니라 models에 지정한다.")
    models = dict(data.get("models") or {})
    if checkpoint:
        models["vl_rec_model_dir"] = str(Path(checkpoint).expanduser().resolve())
    for key, value in models.items():
        if key.endswith("_model_dir") and value is not None:
            validate_model_dir(key, value)
    return OCRSettings(device=str(device or data.get("device") or "cpu"), models=models, pipeline=pipeline,
                       predict=dict(data.get("predict") or {}),
                       env={k: str(v) for k, v in (data.get("env") or {}).items()},
                       postprocess={k: bool(v) for k, v in (data.get("postprocess") or {}).items()})


def apply_env(settings: OCRSettings) -> None:
    """Paddle 플래그는 paddle을 처음 import하기 전에만 적용된다. 이미 지정한 환경변수가 우선한다."""
    for key, value in settings.env.items():
        os.environ.setdefault(key, value)


def check_device(device: str) -> str:
    """요청한 장치를 쓸 수 있는지 확인하고 설명 문자열을 돌려준다. 쓸 수 없으면 RuntimeError."""
    kind, _, index_text = device.lower().partition(":")
    if kind == "cpu":
        return "cpu"
    if kind != "gpu":
        raise RuntimeError(f"지원하지 않는 장치입니다: {device} (cpu 또는 gpu:N)")
    import paddle

    if not paddle.device.is_compiled_with_cuda():
        raise RuntimeError(f"설치된 PaddlePaddle {paddle.__version__}은 CPU 빌드라 {device}를 쓸 수 없습니다. "
                           "같은 환경의 CPU용 paddlepaddle을 지우고 CUDA 버전에 맞는 paddlepaddle-gpu를 설치한다.")
    count = paddle.device.cuda.device_count()
    index = int(index_text) if index_text else 0
    if not 0 <= index < count:
        raise RuntimeError(f"{device}를 찾을 수 없습니다 (인식된 GPU {count}개). "
                           "nvidia-smi와 CUDA_VISIBLE_DEVICES를 확인한다.")
    return f"gpu:{index} ({paddle.device.cuda.get_device_name(index)}, CUDA {paddle.version.cuda()})"


def extract_blocks(result: Any) -> list[dict]:
    """PaddleOCR-VL 결과 하나의 parsing_res_list(위→아래 순서의 블록 목록)."""
    payload = result.json
    if callable(payload):
        payload = payload()
    if isinstance(payload, str):
        payload = json.loads(payload)
    payload = payload.get("res", payload)
    blocks = payload.get("parsing_res_list")
    if not isinstance(blocks, list) or any(not isinstance(b.get("block_content"), str) for b in blocks):
        raise ValueError("PaddleOCR-VL parsing_res_list 형식 오류")
    return blocks


def extract_text(result: Any) -> str:
    """블록 전사를 후처리 없이 위→아래 순서로 이어 붙인다."""
    return "\n".join(b["block_content"] for b in extract_blocks(result))


def _paddle_pipeline(**kwargs: Any) -> Any:
    check_device(kwargs.get("device", "cpu"))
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
            apply_env(self.settings)
            self._pipeline = self._factory(**self.settings.pipeline_kwargs())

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
        blocks = extract_blocks(results[0])
        return OCRResult(text=postprocess.to_text(blocks, **self.settings.postprocess), elapsed_seconds=elapsed,
                         raw_text="\n".join(b["block_content"] for b in blocks))
