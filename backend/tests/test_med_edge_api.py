# Med-Edge API regression tests: public catalog, admin auth, product CRUD, settings, CSV upload
import io
import os

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
ADMIN_EMAIL, ADMIN_PASSWORD = "admin@med-edge.in", "Admin@123"
DEFAULT_SETTINGS = {"whatsapp_order_number": "+919876543210", "shop_phone_number": "+919876543210",
                    "hero_bg_image_url": "/images/hero.jpg"}


@pytest.fixture(scope="module")
def token():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    if r.status_code != 200:
        pytest.skip(f"admin login failed {r.status_code}")
    return r.json()["token"]


@pytest.fixture(scope="module")
def auth(token):
    return {"Authorization": f"Bearer {token}"}


# ---------- Public catalog ----------
class TestPublic:
    def test_health(self):
        r = requests.get(f"{BASE_URL}/api/")
        assert r.status_code == 200 and r.json()["status"] == "ok"

    def test_settings(self):
        r = requests.get(f"{BASE_URL}/api/settings")
        assert r.status_code == 200
        d = r.json()
        for k in DEFAULT_SETTINGS:
            assert k in d
        assert "_id" not in d

    def test_filters(self):
        d = requests.get(f"{BASE_URL}/api/filters").json()
        for c in ["Ethicon", "B. Braun", "Aesculap", "Synthes"]:
            assert c in d["companies"]
        assert all("sub_categories" in c and "count" in c for c in d["categories"])
        assert sum(c["count"] for c in d["categories"]) >= 10

    def test_products_list_no_supply_price(self):
        r = requests.get(f"{BASE_URL}/api/products")
        assert r.status_code == 200
        d = r.json()
        assert d["page"] == 1 and d["page_size"] == 24 and d["total"] >= 10
        assert len(d["items"]) >= 10
        for p in d["items"]:
            assert "supply_price" not in p and "_id" not in p
            assert isinstance(p["id"], str)
        assert "supply_price" not in r.text

    def test_search_q(self):
        d = requests.get(f"{BASE_URL}/api/products", params={"q": "ethicon"}).json()
        assert d["total"] >= 1
        assert all("ethicon" in (p["company_name"] + p["product_name"] + p["main_category"] + p["sub_category"]).lower() for p in d["items"])

    def test_search_regex_special(self):
        r = requests.get(f"{BASE_URL}/api/products", params={"q": "(.*["})
        assert r.status_code == 200 and r.json()["total"] == 0

    def test_company_repeated(self):
        d = requests.get(f"{BASE_URL}/api/products", params=[("company", "Ethicon"), ("company", "Synthes")]).json()
        assert d["total"] >= 2
        assert {p["company_name"] for p in d["items"]} <= {"Ethicon", "Synthes"}
        assert len({p["company_name"] for p in d["items"]}) == 2

    def test_category_filters(self):
        f = requests.get(f"{BASE_URL}/api/filters").json()
        cat = f["categories"][0]
        d = requests.get(f"{BASE_URL}/api/products", params={"main_category": cat["name"]}).json()
        assert d["total"] == cat["count"]
        sub = cat["sub_categories"][0]
        d2 = requests.get(f"{BASE_URL}/api/products", params={"main_category": cat["name"], "sub_category": sub}).json()
        assert d2["total"] >= 1 and all(p["sub_category"] == sub for p in d2["items"])

    def test_pagination(self):
        d = requests.get(f"{BASE_URL}/api/products", params={"page": 2, "page_size": 3}).json()
        assert d["page"] == 2 and len(d["items"]) == 3 and d["pages"] == -(-d["total"] // 3)
        assert requests.get(f"{BASE_URL}/api/products", params={"page": 0}).status_code == 422
        assert requests.get(f"{BASE_URL}/api/products", params={"page_size": 101}).status_code == 422

    def test_product_detail_and_404(self):
        pid = requests.get(f"{BASE_URL}/api/products").json()["items"][0]["id"]
        r = requests.get(f"{BASE_URL}/api/products/{pid}")
        assert r.status_code == 200 and r.json()["id"] == pid and "supply_price" not in r.json()
        assert requests.get(f"{BASE_URL}/api/products/invalid").status_code == 404
        assert requests.get(f"{BASE_URL}/api/products/000000000000000000000000").status_code == 404


# ---------- Admin auth ----------
class TestAdminAuth:
    def test_wrong_password(self):
        r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": "test_wrongpw_regress@example.com", "password": "wrong-pw"})
        assert r.status_code == 401

    def test_login_ok(self, token, auth):
        assert isinstance(token, str) and len(token) > 20
        assert requests.get(f"{BASE_URL}/api/auth/me", headers=auth).json()["role"] == "admin"

    @pytest.mark.parametrize("method,path", [
        ("get", "/api/admin/products"), ("post", "/api/admin/products"),
        ("get", "/api/admin/products/000000000000000000000000"),
        ("put", "/api/admin/products/000000000000000000000000"),
        ("delete", "/api/admin/products/000000000000000000000000"),
        ("put", "/api/admin/settings"), ("post", "/api/admin/products/csv-upload")])
    def test_no_token_401(self, method, path):
        r = getattr(requests, method)(f"{BASE_URL}{path}")
        assert r.status_code == 401
        r2 = getattr(requests, method)(f"{BASE_URL}{path}", headers={"Authorization": "Bearer garbage"})
        assert r2.status_code == 401


# ---------- Admin product CRUD + CSV ----------
class TestAdminProducts:
    created = []

    def test_crud(self, auth):
        body = {"product_name": "TEST_Suture Alpha", "company_name": "TEST_Co", "main_category": "TEST_Main",
                "sub_category": "TEST_Sub", "mrp_price": 999, "supply_price": 555, "tax_percentage": 12}
        r = requests.post(f"{BASE_URL}/api/admin/products", json=body, headers=auth)
        assert r.status_code == 201
        p = r.json()
        self.created.append(p["id"])
        assert p["supply_price"] == 555
        pub = requests.get(f"{BASE_URL}/api/products/{p['id']}").json()
        assert pub["product_name"] == "TEST_Suture Alpha" and "supply_price" not in pub
        adm = requests.get(f"{BASE_URL}/api/admin/products/{p['id']}", headers=auth).json()
        assert adm["supply_price"] == 555
        # search in admin list
        lst = requests.get(f"{BASE_URL}/api/admin/products", params={"q": "TEST_Suture Alpha"}, headers=auth).json()
        assert any(i["id"] == p["id"] for i in lst["items"])
        # update
        body["product_name"] = "TEST_Suture Beta"
        r = requests.put(f"{BASE_URL}/api/admin/products/{p['id']}", json=body, headers=auth)
        assert r.status_code == 200 and r.json()["product_name"] == "TEST_Suture Beta"
        assert requests.get(f"{BASE_URL}/api/products/{p['id']}").json()["product_name"] == "TEST_Suture Beta"
        # delete
        assert requests.delete(f"{BASE_URL}/api/admin/products/{p['id']}", headers=auth).status_code == 200
        assert requests.get(f"{BASE_URL}/api/products/{p['id']}").status_code == 404
        assert requests.delete(f"{BASE_URL}/api/admin/products/{p['id']}", headers=auth).status_code == 404
        self.created.remove(p["id"])

    def test_create_validation(self, auth):
        r = requests.post(f"{BASE_URL}/api/admin/products", json={"product_name": ""}, headers=auth)
        assert r.status_code == 422
        r = requests.post(f"{BASE_URL}/api/admin/products", json={"product_name": "TEST_x", "company_name": "a",
                          "main_category": "a", "sub_category": "a", "mrp_price": -5}, headers=auth)
        assert r.status_code == 422

    def test_update_404(self, auth):
        body = {"product_name": "TEST_x", "company_name": "a", "main_category": "a", "sub_category": "a"}
        assert requests.put(f"{BASE_URL}/api/admin/products/000000000000000000000000", json=body, headers=auth).status_code == 404

    def test_csv_upload(self, auth):
        csv_text = ("id,product_name,company_name,main_category,sub_category,is_company_authenticated,mrp_price,supply_price\n"
                    ",TEST_CSV One,TEST_CsvCo,TEST_CsvMain,TEST_CsvSub,yes,100,50\n"
                    ",TEST_CSV Bad,,TEST_CsvMain,TEST_CsvSub,no,100,50\n"
                    ",TEST_CSV BadPrice,TEST_CsvCo,TEST_CsvMain,TEST_CsvSub,no,abc,50\n")
        r = requests.post(f"{BASE_URL}/api/admin/products/csv-upload", headers=auth,
                          files={"file": ("p.csv", io.BytesIO(csv_text.encode()), "text/csv")})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["inserted"] == 1 and d["error_count"] == 2
        assert {e["row"] for e in d["errors"]} == {3, 4}
        lst = requests.get(f"{BASE_URL}/api/admin/products", params={"q": "TEST_CSV One"}, headers=auth).json()
        assert lst["total"] == 1
        pid = lst["items"][0]["id"]
        self.created.append(pid)
        assert lst["items"][0]["is_company_authenticated"] is True
        # update via id
        csv2 = (f"id,product_name,company_name,main_category,sub_category,mrp_price\n"
                f"{pid},TEST_CSV One Updated,TEST_CsvCo,TEST_CsvMain,TEST_CsvSub,200\n")
        d2 = requests.post(f"{BASE_URL}/api/admin/products/csv-upload", headers=auth,
                           files={"file": ("p.csv", io.BytesIO(csv2.encode()), "text/csv")}).json()
        assert d2["updated"] == 1 and d2["inserted"] == 0
        assert requests.get(f"{BASE_URL}/api/products/{pid}").json()["mrp_price"] == 200

    def test_csv_bad_header(self, auth):
        r = requests.post(f"{BASE_URL}/api/admin/products/csv-upload", headers=auth,
                          files={"file": ("p.csv", io.BytesIO(b"foo,bar\n1,2\n"), "text/csv")})
        assert r.status_code == 400

    @classmethod
    def teardown_class(cls):
        t = requests.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}).json()["token"]
        for pid in cls.created:
            requests.delete(f"{BASE_URL}/api/admin/products/{pid}", headers={"Authorization": f"Bearer {t}"})


