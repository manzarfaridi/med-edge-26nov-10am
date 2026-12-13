"""Browser test of the "I'm not a robot" search check, using the REAL server-side check code (backend/searchguard.py).
The page runs in a real headless Chromium; the API is replaced by a stand-in that applies the same rules as the server.

    pip install playwright && playwright install chromium
    python tools/search_check_ui_test.py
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
sys.path.insert(0, str(ROOT / "backend"))
import responsive_audit as ra  # noqa: E402
import searchguard as sg  # noqa: E402

PORT, SECRET, BITS = 18092, "ui-test-secret", 12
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


class FakeServer:
    """Applies the same rules as backend/routes_searchcheck.py and routes_public.list_products."""

    def __init__(self):
        self.used = sg.UsedChallenges()
        self.search_requests = []   # (had_pass, status)

    def handle(self, route, request):
        path = "/" + request.url.split("/", 3)[3]
        base = path.split("?")[0]
        send = lambda body, status=200: route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
        if base == "/api/search-check/config":
            return send({"mode": "builtin", "site_key": "", "pass_minutes": 30})
        if base == "/api/search-check/challenge":
            return send(sg.make_challenge(SECRET, BITS))
        if base == "/api/search-check/verify":
            body = json.loads(request.post_data or "{}")
            problem = sg.check_solution(SECRET, body.get("challenge"), body.get("answer"))
            if problem or not self.used.take(str((body.get("challenge") or {}).get("nonce")), int((body.get("challenge") or {}).get("exp", 0)), time.time()):
                return send({"detail": "The check did not pass. Please try again."}, 400)
            return send({"pass": sg.make_pass(SECRET, 30), "expires_in": 1800})
        if base == "/api/products" and "q=" in path and "q=&" not in path and not path.endswith("q="):
            headers = request.headers
            logged_in = "authorization" in headers
            ok = logged_in or sg.check_pass(SECRET, headers.get("x-search-pass", ""))
            self.search_requests.append((bool(headers.get("x-search-pass")), 200 if ok else 428))
            if not ok:
                return send({"detail": "Please confirm you are not a robot to use search."}, 428)
        res = ra.mock(base, request.method, "free" if "authorization" in request.headers else None)
        status = 200
        if isinstance(res, tuple):
            res, status = res
        return send(res, status)


def new_page(browser, logged_in=False, server=None):
    ctx = browser.new_context(viewport={"width": 375, "height": 740}, is_mobile=True)
    server = server or FakeServer()
    ctx.route("**/api/**", server.handle)
    if logged_in:
        ctx.add_init_script('localStorage.setItem("medEdgeToken","mock")')
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:150]))
    return ctx, page, server, errors


try:
    with sync_playwright() as p:
        b = p.chromium.launch()

        # 1. a visitor focuses the search box, ticks the box, then searches
        ctx, page, server, errors = new_page(b)
        page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
        check("browsing the catalogue needs no check", page.locator("#search-check-modal").count() == 0)
        page.click("#global-search-input"); page.wait_for_selector("#sc-check", timeout=3000)
        check("clicking the search box opens the check window", page.locator('[data-testid="search-check-modal"]').count() == 1)
        check("the window has a close button", page.locator('[data-testid="search-check-close-btn"]').count() == 1)
        page.check("#sc-check")
        page.wait_for_selector("#search-check-modal", state="detached", timeout=8000)
        pass_saved = page.evaluate("sessionStorage.getItem('mededge_search_pass')")
        check("a pass is kept for this tab", bool(pass_saved) and json.loads(pass_saved)["exp"] > time.time() * 1000)
        page.fill("#global-search-input", "suture"); page.press("#global-search-input", "Enter"); page.wait_for_timeout(700)
        check("the search sends the pass and succeeds", server.search_requests and all(had and st == 200 for had, st in server.search_requests), str(server.search_requests))
        check("no second check window for the next search", page.locator("#search-check-modal").count() == 0)
        page.click("#global-search-input"); page.wait_for_timeout(300)
        check("clicking the box again does not ask again", page.locator("#search-check-modal").count() == 0)
        check("no script errors (visitor flow)", not errors, str(errors[:1]))
        ctx.close()

        # 2. a shared link with ?q= : the server answers 428, the check opens, then the search is retried
        ctx, page, server, errors = new_page(b)
        page.goto(f"http://127.0.0.1:{PORT}/?q=suture", wait_until="domcontentloaded")
        page.wait_for_selector("#sc-check", timeout=5000)
        check("a link with a search asks for the check first", server.search_requests and server.search_requests[0] == (False, 428), str(server.search_requests))
        page.check("#sc-check"); page.wait_for_selector("#search-check-modal", state="detached", timeout=8000); page.wait_for_timeout(600)
        check("the search is repeated with the pass", server.search_requests[-1] == (True, 200), str(server.search_requests))
        check("results are shown after the check", page.locator(".product-card, [data-testid^='product-card']").count() > 0)
        ctx.close()

        # 3. closing the window does not search; Esc closes; the window comes back on the next try
        ctx, page, server, errors = new_page(b)
        page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
        page.click("#global-search-input"); page.wait_for_selector("#sc-check")
        page.keyboard.press("Escape"); page.wait_for_timeout(200)
        check("Esc closes the check window", page.locator("#search-check-modal").count() == 0)
        page.fill("#global-search-input", "suture"); page.press("#global-search-input", "Enter"); page.wait_for_timeout(500)
        check("trying to search again opens it again (click or Enter)", page.locator("#search-check-modal").count() == 1)
        check("no search got through without a pass (the server refused them)", all(st == 428 for _, st in server.search_requests), str(server.search_requests))
        page.click('[data-testid="search-check-close-btn"]'); page.wait_for_timeout(200)
        check("the close button closes it", page.locator("#search-check-modal").count() == 0)
        ctx.close()

        # 3b. a shared link: after the visitor closes the window it does not keep popping up by itself
        ctx, page, server, errors = new_page(b)
        page.goto(f"http://127.0.0.1:{PORT}/?q=suture", wait_until="domcontentloaded")
        page.wait_for_selector("#sc-check", timeout=5000); page.keyboard.press("Escape"); page.wait_for_timeout(900)
        check("after closing, a link-started search does not reopen the window by itself", page.locator("#search-check-modal").count() == 0)
        ctx.close()

        # 4. logged-in users are never asked
        ctx, page, server, errors = new_page(b, logged_in=True)
        page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
        page.click("#global-search-input"); page.fill("#global-search-input", "suture"); page.press("#global-search-input", "Enter"); page.wait_for_timeout(700)
        check("a logged-in user is not asked", page.locator("#search-check-modal").count() == 0 and server.search_requests and all(st == 200 for _, st in server.search_requests), str(server.search_requests))
        ctx.close()

        # 5. an old (expired) pass counts as no pass; wrong or reused answers are refused by the server rules
        ctx, page, server, errors = new_page(b)
        page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
        page.evaluate("sessionStorage.setItem('mededge_search_pass', JSON.stringify({pass: 'x.y.z', exp: Date.now() - 1000}))")
        page.click("#global-search-input"); page.wait_for_selector("#sc-check", timeout=3000)
        check("an expired pass is ignored", True)
        page.keyboard.press("Escape")
        challenge = page.evaluate("fetch('/api/search-check/challenge', {method: 'POST'}).then(r => r.json())")
        answer = sg.solve(challenge)
        verify = lambda ch, ans: page.evaluate("([c, a]) => fetch('/api/search-check/verify', {method: 'POST', body: JSON.stringify({challenge: c, answer: a})}).then(r => r.status)", [ch, ans])
        check("a wrong answer is refused", verify(challenge, "1" if answer != "1" else "2") == 400)
        check("the right answer is accepted once", verify(challenge, answer) == 200)
        check("the same answer cannot be used twice", verify(challenge, answer) == 400)
        check("an easier puzzle (changed difficulty) is refused", verify({**challenge, "bits": 8}, answer) == 400)
        ctx.close()
        b.close()
finally:
    srv.terminate()
print(f"\n{sum(results)} of {len(results)} checks passed")
sys.exit(0 if all(results) else 1)
