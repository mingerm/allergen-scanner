"""로컬 이미지 한 장으로 PaddleOCR-VL의 모델 로딩과 추론을 확인"""

import argparse
from contextlib import contextmanager
import faulthandler
from pathlib import Path
import sys
from threading import Event, Thread
from time import perf_counter, strftime


def log(message: str) -> None:
    print(f"[{strftime('%H:%M:%S')}] {message}", flush=True)


@contextmanager
def log_stage(label: str):
    started = perf_counter()
    stopped = Event()

    def report_waiting() -> None:
        while not stopped.wait(15):
            log(f"{label}: {perf_counter() - started:.1f}초 경과, 아직 반환되지 않음")

    log(f"{label} 시작")
    reporter = Thread(target=report_waiting, daemon=True)
    reporter.start()
    try:
        yield
    except BaseException as exc:
        log(f"{label} 중단 ({perf_counter() - started:.1f}초): {type(exc).__name__}")
        raise
    finally:
        stopped.set()
        reporter.join(timeout=1)
    log(f"{label} 완료 ({perf_counter() - started:.1f}초)")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image", type=Path, help="입력 이미지 경로")
    parser.add_argument("--device", default="cpu", help="추론 장치 (기본: cpu, GPU: gpu:0)")
    parser.add_argument("--debug", action="store_true", help="60초마다 작업 스레드의 위치 출력")
    parser.add_argument(
        "--output",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "output" / "smoke",
        help="JSON·Markdown 결과 저장 디렉터리 (기본: ocr/output/smoke)",
    )
    args = parser.parse_args()
    image = args.image.expanduser().resolve()
    if not image.is_file():
        parser.error(f"image not found: {image}")
    if image.suffix.lower() not in {".png", ".jpg", ".jpeg", ".bmp", ".webp"}:
        parser.error("스모크 테스트에는 PNG/JPEG/BMP/WebP 이미지 한 장을 사용")
    if not (3, 10) <= sys.version_info[:2] < (3, 13):
        parser.error("Python 3.12 환경에서 실행")

    started = perf_counter()
    if args.debug:
        print("진단 모드: 'Timeout'은 60초 간격의 스택 출력 알림이며 실행 중단이 아닙니다.", flush=True)
        faulthandler.dump_traceback_later(60, repeat=True)
    log(f"Python {sys.version.split()[0]}, 요청 장치={args.device}")
    log(f"입력: {image}")
    # --help와 입력 검증에는 모델 패키지나 가중치가 필요하지 않다.
    with log_stage("[1/4] 패키지 로딩"):
        from paddleocr import PaddleOCRVL

    output = args.output.expanduser().resolve()
    output.mkdir(parents=True, exist_ok=True)
    with log_stage("[2/4] PaddleOCR-VL-1.6 로딩 (첫 실행 시 모델 다운로드)"):
        pipeline = PaddleOCRVL(pipeline_version="v1.6", device=args.device)
    with log_stage("[3/4] 이미지 추론"):
        results = list(pipeline.predict(input=str(image)))
        if len(results) != 1:
            raise RuntimeError(f"이미지 한 장의 결과 1개를 기대했지만 {len(results)}개를 받았습니다.")

    with log_stage("[4/4] 결과 저장"):
        result = results[0]
        result.print()
        result.save_to_json(save_path=str(output))
        result.save_to_markdown(save_path=str(output))
    log(f"스모크 테스트 완료 (총 {perf_counter() - started:.1f}초): {output}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    finally:
        faulthandler.cancel_dump_traceback_later()
