"""Browser test of the Available / Available on order / Not available sign: shop cards, product page, admin list and form, company form.

    pip install playwright && playwright install chromium
    python tools/availability_ui_test.py
"""
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import responsive_audit as ra  # noqa: E402

PORT = 18093
srv = subprocess.Popen([sys.executable, str(ROOT / "dev_server.py"), "--port", str(PORT), "--host", "127.0.0.1", "--backend", "http://127.0.0.1:1"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(40):
    try:
        urllib.request.urlopen(f"http://127.0.0.1:{PORT}/", timeout=1).read(1)
        break
    except OSError:
        time.sleep(0.2)
results = []


def check(name, cond, extra=""):
    results.append(bool(cond))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))


seen = {"put": None, "post": None}
products = [{**ra.product(i), "availability": a, "created_at": "2026-11-20T10:00:00+00:00"} for i, a in ((1, "available"), (2, "on_order"), (3, "not_available"))]


def handler_for(role):
    def handler(route, request):
        path = "/" + request.url.split("/", 3)[3]
        base = path.split("?")[0]
        send = lambda body, status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
        if request.method == "PUT" and base.startswith("/api/admin/products/"):
            seen["put"] = json.loads(request.post_data or "{}")
            return send(seen["put"])
        if request.method == "POST" and base == "/api/company/products":
            seen["post"] = json.loads(request.post_data or "{}")
            return send({**seen["post"], "id": "new", "listing_status": "pending_review"}, 201)
        if base == "/api/admin/products":
            return send(ra.page_of(products))
        if base == "/api/search-check/config":
            return send({"mode": "off"})
        if base == "/api/products":
            return send(ra.page_of(products, size=12))
        res = ra.mock(base, request.method, role)
        status = 200
        if isinstance(res, tuple):
            res, status = res
        return send(res, status)
    return handler


try:
    with sync_playwright() as p:
        b = p.chromium.launch()

        def page_for(role, width=375):
            ctx = b.new_context(viewport={"width": width, "height": 800}, is_mobile=width <= 414)
            ctx.route("**/api/**", handler_for(role))
            if role:
                ctx.add_init_script('localStorage.setItem("medEdgeToken","mock")')
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)[:150]))
            return ctx, page, errors

        # shop cards and the product page
        ctx, page, errors = page_for(None)
        page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle"); page.wait_for_timeout(500)
        texts = page.eval_on_selector_all('[data-testid^="availability-"]', "els => els.map(e => e.textContent.trim())")
        check("each product card shows its availability sign", texts[:3] == ["Available", "Available on order", "Not available"], str(texts))
        check("the three signs use three different looks", len(set(page.eval_on_selector_all(".pb-avail .avail", "els => els.map(e => e.className.split(' ')[1])"))) == 3)
        check("no script errors (shop)", not errors, str(errors[:1]))
        ctx.close()
        ctx, page, errors = page_for("pro")
        page.goto(f"http://127.0.0.1:{PORT}/product-detail?id=p2", wait_until="networkidle"); page.wait_for_timeout(500)
        check("the product page shows the large sign", page.locator(".avail-lg").count() == 1, str(page.locator(".avail-lg").count()))
        ctx.close()

        # admin list: quick change, and the full form
        ctx, page, errors = page_for("admin", 1024)
        page.goto(f"http://127.0.0.1:{PORT}/admin", wait_until="networkidle"); page.wait_for_selector("[data-avail]", timeout=5000)
        check("the admin list has an availability dropdown on every row", page.locator("[data-avail]").count() == 3)
        page.select_option('[data-avail="p1"]', "not_available"); page.wait_for_timeout(500)
        check("changing it saves the product with the new availability", seen["put"] and seen["put"].get("availability") == "not_available", str(seen["put"] and seen["put"].get("availability")))
        check("the rest of the product is kept when saving", seen["put"] and seen["put"].get("product_name", "").startswith("Polyglactin"))
        page.click("[data-testid='admin-add-product-btn'], #admin-add-btn, button:has-text('Add Product')"); page.wait_for_timeout(400)
        opts = page.eval_on_selector_all('#product-form select[name="availability"] option', "els => els.map(e => e.textContent)") if page.locator('select[name="availability"]').count() else []
        check("the add / edit form has the availability choice", opts == ["Available", "Available on order", "Not available"], str(opts))
        check("no script errors (admin)", not errors, str(errors[:1]))
        ctx.close()

        # company panel form
        ctx, page, errors = page_for("company")
        page.goto(f"http://127.0.0.1:{PORT}/company", wait_until="networkidle"); page.click('[data-co-tab="products"]'); page.wait_for_timeout(500)
        check("company form has the availability choice", page.locator('#co-product-form select[name="availability"]').count() == 1)
        check("company list shows the sign", page.locator("[data-testid='co-products-table'] .avail").count() >= 1)
        page.fill('#co-product-form [name="product_name"]', "Test suture"); page.fill('#co-product-form [name="main_category"]', "Sutures"); page.fill('#co-product-form [name="sub_category"]', "Absorbable")
        page.select_option('#co-product-form select[name="availability"]', "on_order"); page.click('[data-testid="co-product-submit-btn"]'); page.wait_for_timeout(500)
        check("the company form sends the availability", seen["post"] and seen["post"].get("availability") == "on_order", str(seen["post"] and seen["post"].get("availability")))
        ctx.close()
        b.close()
finally:
    srv.terminate()
print(f"\n{sum(results)} of {len(results)} checks passed")
sys.exit(0 if all(results) else 1)
