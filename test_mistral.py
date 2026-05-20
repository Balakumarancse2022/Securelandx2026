import sys
import os

sys.path.append(os.path.abspath(os.path.dirname(__file__)))

from backend.app import extract_text_from_image, extract_fields
from backend.ocr_engine import extract_fields as ocr_engine_extract_fields

def test_ocr():
    image_path = os.path.join(os.path.dirname(__file__), "backend", "uploads", "3e2e280f-73ab-400c-bf1f-7150b36062e7_SAMPLE-TN-LAND-0001.png")
    
    print(f"Extracting text from: {image_path}")
    text = extract_text_from_image(image_path)
    
    print("\n--- Extracted Fields (app.py) ---")
    data = extract_fields(text)
    print(data)

    print("\n--- Extracted Fields (ocr_engine.py) ---")
    data2 = ocr_engine_extract_fields(text)
    print(data2)

if __name__ == "__main__":
    test_ocr()
