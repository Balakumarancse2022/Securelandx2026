import pytesseract
from PIL import Image
import pandas as pd
import re

DATASET_PATH = "data/predefined/land_records.csv"

def extract_text_from_image(image_path):
    img = Image.open(image_path)
    text = pytesseract.image_to_string(img)
    return text

def extract_fields(text):

    def find(pattern):
        match = re.search(pattern, text)
        return match.group(1).strip() if match else None

    return {
        "record_id": find(r"Land Record ID\s*(TN-LAND-\d+)"),
        "district": find(r"District\s*([A-Za-z]+)"),
        "survey_no": find(r"Survey Number\s*([\d/]+)"),
        "owner_name": find(r"Owner Name\s*([A-Za-z0-9-]+)"),
        "mobile": find(r"Owner Mobile Number\s*(\d+)")
    }

def verify_record(data):
    df = pd.read_csv(DATASET_PATH)

    match = df[
        (df["record_id"] == data["record_id"]) &
        (df["district"] == data["district"]) &
        (df["survey_no"] == data["survey_no"]) &
        (df["owner_name"] == data["owner_name"]) &
        (df["mobile"].astype(str) == str(data["mobile"]))
    ]

    return not match.empty