# Iteration 3: quick buyer sign-up (no KYC), /me profile/address/delete, single-proof KYC, admin decision, order tracking, pin-route.
import os
import time
import uuid

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
ADMIN = {"email": "admin@med-edge.in", "password": "Admin@123"}
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"

_state = {}


def _admin_headers():
    if "admin" not in _state:
        r = requests.post(f"{API}/auth/login", json=ADMIN)
        assert r.status_code == 200, r.text
        _state["admin"] = {"Authorization": f"Bearer {r.json()['token']}"}
    return _state["admin"]


def _register(prefix="kyc"):
    email = f"test_{prefix}_{uuid.uuid4().hex[:8]}@example.com"
    r = requests.post(f"{API}/auth/register", data={
        "full_name": "TEST_Buyer", "clinic_or_firm_name": "TEST_Clinic", "email": email,
        "phone": "9876543210", "password": "Buyer@123"})
    assert r.status_code == 201, r.text
    return r.json(), {"Authorization": f"Bearer {r.json()['token']}"}


def _delete(h):
    requests.delete(f"{API}/me/account", json={"confirm_delete_data": True}, headers=h)


@pytest.fixture(scope="module")
def buyer():
    data, h = _register()
    yield data, h
    _delete(h)


# --- sign-up: no KYC fields required ---
class TestSignup:
    def test_register_without_kyc(self, buyer):
        data, h = buyer
        u = data["user"]
        assert u["full_name"] == "TEST_Buyer"
        assert u["kyc_submitted"] is False
        assert "password_hash" not in u
        me = requests.get(f"{API}/me/profile", headers=h).json()
        assert me["email"] == u["email"] and me["kyc_documents"] == []

    def test_register_duplicate_and_validation(self, buyer):
        data, _ = buyer
        r = requests.post(f"{API}/auth/register", data={
            "full_name": "TEST_Dup", "clinic_or_firm_name": "TEST_Clinic", "email": data["user"]["email"],
            "phone": "9876543210", "password": "Buyer@123"})
        assert r.status_code == 409
        r = requests.post(f"{API}/auth/register", data={
            "full_name": "TEST_Dup", "clinic_or_firm_name": "TEST_Clinic", "email": "bad-email",
            "phone": "9876543210", "password": "Buyer@123"})
        assert r.status_code == 400


# --- profile / address ---
class TestAddress:
    def test_update_address_persists(self, buyer):
        _, h = buyer
        body = {"full_name": "TEST_Buyer2", "phone": "9876543211", "clinic_or_firm_name": "TEST_Clinic2",
                "address": "TEST street 1", "city": "Gaya", "pin_code": "823001"}
        r = requests.put(f"{API}/me/address", json=body, headers=h)
        assert r.status_code == 200 and r.json()["pin_code"] == "823001"
        me = requests.get(f"{API}/me/profile", headers=h).json()
        assert me["address"] == "TEST street 1" and me["full_name"] == "TEST_Buyer2"

    def test_invalid_pin(self, buyer):
        _, h = buyer
        body = {"full_name": "TEST_Buyer2", "phone": "9876543211", "clinic_or_firm_name": "TEST_Clinic2",
                "address": "TEST street 1", "city": "Gaya", "pin_code": "12345"}
        r = requests.put(f"{API}/me/address", json=body, headers=h)
        assert r.status_code == 400 and "6 digits" in r.json()["detail"]

    def test_profile_requires_auth(self):
        assert requests.get(f"{API}/me/profile").status_code == 401


