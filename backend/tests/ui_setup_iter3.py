# Test helper (iteration 3): setup -> TEST users v (KYC verified, 1 approved order) and p (KYC rejected) in /tmp/ui_p3.json
import json
import os
import subprocess
import sys

import requests

BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
subprocess.run([sys.executable, "/app/backend/tests/ui_setup_phase3.py", "setup"], check=True, capture_output=True)
data = json.load(open("/tmp/ui_p3.json"))
adm = requests.post(f"{BASE}/api/auth/login", json={"email": "admin@med-edge.in", "password": "Admin@123"}).json()["token"]
H = {"Authorization": f"Bearer {adm}"}
requests.post(f"{BASE}/api/admin/users/{data['v']['id']}/kyc", headers=H, json={"kyc_status": "verified", "admin_remarks": ""}).raise_for_status()
requests.post(f"{BASE}/api/admin/users/{data['p']['id']}/kyc", headers=H, json={"kyc_status": "rejected", "admin_remarks": "TEST blurry"}).raise_for_status()
pid = requests.get(f"{BASE}/api/products", params={"page_size": 5}).json()["items"][0]["id"]
data["pid"] = pid
o = requests.post(f"{BASE}/api/orders", headers={"Authorization": f"Bearer {data['v']['token']}"}, json={
    "buyer_name": "TEST_buyer", "clinic_or_firm_name": "TEST_firm", "city": "Pune", "delivery_pin_code": "411001", "phone": "9876500003",
    "items": [{"product_id": pid, "quantity": 2}]})
o.raise_for_status()
data["order_ref"] = o.json()["order_reference_no"]
data["order_id"] = o.json()["id"]
json.dump(data, open("/tmp/ui_p3.json", "w"))
print(json.dumps({k: (v if k not in ("v", "p") else {"email": v["email"], "id": v["id"]}) for k, v in data.items()}))
