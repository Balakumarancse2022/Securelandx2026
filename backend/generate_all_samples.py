import csv
import os
import random
from datetime import datetime, timedelta

def create_samples():
    print("Generating Sample Data for all modules...")

    # 1. LIVE LANDS (Marketplace)
    os.makedirs("data/registered", exist_ok=True)
    live_lands_file = "data/registered/live_lands.csv"
    owner_names = ["BALAKUMARAN M", "Owner-1", "Owner-2", "Owner-3", "Owner-4"]
    districts = ["Salem", "Trichy", "Erode", "Coimbatore"]
    
    live_lands = []
    for i in range(1, 11):
        land_id = f"LND-SAMPLE-{100+i}"
        live_lands.append({
            "land_id": land_id,
            "survey_no": f"{400+i}/A",
            "patta_no": f"TN-PATTA-{500+i}",
            "owner_name": random.choice(owner_names),
            "village": f"Village-{random.randint(1, 20)}",
            "taluk": f"Taluk-{random.choice(['A', 'B', 'C'])}",
            "district": random.choice(districts),
            "area": str(round(random.uniform(1.0, 10.0), 2)),
            "land_type": random.choice(["Agricultural", "Residential", "Commercial", "Dry Land"]),
            "market_price": str(random.randint(500000, 5000000)),
            "description": "Premium land asset verified via registry.",
            "status": "Active",
            "date_added": (datetime.now() - timedelta(days=random.randint(1, 10))).strftime("%Y-%m-%d %H:%M:%S")
        })

    with open(live_lands_file, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=live_lands[0].keys())
        writer.writeheader()
        writer.writerows(live_lands)
    print(f"Generated {len(live_lands)} Live Lands")

    # 2. BUY REQUESTS (Trade Module)
    buy_requests_file = "data/registered/buy_requests.csv"
    buyer_names = ["BALAKUMARAN M", "User-1", "User-2"]
    
    buy_reqs = []
    for i in range(1, 6):
        target_land = random.choice(live_lands)
        buy_reqs.append({
            "req_id": f"REQ-BUY-{200+i}",
            "land_id": target_land["land_id"],
            "buyer_name": random.choice(buyer_names),
            "owner_name": target_land["owner_name"],
            "requested_acres": str(round(float(target_land["area"]) / 2, 2)),
            "date1": "2026-03-20",
            "date2": "2026-03-22",
            "date3": "2026-03-25",
            "status": random.choice(["Pending Owner Review", "Owner Accepted", "Authority Verified", "Payment Done"]),
            "submission_date": datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        })

    with open(buy_requests_file, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=buy_reqs[0].keys())
        writer.writeheader()
        writer.writerows(buy_reqs)
    print(f"Generated {len(buy_reqs)} Buy Requests")

    # 3. PATTA REQUESTS (Subdivision Module)
    patta_requests_file = "data/registered/patta_requests.csv"
    patta_reqs = []
    for i in range(1, 6):
        patta_reqs.append({
            "request_id": f"REQ-PATTA-{300+i}",
            "owner_name": random.choice(owner_names),
            "patta_number": f"TN-LAND-000{i}",
            "total_acres": "10.0",
            "requested_acres": "2.0",
            "status": random.choice(["Submitted", "Under Process", "Approved", "Subdivision Generated"]),
            "request_date": datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        })

    with open(patta_requests_file, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=patta_reqs[0].keys())
        writer.writeheader()
        writer.writerows(patta_reqs)
    print(f"Generated {len(patta_reqs)} Patta Requests")

    # 4. IDENTITY USERS
    userorg_file = "data/registered/userorg.csv"
    identities = [
        {"full_name": "BALAKUMARAN M", "mobile": "7695980064", "address": "141/A Agani north street", "email": "balakumarancse2022@gmail.com", "password": "password123"},
        {"full_name": "Suresh Kumar", "mobile": "9876543210", "address": "Chennai, TN", "email": "suresh@gov.in", "password": "password123"},
        {"full_name": "Rajesh V", "mobile": "9000000001", "address": "Madurai, TN", "email": "rajesh@owner.com", "password": "password123"}
    ]
    with open(userorg_file, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=identities[0].keys())
        writer.writeheader()
        writer.writerows(identities)
    print(f"Generated {len(identities)} User Identities")

if __name__ == "__main__":
    create_samples()
