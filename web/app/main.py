from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import WEB_DIR

# 서버 켜지는지 확인만 
app = FastAPI(title="식품 성분 스캐닝 파이프라인", version="0.1.0")
app.mount("/static", StaticFiles(directory=WEB_DIR / "static"), name="static")


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(WEB_DIR / "static" / "index.html")


@app.get("/health")
def health():
    return {"status": "ok"}
