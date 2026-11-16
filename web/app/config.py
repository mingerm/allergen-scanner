import os
from pathlib import Path

# API 키, OCR 주소, DB 경로는 연결할 때 환경변수로
WEB_DIR = Path(__file__).resolve().parent.parent

# 키가 없으면 sample 키 씀 (한번에 5건까지만 됨)
FOOD_SAFETY_API_KEY = os.environ.get("FOOD_SAFETY_API_KEY") or "sample"
# 도커에서는 /data/app.sqlite3, 로컬에서는 web/data/app.sqlite3
DATABASE_PATH = os.environ.get("DATABASE_PATH") or str(WEB_DIR / "data" / "app.sqlite3")
OCR_BASE_URL = os.environ.get("OCR_BASE_URL", "")
OCR_TIMEOUT_SECONDS = float(os.environ.get("OCR_TIMEOUT_SECONDS") or 15)
