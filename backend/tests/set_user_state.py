# Test helper: set kyc/role/pro state of a TEST user by email. Usage: python set_user_state.py email kyc role days|none
import sys
from datetime import datetime, timedelta, timezone

from dotenv import dotenv_values
from pymongo import MongoClient

env = dotenv_values("/app/backend/.env")
db = MongoClient(env["MONGO_URL"])[env["DB_NAME"]]
email, kyc, role, days = sys.argv[1:5]
assert email.startswith("test_"), "only test users"
exp = None if days == "none" else (datetime.now(timezone.utc) + timedelta(days=int(days))).isoformat()
r = db.users.update_one({"email": email}, {"$set": {"kyc_status": kyc, "role": role, "pro_expires_at": exp,
                                                    "pro_plan": "monthly" if exp else ""}})
print("matched", r.matched_count)
