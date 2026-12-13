# Drop 1 API tests: companies, representatives, logins, suspension, audit log, access control.
# These need a RUNNING server + MongoDB (use a staging copy, not production). Settings come from the environment:
#
#   export API_BASE_URL=http://127.0.0.1:8001        # where the backend answers (no trailing slash)
#   export ADMIN_EMAIL=you@yourdomain.com            # the admin account from backend/.env
#   export ADMIN_PASSWORD='the-admin-password'
#   cd backend && python -m pytest tests/test_accounts_api.py -v
#
# Everything the tests create is deleted again at the end.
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


def api(method, path, token=None, **kw):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return requests.request(method, f"{BASE}{path}", headers=headers, timeout=30, **kw)


def login(email, password):
    r = api("POST", "/api/auth/login", json={"email": email, "password": password})
    return r


@pytest.fixture(scope="module")
def admin():
    r = login(ADMIN_EMAIL, ADMIN_PASSWORD)
    assert r.status_code == 200, r.text
    return r.json()["token"]


@pytest.fixture(scope="module")
def made(admin):
    """Collects ids so everything is cleaned up, even if a test fails."""
    box = {"companies": [], "reps": [], "products": []}
    yield box
    for rid in box["reps"]:
        api("DELETE", f"/api/admin/reps/{rid}", admin)
    for pid in box["products"]:
        api("DELETE", f"/api/admin/products/{pid}", admin)
    for cid in box["companies"]:
        api("DELETE", f"/api/admin/companies/{cid}", admin)


def new_company(admin, made, name=None, **extra):
    r = api("POST", "/api/admin/companies", admin, json={"name": name or f"Test Co {SUFFIX} {uuid.uuid4().hex[:4]}", **extra})
    assert r.status_code == 201, r.text
    made["companies"].append(r.json()["id"])
    return r.json()


def new_rep(admin, made, company_id, **extra):
    r = api("POST", "/api/admin/reps", admin, json={"company_id": company_id, "name": f"Rep {uuid.uuid4().hex[:5]}", **extra})
    if r.status_code == 201:
        made["reps"].append(r.json()["id"])
    return r


def test_accounts_api_needs_admin(admin, made):
    for path in ("/api/admin/companies", "/api/admin/reps", "/api/admin/audit-log", "/api/admin/companies/unlinked"):
        assert api("GET", path).status_code in (401, 403)          # logged out
    co = new_company(admin, made)
    r = api("PUT", f"/api/admin/companies/{co['id']}/login", admin, json={"email": f"co-{SUFFIX}@example.com", "password": PASSWORD})
    assert r.status_code == 200 and r.json()["created"] is True
    token = login(f"co-{SUFFIX}@example.com", PASSWORD).json()["token"]
    for path in ("/api/admin/companies", "/api/admin/reps", "/api/admin/audit-log"):
        assert api("GET", path, token).status_code == 403            # a company login is not an admin
    assert api("POST", "/api/admin/companies", token, json={"name": "Sneaky Co"}).status_code == 403


def test_company_name_is_unique_ignoring_case(admin, made):
    name = f"Unique Co {SUFFIX}"
    new_company(admin, made, name)
    assert api("POST", "/api/admin/companies", admin, json={"name": name.upper() + "  "}).status_code == 409


def test_company_and_rep_logins_stay_out_of_buyer_kyc_list(admin, made):
    co = new_company(admin, made)
    email = f"kyc-{SUFFIX}@example.com"
    assert api("PUT", f"/api/admin/companies/{co['id']}/login", admin, json={"email": email, "password": PASSWORD}).status_code == 200
    r = api("GET", "/api/admin/users", admin, params={"q": email})
    assert r.status_code == 200 and all(u["email"] != email for u in r.json()["items"])


def test_suspended_company_cannot_log_in_or_use_old_token(admin, made):
    co = new_company(admin, made)
    email = f"sus-{SUFFIX}@example.com"
    api("PUT", f"/api/admin/companies/{co['id']}/login", admin, json={"email": email, "password": PASSWORD})
    rep = new_rep(admin, made, co["id"]).json()
    rep_email = f"sus-rep-{SUFFIX}@example.com"
    api("PUT", f"/api/admin/reps/{rep['id']}/login", admin, json={"email": rep_email, "password": PASSWORD})
    token = login(email, PASSWORD).json()["token"]
    rep_token = login(rep_email, PASSWORD).json()["token"]
    assert api("GET", "/api/auth/me", token).status_code == 200
    assert api("GET", "/api/auth/me", rep_token).status_code == 200

    # suspending the company blocks its login AND its reps' logins at once, tokens included
    assert api("POST", f"/api/admin/companies/{co['id']}/status", admin, json={"status": "suspended"}).status_code == 200
    assert api("GET", "/api/auth/me", token).status_code == 403
    assert api("GET", "/api/auth/me", rep_token).status_code == 403
    assert login(email, PASSWORD).status_code == 403
    assert login(rep_email, PASSWORD).status_code == 403

    # activating brings both back
    assert api("POST", f"/api/admin/companies/{co['id']}/status", admin, json={"status": "active"}).status_code == 200
    assert api("GET", "/api/auth/me", token).status_code == 200
    assert api("GET", "/api/auth/me", rep_token).status_code == 200

    # a rep suspended on their own stays suspended when the company is re-activated
    assert api("POST", f"/api/admin/reps/{rep['id']}/status", admin, json={"status": "suspended"}).status_code == 200
    assert api("GET", "/api/auth/me", rep_token).status_code == 403
    api("POST", f"/api/admin/companies/{co['id']}/status", admin, json={"status": "suspended"})
    api("POST", f"/api/admin/companies/{co['id']}/status", admin, json={"status": "active"})
    assert api("GET", "/api/auth/me", rep_token).status_code == 403
    assert api("POST", f"/api/admin/reps/{rep['id']}/status", admin, json={"status": "active"}).status_code == 200
    assert api("GET", "/api/auth/me", rep_token).status_code == 200