# --- single-proof KYC ---
class TestKycSingle:
    def test_validation_errors(self, buyer):
        _, h = buyer
        f = {"document": ("p.pdf", PDF, "application/pdf")}
        r = requests.post(f"{API}/me/kyc-single", headers=h, files=f, data={
            "proof_type": "gst", "institution_name": "TEST_X", "registration_number": "", "terms_accepted": "true"})
        assert r.status_code == 400 and "registration" in r.json()["detail"].lower()
        r = requests.post(f"{API}/me/kyc-single", headers=h, files=f, data={
            "proof_type": "gst", "institution_name": "TEST_X", "registration_number": "GST1", "terms_accepted": "false"})
        assert r.status_code == 400
        r = requests.post(f"{API}/me/kyc-single", headers=h, files=f, data={
            "proof_type": "bogus", "institution_name": "TEST_X", "registration_number": "R1", "terms_accepted": "true"})
        assert r.status_code == 400
        r = requests.post(f"{API}/me/kyc-single", headers=h, files={"document": ("a.txt", b"hello", "text/plain")}, data={
            "proof_type": "gst", "institution_name": "TEST_X", "registration_number": "R1", "terms_accepted": "true"})
        assert r.status_code == 400, r.text

    def test_medical_student_submit_then_duplicate(self, buyer):
        _, h = buyer
        r = requests.post(f"{API}/me/kyc-single", headers=h, files={"document": ("id.pdf", PDF, "application/pdf")}, data={
            "proof_type": "medical_student_id", "institution_name": "TEST_ANMMC", "terms_accepted": "true"})
        assert r.status_code == 200, r.text
        u = r.json()
        assert u["kyc_status"] == "pending" and u["kyc_submitted"] is True
        assert u["kyc_proof_label"] == "Medical Student College ID Card" and u["kyc_institution_name"] == "TEST_ANMMC"
        assert u["kyc_registration_number"] == ""
        r2 = requests.post(f"{API}/me/kyc-single", headers=h, files={"document": ("id.pdf", PDF, "application/pdf")}, data={
            "proof_type": "medical_student_id", "institution_name": "TEST_ANMMC", "terms_accepted": "true"})
        assert r2.status_code == 400 and "already under review" in r2.json()["detail"]
        me = requests.get(f"{API}/me/profile", headers=h).json()
        assert len(me["kyc_documents"]) == 1
        _state["doc_url"] = u["ima_reg_url"]

    def test_staff_cannot_submit(self):
        r = requests.post(f"{API}/me/kyc-single", headers=_admin_headers(), files={"document": ("id.pdf", PDF, "application/pdf")},
                          data={"proof_type": "medical_student_id", "institution_name": "TEST_X", "terms_accepted": "true"})
        assert r.status_code == 403

    def test_admin_reject_then_resubmit_then_approve(self, buyer):
        data, h = buyer
        uid = data["user"]["id"]
        ah = _admin_headers()
        lst = requests.get(f"{API}/admin/users", params={"q": data["user"]["email"]}, headers=ah).json()
        assert lst["items"][0]["kyc_proof_label"] == "Medical Student College ID Card"
        # admin can open the document
        fr = requests.get(f"{BASE_URL}{_state['doc_url']}" if _state["doc_url"].startswith("/") else _state["doc_url"], headers=ah)
        assert fr.status_code == 200, (fr.status_code, _state["doc_url"])
        assert requests.post(f"{API}/admin/users/{uid}/kyc", json={"kyc_status": "rejected", "admin_remarks": ""}, headers=ah).status_code == 422
        r = requests.post(f"{API}/admin/users/{uid}/kyc", json={"kyc_status": "rejected", "admin_remarks": "TEST blurry"}, headers=ah)
        assert r.status_code == 200 and r.json()["kyc_status"] == "rejected"
        r = requests.post(f"{API}/me/kyc-single", headers=h, files={"document": ("g.pdf", PDF, "application/pdf")}, data={
            "proof_type": "gst", "institution_name": "TEST_Ent", "registration_number": "10AABCU9603R1ZM", "terms_accepted": "true"})
        assert r.status_code == 200 and r.json()["kyc_status"] == "pending" and r.json()["admin_remarks"] == ""
        r = requests.post(f"{API}/admin/users/{uid}/kyc", json={"kyc_status": "verified", "admin_remarks": ""}, headers=ah)
        assert r.json()["kyc_status"] == "verified"
        r = requests.post(f"{API}/me/kyc-single", headers=h, files={"document": ("g.pdf", PDF, "application/pdf")}, data={
            "proof_type": "gst", "institution_name": "TEST_Ent", "registration_number": "X1", "terms_accepted": "true"})
        assert r.status_code == 400 and "already verified" in r.json()["detail"]


# --- account deletion ---
class TestDelete:
    def test_delete_requires_confirm_then_deletes(self):
        _, h = _register("del")
        assert requests.delete(f"{API}/me/account", json={"confirm_delete_data": False}, headers=h).status_code == 400
        assert requests.delete(f"{API}/me/account", json={"confirm_delete_data": True}, headers=h).status_code == 200
        assert requests.get(f"{API}/auth/me", headers=h).status_code in (401, 404)

    def test_staff_cannot_delete(self):
        assert requests.delete(f"{API}/me/account", json={"confirm_delete_data": True}, headers=_admin_headers()).status_code == 403


# --- orders / pin-route / tracking (uses 4 of the 10 track requests per 10 min) ---
class TestOrders:
    def test_pin_route(self):
        r = requests.get(f"{API}/pin-route", params={"pin": "823001"})
        assert r.status_code == 200 and set(r.json()) == {"covered", "distributor_name"}
        assert requests.get(f"{API}/pin-route", params={"pin": "12"}).status_code == 422

    def test_guest_order_and_track(self):
        pid = requests.get(f"{API}/products", params={"page_size": 1}).json()["items"][0]["id"]
        r = requests.post(f"{API}/orders", json={"buyer_name": "TEST_Guest", "clinic_or_firm_name": "TEST_C", "city": "Gaya",
                                                "phone": "9123456780", "delivery_pin_code": "823001",
                                                "items": [{"product_id": pid, "quantity": 2}]})
        assert r.status_code == 201, r.text
        ref = r.json()["order_reference_no"]
        assert ref.startswith("MED-") and "total_amount" not in r.json()
        _state["order_ref"] = ref
        t = requests.get(f"{API}/orders/track", params={"order_ref": ref.lower(), "phone": "+91 91234 56780"})
        assert t.status_code == 200, t.text
        j = t.json()
        assert j["order_reference_no"] == ref and j["timeline"] and j["total_quantity"] == 2
        assert "total_amount" not in j and "items_json" not in j and "phone" not in j
        assert requests.get(f"{API}/orders/track", params={"order_ref": ref, "phone": "9999999999"}).status_code == 404
        assert requests.get(f"{API}/orders/track", params={"order_ref": "XYZ", "phone": "9123456780"}).status_code == 400
