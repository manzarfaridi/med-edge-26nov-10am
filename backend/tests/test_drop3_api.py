# Drop 3 API tests: "Contact rep" / "Request via distributor", rep panel, authorisations, enquiry views.
# Needs a RUNNING STAGING server + MongoDB, started with BUYER_PASSWORD_LOGIN=1 (so a test buyer can be created):
#
#   export API_BASE_URL=http://127.0.0.1:8001 ADMIN_EMAIL=you@yourdomain.com ADMIN_PASSWORD='...'
#   cd backend && python -m pytest tests/test_drop3_api.py -v
#
# The tests switch Pro plans off/on for a moment (and put them back). They delete the companies, reps, products and
# distributors they create. The test buyer, and the enquiries and orders it creates, cannot be deleted through the API
# and stay on the staging database (they carry "Test" names): do not run these against production.
import os
import uuid

import pytest
import requests

BASE = os.environ.get("API_BASE_URL", "http://127.0.0.1:8001").rstrip("/")
ADMIN_EMAIL = os.environ.get("ADMIN_EMAIL", "")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "")
pytestmark = pytest.mark.skipif(not (ADMIN_EMAIL and ADMIN_PASSWORD), reason="set ADMIN_EMAIL and ADMIN_PASSWORD")

SUFFIX = uuid.uuid4().hex[:8]
PASSWORD = "Test-pass-12345"
PIN = "823001"


def api(method, path, token=None, **kw):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return requests.request(method, f"{BASE}{path}", headers=headers, timeout=30, **kw)