def test_login_password_rules_and_duplicate_email(admin, made):
    co = new_company(admin, made)
    email = f"dup-{SUFFIX}@example.com"
    assert api("PUT", f"/api/admin/companies/{co['id']}/login", admin, json={"email": email, "password": "short"}).status_code == 422
    assert api("PUT", f"/api/admin/companies/{co['id']}/login", admin, json={"email": email}).status_code == 400   # new login needs a password
    assert api("PUT", f"/api/admin/companies/{co['id']}/login", admin, json={"email": email, "password": PASSWORD}).status_code == 200
    other = new_company(admin, made)
    assert api("PUT", f"/api/admin/companies/{other['id']}/login", admin, json={"email": email, "password": PASSWORD}).status_code == 409
    assert login(email, "wrong-password-1").status_code in (401, 429)


def test_rep_territories_are_unique_inside_one_company_only(admin, made):
    a, b = new_company(admin, made), new_company(admin, made)
    assert new_rep(admin, made, a["id"], territories="823, 824").status_code == 201
    clash = new_rep(admin, made, a["id"], territories="824")
    assert clash.status_code == 409 and "824" in clash.json()["detail"]
    assert new_rep(admin, made, b["id"], territories="823, 824").status_code == 201      # another company: allowed
    assert new_rep(admin, made, a["id"], territories="12").status_code == 201             # no overlap in a
    assert new_rep(admin, made, a["id"], territories="0123").status_code == 422           # not a valid prefix


def test_rep_cannot_move_between_companies(admin, made):
    a, b = new_company(admin, made), new_company(admin, made)
    rep = new_rep(admin, made, a["id"]).json()
    r = api("PUT", f"/api/admin/reps/{rep['id']}", admin, json={**{k: rep[k] for k in ("name", "designation", "region", "phone", "whatsapp", "email", "photo_url", "territories", "status")}, "company_id": b["id"]})
    assert r.status_code == 400


def test_rep_login_and_suspension(admin, made):
    co = new_company(admin, made)
    rep = new_rep(admin, made, co["id"]).json()
    email = f"rep-{SUFFIX}@example.com"
    assert api("PUT", f"/api/admin/reps/{rep['id']}/login", admin, json={"email": email, "password": PASSWORD}).status_code == 200
    token = login(email, PASSWORD).json()["token"]
    me = api("GET", "/api/auth/me", token).json()
    assert me["role"] == "rep"
    assert api("GET", "/api/admin/reps", token).status_code == 403


def test_features_validation(admin, made):
    co = new_company(admin, made)
    assert api("PUT", f"/api/admin/companies/{co['id']}/features", admin, json={"features": {"upload_media": False}}).json()["features"]["upload_media"] is False
    assert api("PUT", f"/api/admin/companies/{co['id']}/features", admin, json={"features": {"nope": True}}).status_code == 422
    listed = [c for c in api("GET", "/api/admin/companies", admin).json() if c["id"] == co["id"]][0]
    assert listed["features"]["upload_media"] is False and listed["features"]["manage_products"] is True


def test_delete_company_is_blocked_while_it_has_reps(admin, made):
    co = new_company(admin, made)
    rep = new_rep(admin, made, co["id"]).json()
    assert api("DELETE", f"/api/admin/companies/{co['id']}", admin).status_code == 409
    assert api("DELETE", f"/api/admin/reps/{rep['id']}", admin).status_code == 200
    assert api("DELETE", f"/api/admin/companies/{co['id']}", admin).status_code == 200


def test_product_is_linked_to_company_by_name(admin, made):
    name = f"Link Co {SUFFIX}"
    pr = api("POST", "/api/admin/products", admin, json={"product_name": f"Suture {SUFFIX}", "company_name": name.lower(), "main_category": "Sutures", "sub_category": "Absorbable"})
    assert pr.status_code == 201, pr.text
    made["products"].append(pr.json()["id"])
    assert pr.json()["company_id"] == ""                                   # no company yet
    co = new_company(admin, made, name)                                    # creating the company links it (any spelling)
    assert api("GET", f"/api/admin/products/{pr.json()['id']}", admin).json()["company_id"] == co["id"]
    public = api("GET", f"/api/products/{pr.json()['id']}").json()
    assert "company_id" not in public                                      # internal id is not exposed to visitors


def test_csv_bulk_add_and_errors(admin, made):
    good = f"Csv Co {SUFFIX}"
    csv_text = f"name,email\n{good},ok@example.com\n,missing@example.com\n{good},dup@example.com\n"
    r = api("POST", "/api/admin/companies/csv-upload", admin, files={"file": ("c.csv", csv_text.encode(), "text/csv")})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["added"] == 1 and body["error_count"] == 2
    for c in api("GET", "/api/admin/companies", admin, params={"q": good}).json():
        made["companies"].append(c["id"])
    bad = api("POST", "/api/admin/companies/csv-upload", admin, files={"file": ("c.csv", b"email\nx@y.z\n", "text/csv")})
    assert bad.status_code == 400


def test_audit_log_records_changes_without_secrets(admin, made):
    co = new_company(admin, made)
    api("PUT", f"/api/admin/companies/{co['id']}/login", admin, json={"email": f"aud-{SUFFIX}@example.com", "password": PASSWORD})
    log = api("GET", "/api/admin/audit-log", admin, params={"company_id": co["id"]}).json()
    actions = [i["action"] for i in log["items"]]
    assert "company.create" in actions and "company.login_created" in actions
    assert PASSWORD not in str(log)
