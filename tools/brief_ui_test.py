"""Browser test: the product brief shows as highlighted bullet points (shop cards, product page).

    pip install playwright && playwright install chromium
    python tools/brief_ui_test.py [--shots folder]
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

PORT = 18095
shots = sys.argv[sys.argv.index("--shots") + 1] if "--shots" in sys.argv else ""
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


BRIEFS = {
    "p1": "Coated braided absorbable suture\n- Retains tensile strength for about three weeks\n• Violet, 90 cm, USP 2-0\nSterile, single use\nEthylene oxide sterilised",
    "p2": "Coated braided absorbable suture for soft tissue approximation and ligation. Retains tensile strength for about three weeks. Violet, 90 cm.",
    "p3": "",
    "p4": "Averyveryveryveryveryveryveryveryveryveryveryveryveryveryveryverylongwordwithoutanyspaces <script>alert(1)</script>\nSecond point",
}
products = [{**ra.product(i), "brief_info": BRIEFS[f"p{i}"], "availability": "available"} for i in (1, 2, 3, 4)]
for p, i in zip(products, (1, 2, 3, 4)):
    p["id"] = f"p{i}"


def handler(route, request):
    base = "/" + request.url.split("/", 3)[3].split("?")[0]
    send = lambda body, status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
    if base == "/api/search-check/config":
        return send({"mode": "off"})
    if base == "/api/products":
        return send(ra.page_of(products, size=12))
    if base.startswith("/api/products/p") and base.count("/") == 3:
        return send({**next(p for p in products if p["id"] == base.rsplit("/", 1)[1]), "locked": True})
    res = ra.mock(base, request.method, None)
    status = 200
    if isinstance(res, tuple):
        res, status = res
    return send(res, status)


try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        for width in (320, 1024):
            ctx = b.new_context(viewport={"width": width, "height": 900}, is_mobile=width <= 414)
            ctx.route("**/api/**", handler)
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)[:150]))
            page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle"); page.wait_for_timeout(600)
            cards = page.locator("[data-testid^='product-card']")
            lists = page.locator(".pb-brief .brief-list")
            check(f"[{width}px] cards with a brief show a bullet list (the empty one shows none)", lists.count() == 3, str(lists.count()))
            first = page.locator(".pb-brief .brief-list").nth(0)
            points = first.locator("li:not(.brief-more) mark").all_inner_texts()
            want = ["Coated braided absorbable suture", "Retains tensile strength for about three weeks", "Violet, 90 cm, USP 2-0"][: 2 if width <= 400 else 3]
            check(f"[{width}px] a card shows its first {len(want)} points, one per line, typed bullets removed", points == want, str(points))
            check(f"[{width}px] a card says how many more points there are", first.locator(".brief-more").inner_text() == f"+{5 - len(want)} more", first.locator(".brief-more").inner_text())
            second = page.locator(".pb-brief .brief-list").nth(1).locator("li:not(.brief-more) mark").all_inner_texts()
            check(f"[{width}px] a paragraph is split into one point per sentence", len(second) == (2 if width <= 400 else 3) and second[0].endswith("ligation."), str(second))
            bg = page.eval_on_selector(".pb-brief mark", "e => getComputedStyle(e).backgroundColor")
            check(f"[{width}px] every point is highlighted", bg == "rgb(221, 243, 240)", bg)
            tops = first.locator("li").evaluate_all("els => els.map(e => Math.round(e.getBoundingClientRect().top))")
            check(f"[{width}px] points are on separate lines", len(set(tops)) == len(tops), str(tops))
            check(f"[{width}px] a script typed in the brief is shown as text and never runs", page.locator(".pb-brief script").count() == 0 and "alert(1)" in page.inner_text(".pb-brief >> nth=3") and not errors, str(errors[:1]))
            over = page.evaluate("() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1")
            check(f"[{width}px] a very long word does not push the page wider", not over)
            if shots:
                Path(shots).mkdir(parents=True, exist_ok=True)
                page.screenshot(path=f"{shots}/brief-shop-{width}.png", full_page=False)
            # product page
            page.goto(f"http://127.0.0.1:{PORT}/product-detail?id=p1", wait_until="networkidle"); page.wait_for_timeout(500)
            lines = page.locator(".detail-brief mark").all_inner_texts()
            check(f"[{width}px] the product page shows all five points", len(lines) == 5 and lines[3] == "Sterile, single use", str(lines))
            check(f"[{width}px] the product page has no '+ more'", page.locator(".detail-brief .brief-more").count() == 0)
            if shots:
                page.screenshot(path=f"{shots}/brief-detail-{width}.png", full_page=False)
            ctx.close()
        b.close()
finally:
    srv.terminate()
print(f"\n{sum(results)} of {len(results)} checks passed")
sys.exit(0 if all(results) else 1)
