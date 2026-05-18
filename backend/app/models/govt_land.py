from sqlalchemy import Column, Integer, String
from app.database import Base

class GovtLand(Base):
    __tablename__ = "govt_land_registry"

    id = Column(Integer, primary_key=True)
    patta_no = Column(String, index=True)
    owner_name = Column(String)
    survey_no = Column(String)
    village = Column(String)
    area = Column(String)