from PIL import Image
import base64
import requests
import os
import pandas as pd
import re

DATASET_PATH = "data/predefined/land_records.csv"

def extract_text_from_image(image_path):
    import json
    import urllib.request
    import urllib.error

    api_key = os.environ.get("MISTRAL_API_KEY", "8ghZ4fxnFcGA80jTA5YnqHG37GWwivZt")
    
    if isinstance(image_path, str):
        with open(image_path, "rb") as f:
            image_bytes = f.read()
    else:
        image_bytes = image_path.read()
        image_path.seek(0)

    encoded_string = base64.b64encode(image_bytes).decode('utf-8')
    url = "https://api.mistral.ai/v1/ocr"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json"
    }
    data = {
        "model": "mistral-ocr-latest",
        "document": {
            "type": "image_url",
            "image_url": f"data:image/jpeg;base64,{encoded_string}"
        }
    }
    
    try:
        req = urllib.request.Request(url, data=json.dumps(data).encode('utf-8'), headers=headers, method="POST")
        with urllib.request.urlopen(req, timeout=30) as response:
            result = json.loads(response.read().decode('utf-8'))
        
        text = ""
        for page in result.get("pages", []):
            text += page.get("markdown", "") + "\n"
        return text
    except urllib.error.HTTPError as e:
        err_msg = e.read().decode('utf-8')
        print(f"Mistral API HTTP error: {e.code} - {err_msg}")
        return ""
    except Exception as e:
        print("Mistral API error:", str(e))
        return ""

def extract_fields(text):
    text = text.replace("|", " ")
    def find(pattern):
        match = re.search(pattern, text)
        return match.group(1).strip() if match else None

    return {
        "record_id": find(r"Land Record ID\s*(?:SAMPLE-)?(TN-LAND-\d+)"),
        "district": find(r"District\s*([A-Za-z]+)"),
        "survey_no": find(r"Survey Number\s*([\d/]+)"),
        "owner_name": find(r"Owner Name\s*([A-Za-z0-9\.\s]+?)\s*(?:Owner|$)"),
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