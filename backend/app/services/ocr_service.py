import base64
import requests
import os

def extract_text(image_path: str) -> str:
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
        response = requests.post(url, headers=headers, json=data, timeout=30)
        response.raise_for_status()
        result = response.json()
        
        text = ""
        for page in result.get("pages", []):
            text += page.get("markdown", "") + "\n"
        return text
    except Exception as e:
        print("Mistral API error:", str(e))
        return ""