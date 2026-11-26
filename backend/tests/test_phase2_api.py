# Med-Edge Phase 2 API tests: register/KYC uploads, login lockout, orders ledger, private ledger,
# KYC admin decisions + private files, locked/Pro product views, compare/samples, admin RBAC, plans.
import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from bson import ObjectId
from dotenv import dotenv_values
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
ADMIN = {"email": "admin@med-edge.in", "password": "Admin@123"}
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
JPG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
_env = dotenv_values("/app/backend/.env")
mdb = MongoClient(_env["MONGO_URL"])[_env["DB_NAME"]]
CREATED = {"users": [], "orders": [], "samples": []}


def files(dl=("dl.pdf", PDF, "application/pdf"), gst=("gst.png", PNG, "image/png"), ima=("ima.jpg", JPG, "image/jpeg")):
    return {"drug_license": dl, "gst_doc": gst, "ima_reg": ima}


def register(prefix, **kw):
    email = f"test_{prefix}_{uuid.uuid4().hex[:8]}@example.com"
    data = {"full_name": f"TEST_{prefix}", "clinic_or_firm_name": f"TEST_{prefix} Clinic", "email": email,
            "phone": "9876500001", "password": "Test@1234"}
    r = requests.post(f"{BASE_URL}/api/auth/register", data=data, files=kw.get("f") or files(), timeout=60)
    if r.status_code == 201:
        CREATED["users"].append(r.json()["user"]["id"])
    return r, email


