import csv
import os
import random
import uuid
from datetime import datetime, timedelta

def generate_fast_samples():
    print("Fast-populating all modules with comprehensive demo data...")
    
    # Constants
    OWNER_NAMES = ["BALAKUMARAN M", "Srinivasan R", "Meera K", "Anand G"]
    USER_NAMES = ["User Demo 1", "Arun Kumar", "Priya S"]
    DISTRICTS = ["Salem", "Trichy", "Coimbatore", "Madurai", "Erode", "Thanjavur"]
    LAND_TYPES = ["Agricultural", "Residential", "Commercial", "Industrial"]
    STATUS_FLOWS = ["Pending Owner Review", "Owner Accepted", "Authority Verified", "Payment Done", "Ownership Transferred"]
    
    # 1. GENERATE USER IDENTITIES
    os.makedirs("data/registered", exist_ok=True)
    userorg_file = "data/registered/userorg.csv"
    identities = [
        {"full_name": "BALAKUMARAN M", "mobile": "7695980064", "address": "141/A Agani street", "email": "balakumarancse2022@gmail.com", "password": "password123"},
        {"full_name": "Srinivasan R", "mobile": "9845512345", "address": "Mylapore, Chennai", "email": "srini@demo.com", "password": "password123"},
        {"full_name": "Meera K", "mobile": "9122334455", "address": "RS Puram, Coimbatore", "email": "meera@demo.com", "password": "password123"}
    ]
    with open(userorg_file, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=identities[0].keys())
        writer.writeheader()
        writer.writerows(identities)
    print("-> User Identities OK")

    # 2. GENERATE LIVE LANDS (Marketplace)
    live_lands_file = "data/registered/live_lands.csv"
    lands = []
    for i in range(15):
        land_id = f"LND-{str(uuid.uuid4())[:8].upper()}"
        lands.append({
            "land_id": land_id,
            "survey_no": f"{100 + i}/B",
            "patta_no": f"TN-PATTA-{5000 + i}",
            "owner_name": random.choice(OWNER_NAMES),
            "village": f"Village-{random.randint(1, 30)}",
            "taluk": f"Taluk-{random.choice(['North', 'South', 'East'])}",
            "district": random.choice(DISTRICTS),
            "area": str(round(random.uniform(0.5, 12.0), 2)),
            "land_type": random.choice(LAND_TYPES),
            "market_price": str(random.randint(400000, 8000000)),
            "description": "Premium property with clear titles and verification.",
            "status": "Active",
            "date_added": (datetime.now() - timedelta(days=random.randint(1, 30))).strftime("%Y-%m-%d %H:%M:%S")
        })
    with open(live_lands_file, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=lands[0].keys())
        writer.writeheader()
        writer.writerows(lands)
    print("-> Marketplace Assets OK")

    # 3. GENERATE BUYER REQUESTS (Sales Pipeline)
    buy_requests_file = "data/registered/buy_requests.csv"
    requests = []
    for i in range(12):
        target_land = random.choice(lands)
        requests.append({
            "req_id": f"REQ-{str(uuid.uuid4())[:8].upper()}",
            "land_id": target_land["land_id"],
            "buyer_name": random.choice(USER_NAMES),
            "owner_name": target_land["owner_name"],
            "requested_acres": str(round(float(target_land["area"]) / 2, 2)),
            "date1": "2026-03-25",
            "date2": "2026-03-26",
            "date3": "2026-03-27",
            "status": random.choice(STATUS_FLOWS),
            "submission_date": datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        })
    with open(buy_requests_file, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=requests[0].keys())
        writer.writeheader()
        writer.writerows(requests)
    print("-> Purchase Requests OK")

    # 4. GENERATE PATTA SUBDIVISION REQUESTS
    patta_requests_file = "data/registered/patta_requests.csv"
    patta_reqs = []
    for i in range(8):
        patta_reqs.append({
            "request_id": f"SUB-{str(uuid.uuid4())[:8].upper()}",
            "owner_name": random.choice(OWNER_NAMES),
            "patta_number": f"LEGACY-TN-{random.randint(1000, 9999)}",
            "total_acres": "10.0",
            "requested_acres": "3.5",
            "status": random.choice(["Submitted", "Under Process", "Approved"]),
            "request_date": datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        })
    with open(patta_requests_file, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=patta_reqs[0].keys())
        writer.writeheader()
        writer.writerows(patta_reqs)
    print("-> Patta Subdivisions OK")

    print("\nDONE: System is fully populated with demo data.")

if __name__ == "__main__":
    generate_fast_samples()
