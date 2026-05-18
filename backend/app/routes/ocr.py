from fastapi import APIRouter, UploadFile, File, Depends
from app.database import SessionLocal
from app.services.ocr_service import extract_text
from app.services.match_service import verify_land

router = APIRouter()

@router.post("/verify-patta")
async def verify_patta(file: UploadFile = File(...)):
    file_path = f"uploads/{file.filename}"
    with open(file_path, "wb") as f:
        f.write(await file.read())

    text = extract_text(file_path)

    # TEMP manual parse (later auto)
    patta_no = "TN-101"
    survey_no = "45/2A"

    db = SessionLocal()
    record = verify_land(db, patta_no, survey_no)

    if record:
        return {"status": "VERIFIED", "message": "Patta verified. Register allowed"}
    else:
        return {"status": "REJECTED", "message": "Patta not found in registry"}