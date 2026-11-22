"""HACCP API JSON의 이미지 URL을 내려받아 모델 하나로 순차 추론한다."""

import argparse
from datetime import datetime
import hashlib
import json
from pathlib import Path
import runpy
import shutil
import tempfile
from time import perf_counter
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from uuid import uuid4


# -I 실행에서도 같은 디렉터리의 기존 로그 도우미만 불러온다.
# run_name이 __main__이 아니므로 smoke_test.main()은 실행하지 않는다.
_helpers = runpy.run_path(str(Path(__file__).with_name("smoke_test.py")))
log = _helpers["log"]
log_stage = _helpers["log_stage"]


def iter_items(value):
    """body.item, body.items.item 및 각 위치의 단일 객체/배열을 처리한다."""
    if value is None or value == "":
        return
    if isinstance(value, list):
        for entry in value:
            yield from iter_items(entry)
    elif isinstance(value, dict):
        if "item" in value:
            yield from iter_items(value["item"])
        elif "items" in value:
            yield from iter_items(value["items"])
        elif any(key in value for key in ("prdlstNm", "prdlstReportNo", "imgurl1", "imgurl2")):
            yield value
        elif value:
            raise ValueError("지원하지 않는 제품 레코드 구조")
    else:
        raise ValueError("제품 목록은 객체 또는 배열이어야 합니다.")


def load_records(directory, image_field):
    files = sorted(directory.glob("*.json"))
    if not files:
        raise ValueError(f"JSON 파일이 없습니다: {directory}")
    records, seen = [], set()
    missing = 0
    for source in files:
        payload = json.loads(source.read_text(encoding="utf-8-sig"))
        if not isinstance(payload, dict):
            raise ValueError(f"API 응답 객체가 아닙니다: {source.name}")
        root = payload.get("response", payload)
        if not isinstance(root, dict) or "body" not in root:
            raise ValueError(f"body가 없는 응답입니다: {source.name}")
        header = root.get("header") or {}
        code = str(header.get("resultCode", "OK")).strip()
        if code not in {"OK", "00", "0", "200"}:
            raise ValueError(f"실패한 API 응답입니다: {source.name}, 결과 코드={code}")
        for item in iter_items(root["body"]):
            url = str(item.get(image_field) or "").strip()
            if not url:
                missing += 1
                continue
            identity = (str(item.get("prdlstReportNo") or ""), url)
            if identity in seen:
                continue
            seen.add(identity)
            key = hashlib.sha256(json.dumps(identity).encode()).hexdigest()[:20]
            records.append((source.name, item, url, key))
    log(f"JSON {len(files)}개, 중복 제외 이미지 {len(records)}개, URL 없는 항목 {missing}개")
    return records


def download_image(url, destination):
    from PIL import Image

    if urlsplit(url).scheme.lower() not in {"http", "https"}:
        raise ValueError("이미지 URL은 http 또는 https여야 합니다.")
    # 다운로드한 원본은 로컬 임시 파일에서 검증하고 PNG로 저장한다.
    request = Request(url, headers={"User-Agent": "HACCP-OCR/1.0"})
    with tempfile.TemporaryDirectory() as tmp:
        raw = Path(tmp) / "download"
        with urlopen(request, timeout=60) as response, raw.open("wb") as stream:
            shutil.copyfileobj(response, stream)
        with Image.open(raw) as image:
            image.verify()
        with Image.open(raw) as image:
            image.convert("RGB").save(destination, format="PNG")


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("json_dir", type=Path, help="API 응답 JSON 파일들이 있는 폴더")
    parser.add_argument("--device", default="gpu:0")
    parser.add_argument("--image-field", choices=("imgurl1", "imgurl2"), default="imgurl2")
    parser.add_argument("--limit", type=int, default=3, help="최대 이미지 수, 기본 3; 0이면 전체")
    parser.add_argument("--download-only", action="store_true", help="모델 없이 이미지만 다운로드")
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "output/haccp")
    args = parser.parse_args()
    if not args.json_dir.is_dir():
        parser.error("JSON 폴더가 존재하지 않습니다.")
    if args.limit < 0:
        parser.error("--limit는 0 이상이어야 합니다.")

    records = load_records(args.json_dir, args.image_field)
    if args.limit:
        records = records[:args.limit]
    if not records:
        raise ValueError(f"추론할 {args.image_field} 이미지가 없습니다.")

    run_id = datetime.now().strftime("%Y%m%d-%H%M%S") + "-" + uuid4().hex[:8]
    output = args.output.expanduser().resolve() / run_id
    output.mkdir(parents=True, exist_ok=False)
    log(f"선택한 이미지 {len(records)}개, 결과 폴더: {output}")
    pipeline = None
    summary = []
    for index, (source, item, url, key) in enumerate(records, 1):
        product_dir = output / key
        product_dir.mkdir()
        image_path = product_dir / "input.png"
        write_json(product_dir / "source.json", {"source_file": source, "image_field": args.image_field, "item": item})
        entry = {"id": key, "product_name": item.get("prdlstNm"), "source_file": source}
        summary.append(entry)
        label = f"[{index}/{len(records)}] {item.get('prdlstNm', key)}"
        try:
            with log_stage(label + " 이미지 다운로드"):
                download_image(url, image_path)
        except Exception as exc:
            entry.update(status="download_failed", error=str(exc))
            write_json(output / "summary.json", summary)
            log(f"{label} 다운로드 실패: {exc}")
            continue

        if args.download_only:
            entry["status"] = "downloaded"
            write_json(output / "summary.json", summary)
            continue

        # 정상 이미지를 받은 뒤 최초 한 번만 패키지와 모델을 로딩한다.
        if pipeline is None:
            try:
                with log_stage("PaddleOCR 패키지 로딩"):
                    from paddleocr import PaddleOCRVL
                with log_stage("PaddleOCR-VL-1.6 모델 로딩"):
                    pipeline = PaddleOCRVL(pipeline_version="v1.6", device=args.device)
            except Exception as exc:
                entry.update(status="model_failed", error=str(exc))
                write_json(output / "summary.json", summary)
                raise

        started = perf_counter()
        try:
            with log_stage(label + " 이미지 추론"):
                results = list(pipeline.predict(input=str(image_path)))
                if len(results) != 1:
                    raise RuntimeError(f"이미지 한 장에서 결과 {len(results)}개 반환")
            entry["inference_seconds"] = round(perf_counter() - started, 2)
            with log_stage(label + " 결과 저장"):
                results[0].save_to_json(save_path=str(product_dir))
                results[0].save_to_markdown(save_path=str(product_dir))
            entry["status"] = "success"
        except Exception as exc:
            entry.update(status="inference_or_save_failed", error=str(exc))
            log(f"{label} 실패: {exc}")
        write_json(output / "summary.json", summary)

    failed = sum(entry["status"].endswith("failed") for entry in summary)
    log(f"완료: 처리 {len(summary)}개, 실패 {failed}개. 결과: {output}")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
