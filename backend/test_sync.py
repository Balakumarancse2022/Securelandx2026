import pandas as pd
import csv
import os

land_db = "data/predefined/land_records.csv"
if os.path.exists(land_db):
    try:
        df = pd.read_csv(land_db, nrows=15)
        print(f"Found {len(df)} land records")
        for index, row in df.iterrows():
            print(f"Syncing {row.get('Land Record ID')}")
    except Exception as e:
        print(f"Error: {e}")
else:
    print("Land DB not found")

auth_db = "data/predefined/authority_dataset.csv"
if os.path.exists(auth_db):
    with open(auth_db, 'r', encoding='utf-8') as f:
        reader = csv.DictReader(f)
        count = 0
        for row in reader:
            count += 1
        print(f"Found {count} authority records")
else:
    print("Auth DB not found")
