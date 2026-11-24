from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app import config, ocr_client, pipeline, storage
from app.config import WEB_DIR
from app.schemas import ALLERGENS, ConfirmReq, ScanReq, UserAllergens

app = FastAPI(title="식품 성분 스캐닝 파이프라인", version="0.1.0")
app.mount("/static", StaticFiles(directory=WEB_DIR / "static"), name="static")


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(WEB_DIR / "static" / "index.html")


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/api/allergens")
def allergen_list():
    return ALLERGENS


@app.get("/api/users/{uid}")
def get_user(uid: str):
    return {"allergens": storage.get_allergens(uid)}


@app.put("/api/users/{uid}")
def save_user(uid: str, body: UserAllergens):
    wrong = set(body.allergens) - set(ALLERGENS)
    if wrong:
        raise HTTPException(400, f"없는 항목: {sorted(wrong)}")
    storage.save_allergens(uid, body.allergens)
    return {"ok": True}


@app.post("/api/scan")
def scan(req: ScanReq):
    if not req.barcode.isdigit():
        raise HTTPException(400, "바코드는 숫자만")
    try:
        return pipeline.scan(req.barcode, req.uid)
    except NotImplementedError as e:
        raise HTTPException(503, str(e))


@app.post("/api/ocr")
async def ocr(file: UploadFile):
    image = await file.read(config.OCR_MAX_UPLOAD_BYTES + 1)
    if not image:
        raise HTTPException(422, "빈 파일")
    if len(image) > config.OCR_MAX_UPLOAD_BYTES:
        raise HTTPException(422, "사진이 너무 큼")
    try:
        # OCR 서버 기다리는 동안 다른 요청 안 막히게
        return await run_in_threadpool(pipeline.read_label, image, file.filename or "label.jpg")
    except ocr_client.InvalidImage as e:
        raise HTTPException(422, str(e))


@app.post("/api/confirm")
def confirm(req: ConfirmReq):
    if not req.ingredients.strip():
        raise HTTPException(400, "원재료가 비어있음")
    try:
        return pipeline.confirm(req.barcode, req.name, req.ingredients, req.uid)
    except NotImplementedError as e:
        raise HTTPException(503, str(e))
