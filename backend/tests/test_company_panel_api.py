# Drop 2 API tests: company isolation, review before publishing, safe uploads, read-only "View as".
# Needs a RUNNING server + MongoDB (use a staging copy). Same settings as test_accounts_api.py:
#
#   export API_BASE_URL=http://127.0.0.1:8001 ADMIN_EMAIL=you@yourdomain.com ADMIN_PASSWORD='...'
#   cd backend && python -m pytest tests/test_company_panel_api.py -v
#
# Everything the tests create is deleted again at the end.
import io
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


def login(email, password=PASSWORD):
    r = api("POST", "/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["token"]


def png_bytes():
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (40, 30), (10, 120, 200)).save(buf, "PNG")
    return buf.getvalue()


def product_body(name=None, **extra):
    return {"product_name": name or f"Suture {uuid.uuid4().hex[:6]}", "main_category": "Sutures", "sub_category": "Absorbable", "supply_price": 100,
            "mrp_price": 150, **extra}


@pytest.fixture(scope="module")
def admin():
    r = api("POST", "/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, r.text
    return r.json()["token"]


@pytest.fixture(scope="module")
def box(admin):
    box = {"companies": [], "reps": [], "products": [], "media": []}   # media: (company token, media id)
    yield box
    for token, mid in box["media"]:
        api("DELETE", f"/api/company/media/{mid}", token)
    for rid in box["reps"]:
        api("DELETE", f"/api/admin/reps/{rid}", admin)
    for pid in box["products"]:
        api("DELETE", f"/api/admin/products/{pid}", admin)
    for cid in box["companies"]:
        api("DELETE", f"/api/admin/companies/{cid}", admin)


def make_company(admin, box, label):
    name = f"Panel Co {label} {SUFFIX}"
    c = api("POST", "/api/admin/companies", admin, json={"name": name})
    assert c.status_code == 201, c.text
    cid = c.json()["id"]
    box["companies"].append(cid)
    email = f"{label}-{SUFFIX}@example.com"
    assert api("PUT", f"/api/admin/companies/{cid}/login", admin, json={"email": email, "password": PASSWORD}).status_code == 200
    return {"id": cid, "name": name, "email": email, "token": login(email)}


@pytest.fixture(scope="module")
def co_a(admin, box):
    return make_company(admin, box, "a")


@pytest.fixture(scope="module")
def co_b(admin, box):
    return make_company(admin, box, "b")


def add_product(co, box, **extra):
    r = api("POST", "/api/company/products", co["token"], json=product_body(**extra))
    assert r.status_code == 201, r.text
    box["products"].append(r.json()["id"])
    return r.json()


def test_company_panel_basics_and_wrong_roles(admin, co_a):
    me = api("GET", "/api/company/me", co_a["token"]).json()
    assert me["name"] == co_a["name"] and me["features"]["manage_products"] is True and me["features"]["auto_publish"] is False
    assert api("GET", "/api/company/me").status_code in (401, 403)                 # logged out
    assert api("GET", "/api/company/me", admin).status_code == 403                 # the admin is not a company
    assert api("GET", "/api/distributor/me", co_a["token"]).status_code == 403     # and a company is not a distributor
    assert api("GET", "/api/admin/companies", co_a["token"]).status_code == 403


def test_products_are_isolated_between_companies(co_a, co_b, box):
    mine = add_product(co_a, box)
    theirs = add_product(co_b, box)
    a_ids = [p["id"] for p in api("GET", "/api/company/products", co_a["token"], params={"page_size": 100}).json()["items"]]
    assert mine["id"] in a_ids and theirs["id"] not in a_ids
    # B cannot see, change or delete A's product; the answer is the same "not found" as for a product that does not exist
    assert api("PUT", f"/api/company/products/{mine['id']}", co_b["token"], json=product_body("Hijack")).status_code == 404
    assert api("DELETE", f"/api/company/products/{mine['id']}", co_b["token"]).status_code == 404
    assert api("GET", f"/api/company/products/{mine['id']}", co_b["token"]).status_code in (404, 405)
    still = [p for p in api("GET", "/api/company/products", co_a["token"], params={"page_size": 100}).json()["items"] if p["id"] == mine["id"]][0]
    assert still["product_name"] == mine["product_name"]


def test_company_cannot_forge_its_name_badge_or_company_id(co_a, co_b, box):
    r = api("POST", "/api/company/products", co_a["token"], json=product_body(company_name="Someone Else Ltd", is_company_authenticated=True, company_id=co_b["id"]))
    assert r.status_code == 201
    box["products"].append(r.json()["id"])
    p = r.json()
    assert p["company_name"] == co_a["name"] and p["is_company_authenticated"] is False and p["company_id"] == co_a["id"]
    upd = api("PUT", f"/api/company/products/{p['id']}", co_a["token"], json=product_body("Renamed", company_name="Evil Co", is_company_authenticated=True))
    assert upd.json()["company_name"] == co_a["name"] and upd.json()["is_company_authenticated"] is False


def test_unreviewed_products_are_invisible_to_buyers(admin, co_a, box):
    p = add_product(co_a, box)
    assert p["listing_status"] == "pending_review"
    assert api("GET", f"/api/products/{p['id']}").status_code == 404                         # direct link
    found = api("GET", "/api/products", params={"q": p["product_name"]}).json()["items"]
    assert all(i["id"] != p["id"] for i in found)                                              # search
    assert api("POST", f"/api/admin/review/products/{p['id']}", admin, json={"decision": "approve"}).status_code == 200
    live = api("GET", f"/api/products/{p['id']}")
    assert live.status_code == 200
    assert not ({"company_id", "listing_status", "review_note", "updated_at", "supply_price"} & set(live.json()))   # no internal fields for visitors
    # editing a live product sends it back for review (it disappears until approved again)
    api("PUT", f"/api/company/products/{p['id']}", co_a["token"], json=product_body(p["product_name"], brief_info="changed"))
    assert api("GET", f"/api/products/{p['id']}").status_code == 404


def test_drafts_stay_private_and_rejection_needs_a_note(admin, co_a, box):
    d = api("POST", "/api/company/products", co_a["token"], json=product_body(submit=False))
    box["products"].append(d.json()["id"])
    assert d.json()["listing_status"] == "draft" and api("GET", f"/api/products/{d.json()['id']}").status_code == 404
    assert api("POST", f"/api/admin/review/products/{d.json()['id']}", admin, json={"decision": "approve"}).status_code == 404   # not submitted yet
    p = add_product(co_a, box)
    assert api("POST", f"/api/admin/review/products/{p['id']}", admin, json={"decision": "reject"}).status_code == 400
    assert api("POST", f"/api/admin/review/products/{p['id']}", admin, json={"decision": "reject", "note": "Add the needle size"}).status_code == 200
    mine = [x for x in api("GET", "/api/company/products", co_a["token"], params={"status": "rejected", "page_size": 100}).json()["items"] if x["id"] == p["id"]][0]
    assert mine["review_note"] == "Add the needle size"


def test_auto_publish_switch_lets_a_company_publish_directly(admin, co_a, box):
    assert api("PUT", f"/api/admin/companies/{co_a['id']}/features", admin, json={"features": {"auto_publish": True}}).status_code == 200
    try:
        p = add_product(co_a, box)
        assert p["listing_status"] == "published" and api("GET", f"/api/products/{p['id']}").status_code == 200
    finally:
        api("PUT", f"/api/admin/companies/{co_a['id']}/features", admin, json={"features": {"auto_publish": False}})


def test_unsafe_links_are_refused(co_a):
    for field, bad in (("image_url_1", "javascript:alert(1)"), ("presentation_slide_url", "data:text/html;base64,AAAA"), ("video_presentation_url", "//evil.example/x")):
        assert api("POST", "/api/company/products", co_a["token"], json=product_body(**{field: bad})).status_code == 422
    ok = api("POST", "/api/company/products", co_a["token"], json=product_body(image_url_1="https://example.com/a.png"))
    assert ok.status_code == 201
    api("DELETE", f"/api/company/products/{ok.json()['id']}", co_a["token"])


def test_media_upload_rules_and_isolation(admin, co_a, co_b, box):
    up = api("POST", "/api/company/media", co_a["token"], files={"file": ("brand logo.png", png_bytes(), "image/png")})
    assert up.status_code == 201, up.text
    mid = up.json()["media_id"]
    box["media"].append((co_a["token"], mid))
    pub = api("GET", up.json()["url"])
    assert pub.status_code == 200 and pub.headers["content-type"] == "image/png" and pub.headers["x-content-type-options"] == "nosniff"
    for name, blob in (("a.svg", b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"), ("a.html", b"<html><script>alert(1)</script>"),
                       ("a.exe", b"MZ\x90\x00\x03"), ("a.png", b"\x89PNG\r\n\x1a\n" + b"garbage" * 30), ("a.pdf", b"%PDF-1.4 /JavaScript (app.alert(1))")):
        assert api("POST", "/api/company/media", co_a["token"], files={"file": (name, blob, "application/octet-stream")}).status_code in (400, 415), name
    big = b"%PDF-1.4\n" + b"0" * (15 * 1024 * 1024 + 10)
    assert api("POST", "/api/company/media", co_a["token"], files={"file": ("big.pdf", big, "application/pdf")}).status_code == 413
    # another company can neither see nor delete it
    assert mid not in [m["media_id"] for m in api("GET", "/api/company/media", co_b["token"]).json()]
    assert api("DELETE", f"/api/company/media/{mid}", co_b["token"]).status_code == 404
    assert api("GET", f"/api/media/{mid}").status_code == 200
    assert api("GET", "/api/media/" + "0" * 32).status_code == 404 and api("GET", "/api/media/../../etc/passwd").status_code in (404, 400)
    assert api("DELETE", f"/api/company/media/{mid}", co_a["token"]).status_code == 200
    assert api("GET", f"/api/media/{mid}").status_code == 404


def test_feature_switches_block_the_panel_routes(admin, co_b):
    assert api("PUT", f"/api/admin/companies/{co_b['id']}/features", admin, json={"features": {"upload_media": False, "manage_reps": False}}).status_code == 200
    try:
        assert api("POST", "/api/company/media", co_b["token"], files={"file": ("a.png", png_bytes(), "image/png")}).status_code == 403
        assert api("GET", "/api/company/reps", co_b["token"]).status_code == 403
        assert api("GET", "/api/company/products", co_b["token"]).status_code == 200
    finally:
        api("PUT", f"/api/admin/companies/{co_b['id']}/features", admin, json={"features": {"upload_media": True, "manage_reps": True}})


def test_company_reps_are_isolated_and_territories_unique_per_company(co_a, co_b, box):
    r1 = api("POST", "/api/company/reps", co_a["token"], json={"name": "Rep One", "territories": "823, 824", "company_id": co_b["id"]})
    assert r1.status_code == 201 and r1.json()["company_id"] == co_a["id"]       # the company id sent in the body is ignored
    box["reps"].append(r1.json()["id"])
    assert api("POST", "/api/company/reps", co_a["token"], json={"name": "Rep Two", "territories": "824"}).status_code == 409
    r_b = api("POST", "/api/company/reps", co_b["token"], json={"name": "B Rep", "territories": "823"})
    assert r_b.status_code == 201
    box["reps"].append(r_b.json()["id"])
    assert r1.json()["id"] not in [r["id"] for r in api("GET", "/api/company/reps", co_b["token"]).json()]
    rid = r1.json()["id"]
    assert api("PUT", f"/api/company/reps/{rid}", co_b["token"], json={"name": "Hijacked"}).status_code == 404
    assert api("DELETE", f"/api/company/reps/{rid}", co_b["token"]).status_code == 404
    assert api("POST", f"/api/company/reps/{rid}/status", co_b["token"], json={"status": "suspended"}).status_code == 404
    assert api("PUT", f"/api/company/reps/{rid}/login", co_b["token"], json={"email": f"x-{SUFFIX}@example.com", "password": PASSWORD}).status_code == 404
    # the company can give its own rep a login, which is then a "rep" account
    assert api("PUT", f"/api/company/reps/{rid}/login", co_a["token"], json={"email": f"rep1-{SUFFIX}@example.com", "password": PASSWORD}).status_code == 200
    assert api("GET", "/api/auth/me", login(f"rep1-{SUFFIX}@example.com")).json()["role"] == "rep"


def test_view_as_is_read_only_logged_and_visible_to_the_company(admin, co_a, box):
    r = api("POST", "/api/admin/view-as", admin, json={"kind": "company", "id": co_a["id"]})
    assert r.status_code == 200, r.text
    vt = r.json()["token"]
    assert r.json()["expires_in"] == 1800
    assert api("GET", "/api/company/me", vt).json()["name"] == co_a["name"]               # can look
    assert api("GET", "/api/company/products", vt).status_code == 200
    blocked = api("POST", "/api/company/products", vt, json=product_body())
    assert blocked.status_code == 403 and "read-only" in blocked.json()["detail"].lower()      # cannot change
    assert api("DELETE", "/api/company/reps/0123456789abcdef01234567", vt).status_code == 403
    assert api("POST", "/api/company/media", vt, files={"file": ("a.png", png_bytes(), "image/png")}).status_code == 403
    assert api("GET", "/api/admin/companies", vt).status_code == 403                       # the token is the company's, not an admin's
    assert api("POST", "/api/admin/view-as", vt, json={"kind": "company", "id": co_a["id"]}).status_code == 403
    log = api("GET", "/api/company/access-log", co_a["token"]).json()                      # the company's own token sees the record
    assert any(row["action"] == "view_as.start" for row in log) and any(row["action"] == "view_as.page" for row in log)
    assert api("POST", "/api/company/products", co_a["token"], json=product_body(submit=False)).status_code == 201   # the real login still writes
    box["products"].extend(p["id"] for p in api("GET", "/api/company/products", co_a["token"], params={"status": "draft", "page_size": 100}).json()["items"])


def test_view_as_needs_a_login_an_admin_and_an_active_account(admin, co_a, co_b):
    c = api("POST", "/api/admin/companies", admin, json={"name": f"No Login Co {SUFFIX}"}).json()
    try:
        assert api("POST", "/api/admin/view-as", admin, json={"kind": "company", "id": c["id"]}).status_code == 404
    finally:
        api("DELETE", f"/api/admin/companies/{c['id']}", admin)
    assert api("POST", "/api/admin/view-as", co_b["token"], json={"kind": "company", "id": co_a["id"]}).status_code == 403
    assert api("POST", "/api/admin/view-as", admin, json={"kind": "company", "id": "nope"}).status_code in (404, 422)
    api("POST", f"/api/admin/companies/{co_b['id']}/status", admin, json={"status": "suspended"})
    try:
        assert api("POST", "/api/admin/view-as", admin, json={"kind": "company", "id": co_b["id"]}).status_code == 409
    finally:
        api("POST", f"/api/admin/companies/{co_b['id']}/status", admin, json={"status": "active"})