# ---------- Settings ----------
class TestSettings:
    def test_update_and_restore(self, auth):
        new = {"whatsapp_order_number": "+911234567890", "shop_phone_number": "+91 99999 88888",
               "hero_bg_image_url": "/images/hero.jpg"}
        cur = requests.get(f"{BASE_URL}/api/settings").json()  # snapshot real values, restore them after
        original = {k: cur[k] for k in DEFAULT_SETTINGS}
        try:
            r = requests.put(f"{BASE_URL}/api/admin/settings", json=new, headers=auth)
            assert r.status_code == 200 and r.json()["whatsapp_order_number"] == "+911234567890"
            assert requests.get(f"{BASE_URL}/api/settings").json()["shop_phone_number"] == "+91 99999 88888"
        finally:
            requests.put(f"{BASE_URL}/api/admin/settings", json=original, headers=auth)
        assert requests.get(f"{BASE_URL}/api/settings").json()["whatsapp_order_number"] == original["whatsapp_order_number"]

    def test_validation(self, auth):
        for bad in [{"whatsapp_order_number": "abc", "shop_phone_number": "+919876543210"},
                    {"whatsapp_order_number": "123", "shop_phone_number": "+919876543210"}]:  # partial update: missing fields are allowed now
            assert requests.put(f"{BASE_URL}/api/admin/settings", json=bad, headers=auth).status_code == 422
