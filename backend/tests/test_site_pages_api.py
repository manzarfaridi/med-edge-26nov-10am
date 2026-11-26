# Med-Edge Phase 3B API tests: partner brands (public list + admin CRUD), contact inquiries
# (create + admin list/status), KYC-verified client reviews (403/409/pending/approve/reject/delete).
import os
import uuid

import pytest
import requests
from bson import ObjectId
from dotenv import dotenv_values
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
ADMIN = {"email": "admin@med-edge.in", "password": "Admin@123"}
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"
_env = dotenv_values("/app/backend/.env")
mdb = MongoClient(_env["MONGO_URL"])[_env["DB_NAME"]]
CREATED = {"users": [], "brands": [], "inquiries": [], "reviews": []}


def H(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture(scope="module")
def admin():
    r = requests.post(f"{BASE_URL}/api/auth/login", json=ADMIN)
    assert r.status_code == 200
    return r.json()["token"]


@pytest.fixture(scope="module", autouse=True)
def cleanup(admin):
    yield
    for uid in CREATED["users"]:
        mdb.users.delete_one({"_id": ObjectId(uid)})
        mdb.files.delete_many({"owner_id": uid})
        mdb.notifications.delete_many({"user_id": uid})
        mdb.client_reviews.delete_many({"user_id": uid})
    for bid in CREATED["brands"]:
        mdb.brands.delete_one({"_id": ObjectId(bid)})
    for iid in CREATED["inquiries"]:
        mdb.contact_inquiries.delete_one({"_id": ObjectId(iid)})
    for rid in CREATED["reviews"]:
        mdb.client_reviews.delete_one({"_id": ObjectId(rid)})


def register(prefix):
    email = f"test_{prefix}_{uuid.uuid4().hex[:8]}@example.com"
    data = {"full_name": f"TEST_{prefix}", "clinic_or_firm_name": f"TEST_{prefix} Clinic", "email": email,
            "phone": "9876500003", "password": "Test@1234"}
    f = {k: (f"{k}.pdf", PDF, "application/pdf") for k in ("drug_license", "gst_doc", "ima_reg")}
    r = requests.post(f"{BASE_URL}/api/auth/register", data=data, files=f, timeout=60)
    assert r.status_code == 201, r.text
    CREATED["users"].append(r.json()["user"]["id"])
    return r.json()


REVIEW = {"reviewer_name": "TEST_Dr Rev", "hospital_name": "TEST_Hosp", "city": "Gaya", "rating": 4,
          "review_text": "TEST_ good sutures and fast approval."}


class TestBrands:
    def test_seeded_brands(self):
        r = requests.get(f"{BASE_URL}/api/brands")
        assert r.status_code == 200
        names = {b["name"] for b in r.json()}
        assert {"Aesculap", "B. Braun", "Ethicon", "Synthes"} <= names
        assert all("_id" not in b and b["authorization_status"] in ("authorized", "partner") for b in r.json())

    def test_brand_crud(self, admin):
        body = {"name": "TEST_Brand", "categories": ["Sutures"], "authorization_status": "authorized", "description": "x"}
        assert requests.post(f"{BASE_URL}/api/admin/brands", json=body).status_code == 401
        c = requests.post(f"{BASE_URL}/api/admin/brands", json=body, headers=H(admin))
        assert c.status_code == 201
        bid = c.json()["id"]
        CREATED["brands"].append(bid)
        assert any(b["id"] == bid for b in requests.get(f"{BASE_URL}/api/brands").json())
        u = requests.put(f"{BASE_URL}/api/admin/brands/{bid}", json={**body, "name": "TEST_Brand2", "authorization_status": "partner"}, headers=H(admin))
        assert u.status_code == 200 and u.json()["name"] == "TEST_Brand2" and u.json()["authorization_status"] == "partner"
        bad = requests.post(f"{BASE_URL}/api/admin/brands", json={**body, "logo_url": "javascript:alert(1)"}, headers=H(admin))
        assert bad.status_code == 422
        d = requests.delete(f"{BASE_URL}/api/admin/brands/{bid}", headers=H(admin))
        assert d.status_code == 200
        assert requests.delete(f"{BASE_URL}/api/admin/brands/{bid}", headers=H(admin)).status_code == 404
        assert requests.put(f"{BASE_URL}/api/admin/brands/bad", json=body, headers=H(admin)).status_code == 404

    def test_company_filter(self):
        r = requests.get(f"{BASE_URL}/api/products", params={"company": "Ethicon", "page_size": 100})
        assert r.status_code == 200
        items = r.json()["items"]
        assert items and all(p["company_name"] == "Ethicon" for p in items)


class TestInquiries:
    def test_create_and_admin(self, admin):
        body = {"name": "TEST_Inq", "organization": "TEST_Org", "inquiry_type": "hospital", "phone": "9876500003",
                "email": "test_inq@example.com", "city": "Gaya", "message": "TEST_ need sutures quote"}
        r = requests.post(f"{BASE_URL}/api/contact-inquiries", json=body)
        assert r.status_code == 201
        iid = r.json()["id"]
        CREATED["inquiries"].append(iid)
        assert requests.post(f"{BASE_URL}/api/contact-inquiries", json={**body, "email": "bad"}).status_code == 400
        assert requests.post(f"{BASE_URL}/api/contact-inquiries", json={**body, "inquiry_type": "x"}).status_code == 422
        assert requests.get(f"{BASE_URL}/api/admin/inquiries").status_code == 401
        lst = requests.get(f"{BASE_URL}/api/admin/inquiries", headers=H(admin)).json()
        hit = [i for i in lst["items"] if i["id"] == iid]
        assert hit and hit[0]["status"] == "new" and hit[0]["organization"] == "TEST_Org"
        s = requests.post(f"{BASE_URL}/api/admin/inquiries/{iid}/status", json={"status": "resolved"}, headers=H(admin))
        assert s.status_code == 200
        assert requests.post(f"{BASE_URL}/api/admin/inquiries/{iid}/status", json={"status": "zzz"}, headers=H(admin)).status_code == 422
        lst = requests.get(f"{BASE_URL}/api/admin/inquiries", headers=H(admin)).json()
        assert [i for i in lst["items"] if i["id"] == iid][0]["status"] == "resolved"


class TestReviews:
    def test_public_reviews(self):
        r = requests.get(f"{BASE_URL}/api/reviews").json()
        assert r["count"] >= 4 and sum(1 for i in r["items"] if i["is_sample"]) >= 4
        assert set(r["distribution"].keys()) == {"5", "4", "3", "2", "1"}
        assert all("user_id" not in i for i in r["items"])

    def test_review_rules(self, admin):
        assert requests.post(f"{BASE_URL}/api/reviews", json=REVIEW).status_code == 401
        u = register("rev")
        t, uid = u["token"], u["user"]["id"]
        assert requests.post(f"{BASE_URL}/api/reviews", json=REVIEW, headers=H(t)).status_code == 403
        requests.post(f"{BASE_URL}/api/admin/users/{uid}/kyc", headers=H(admin), json={"kyc_status": "verified", "admin_remarks": ""})
        assert requests.post(f"{BASE_URL}/api/reviews", json={**REVIEW, "rating": 6}, headers=H(t)).status_code == 422
        r = requests.post(f"{BASE_URL}/api/reviews", json=REVIEW, headers=H(t))
        assert r.status_code == 201 and r.json()["approval_status"] == "pending"
        rid = r.json()["id"]
        CREATED["reviews"].append(rid)
        assert requests.post(f"{BASE_URL}/api/reviews", json=REVIEW, headers=H(t)).status_code == 409
        pub = requests.get(f"{BASE_URL}/api/reviews").json()
        assert rid not in [i["id"] for i in pub["items"]]
        pend = requests.get(f"{BASE_URL}/api/admin/reviews", params={"status": "pending"}, headers=H(admin)).json()
        assert rid in [i["id"] for i in pend]
        before = pub["count"]
        a = requests.post(f"{BASE_URL}/api/admin/reviews/{rid}/status", json={"status": "approved"}, headers=H(admin))
        assert a.status_code == 200
        pub = requests.get(f"{BASE_URL}/api/reviews").json()
        assert rid in [i["id"] for i in pub["items"]] and pub["count"] == before + 1
        # after approval a new review is allowed again
        r2 = requests.post(f"{BASE_URL}/api/reviews", json=REVIEW, headers=H(t))
        assert r2.status_code == 201
        CREATED["reviews"].append(r2.json()["id"])
        rj = requests.post(f"{BASE_URL}/api/admin/reviews/{r2.json()['id']}/status", json={"status": "rejected"}, headers=H(admin))
        assert rj.status_code == 200
        assert r2.json()["id"] not in [i["id"] for i in requests.get(f"{BASE_URL}/api/reviews").json()["items"]]
        assert requests.delete(f"{BASE_URL}/api/admin/reviews/{rid}", headers=H(admin)).status_code == 200
        assert requests.delete(f"{BASE_URL}/api/admin/reviews/{rid}", headers=H(admin)).status_code == 404
        assert requests.post(f"{BASE_URL}/api/admin/reviews/{rid}/status", json={"status": "bogus"}, headers=H(admin)).status_code == 422
