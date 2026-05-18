from sqlalchemy.orm import Session
from app.models.govt_land import GovtLand

def verify_land(db: Session, patta_no: str, survey_no: str):
    record = db.query(GovtLand).filter(
        GovtLand.patta_no == patta_no,
        GovtLand.survey_no == survey_no
    ).first()

    return record