"""Browser checks of the wording and small features from the corrections list: header, footer, hero text, FAQ, help widget,
Find Sales Point, Contact map, search box look, dropdown behaviour.

    pip install playwright && playwright install chromium
    python tools/corrections_ui_test.py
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

PORT = 18094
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


NEW_SENTENCE = "Med-Edge Solutions is a surgeon-centric search and supply platform dedicated to providing hospitals with the right medical sutures."
overrides = {}


def handler(route, request):
    base = "/" + request.url.split("/", 3)[3].split("?")[0]
    if base == "/api/settings":
        body = {**ra.SETTINGS, **overrides}
    elif base == "/api/search-check/config":
        body = {"mode": "off"}
    else:
        body = ra.mock(base, request.method, None)
        if isinstance(body, tuple):
            body = body[0]
    route.fulfill(status=200, content_type="application/json", body=json.dumps(body))


try:
    with sync_playwright() as p:
        b = p.chromium.launch()

        def open_page(path, width=1024):
            ctx = b.new_context(viewport={"width": width, "height": 800}, is_mobile=width <= 414)
            ctx.route("**/api/**", handler)
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)[:150]))
            page.goto(f"http://127.0.0.1:{PORT}{path}", wait_until="networkidle"); page.wait_for_timeout(500)
            return ctx, page, errors

        # ---- header, footer, hero (items 1-7, 11)
        ctx, page, errors = open_page("/")
        nav = page.inner_text(".main-nav")
        check("header has no Reviews or Contact link", "Reviews" not in nav and "Contact" not in nav, nav)
        check("header still has Products, How to Order, Brands", all(w in nav for w in ("Products", "How to Order", "Brands")), nav)
        footer = page.inner_text("footer")
        check("footer says Med-Edge Solutions and no Bihar Drugs Agency", "Med-Edge Solutions" in footer and "Bihar Drugs Agency" not in footer and "Bihardrugsagency" not in footer and "BDA" not in footer, footer[:300])
        check("footer phone is 9892361177 and is a call link", page.locator('[data-testid="footer-phone"]').inner_text() == "9892361177" and page.locator('[data-testid="footer-phone"]').get_attribute("href") == "tel:+919892361177")
        links = page.eval_on_selector_all("footer a", "els => els.map(e => e.textContent.trim())")
        check("footer link says FAQ (capitals)", "FAQ" in links and "Faq" not in links, str(links))
        check("footer text is the new sentence", NEW_SENTENCE in footer)
        quick = page.eval_on_selector_all(".bda-f-quick-links a", "els => els.map(e => [e.textContent.trim(), e.getAttribute('href')])")
        check("Privacy Policy, Terms and Refund links are in the same row as Home, About and FAQ", quick == [["Home", "/"], ["Brands", "/brands"], ["Reviews", "/reviews"], ["About", "/about"], ["FAQ", "/faq"], ["Contact", "/contact"], ["Privacy Policy", "/privacy-policy"], ["Terms & Conditions", "/terms"], ["Refund & Cancellation", "/refund-policy"]], str(quick))
        look = page.eval_on_selector_all(".bda-f-quick-links a", "els => [...new Set(els.map(e => { const c = getComputedStyle(e); return [c.color, c.fontSize, c.fontWeight].join('|'); }))]")
        check("all nine links have the same look", len(look) == 1, str(look))
        check("the separate legal bar is gone", page.locator(".bda-f-legal-bar").count() == 0)
        check("hero headline is the new one", page.inner_text('[data-testid="hero-heading"]') == "Surgeon-Centric Search and Supply Platform", page.inner_text('[data-testid="hero-heading"]'))
        check("hero text is the new sentence", NEW_SENTENCE in page.inner_text(".hero"))
        border = page.eval_on_selector("#global-search-input", "e => getComputedStyle(e).borderTopColor + ' ' + getComputedStyle(e).borderTopWidth")
        check("search box has a thin white border", border.startswith("rgba(255, 255, 255, 0.85)") and border.endswith("1px"), border)
        search_w = page.eval_on_selector(".search", "e => e.getBoundingClientRect().width")
        check("search box is wider than before (it was limited to 560px)", search_w > 560, str(search_w))

        # ---- help widget (items 13, 14, 15, 16)
        buttons = page.eval_on_selector_all(".support-fab", "els => els.map(e => ({text: e.textContent.trim(), top: Math.round(e.getBoundingClientRect().top)}))")
        check("Find Sales Point button sits right below Need Help", len(buttons) == 2 and buttons[0]["text"] == "Need Help?" and buttons[1]["text"] == "Find Sales Point" and buttons[1]["top"] > buttons[0]["top"], str(buttons))
        page.click("#support-fab"); page.wait_for_timeout(200)
        topics = page.eval_on_selector_all(".support-chips button", "els => els.map(e => e.textContent.trim())")
        check("Hospital Orders topic is gone", topics and not any("Hospital Order" in t for t in topics) and any("KYC" in t for t in topics), str(topics))
        page.click("text=KYC Verification Process"); page.wait_for_timeout(200)
        kyc = page.inner_text('[data-testid="support-answer"]')
        check("KYC answer is the new text", "Once submitted, our team will review your documents. You can track your status (Pending, Verified, or Rejected) anytime." in kyc and "we’ll show the reason so you can quickly re-upload it in My Account" in kyc, kyc)
        page.click("text=Pro Membership Benefits"); page.wait_for_timeout(200)
        items = page.eval_on_selector_all('[data-testid="support-answer"] li', "els => els.map(e => e.textContent.trim())")
        check("Pro answer is a list of the four benefits", len(items) == 4 and items[0].startswith("Zero-Middleman Pricing:") and items[3].startswith("Clinical Decision Tools:"), str(items))
        check("the old Pro sentence is gone", "Available after KYC verification" not in page.inner_text(".support-panel"))

        # ---- Find Sales Point window (item 13)
        page.click("#sales-fab"); page.wait_for_selector("#sales-modal")
        check("opening Find Sales Point closes the help chat", not page.locator(".support-panel").is_visible())
        check("it shows the drawn map, the address, a directions link and a call link", page.locator('[data-testid="sales-point-drawn-map"]').count() == 1 and "Murarpur, Gaya" in page.inner_text('[data-testid="sales-point-address"]')
              and page.locator('[data-testid="sales-point-directions-btn"]').get_attribute("href").startswith("https://www.google.com/maps") and page.locator('[data-testid="sales-point-call-btn"]').get_attribute("href").startswith("tel:"))
        names = page.eval_on_selector_all("#sales-modal svg text", "els => els.map(e => e.textContent.trim())")
        want = ["Vivek Janch Ghar", "Gouri Bhawan", "SBI ATM", "Mazar", "Mandir", "GOUTAM BUDHA ROAD", "KHAIRAT AHMED ROAD", "NORTH DWA MANDI"]
        check("the map has all the names from the supplied design", all(n in names for n in want), str(names))
        check("the map has no 'You are here' / compass / caption left over", not any(n in names for n in ("You are here", "N", "Sales Point")) and page.locator("#sales-modal figcaption").count() == 0, str(names))
        geo = page.evaluate("""() => {
          const box = (e) => { const b = e.getBBox(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
          const svg = document.querySelector('#sales-modal svg');
          const label = (t) => [...svg.querySelectorAll('text')].find((e) => e.textContent.trim() === t);
          const at = (e) => { const m = e.getCTM(), b = e.getBBox(); return { cx: m.a * (b.x + b.width / 2) + m.e, cy: m.d * (b.y + b.height / 2) + m.f, w: b.width * m.a, h: b.height * m.d }; };
          const icon = (n) => [...svg.querySelectorAll('[data-icon="' + n + '"]')].map(at);
          const text = (t) => at(label(t));
          return { mazarIcons: icon('mazar'), mandirIcons: icon('mandir'), mazarText: text('Mazar'), mandirText: text('Mandir'), pin: icon('pin') };
        }""")
        near = lambda i, t: abs(i["cx"] - t["cx"]) <= 30 and 0 < t["cy"] - i["cy"] <= 40
        check("exactly one small Mazar dome, right above the word Mazar (not in the top block)", len(geo["mazarIcons"]) == 1 and near(geo["mazarIcons"][0], geo["mazarText"]) and geo["mazarIcons"][0]["w"] <= 24 and geo["mazarIcons"][0]["cy"] > 150, str(geo))
        check("exactly one small Mandir, right above the word Mandir", len(geo["mandirIcons"]) == 1 and near(geo["mandirIcons"][0], geo["mandirText"]) and geo["mandirIcons"][0]["w"] <= 24, str(geo))
        check("the location pin is by the Mazar", len(geo["pin"]) == 1 and abs(geo["pin"][0]["cx"] - geo["mazarText"]["cx"]) < 60, str(geo["pin"]))
        page.click('[data-testid="sales-modal-close-btn"]'); check("the X closes it", page.locator("#sales-modal").count() == 0)
        page.click("#sales-fab"); page.keyboard.press("Escape"); check("Esc closes it", page.locator("#sales-modal").count() == 0)
        page.click("#sales-fab"); page.mouse.click(5, 5); page.wait_for_timeout(150); check("clicking outside closes it", page.locator("#sales-modal").count() == 0)
        check("no script errors (home)", not errors, str(errors[:1]))
        ctx.close()

        # the admin's own picture replaces the drawn map; no directions link when none is set
        overrides.update(sales_point_image_url="/images/hero.jpg", sales_point_directions_url="")
        ctx, page, errors = open_page("/")
        page.click("#sales-fab"); page.wait_for_selector("#sales-modal")
        check("a picture set by the admin replaces the drawn map", page.locator(".sp-image").count() == 1 and page.locator('[data-testid="sales-point-drawn-map"]').count() == 0)
        check("no directions button when no link is set", page.locator('[data-testid="sales-point-directions-btn"]').count() == 0)
        ctx.close()
        overrides.clear()

        # ---- Contact page map (item 18)
        ctx, page, errors = open_page("/contact")
        frame = page.locator('[data-testid="contact-map-frame"]')
        check("Contact page has a map", frame.count() == 1 and frame.get_attribute("src").startswith("https://maps.google.com/maps"))
        check("Contact page shows the new phone number", "9892361177" in page.inner_text("main"))
        ctx.close()
        overrides.update(map_embed_url="https://evil.example.com/steal")
        ctx, page, errors = open_page("/contact")
        check("a map link that is not Google's is never put in a frame", page.locator("iframe").count() == 0 and page.locator('[data-testid="sales-point-drawn-map"]').count() == 1)
        ctx.close()
        overrides.clear()

        # ---- dropdown hides the help buttons while open (item 8), on a phone
        ctx, page, errors = open_page("/", width=375)
        page.click(".menu-trigger"); page.wait_for_timeout(200)
        hidden = page.evaluate("getComputedStyle(document.querySelector('.support-widget')).visibility")
        check("help buttons are hidden while Companies / Categories is open", hidden == "hidden", hidden)
        page.keyboard.press("Escape"); page.mouse.click(5, 300); page.wait_for_timeout(250)
        check("help buttons come back when it closes", page.evaluate("getComputedStyle(document.querySelector('.support-widget')).visibility") == "visible")
        ctx.close()

        # ---- Brands page: the card button looks like the Back button and still goes to the brand's products
        ctx, page, errors = open_page("/brands")
        btn = page.locator('[data-testid^="brand-products-"]').first
        back = page.locator("[data-back]").first
        look = lambda loc: loc.evaluate("e => { const c = getComputedStyle(e); return [c.backgroundColor, c.color, c.borderTopColor, c.borderTopWidth, c.borderRadius, c.height, c.fontWeight].join('|'); }")
        check("brand button has the Back button look", look(btn) == look(back), f"{look(btn)}  vs  {look(back)}")
        check("brand button is no longer the dark blue one", "btn-navy" not in (btn.get_attribute("class") or "") and "rgb(255, 255, 255)" in look(btn).split("|")[0])
        check("brand button text and link are unchanged", btn.inner_text() == "View Brand Products" and btn.get_attribute("href").startswith("/?company=") and btn.get_attribute("href").endswith("#catalog"), btn.get_attribute("href"))
        check("brand button is not stretched across the card", btn.evaluate("e => e.getBoundingClientRect().width < e.parentElement.getBoundingClientRect().width * 0.8"))
        ctx.close()

        # ---- About page (item 20)
        ctx, page, errors = open_page("/about")
        check("About page is the new design", page.locator(".me-about").count() == 1 and "surgeon-centric search and supply platform" in page.inner_text(".me-about"))
        check("About page has a Back button, inside the dark hero", page.locator(".me-hero [data-back]").count() == 1)
        gap = page.evaluate("() => document.querySelector('.me-hero').getBoundingClientRect().top - document.querySelector('.site-header').getBoundingClientRect().bottom")
        check("no white strip between the site header and the About hero", abs(gap) <= 1, str(gap))
        check("no script errors (about)", not errors, str(errors[:1]))
        ctx.close()
        b.close()
finally:
    srv.terminate()
print(f"\n{sum(results)} of {len(results)} checks passed")
sys.exit(0 if all(results) else 1)