def H(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for uid in CREATED["users"]:
        mdb.users.delete_one({"_id": ObjectId(uid)})
        mdb.files.delete_many({"owner_id": uid})
    for oid in CREATED["orders"]:
        mdb.orders_ledger.delete_one({"_id": ObjectId(oid)})
    for sid in CREATED["samples"]:
        mdb.sample_requisitions.delete_one({"_id": ObjectId(sid)})


@pytest.fixture(scope="module")
def admin():
    r = requests.post(f"{BASE_URL}/api/auth/login", json=ADMIN)
    assert r.status_code == 200
    return r.json()["token"]


@pytest.fixture(scope="module")
def user_a():
    r, email = register("ua")
    assert r.status_code == 201, r.text
    return {**r.json(), "email": email}


@pytest.fixture(scope="module")
def user_b():
    r, email = register("ub")
    assert r.status_code == 201, r.text
    return {**r.json(), "email": email}


@pytest.fixture(scope="module")
def product():
    items = requests.get(f"{BASE_URL}/api/products", params={"page_size": 100}).json()["items"]
    subs = {}
    for p in items:
        subs.setdefault(p["sub_category"], []).append(p)
    group = max(subs.values(), key=len)
    return group[0]


def order_payload(pid, qty=2):
    return {"buyer_name": "TEST_buyer", "clinic_or_firm_name": "TEST_firm", "city": "Pune",
            "delivery_pin_code": "411001", "phone": "9876500001", "items": [{"product_id": pid, "quantity": qty}]}


# ---------- Register / login ----------
class TestRegisterLogin:
    def test_register_defaults(self, user_a):
        u = user_a["user"]
        assert u["role"] == "free_user" and u["kyc_status"] == "pending" and u["is_pro"] is False
        assert "password_hash" not in u
        assert all(u[k].startswith("/api/files/") for k in ("drug_license_url", "gst_doc_url", "ima_reg_url"))

    @pytest.mark.parametrize("bad", [
        {"dl": ("dl.txt", b"hello", "text/plain")},
        {"dl": ("dl.pdf", b"%PDF" + b"0" * (5 * 1024 * 1024 + 10), "application/pdf")},
        {"dl": ("dl.pdf", PNG, "application/pdf")},
        {"dl": ("dl.pdf", b"", "application/pdf")},
    ])
    def test_register_bad_file(self, bad):
        r, email = register("bad", f=files(**bad))
        assert r.status_code in (400, 413), r.text
        assert mdb.users.find_one({"email": email}) is None

    def test_register_duplicate(self, user_a):
        r = requests.post(f"{BASE_URL}/api/auth/register", files=files(), data={
            "full_name": "TEST_dup", "clinic_or_firm_name": "TEST", "email": user_a["email"].upper(),
            "phone": "9876500001", "password": "Test@1234"})
        assert r.status_code == 409

    def test_login_me(self, user_a):
        r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": user_a["email"], "password": "Test@1234"})
        assert r.status_code == 200
        me = requests.get(f"{BASE_URL}/api/auth/me", headers=H(r.json()["token"])).json()
        assert me["email"] == user_a["email"]
        assert requests.get(f"{BASE_URL}/api/auth/me").status_code == 401

    def test_lockout(self):
        r, email = register("lock")
        assert r.status_code == 201
        for _ in range(5):
            assert requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": "nope1234"}).status_code == 401
        r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": "Test@1234"})
        assert r.status_code == 429


# ---------- Orders + private ledger ----------
class TestOrdersLedger:
    def test_guest_order(self, admin, product):
        r = requests.post(f"{BASE_URL}/api/orders", json=order_payload(product["id"]))
        assert r.status_code == 201
        d = r.json()
        CREATED["orders"].append(d["id"])
        assert d["order_reference_no"].startswith("MED-") and d["linked_to_account"] is False
        o = mdb.orders_ledger.find_one({"_id": ObjectId(d["id"])})
        assert o["user_id"] is None and o["approval_status"] == "pending_approval"

    def test_ledger_flow(self, admin, user_a, user_b, product):
        ta, tb = user_a["token"], user_b["token"]
        refs = []
        for qty in (2, 3, 1):
            r = requests.post(f"{BASE_URL}/api/orders", json=order_payload(product["id"], qty), headers=H(ta))
            assert r.status_code == 201 and r.json()["linked_to_account"] is True
            CREATED["orders"].append(r.json()["id"])
            refs.append(r.json())
        led = requests.get(f"{BASE_URL}/api/my-ledger", headers=H(ta)).json()
        assert led["summary"]["approved_orders"] == 0 and led["summary"]["pending_orders"] == 3 and led["ledger"] == []
        # isolation
        assert requests.get(f"{BASE_URL}/api/my-ledger", params={"user_id": user_a["user"]["id"]}, headers=H(tb)).status_code == 403
        assert requests.get(f"{BASE_URL}/api/my-ledger", params={"user_id": user_a["user"]["id"]}, headers=H(ta)).status_code == 200
        assert requests.get(f"{BASE_URL}/api/my-ledger").status_code == 401
        lb = requests.get(f"{BASE_URL}/api/my-ledger", headers=H(tb)).json()
        assert lb["pending"] == [] and lb["ledger"] == []
        # approve two, reject one
        assert requests.post(f"{BASE_URL}/api/admin/orders/{refs[0]['id']}/approve", json={}, headers=H(admin)).status_code == 200
        time.sleep(0.05)
        assert requests.post(f"{BASE_URL}/api/admin/orders/{refs[1]['id']}/approve", json={}, headers=H(admin)).status_code == 200
        assert requests.post(f"{BASE_URL}/api/admin/orders/{refs[2]['id']}/reject", json={"admin_note": "TEST"}, headers=H(admin)).status_code == 200
        assert requests.post(f"{BASE_URL}/api/admin/orders/{refs[0]['id']}/approve", json={}, headers=H(admin)).status_code == 409
        led = requests.get(f"{BASE_URL}/api/my-ledger", headers=H(ta)).json()
        detail = requests.get(f"{BASE_URL}/api/products/{product['id']}", headers=H(admin)).json()
        unit = detail["net_landing_price"]
        assert [r["sequence"] for r in led["ledger"]] == [1, 2]
        assert led["ledger"][0]["total_amount"] == pytest.approx(unit * 2, abs=0.02)
        assert led["ledger"][1]["running_total"] == pytest.approx(unit * 5, abs=0.05)
        assert led["summary"]["approved_quantity"] == 5 and led["summary"]["pending_orders"] == 0
        assert len(led["rejected"]) == 1 and led["rejected"][0]["admin_note"] == "TEST"
        assert led["scheme"]["orders_done"] == 2
        # admin can view client ledger
        al = requests.get(f"{BASE_URL}/api/admin/users/{user_a['user']['id']}/ledger", headers=H(admin)).json()
        assert al["summary"]["approved_orders"] == 2


# ---------- KYC + private files ----------
class TestKyc:
    def test_files_access(self, admin, user_a, user_b):
        fid = user_a["user"]["drug_license_url"].rsplit("/", 1)[-1]
        r = requests.get(f"{BASE_URL}/api/files/{fid}", headers=H(user_a["token"]))
        assert r.status_code == 200 and r.content.startswith(b"%PDF")
        assert requests.get(f"{BASE_URL}/api/files/{fid}", headers=H(admin)).status_code == 200
        assert requests.get(f"{BASE_URL}/api/files/{fid}", headers=H(user_b["token"])).status_code == 404
        assert requests.get(f"{BASE_URL}/api/files/{fid}").status_code == 401

    def test_reupload_requires_rejected(self, user_b):
        r = requests.post(f"{BASE_URL}/api/auth/kyc-documents", headers=H(user_b["token"]),
                          files={"gst_doc": ("g.png", PNG, "image/png")})
        assert r.status_code == 400

    def test_reject_without_remarks_refused(self, admin, user_b):
        r = requests.post(f"{BASE_URL}/api/admin/users/{user_b['user']['id']}/kyc", headers=H(admin),
                          json={"kyc_status": "rejected", "admin_remarks": ""})
        assert r.status_code in (400, 422), "server accepts KYC rejection without remarks"

    def test_reject_and_reupload(self, admin, user_b):
        r = requests.post(f"{BASE_URL}/api/admin/users/{user_b['user']['id']}/kyc", headers=H(admin),
                          json={"kyc_status": "rejected", "admin_remarks": "TEST blurry GST"})
        assert r.status_code == 200 and r.json()["kyc_status"] == "rejected"
        me = requests.get(f"{BASE_URL}/api/auth/me", headers=H(user_b["token"])).json()
        assert me["kyc_status"] == "rejected" and me["admin_remarks"] == "TEST blurry GST"
        bad = requests.post(f"{BASE_URL}/api/auth/kyc-documents", headers=H(user_b["token"]),
                            files={"gst_doc": ("g.exe", b"MZ", "application/octet-stream")})
        assert bad.status_code == 400
        r = requests.post(f"{BASE_URL}/api/auth/kyc-documents", headers=H(user_b["token"]),
                          files={"gst_doc": ("g.png", PNG, "image/png")})
        assert r.status_code == 200 and r.json()["kyc_status"] == "pending"
        assert r.json()["gst_doc_url"] != user_b["user"]["gst_doc_url"]

    def test_admin_users_list(self, admin, user_a):
        r = requests.get(f"{BASE_URL}/api/admin/users", params={"q": user_a["email"]}, headers=H(admin))
        assert r.status_code == 200 and r.json()["items"][0]["email"] == user_a["email"]
        assert "password_hash" not in r.json()["items"][0]


# ---------- Locked vs Pro product view ----------
class TestProView:
    def test_locked_guest_and_free(self, user_a, product):
        for h in ({}, H(user_a["token"])):
            d = requests.get(f"{BASE_URL}/api/products/{product['id']}", headers=h).json()
            assert d["locked"] is True
            for f in ("supply_price", "net_landing_price", "image_url_2", "suture_profile_details", "comparison_specs_json"):
                assert f not in d
        assert requests.get(f"{BASE_URL}/api/products/{product['id']}/similar", headers=H(user_a["token"])).status_code == 403
        assert requests.get(f"{BASE_URL}/api/products/{product['id']}/similar").status_code == 401
        assert requests.post(f"{BASE_URL}/api/sample-requisitions", headers=H(user_a["token"]), json={
            "product_id": product["id"], "hospital_name": "x", "buyer_name": "x", "phone": "9876500001", "required_qty": 1}).status_code == 403

    def test_pro_full_view(self, admin, user_a, product):
        exp = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
        mdb.users.update_one({"_id": ObjectId(user_a["user"]["id"])},
                             {"$set": {"role": "pro_user", "kyc_status": "verified", "pro_expires_at": exp}})
        t = user_a["token"]
        me = requests.get(f"{BASE_URL}/api/auth/me", headers=H(t)).json()
        assert me["is_pro"] is True and me["effective_role"] == "pro_user"
        d = requests.get(f"{BASE_URL}/api/products/{product['id']}", headers=H(t)).json()
        assert d["locked"] is False and "supply_price" in d
        assert d["net_landing_price"] == pytest.approx(d["supply_price"] * (1 + d["tax_percentage"] / 100), abs=0.01)
        sim = requests.get(f"{BASE_URL}/api/products/{product['id']}/similar", headers=H(t)).json()
        assert all(s["id"] != product["id"] for s in sim)
        if sim:
            cmp_ = requests.get(f"{BASE_URL}/api/compare", params=[("ids", product["id"]), ("ids", sim[0]["id"])], headers=H(t))
            assert cmp_.status_code == 200 and len(cmp_.json()) == 2 and "net_landing_price" in cmp_.json()[0]
        r = requests.post(f"{BASE_URL}/api/sample-requisitions", headers=H(t), json={
            "product_id": product["id"], "hospital_name": "TEST_Hospital", "buyer_name": "TEST_b",
            "phone": "9876500001", "required_qty": 2})
        assert r.status_code == 201
        sid = r.json()["id"]
        CREATED["samples"].append(sid)
        items = requests.get(f"{BASE_URL}/api/admin/samples", headers=H(admin)).json()["items"]
        assert any(s["id"] == sid and s["product_name"] == product["product_name"] for s in items)
        assert requests.post(f"{BASE_URL}/api/admin/samples/{sid}/status", json={"status": "dispatched"}, headers=H(admin)).status_code == 200
        assert mdb.sample_requisitions.find_one({"_id": ObjectId(sid)})["status"] == "dispatched"

    def test_naive_expiry_no_500(self, user_a, product):
        mdb.users.update_one({"_id": ObjectId(user_a["user"]["id"])}, {"$set": {"pro_expires_at": "2030-01-01T00:00:00"}})
        r = requests.get(f"{BASE_URL}/api/auth/me", headers=H(user_a["token"]))
        assert r.status_code == 200, "naive pro_expires_at (no tz) causes 500"

    def test_expired_pro_locked(self, user_a, product):
        past = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        mdb.users.update_one({"_id": ObjectId(user_a["user"]["id"])}, {"$set": {"pro_expires_at": past}})
        me = requests.get(f"{BASE_URL}/api/auth/me", headers=H(user_a["token"])).json()
        assert me["is_pro"] is False and me["effective_role"] == "free_user"
        assert requests.get(f"{BASE_URL}/api/products/{product['id']}", headers=H(user_a["token"])).json()["locked"] is True


# ---------- Admin RBAC + plans ----------
class TestAdminPlans:
    @pytest.mark.parametrize("method,path", [("get", "/api/admin/products"), ("get", "/api/admin/orders"),
                                             ("get", "/api/admin/users"), ("get", "/api/admin/samples"),
                                             ("put", "/api/admin/settings")])
    def test_non_admin_403(self, user_b, method, path):
        r = getattr(requests, method)(f"{BASE_URL}{path}", headers=H(user_b["token"]), json={})
        assert r.status_code == 403

    def test_plans_and_payments(self, admin, user_b):
        try:
            p = requests.get(f"{BASE_URL}/api/subscription/plans").json()
            assert isinstance(p["payments_enabled"], bool) and {x["id"] for x in p["plans"]} == {"monthly", "annual"}
            r = requests.put(f"{BASE_URL}/api/admin/settings", headers=H(admin), json={"monthly_price": 0, "annual_enabled": False,
                             "active_scheme_title": "TEST Scheme", "target_order_sequence_count": 3})
            assert r.status_code == 200
            assert requests.get(f"{BASE_URL}/api/subscription/plans").json()["plans"] == []
            assert requests.get(f"{BASE_URL}/api/my-ledger", headers=H(user_b["token"])).json()["scheme"]["title"] == "TEST Scheme"
            requests.put(f"{BASE_URL}/api/admin/settings", headers=H(admin), json={"monthly_price": 499, "annual_enabled": True})
            # pending KYC -> 403, verified -> 503 (no keys)
            assert requests.post(f"{BASE_URL}/api/subscription/create-order", json={"plan": "monthly"}, headers=H(user_b["token"])).status_code == 403
            # verified -> Razorpay order creation (keys configured now) is not exercised to avoid real orders
        finally:
            requests.put(f"{BASE_URL}/api/admin/settings", headers=H(admin), json={
                "active_scheme_title": "Annual Volume Partner Scheme",
                "target_volume_amount": 500000, "target_order_sequence_count": 10, "monthly_price": 499,
                "annual_price": 2999, "monthly_enabled": True, "annual_enabled": True})
