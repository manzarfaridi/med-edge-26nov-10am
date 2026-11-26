# Med-Edge Phase 3 API tests: auto-unlock when all paid plans hidden, status-alert notifications
# (order/KYC approve+reject, own-only, dismiss), scheme milestone flags. Restores settings at the end.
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
CREATED = {"users": [], "orders": []}
RESTORE = {"active_scheme_title": "Annual Volume Partner Scheme", "target_volume_amount": 500000,
           "target_order_sequence_count": 10, "monthly_price": 499, "annual_price": 2999,
           "monthly_enabled": True, "annual_enabled": True}


def H(t):
    return {"Authorization": f"Bearer {t}"}


def register(prefix):
    email = f"test_{prefix}_{uuid.uuid4().hex[:8]}@example.com"
    data = {"full_name": f"TEST_{prefix}", "clinic_or_firm_name": f"TEST_{prefix} Clinic", "email": email,
            "phone": "9876500002", "password": "Test@1234"}
    f = {k: (f"{k}.pdf", PDF, "application/pdf") for k in ("drug_license", "gst_doc", "ima_reg")}
    r = requests.post(f"{BASE_URL}/api/auth/register", data=data, files=f, timeout=60)
    assert r.status_code == 201, r.text
    CREATED["users"].append(r.json()["user"]["id"])
    return {**r.json(), "email": email}


@pytest.fixture(scope="module", autouse=True)
def cleanup(admin):
    yield
    requests.put(f"{BASE_URL}/api/admin/settings", json=RESTORE, headers=H(admin))
    for uid in CREATED["users"]:
        mdb.users.delete_one({"_id": ObjectId(uid)})
        mdb.files.delete_many({"owner_id": uid})
        mdb.notifications.delete_many({"user_id": uid})
        mdb.sample_requisitions.delete_many({"user_id": uid})
    for oid in CREATED["orders"]:
        mdb.orders_ledger.delete_one({"_id": ObjectId(oid)})


@pytest.fixture(scope="module")
def admin():
    r = requests.post(f"{BASE_URL}/api/auth/login", json=ADMIN)
    assert r.status_code == 200
    return r.json()["token"]


@pytest.fixture(scope="module")
def users():
    return {"v": register("p3v"), "p": register("p3p")}


@pytest.fixture(scope="module")
def product():
    items = requests.get(f"{BASE_URL}/api/products", params={"page_size": 100}).json()["items"]
    subs = {}
    for p in items:
        subs.setdefault(p["sub_category"], []).append(p)
    return max(subs.values(), key=len)[0]


def place(token, pid, qty=1):
    r = requests.post(f"{BASE_URL}/api/orders", headers=H(token), json={
        "buyer_name": "TEST_buyer", "clinic_or_firm_name": "TEST_firm", "city": "Pune", "delivery_pin_code": "411001", "phone": "9876500002",
        "items": [{"product_id": pid, "quantity": qty}]})
    assert r.status_code == 201, r.text
    CREATED["orders"].append(r.json()["id"])
    return r.json()