def login(email):
    r = api("POST", "/api/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 200, r.text
    return r.json()["token"]


@pytest.fixture(scope="module")
def admin():
    r = api("POST", "/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, r.text
    return r.json()["token"]


@pytest.fixture(scope="module")
def box(admin):
    box = {"companies": [], "reps": [], "products": [], "distributors": [], "auths": [], "users": []}
    yield box
    for aid in box["auths"]:
        api("DELETE", f"/api/admin/authorisations/{aid}", admin)
    for rid in box["reps"]:
        api("DELETE", f"/api/admin/reps/{rid}", admin)
    for pid in box["products"]:
        api("DELETE", f"/api/admin/products/{pid}", admin)
    for cid in box["companies"]:
        api("DELETE", f"/api/admin/companies/{cid}", admin)
    for did in box["distributors"]:
        api("DELETE", f"/api/admin/distributors/{did}", admin)
    # (there is no API to delete a buyer: the test buyer, named "Test Buyer ...", stays on the staging database)


@pytest.fixture(scope="module")
def plans(admin):
    """Helper to switch the Pro plans on/off; restores the original settings at the end."""
    original = api("GET", "/api/settings").json()
    keep = {k: original[k] for k in ("monthly_enabled", "annual_enabled", "monthly_price", "annual_price") if k in original}

    def set_plans(visible: bool):
        body = {"monthly_enabled": visible, "annual_enabled": visible}
        if visible:
            body.update(monthly_price=max(1, keep.get("monthly_price", 0) or 1), annual_price=max(1, keep.get("annual_price", 0) or 1))
        assert api("PUT", "/api/admin/settings", admin, json=body).status_code == 200

    set_plans(False)
    yield set_plans
    api("PUT", "/api/admin/settings", admin, json=keep)


@pytest.fixture(scope="module")
def buyer(admin, box):
    email = f"buyer-{SUFFIX}@example.com"
    files = {k: (f"{k}.pdf", b"%PDF-1.4 test", "application/pdf") for k in ("drug_license", "gst_doc", "ima_reg")}
    r = api("POST", "/api/auth/register", data={"full_name": f"Test Buyer {SUFFIX}", "clinic_or_firm_name": f"Test Hospital {SUFFIX}", "email": email,
                                                 "phone": "9876543210", "password": PASSWORD}, files=files)
    if r.status_code == 403:
        pytest.skip("start the staging server with BUYER_PASSWORD_LOGIN=1 to create a test buyer")
    assert r.status_code == 201, r.text
    uid = r.json()["user"]["id"]
    box["users"].append(uid)
    return {"id": uid, "email": email, "token": login(email)}


def verify(admin, buyer):
    assert api("POST", f"/api/admin/users/{buyer['id']}/kyc", admin, json={"kyc_status": "verified"}).status_code == 200


def make_company(admin, box, label, auto_publish=True):
    c = api("POST", "/api/admin/companies", admin, json={"name": f"D3 Co {label} {SUFFIX}"}).json()
    box["companies"].append(c["id"])
    email = f"{label}-co-{SUFFIX}@example.com"
    api("PUT", f"/api/admin/companies/{c['id']}/login", admin, json={"email": email, "password": PASSWORD})
    if auto_publish:
        api("PUT", f"/api/admin/companies/{c['id']}/features", admin, json={"features": {"auto_publish": True}})
    return {"id": c["id"], "name": c["name"], "token": login(email)}


def make_rep(admin, box, company, label, territories):
    r = api("POST", "/api/admin/reps", admin, json={"company_id": company["id"], "name": f"Rep {label} {SUFFIX}", "territories": territories, "whatsapp": "9811111111"})
    assert r.status_code == 201, r.text
    box["reps"].append(r.json()["id"])
    email = f"{label}-rep-{SUFFIX}@example.com"
    assert api("PUT", f"/api/admin/reps/{r.json()['id']}/login", admin, json={"email": email, "password": PASSWORD}).status_code == 200
    return {"id": r.json()["id"], "token": login(email)}


def make_product(company, box):
    r = api("POST", "/api/company/products", company["token"], json={"product_name": f"D3 Suture {uuid.uuid4().hex[:5]}", "main_category": "Sutures",
                                                                     "sub_category": "Absorbable", "supply_price": 100, "mrp_price": 150})
    assert r.status_code == 201 and r.json()["listing_status"] == "published", r.text
    box["products"].append(r.json()["id"])
    return r.json()


def make_distributor(admin, box, label):
    r = api("POST", "/api/admin/distributors", admin, json={"name": f"D3 Dist {label} {SUFFIX}", "whatsapp_number": "9822222222"})
    assert r.status_code == 201, r.text
    box["distributors"].append(r.json()["id"])
    email = f"{label}-dist-{SUFFIX}@example.com"
    assert api("PUT", f"/api/admin/distributors/{r.json()['id']}/login", admin, json={"email": email, "password": PASSWORD}).status_code == 200
    return {"id": r.json()["id"], "token": login(email)}


def authorise(admin, box, company, dist, territories):
    r = api("POST", "/api/admin/authorisations", admin, json={"company_id": company["id"], "distributor_id": dist["id"], "territories": territories})
    if r.status_code == 201:
        box["auths"].append(r.json()["id"])
    return r


def test_buttons_need_kyc_verification_and_follow_the_pro_switch(admin, buyer, box, plans):
    co = make_company(admin, box, "gate")
    make_rep(admin, box, co, "gate", "823")
    p = make_product(co, box)
    url = f"/api/products/{p['id']}/contacts"
    assert api("GET", url, params={"pin": PIN}).status_code in (401, 403)                          # logged out
    plans(False)
    assert api("GET", url, buyer["token"], params={"pin": PIN}).status_code == 403                 # not KYC-verified yet
    verify(admin, buyer)
    ok = api("GET", url, buyer["token"], params={"pin": PIN})
    assert ok.status_code == 200 and ok.json()["rep"]["name"].startswith("Rep gate")              # verified + paid plans hidden: everyone verified
    assert "email" not in ok.json()["rep"]
    plans(True)
    assert api("GET", url, buyer["token"], params={"pin": PIN}).status_code == 403                 # plans on: Pro only, and this buyer is not Pro
    plans(False)
    assert api("GET", url, admin, params={"pin": PIN}).status_code == 403                          # staff are not buyers


def test_contact_rep_routes_by_pin_saves_the_enquiry_and_the_rep_works_it(admin, buyer, box, plans):
    plans(False)
    verify(admin, buyer)
    co = make_company(admin, box, "rep")
    near, far = make_rep(admin, box, co, "near", "823"), make_rep(admin, box, co, "far", "110")
    p = make_product(co, box)
    r = api("POST", f"/api/products/{p['id']}/contact-rep", buyer["token"], json={"pin": PIN, "city": "Gaya", "message": "Need 2-0 sutures"})
    assert r.status_code == 201, r.text
    lead_id, ref = r.json()["id"], r.json()["reference"]
    assert ref.startswith("REP-") and r.json()["rep"]["whatsapp"]
    assert api("POST", f"/api/products/{p['id']}/contact-rep", buyer["token"], json={"pin": "999999"}).status_code == 409   # nobody covers it
    mine = api("GET", "/api/rep/leads", near["token"]).json()
    assert [x["id"] for x in mine["items"]] == [lead_id] and mine["counts"]["new"] == 1
    assert mine["items"][0]["buyer_name"].startswith("Test Buyer") and "unit_price" not in mine["items"][0]
    assert api("GET", "/api/rep/leads", far["token"]).json()["items"] == []                       # another rep of the same company sees nothing
    assert api("POST", f"/api/rep/leads/{lead_id}/status", far["token"], json={"status": "contacted"}).status_code == 404
    assert api("POST", f"/api/rep/leads/{lead_id}/status", near["token"], json={"status": "new"}).status_code == 422   # cannot go back to new
    done = api("POST", f"/api/rep/leads/{lead_id}/status", near["token"], json={"status": "quoted", "note": "Sent rates"})
    assert done.status_code == 200 and done.json()["lead_status"] == "quoted" and done.json()["response_hours"] is not None
    assert any(h["event"] == "status:quoted" for h in done.json()["history"])
    assert api("GET", "/api/rep/leads", near["token"]).status_code == 200 and api("GET", "/api/company/me", near["token"]).status_code == 403   # a rep is not a company


def test_a_suspended_rep_or_company_gets_no_new_enquiries(admin, buyer, box, plans):
    plans(False)
    verify(admin, buyer)
    co = make_company(admin, box, "susp")
    rep = make_rep(admin, box, co, "susp", "823")
    p = make_product(co, box)
    api("POST", f"/api/admin/reps/{rep['id']}/status", admin, json={"status": "suspended"})
    assert api("POST", f"/api/products/{p['id']}/contact-rep", buyer["token"], json={"pin": PIN}).status_code == 409
    api("POST", f"/api/admin/reps/{rep['id']}/status", admin, json={"status": "active"})
    api("POST", f"/api/admin/companies/{co['id']}/status", admin, json={"status": "suspended"})
    assert api("POST", f"/api/products/{p['id']}/contact-rep", buyer["token"], json={"pin": PIN}).status_code == 404
    api("POST", f"/api/admin/companies/{co['id']}/status", admin, json={"status": "active"})


def test_request_via_distributor_uses_only_the_companys_own_authorisation(admin, buyer, box, plans):
    plans(False)
    verify(admin, buyer)
    co_a, co_b = make_company(admin, box, "da"), make_company(admin, box, "db")
    dist_a, dist_b = make_distributor(admin, box, "a"), make_distributor(admin, box, "b")
    p = make_product(co_a, box)
    req = {"pin": PIN, "quantity": 5, "city": "Gaya", "notes": "urgent"}
    assert api("POST", f"/api/products/{p['id']}/request-distributor", buyer["token"], json=req).status_code == 409    # nobody authorised yet
    assert authorise(admin, box, co_b, dist_b, "823").status_code == 201                                   # company B's distributor does NOT serve company A
    assert api("POST", f"/api/products/{p['id']}/request-distributor", buyer["token"], json=req).status_code == 409
    assert authorise(admin, box, co_a, dist_a, "823, 824").status_code == 201
    r = api("POST", f"/api/products/{p['id']}/request-distributor", buyer["token"], json=req)
    assert r.status_code == 201, r.text
    assert r.json()["distributor"]["id"] == dist_a["id"] and r.json()["distributor"]["whatsapp_number"] and r.json()["order_reference_no"].startswith("MED-")
    leads = api("GET", "/api/distributor/leads", dist_a["token"]).json()                                   # it shows up in the normal distributor panel
    assert any(x["order_reference_no"] == r.json()["order_reference_no"] for x in leads["items"])
    assert not any(x["order_reference_no"] == r.json()["order_reference_no"] for x in api("GET", "/api/distributor/leads", dist_b["token"]).json()["items"])
    assert api("POST", f"/api/products/{p['id']}/request-distributor", buyer["token"], json={**req, "quantity": 0}).status_code == 422


def test_authorisations_are_unique_per_company_and_prefix(admin, box):
    co_a, co_b = make_company(admin, box, "ua"), make_company(admin, box, "ub")
    d1, d2 = make_distributor(admin, box, "u1"), make_distributor(admin, box, "u2")
    assert authorise(admin, box, co_a, d1, "823").status_code == 201
    assert authorise(admin, box, co_a, d2, "823").status_code == 409                    # same company, same prefix, other distributor
    assert authorise(admin, box, co_a, d1, "824").status_code == 409                    # same pair twice: edit instead
    assert authorise(admin, box, co_b, d2, "823").status_code == 201                    # another company may use the same prefix
    assert api("POST", "/api/admin/authorisations", co_a["token"], json={"company_id": co_a["id"], "distributor_id": d1["id"]}).status_code == 403
    listed = api("GET", "/api/admin/authorisations", admin, params={"company_id": co_a["id"]}).json()
    assert len(listed) == 1 and listed[0]["distributor_name"].startswith("D3 Dist")
    mine = api("GET", "/api/company/authorisations", co_a["token"]).json()               # the company sees its own, without contact details
    assert len(mine) == 1 and "whatsapp_number" not in mine[0] and mine[0]["territories"] == ["823"]


def test_company_and_admin_see_enquiries_with_response_times_and_isolation(admin, buyer, box, plans):
    plans(False)
    verify(admin, buyer)
    co_a, co_b = make_company(admin, box, "ea"), make_company(admin, box, "eb")
    rep = make_rep(admin, box, co_a, "ea", "823")
    dist = make_distributor(admin, box, "e")
    authorise(admin, box, co_a, dist, "823")
    p = make_product(co_a, box)
    lead = api("POST", f"/api/products/{p['id']}/contact-rep", buyer["token"], json={"pin": PIN, "city": "Gaya"}).json()
    order = api("POST", f"/api/products/{p['id']}/request-distributor", buyer["token"], json={"pin": PIN, "quantity": 3, "city": "Gaya"}).json()
    api("POST", f"/api/rep/leads/{lead['id']}/status", rep["token"], json={"status": "contacted"})
    refs = {e["reference"]: e for e in api("GET", "/api/company/enquiries", co_a["token"]).json()["items"]}
    assert lead["reference"] in refs and order["order_reference_no"] in refs
    assert refs[lead["reference"]]["phone"] and refs[order["order_reference_no"]]["phone"] == ""       # buyer phone hidden on distributor requests
    assert refs[lead["reference"]]["response_hours"] is not None and refs[order["order_reference_no"]]["response_hours"] is None
    assert api("GET", "/api/company/enquiries", co_b["token"]).json()["items"] == []                    # company B sees none of it
    dash = api("GET", "/api/company/dashboard", co_a["token"]).json()["enquiries"]
    assert dash["rep"]["total"] == 1 and dash["rep"]["responded"] == 1 and dash["distributor"]["total"] == 1
    assert api("GET", "/api/company/dashboard", co_b["token"]).json()["enquiries"]["rep"]["total"] == 0
    adm = api("GET", "/api/admin/rep-leads", admin, params={"company_id": co_a["id"]}).json()
    assert adm["summary"]["total"] == 1 and adm["items"][0]["rep_name"].startswith("Rep ea")
    assert api("GET", "/api/admin/rep-leads", co_a["token"]).status_code == 403


def test_view_as_works_for_a_rep_and_is_read_only(admin, buyer, box, plans):
    plans(False)
    verify(admin, buyer)
    co = make_company(admin, box, "va")
    rep = make_rep(admin, box, co, "va", "823")
    p = make_product(co, box)
    lead = api("POST", f"/api/products/{p['id']}/contact-rep", buyer["token"], json={"pin": PIN}).json()
    vt = api("POST", "/api/admin/view-as", admin, json={"kind": "rep", "id": rep["id"]})
    assert vt.status_code == 200, vt.text
    assert api("GET", "/api/rep/leads", vt.json()["token"]).json()["items"][0]["id"] == lead["id"]
    blocked = api("POST", f"/api/rep/leads/{lead['id']}/status", vt.json()["token"], json={"status": "contacted"})
    assert blocked.status_code == 403 and "read-only" in blocked.json()["detail"].lower()
    assert api("GET", f"/api/rep/leads", rep["token"]).json()["items"][0]["lead_status"] == "new"       # nothing changed


def test_rep_enquiries_appear_in_weekly_report_reminders_and_csv(admin, buyer, box, plans):
    plans(False)
    verify(admin, buyer)
    co = make_company(admin, box, "rpt")
    rep = make_rep(admin, box, co, "rpt", "823")
    p = make_product(co, box)
    lead = api("POST", f"/api/products/{p['id']}/contact-rep", buyer["token"], json={"pin": PIN, "city": "Gaya", "message": "=1+1"}).json()

    # weekly report: the rep has its own section, and a rep with no enquiries is still listed
    report = api("GET", "/api/admin/reports/weekly", admin, params={"weeks_ago": 0}).json()
    row = [r for r in report["reps"]["rows"] if r["name"].startswith("Rep rpt")][0]
    assert row["received"] == 1 and row["unanswered"] == 1 and row["company"] == co["name"]
    assert report["reps"]["totals"]["received"] >= 1

    # overdue list has the new section (this enquiry is fresh, so it is not overdue yet)
    overdue = api("GET", "/api/admin/reports/overdue", admin).json()
    assert "rep_items" in overdue and "rep_count" in overdue and all(i["id"] != lead["id"] for i in overdue["rep_items"])

    # reminders: counted, written into the history the rep sees, and only for enquiries still waiting
    first = api("POST", f"/api/admin/rep-leads/{lead['id']}/reminder", admin)
    assert first.status_code == 200 and first.json()["lead"]["reminder_count"] == 1 and first.json()["rep"]["whatsapp"]
    assert api("POST", f"/api/admin/rep-leads/{lead['id']}/reminder", admin).json()["lead"]["reminder_count"] == 2
    seen = api("GET", "/api/rep/leads", rep["token"]).json()["items"][0]
    assert sum(1 for h in seen["history"] if h["event"] == "reminder") == 2
    for token in (rep["token"], co["token"], buyer["token"]):
        assert api("POST", f"/api/admin/rep-leads/{lead['id']}/reminder", token).status_code == 403
    assert api("POST", "/api/admin/rep-leads/0123456789abcdef01234567/reminder", admin).status_code == 404

    # CSV export: header, the enquiry, and the spreadsheet formula in the buyer's message is neutralised
    csv_res = api("GET", "/api/admin/reports/rep-leads.csv", admin, params={"company_id": co["id"]})
    assert csv_res.status_code == 200 and "text/csv" in csv_res.headers["content-type"]
    text = csv_res.content.decode("utf-8-sig")
    assert text.splitlines()[0].startswith("Enquiry ref,") and lead["reference"] in text and ",=1+1" not in text and "'=1+1" in text
    assert api("GET", "/api/admin/reports/rep-leads.csv", co["token"]).status_code == 403

    # once the rep has answered, a reminder makes no sense
    api("POST", f"/api/rep/leads/{lead['id']}/status", rep["token"], json={"status": "contacted"})
    assert api("POST", f"/api/admin/rep-leads/{lead['id']}/reminder", admin).status_code == 409
