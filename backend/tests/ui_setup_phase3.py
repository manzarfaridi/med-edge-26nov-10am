# Test helper: create TEST users for Phase 3 UI checks. `python ui_setup_phase3.py setup` -> /tmp/ui_p3.json; `cleanup` removes them.
import json
import os
import sys
import uuid

import requests
from bson import ObjectId
from dotenv import dotenv_values
from pymongo import MongoClient

BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
env = dotenv_values("/app/backend/.env")
db = MongoClient(env["MONGO_URL"])[env["DB_NAME"]]
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"
OUT = "/tmp/ui_p3.json"


def reg(prefix):
    email = f"test_{prefix}_{uuid.uuid4().hex[:6]}@example.com"
    f = {k: (f"{k}.pdf", PDF, "application/pdf") for k in ("drug_license", "gst_doc", "ima_reg")}
    r = requests.post(f"{BASE}/api/auth/register", files=f, data={
        "full_name": f"TEST_{prefix}", "clinic_or_firm_name": f"TEST_{prefix} Clinic", "email": email,
        "phone": "9876500003", "password": "Test@1234"}, timeout=60)
    r.raise_for_status()
    return {"email": email, "token": r.json()["token"], "id": r.json()["user"]["id"]}


if sys.argv[1] == "setup":
    data = {"v": reg("uiv"), "p": reg("uip"), "orders": []}
    json.dump(data, open(OUT, "w"))
    print(json.dumps(data))
else:
    data = json.load(open(OUT))
    uids = [data["v"]["id"], data["p"]["id"]] + data.get("extra_users", [])
    for uid in uids:
        db.users.delete_one({"_id": ObjectId(uid), "email": {"$regex": "^test_"}})
        db.files.delete_many({"owner_id": uid})
        db.notifications.delete_many({"user_id": uid})
        db.sample_requisitions.delete_many({"user_id": uid})
        print("orders", db.orders_ledger.delete_many({"user_id": uid}).deleted_count)
    for ref in data.get("guest_refs", []):
        print("guest", ref, db.orders_ledger.delete_one({"order_reference_no": ref, "buyer_name": {"$regex": "^TEST"}}).deleted_count)
