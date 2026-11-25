"""OCR API 서버 실행 진입점. 설정 파일을 읽고 장치를 점검한 뒤 Uvicorn으로 띄운다.

    # 로컬 NVIDIA GPU (ocr/ 에서)
    python scripts/serve.py --config configs/serving-gpu.yaml

    # 학습한 체크포인트로 교체
    python scripts/serve.py --config configs/serving-gpu.yaml --checkpoint checkpoints/run-1

    # 모델을 올리지 않고 설정·GPU만 점검
    python scripts/serve.py --config configs/serving-gpu.yaml --check

GPU를 요청했는데 쓸 수 없으면 서버를 띄우지 않고 종료 코드 1로 끝난다.
"""
from __future__ import annotations

import argparse
import logging
import os
from pathlib import Path
import sys

OCR_DIR = Path(__file__).resolve().parents[1]
# python -I 실행이나 다른 디렉터리에서 실행해도 ocr_model·ocr_service를 찾게 한다.
sys.path.insert(0, str(OCR_DIR))

from ocr_model.predictor import DEFAULT_CONFIG_PATH, OCRPredictor, apply_env, check_device, load_settings  # noqa: E402


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="OCR API 서버 실행", formatter_class=argparse.RawDescriptionHelpFormatter,
                                     epilog=__doc__)
    parser.add_argument("--config", default=os.environ.get("OCR_CONFIG"),
                        help=f"설정 파일 (기본: OCR_CONFIG 또는 {DEFAULT_CONFIG_PATH.relative_to(OCR_DIR)})")
    parser.add_argument("--device", default=os.environ.get("OCR_DEVICE"),
                        help="설정 파일의 device를 덮어씀. 예: cpu, gpu:0")
    parser.add_argument("--checkpoint", default=os.environ.get("OCR_CHECKPOINT"),
                        help="인식 VLM 체크포인트 디렉터리. 설정 파일의 models.vl_rec_model_dir를 덮어씀")
    parser.add_argument("--host", default=os.environ.get("OCR_HOST", "0.0.0.0"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("OCR_PORT", 8001)))
    parser.add_argument("--log-level", default="info")
    parser.add_argument("--check", action="store_true", help="설정과 장치만 점검하고 종료 (모델 로딩 없음)")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    logging.basicConfig(level=args.log_level.upper(), format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    log = logging.getLogger("ocr_service.serve")

    try:
        settings = load_settings(args.config, args.device, args.checkpoint)
    except (OSError, ValueError) as exc:
        log.error("설정 오류: %s", exc)
        return 1
    apply_env(settings)
    try:
        device = check_device(settings.device)
    except (ImportError, RuntimeError) as exc:
        log.error("장치 점검 실패: %s", exc)
        return 1

    log.info("설정: %s", Path(args.config).resolve() if args.config else DEFAULT_CONFIG_PATH)
    log.info("장치: %s", device)
    models = {k: v for k, v in settings.models.items() if v is not None}
    log.info("모델: %s", models or "공식 모델 (~/.paddlex/official_models)")
    log.info("pipeline: %s", dict(settings.pipeline))
    log.info("predict: %s", dict(settings.predict))
    if args.check:
        log.info("점검 완료. --check이므로 서버는 띄우지 않는다.")
        return 0

    import uvicorn
    from ocr_service.main import create_app

    # 모델 하나를 공유해야 하므로 워커는 1개다. 추론은 OCRPredictor가 한 번에 하나씩 처리한다.
    uvicorn.run(create_app(predictor=OCRPredictor(settings)), host=args.host, port=args.port,
                log_level=args.log_level, workers=1)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