class TestPhase3:
    # KYC approve -> notification; auto-unlock when both plans hidden
    def test_kyc_verify_notification(self, admin, users):
        v = users["v"]
        r = requests.post(f"{BASE_URL}/api/admin/users/{v['user']['id']}/kyc", headers=H(admin),
                          json={"kyc_status": "verified", "admin_remarks": ""})
        assert r.status_code == 200 and r.json()["kyc_status"] == "verified"
        n = requests.get(f"{BASE_URL}/api/my-notifications", headers=H(v["token"])).json()
        assert any(x["kind"] == "kyc" and x["status"] == "verified" for x in n)
        other = requests.get(f"{BASE_URL}/api/my-notifications", headers=H(users["p"]["token"])).json()
        assert all(x["kind"] != "kyc" for x in other)

    def test_locked_with_plans_enabled(self, admin, users, product):
        requests.put(f"{BASE_URL}/api/admin/settings", json=RESTORE, headers=H(admin))
        r = requests.get(f"{BASE_URL}/api/products/{product['id']}", headers=H(users["v"]["token"])).json()
        assert r["locked"] is True and "supply_price" not in r

    def test_auto_unlock_all_plans_hidden(self, admin, users, product):
        s = requests.put(f"{BASE_URL}/api/admin/settings", headers=H(admin),
                         json={"monthly_enabled": False, "annual_enabled": False})
        assert s.status_code == 200
        t, pid = users["v"]["token"], product["id"]
        d = requests.get(f"{BASE_URL}/api/products/{pid}", headers=H(t)).json()
        assert d["locked"] is False and "supply_price" in d and "net_landing_price" in d
        assert requests.get(f"{BASE_URL}/api/products/{pid}/similar", headers=H(t)).status_code == 200
        assert requests.get(f"{BASE_URL}/api/compare", params={"ids": [pid]}, headers=H(t)).status_code == 200
        sr = requests.post(f"{BASE_URL}/api/sample-requisitions", headers=H(t), json={
            "product_id": pid, "hospital_name": "TEST_hosp", "buyer_name": "TEST", "phone": "9876500002",
            "required_qty": 1, "remarks": "TEST"})
        assert sr.status_code == 201, sr.text
        # pending user / guest still locked
        assert requests.get(f"{BASE_URL}/api/products/{pid}", headers=H(users["p"]["token"])).json()["locked"] is True
        assert requests.get(f"{BASE_URL}/api/products/{pid}").json()["locked"] is True
        assert requests.get(f"{BASE_URL}/api/products/{pid}/similar", headers=H(users["p"]["token"])).status_code == 403

    def test_auto_unlock_prices_zero(self, admin, users, product):
        requests.put(f"{BASE_URL}/api/admin/settings", headers=H(admin),
                     json={"monthly_enabled": True, "annual_enabled": True, "monthly_price": 0, "annual_price": 0})
        d = requests.get(f"{BASE_URL}/api/products/{product['id']}", headers=H(users["v"]["token"])).json()
        assert d["locked"] is False

    def test_one_plan_enabled_relocks(self, admin, users, product):
        requests.put(f"{BASE_URL}/api/admin/settings", headers=H(admin),
                     json={"monthly_price": 499, "annual_price": 0})
        d = requests.get(f"{BASE_URL}/api/products/{product['id']}", headers=H(users["v"]["token"])).json()
        assert d["locked"] is True
        requests.put(f"{BASE_URL}/api/admin/settings", json=RESTORE, headers=H(admin))
        d = requests.get(f"{BASE_URL}/api/products/{product['id']}", headers=H(users["v"]["token"])).json()
        assert d["locked"] is True

    # Order approve -> notification, milestone
    def test_order_approve_notification_and_milestone(self, admin, users, product):
        requests.put(f"{BASE_URL}/api/admin/settings", headers=H(admin), json={"target_order_sequence_count": 0})
        v = users["v"]
        o = place(v["token"], product["id"])
        led = requests.get(f"{BASE_URL}/api/my-ledger", headers=H(v["token"])).json()["scheme"]
        assert led["milestone_achieved"] is False  # target 0 -> no milestone, 0 orders
        a = requests.post(f"{BASE_URL}/api/admin/orders/{o['id']}/approve", headers=H(admin), json={"admin_note": "ok"})
        assert a.status_code == 200 and a.json()["approval_status"] == "approved"
        sc = requests.get(f"{BASE_URL}/api/my-ledger", headers=H(v["token"])).json()["scheme"]
        assert sc["orders_target_met"] is False and sc["milestone_achieved"] is False  # target 0 disables it
        requests.put(f"{BASE_URL}/api/admin/settings", headers=H(admin), json={"target_order_sequence_count": 1})
        sc = requests.get(f"{BASE_URL}/api/my-ledger", headers=H(v["token"])).json()["scheme"]
        assert sc["orders_target_met"] is True and sc["milestone_achieved"] is True and sc["volume_target_met"] is False
        al = requests.get(f"{BASE_URL}/api/admin/users/{v['user']['id']}/ledger", headers=H(admin)).json()
        assert al["scheme"]["milestone_achieved"] is True
        n = requests.get(f"{BASE_URL}/api/my-notifications", headers=H(v["token"])).json()
        hit = [x for x in n if x["kind"] == "order" and x["status"] == "approved" and x["ref"] == o["order_reference_no"]]
        assert hit and o["order_reference_no"] in hit[0]["message"]

    def test_volume_milestone(self, admin, users):
        requests.put(f"{BASE_URL}/api/admin/settings", headers=H(admin),
                     json={"target_order_sequence_count": 10, "target_volume_amount": 1})
        sc = requests.get(f"{BASE_URL}/api/my-ledger", headers=H(users["v"]["token"])).json()["scheme"]
        assert sc["volume_target_met"] is True and sc["milestone_achieved"] is True and sc["orders_target_met"] is False
        requests.put(f"{BASE_URL}/api/admin/settings", json=RESTORE, headers=H(admin))

    def test_reject_flows(self, admin, users, product):
        p = users["p"]
        o = place(p["token"], product["id"])
        r = requests.post(f"{BASE_URL}/api/admin/orders/{o['id']}/reject", headers=H(admin), json={"admin_note": "TEST out of stock"})
        assert r.status_code == 200 and r.json()["approval_status"] == "rejected"
        k = requests.post(f"{BASE_URL}/api/admin/users/{p['user']['id']}/kyc", headers=H(admin),
                          json={"kyc_status": "rejected", "admin_remarks": "TEST blurry"})
        assert k.status_code == 200
        n = requests.get(f"{BASE_URL}/api/my-notifications", headers=H(p["token"])).json()
        kinds = {(x["kind"], x["status"]) for x in n}
        assert ("order", "rejected") in kinds and ("kyc", "rejected") in kinds
        assert any("TEST blurry" in x["message"] for x in n)

    def test_dismiss_own_only(self, users):
        v, p = users["v"], users["p"]
        nv = requests.get(f"{BASE_URL}/api/my-notifications", headers=H(v["token"])).json()
        assert nv
        # other user cannot dismiss
        assert requests.post(f"{BASE_URL}/api/my-notifications/{nv[0]['id']}/dismiss", headers=H(p["token"])).status_code == 404
        assert requests.post(f"{BASE_URL}/api/my-notifications/{nv[0]['id']}/dismiss").status_code == 401
        assert requests.post(f"{BASE_URL}/api/my-notifications/badid/dismiss", headers=H(v["token"])).status_code == 404
        r = requests.post(f"{BASE_URL}/api/my-notifications/{nv[0]['id']}/dismiss", headers=H(v["token"]))
        assert r.status_code == 200 and r.json()["dismissed"] is True
        after = requests.get(f"{BASE_URL}/api/my-notifications", headers=H(v["token"])).json()
        assert nv[0]["id"] not in [x["id"] for x in after]

    def test_notifications_requires_auth(self):
        assert requests.get(f"{BASE_URL}/api/my-notifications").status_code == 401

    def test_settings_restored(self, admin):
        requests.put(f"{BASE_URL}/api/admin/settings", json=RESTORE, headers=H(admin))
        s = requests.get(f"{BASE_URL}/api/settings").json()
        assert s["monthly_price"] == 499 and s["annual_price"] == 2999 and s["monthly_enabled"] and s["annual_enabled"]
        assert s["target_order_sequence_count"] == 10 and s["target_volume_amount"] == 500000
