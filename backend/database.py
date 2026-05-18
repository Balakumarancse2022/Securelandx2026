import sqlite3
import os

DB_PATH = "instance/securelandx.db"

os.makedirs("instance", exist_ok=True)

conn = sqlite3.connect(DB_PATH)
cursor = conn.cursor()

cursor.execute("""
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT,
    mobile TEXT,
    address TEXT,
    email TEXT,
    password TEXT
)
""")

conn.commit()
conn.close()

print("✅ Users table created successfully")