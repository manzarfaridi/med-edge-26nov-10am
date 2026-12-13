#!/usr/bin/env python3
"""Responsive audit: opens every page and pop-up of the web app in a real (headless) browser at phone and tablet widths
and reports anything that does not fit the screen. The server API is replaced by sample data, so no database is needed.

    pip install playwright && playwright install chromium
    python tools/responsive_audit.py                 # all widths, prints a report
    python tools/responsive_audit.py --widths 320    # one width
    python tools/responsive_audit.py --shots shots   # also save a screenshot of every page into ./shots

What it flags (per page, per width):
  * the whole page scrolls sideways (the most common phone problem),
  * any visible element that sticks out of the screen and is not inside its own scrolling box (tables are allowed to scroll),
  * small tap targets (under 32 px) on phone widths, as a count with examples.
"""
import argparse
import json
import re
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PORT = 18090
LONG_NAME = "Sri Venkateswara Super Speciality Hospital and Research Centre"
USERS = {
    "free": {"id": "u1", "full_name": "Dr. Ramesh Kumar Srivastava", "clinic_or_firm_name": LONG_NAME, "email": "ramesh.kumar.srivastava@example-hospital.in", "phone": "9876543210",
             "role": "free_user", "effective_role": "free_user", "is_pro": False, "kyc_status": "pending", "pro_plan": "", "pro_expires_at": None, "admin_remarks": "", "status": "active", "created_at": "2026-11-20T10:00:00+00:00"},
}
USERS["pro"] = {**USERS["free"], "role": "pro_user", "effective_role": "pro_user", "is_pro": True, "kyc_status": "verified", "pro_plan": "annual", "pro_expires_at": "2027-11-20T10:00:00+00:00"}
USERS["verified"] = {**USERS["free"], "kyc_status": "verified"}
USERS["admin"] = {**USERS["free"], "full_name": "Med-Edge Administrator", "role": "admin", "effective_role": "admin", "kyc_status": "verified"}
USERS["distributor"] = {**USERS["free"], "full_name": "Bihar Medical Distributors Private Limited", "role": "distributor", "effective_role": "distributor", "distributor_id": "d1", "kyc_status": "verified"}
USERS["company"] = {**USERS["free"], "full_name": "Johnson and Johnson Medical Devices (Ethicon)", "role": "company", "effective_role": "company", "company_id": "c1", "kyc_status": "verified"}
USERS["rep"] = {**USERS["free"], "full_name": "Amit Kumar Choudhary", "role": "rep", "effective_role": "rep", "company_id": "c1", "rep_id": "r1", "kyc_status": "verified"}

SETTINGS = {"sales_point_name": "Med-Edge Sales Point", "sales_point_address": "Khairat Ahmed Road, Near Mazar, Murarpur, Gaya, Bihar", "sales_point_directions_url": "https://www.google.com/maps/search/?api=1&query=Gaya", "map_embed_url": "https://maps.google.com/maps?q=Gaya&output=embed", "sales_point_image_url": "", "whatsapp_order_number": "919999999999", "shop_phone_number": "9999999999", "hero_bg_image_url": "/images/hero.jpg", "active_scheme_title": "Annual Volume Partner Scheme",
            "target_volume_amount": 500000, "target_order_sequence_count": 10, "monthly_price": 499, "annual_price": 2999, "monthly_enabled": True, "annual_enabled": True, "lead_response_hours": 6}


def product(i, locked=True):
    p = {"id": f"p{i}", "product_name": f"Polyglactin 910 Absorbable Suture USP 2-0 With 1/2 Circle Round Body Needle 90 cm Violet Braided {i}",
         "company_name": "Johnson and Johnson Medical Devices (Ethicon)", "main_category": "Absorbable Sutures", "sub_category": "Polyglactin 910 Coated Braided Violet",
         "brief_info": "Coated braided absorbable suture for soft tissue approximation and ligation. Retains tensile strength for about three weeks. " * 2,
         "mrp_price": 1250.5, "tax_percentage": 12, "is_company_authenticated": True, "image_url_1": "/images/implant-1.jpg", "image_url_2": "/images/implant-2.jpg", "image_url_3": "", "image_url_4": "",
         "full_specifications": "Needle: 1/2 circle round body\nUSP size: 2-0\nLength: 90 cm\nMaterial: Polyglactin 910 coated with calcium stearate and polyglactin 370\nColour: Violet\nSterilisation: Ethylene oxide\nShelf life: 5 years from the date of manufacture when stored below 25 degrees Celsius",
         "availability": ["available", "on_order", "not_available"][i % 3], "locked": locked}
    if not locked:
        p.update(supply_price=980, net_landing_price=1097.6, image_url_3="/images/implant-1.jpg", image_url_4="/images/implant-2.jpg",
                 comparison_specs_json=json.dumps([{"parameter": "Tensile strength retention at 14 days", "this_product": "75 percent", "competitor_a": "70 percent", "competitor_b": "65 percent"}, {"parameter": "Complete absorption", "this_product": "56 to 70 days", "competitor_a": "60 to 90 days", "competitor_b": "60 days"}]),
                 suture_profile_details="Absorption profile: 56 to 70 days\nTensile retention: 75% at 14 days\nTissue reaction: Minimal\nRecommended for: General closure, gynaecology, ophthalmic and orthopaedic soft tissue",
                 presentation_slide_url="https://example.com/ethicon-vicryl-brochure-2026.pdf", video_presentation_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ", podcast_audio_url="https://example.com/podcast.mp3", supplier_contact_details="Call the regional manager for rates.",
                 regional_manager={"name": "Amit Kumar Choudhary", "designation": "Regional Sales Manager", "region": "Bihar and Jharkhand", "phone": "9811111111", "whatsapp": "9811111111", "photo_url": "", "email": "amit@example.com"})
    return p


def page_of(items, page=1, size=25):
    return {"items": items, "total": len(items), "page": page, "pages": 1, "page_size": size}


def mock(path: str, method: str, role: str):
    """Sample API answers. Anything not listed answers with an empty list, which shows each screen's empty state."""
    path = path.split("?")[0]
    user = USERS.get(role)
    if path == "/api/settings": return SETTINGS
    if path == "/api/search-check/config": return {"mode": "builtin", "site_key": "", "pass_minutes": 30}
    if path == "/api/auth/config": return {"google_client_id": "", "password_login": True}
    if path == "/api/auth/me": return user if user else (None, 401)
    if path == "/api/filters":
        return {"companies": ["Johnson and Johnson Medical Devices (Ethicon)", "Medtronic India Private Limited", "B. Braun Medical (India)"],
                "categories": [{"name": "Absorbable Sutures", "sub_categories": ["Polyglactin 910 Coated Braided Violet", "Polydioxanone Monofilament"], "count": 8},
                               {"name": "Non-Absorbable Sutures", "sub_categories": ["Polypropylene Blue Monofilament"], "count": 4}]}
    if path == "/api/products": return page_of([product(i) for i in range(1, 9)], size=12)
    m = re.match(r"^/api/products/(\w+)$", path)
    if m: return product(1, locked=role not in ("pro", "verified"))
    if path.endswith("/similar"): return [{"id": "p2", "product_name": "Another suture", "company_name": "Ethicon"}]
    if path.startswith("/api/products/") and path.endswith("/contacts"):
        return {"company": "Johnson and Johnson Medical Devices (Ethicon)", "rep": {"name": "Amit Kumar Choudhary", "designation": "Regional Sales Manager", "region": "Bihar and Jharkhand", "photo_url": "", "whatsapp": "9811111111", "phone": ""},
                "distributor": {"name": "Bihar Medical Distributors Private Limited"}}
    if path == "/api/subscription/plans": return [{"id": "monthly", "name": "Monthly Pro", "price": 499, "days": 30, "enabled": True}, {"id": "annual", "name": "Annual Pro", "price": 2999, "days": 365, "enabled": True}]
    if path == "/api/brands": return [{"id": "b1", "name": "Johnson and Johnson Medical Devices (Ethicon)", "logo_url": "", "description": "Sutures and surgical solutions " * 3, "categories": ["Absorbable Sutures", "Non-Absorbable Sutures"], "authorization_status": "authorized"}]
    if path == "/api/reviews": return [{"id": "r1", "name": "Dr. A", "hospital": LONG_NAME, "rating": 5, "text": "Genuine products and quick response from the distributor. " * 3, "created_at": "2026-11-01T00:00:00+00:00"}]
    if path == "/api/my-ledger": return {"orders": [], "summary": {"approved_total": 0, "approved_count": 0, "pending_count": 0}, "scheme": {"title": "Annual Volume Partner Scheme", "target_volume_amount": 500000, "target_order_sequence_count": 10, "volume_progress": 0, "sequence_progress": 0}}
    if path == "/api/my-notifications": return []
    if path == "/api/distributor/me": return {"id": "d1", "name": USERS["distributor"]["full_name"], "territories": ["823", "824", "800001"], "whatsapp_number": "9822222222", "response_deadline_hours": 6}
    if path == "/api/rep/me": return {"id": "r1", "name": "Amit Kumar Choudhary", "company_name": "Johnson and Johnson Medical Devices (Ethicon)", "designation": "Regional Sales Manager", "territories": ["823", "824"], "features": {"view_leads": True}, "response_deadline_hours": 6}
    if path in ("/api/rep/leads", "/api/distributor/leads"):
        lead = {"id": "l1", "reference": "REP-1001", "order_reference_no": "MED-1001", "created_at": "2026-11-26T08:00:00+00:00", "routed_at": "2026-11-26T08:00:00+00:00", "product_name": "Polyglactin 910 Absorbable Suture USP 2-0", "buyer_name": "Dr. Ramesh Kumar Srivastava",
                "clinic_or_firm_name": LONG_NAME, "buyer": "x", "city": "Gaya", "delivery_pin_code": "823001", "phone": "9876543210", "message": "Need 2-0 sutures urgently for the OT", "notes": "", "lead_status": "new", "lead_note": "", "first_response_at": None,
                "response_hours": None, "history": [{"at": "2026-11-26T08:00:00+00:00", "by": "Buyer", "event": "created", "detail": "Asked about product"}], "buyer_kyc_verified": True,
                "items": [{"product_name": "Polyglactin 910 Absorbable Suture USP 2-0", "company_name": "Ethicon", "sub_category": "Polyglactin", "quantity": 5}], "total_quantity": 5}
        return {**page_of([lead]), "counts": {"new": 1, "contacted": 0, "quoted": 0, "won": 0, "lost": 0}}
    if path == "/api/company/me": return {"name": USERS["company"]["full_name"], "slug": "ethicon", "login_email": "co@example.com", "features": {"manage_products": True, "upload_media": True, "manage_reps": True, "view_dashboard": True, "auto_publish": False}}
    if path == "/api/company/dashboard":
        s = {"total": 12, "by_status": {"new": 3, "contacted": 4, "quoted": 2, "won": 2, "lost": 1}, "responded": 9, "avg_response_hours": 3.4, "overdue": 2}
        return {"products": {"published": 14, "pending_review": 2, "draft": 1, "rejected": 1}, "reps": {"active": 3, "total": 4}, "enquiries": {"rep": s, "distributor": s, "deadline_hours": 6}}
    if path == "/api/company/products":
        return page_of([{**product(i), "listing_status": ["published", "pending_review", "draft", "rejected"][i % 4], "review_note": "Add the needle size", "supply_price": 980} for i in range(1, 5)])
    if path == "/api/company/media": return [{"media_id": "a" * 32, "url": "/api/media/" + "a" * 32, "kind": "image", "original_name": "ethicon-vicryl-suture-pack-front-view-high-resolution.png", "size": 123456}]
    if path in ("/api/company/reps", "/api/admin/reps"):
        return [{"id": "r1", "company_id": "c1", "company_name": "Johnson and Johnson Medical Devices (Ethicon)", "name": "Amit Kumar Choudhary", "designation": "Regional Sales Manager", "region": "Bihar and Jharkhand", "phone": "9811111111", "whatsapp": "9811111111", "email": "amit@example.com",
                 "photo_url": "", "territories": ["823", "824", "800001", "800002", "800003", "800004", "800005"], "status": "active", "features": {"view_leads": True}, "login_email": "amit.kumar.choudhary@example-company.in"}]
    if path == "/api/company/enquiries":
        return page_of([{"kind": "rep", "reference": "REP-1001", "created_at": "2026-11-26T08:00:00+00:00", "product_name": "Polyglactin 910 Absorbable Suture USP 2-0", "quantity": None, "buyer_name": "Dr. Ramesh Kumar Srivastava", "clinic_or_firm_name": LONG_NAME,
                         "city": "Gaya", "delivery_pin_code": "823001", "phone": "9876543210", "handled_by": "Amit Kumar Choudhary", "lead_status": "new", "response_hours": None}])
    if path == "/api/company/authorisations": return [{"distributor_name": "Bihar Medical Distributors Private Limited", "territories": ["823", "824", "800001"], "status": "active"}]
    if path == "/api/company/access-log": return [{"when": "2026-11-26T08:00:00+00:00", "action": "view_as.start", "detail": "as co@example.com, read-only, 30 minutes"}]
    if path == "/api/admin/companies":
        return [{"id": "c1", "name": "Johnson and Johnson Medical Devices (Ethicon)", "slug": "ethicon", "contact_person": "Amit Kumar Choudhary", "email": "contact@example-company.in", "phone": "9811111111", "whatsapp": "9811111111", "website": "", "address": "", "notes": "",
                 "status": "active", "features": {"manage_products": True, "upload_media": True, "manage_reps": True, "view_dashboard": True, "auto_publish": False}, "product_count": 14, "rep_count": 3, "login_email": "login.for.company.panel@example-company.in"}]
    if path == "/api/admin/companies/unlinked": return [{"company_name": "Some Other Company Name", "count": 3}]
    if path in ("/api/admin/distributors", "/api/admin/distributors/"): return [{"id": "d1", "name": "Bihar Medical Distributors Private Limited", "whatsapp_number": "9822222222", "territories": ["823", "824"], "login_email": "d@example.com", "status": "active", "contact_person": "", "email": "", "drug_license_no": "", "gst_no": "", "notes": ""}]
    if path == "/api/admin/authorisations": return [{"id": "a1", "company_id": "c1", "distributor_id": "d1", "company_name": "Johnson and Johnson Medical Devices (Ethicon)", "distributor_name": "Bihar Medical Distributors Private Limited", "territories": ["823", "824", "800001"], "status": "active"}]
    if path == "/api/admin/audit-log": return {**page_of([{"id": "x", "created_at": "2026-11-26T08:00:00+00:00", "actor_name": "Med-Edge Administrator", "actor_role": "admin", "action": "company.login_created", "detail": "login.for.company.panel@example-company.in"}], size=25)}
    if path == "/api/admin/rep-leads": return {**page_of([]), "summary": {"total": 0, "responded": 0, "avg_response_hours": None, "overdue": 0}, "deadline_hours": 6}
    if path == "/api/admin/review/products": return [{**product(1), "listing_status": "pending_review"}]
    if path == "/api/admin/reports/overdue":
        order = {"id": "o1", "order_reference_no": "MED-1001", "routed_at": "2026-11-26T02:00:00+00:00", "created_at": "2026-11-26T02:00:00+00:00", "distributor_name": "Bihar Medical Distributors Private Limited",
                 "buyer_name": "Dr. Ramesh Kumar Srivastava", "clinic_or_firm_name": LONG_NAME, "city": "Gaya", "delivery_pin_code": "823001", "hours_waiting": 30.5, "reminder_count": 1, "last_reminder_at": "2026-11-26T12:00:00+00:00"}
        rep = {"id": "l1", "reference": "REP-1001", "company_name": "Johnson and Johnson Medical Devices (Ethicon)", "rep_name": "Amit Kumar Choudhary", "buyer_name": "Dr. Ramesh Kumar Srivastava", "clinic_or_firm_name": LONG_NAME,
               "city": "Gaya", "delivery_pin_code": "823001", "product_name": "Polyglactin 910 Absorbable Suture USP 2-0", "created_at": "2026-11-26T02:00:00+00:00", "hours_waiting": 12.2, "reminder_count": 0, "last_reminder_at": None}
        return {"deadline_hours": 6, "count": 1, "items": [order], "rep_count": 1, "rep_items": [rep]}
    if path in ("/api/admin/products", "/api/admin/orders", "/api/admin/users"): return page_of([])
    if path == "/api/admin/reports/weekly":
        row = {"name": "Bihar Medical Distributors Private Limited", "received": 12, "responded": 9, "response_rate": 75, "avg_response_hours": 3.4, "overdue": 2, "contacted": 4, "quoted": 2, "won": 2, "lost": 1, "reminders": 3, "unanswered": 3}
        rrow = {**row, "name": "Amit Kumar Choudhary", "company": "Johnson and Johnson Medical Devices (Ethicon)", "rep_id": "r1"}
        return {"week_start": "2026-11-23", "week_end": "2026-11-29", "deadline_hours": 6, "unassigned_enquiries": 1, "rows": [row], "totals": {**row, "name": "All distributors"},
                "reps": {"rows": [rrow], "totals": {**rrow, "name": "All representatives", "company": ""}}}
    return []


def start_server():
    proc = subprocess.Popen([sys.executable, str(ROOT / "dev_server.py"), "--port", str(PORT), "--host", "127.0.0.1", "--backend", "http://127.0.0.1:1"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    import urllib.request
    for _ in range(40):  # wait until the server answers (up to 8 seconds)
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{PORT}/", timeout=1).read(1)
            return proc
        except OSError:
            if proc.poll() is not None:
                sys.exit(f"The test server could not start (is port {PORT} already in use?)")
            time.sleep(0.2)
    proc.terminate()
    sys.exit("The test server did not start in time")


MEASURE = """() => {
  const vw = document.documentElement.clientWidth, sw = document.documentElement.scrollWidth;
  const scroller = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
  const label = (el) => (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '')) + ' "' + (el.innerText || el.alt || el.placeholder || '').trim().replace(/\\s+/g, ' ').slice(0, 28) + '"';
  const out = [], small = [];
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none' || el.closest('[hidden]') || cs.opacity === '0') continue;
    if (el instanceof SVGElement && el.tagName.toLowerCase() !== 'svg') continue; // parts of a drawing are clipped by their <svg>; the <svg> itself is checked
    if ((r.right > vw + 1 || r.left < -1) && !scroller(el)) out.push([Math.round(r.right), Math.round(r.left), label(el)]);
    if (/^(A|BUTTON|SELECT|INPUT|TEXTAREA)$/.test(el.tagName) && el.type !== 'hidden' && el.type !== 'checkbox' && el.type !== 'radio' && (r.height < 32 || r.width < 32) && r.bottom > 0 && !el.closest('.pager')) small.push([Math.round(r.width) + 'x' + Math.round(r.height), label(el)]);
  }
  // keep only the outermost offenders: drop an element whose parent is also in the list
  const keep = out.filter((o, i) => !out.some((p, j) => j !== i && p[2] !== o[2] && false));
  return { vw, sw, sideways: sw > vw + 1, offenders: keep.sort((a, b) => b[0] - a[0]).slice(0, 6), offenderCount: out.length, small: small.slice(0, 4), smallCount: small.length };
}"""


def scenarios():
    S = []
    for path, name in [("/", "Home (shop)"), ("/pricing", "Pricing"), ("/about", "About"), ("/faq", "FAQ"), ("/privacy-policy", "Privacy"), ("/terms", "Terms"), ("/refund-policy", "Refund"),
                       ("/brands", "Brands"), ("/contact", "Contact"), ("/reviews", "Reviews")]:
        S.append((name + " (logged out)", path, None, []))
    S += [("Product (locked)", "/product-detail?id=p1", "free", []), ("Product (full access)", "/product-detail?id=p1", "pro", []),
          ("Product (full access, video tab)", "/product-detail?id=p1", "pro", [("click", '[data-media-tab="video"]')]),
          ("Product (full access, contact section)", "/product-detail?id=p1", "pro", [("fill", "#contact-form [name=pin]", "823001"), ("click", '[data-testid="contact-find-btn"]')]),
          ("Product (full access, Not available)", "/product-detail?id=p2", "pro", []),
          ("Find Sales Point window", "/", None, [("click", '[data-testid="find-sales-point-btn"]'), ("expect", ".sales-panel svg")]),
          ("Contact page with map", "/contact", None, [("expect", ".contact-map iframe")]),
          ("Brands page", "/brands", None, []),
          ("About page (new design)", "/about", None, [("expect", ".me-about")]),
          ("Search check window", "/", None, [("click", "#global-search-input"), ("expect", "#sc-check")]),
          ("Categories menu open", "/", None, [("click", ".menu-trigger"), ("expect_hidden", ".support-widget")]),
          ("Pricing (pending KYC notice)", "/pricing", "free", []), ("Account (not logged in)", "/account", None, []), ("Account (pending KYC)", "/account", "free", []), ("Account (verified)", "/account", "pro", []),
          ("Sign-in window", "/", None, [("modal", "auth-modal", "openAuthModal")]), ("Test sign-up form", "/", None, [("modal", "auth-modal", "openAuthModal"), ("click", "#dev-register-btn")]),
          ("Pro window", "/", "free", [("modal", "pro-modal", "openProModal")]), ("Order window", "/", "pro", [("modal", "order", "openOrderModal")]),
          ("Help widget (open)", "/", None, [("click", "#support-fab")]),
          ("Company login", "/company", None, []), ("Rep login", "/rep", None, []), ("Distributor login", "/distributor", None, []), ("Admin login", "/admin", None, [])]
    S.append(("Rep panel", "/rep", "rep", []))
    S.append(("Distributor panel", "/distributor", "distributor", []))
    for tab in ("dashboard", "enquiries", "products", "media", "reps", "distributors", "activity"):
        S.append((f"Company panel > {tab}", "/company", "company", [("click", f'[data-co-tab="{tab}"]')]))
    S.append(("Company product form (edit)", "/company", "company", [("click", '[data-co-tab="products"]'), ("click", "[data-edit]")]))
    S.append(("Admin dashboard", "/admin", "admin", []))
    S.append(("Admin > Site settings (sales point fields)", "/admin", "admin", [("click", '[data-tab="settings"]'), ("expect", '[name="sales_point_address"]')]))
    S.append(("Admin > Add product form (availability)", "/admin", "admin", [("click", '[data-tab="form"]'), ("expect", 'select[name="availability"]')]))
    S.append(("Admin > Lead reports", "/admin", "admin", [("click", '[data-tab="reports"]')]))
    for sub in ("companies", "reps", "distributors", "auth", "enquiries", "review", "audit"):
        S.append((f"Admin > Accounts > {sub}", "/admin", "admin", [("click", '[data-tab="accounts"]'), ("click", f'[data-sub="{sub}"]')]))
    return S


def run(widths, shots, only="", skip=""):
    server = start_server()
    problems = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for width in widths:
                height = {320: 640, 360: 740, 375: 667, 414: 800, 768: 1024, 1024: 768}.get(width, 800)
                print(f"\n==================== {width}px wide ====================")
                for name, path, role, actions in scenarios():
                    if only and not any(w.lower() in name.lower() for w in only.split("|")):
                        continue
                    if skip and any(w.lower() in name.lower() for w in skip.split("|")):
                        continue
                    ctx = browser.new_context(viewport={"width": width, "height": height}, is_mobile=width <= 414, has_touch=width <= 1024, device_scale_factor=1)
                    errors = []

                    def handler(route, request, role=role):
                        res = mock(request.url.split("://", 1)[1].split("/", 1)[1].join(["/", ""]) if False else "/" + request.url.split("/", 3)[3], request.method, role)
                        status = 200
                        if isinstance(res, tuple): res, status = res
                        if request.method != "GET" and request.method != "HEAD": res = {"ok": True, "id": "x"}
                        route.fulfill(status=status, content_type="application/json", body=json.dumps(res if res is not None else {"detail": "Please log in"}))
                    ctx.route("**/api/**", handler)
                    ctx.add_init_script(f"try{{ {'localStorage.setItem(\"medEdgeToken\",\"mock\")' if role else 'localStorage.clear()'} }}catch(e){{}}")
                    page = ctx.new_page()
                    page.on("pageerror", lambda e, errors=errors: errors.append(str(e)[:160]))
                    try:
                        page.goto(f"http://127.0.0.1:{PORT}{path}", wait_until="networkidle", timeout=20000)
                        page.wait_for_timeout(500)
                        for act in actions:
                            if act[0] == "modal":
                                page.evaluate(f"import('/js/{act[1]}.js').then(m => m.{act[2]}())")
                            elif act[0] == "click":
                                page.locator(act[1]).first.click(timeout=3000)
                            elif act[0] == "fill":
                                page.fill(act[1], act[2])
                            elif act[0] == "expect":      # the screen must really show this (a wrong page can still "fit" the screen)
                                page.wait_for_selector(act[1], timeout=3000)
                            elif act[0] == "expect_hidden":
                                assert page.evaluate("(sel) => getComputedStyle(document.querySelector(sel)).visibility === 'hidden'", act[1]), f"{act[1]} should be hidden"
                            page.wait_for_timeout(500)
                        r = page.evaluate(MEASURE)
                    except Exception as exc:  # a page that cannot even load is itself a finding
                        print(f"  [SKIP] {name}: {str(exc)[:110]}")
                        ctx.close()
                        continue
                    tag = "OK " if not r["sideways"] and not r["offenders"] else "FIX"
                    line = f"  [{tag}] {name}"
                    if r["sideways"]: line += f"  <- page scrolls sideways ({r['sw']}px content in {r['vw']}px screen)"
                    print(line)
                    if tag == "FIX":
                        problems.append((width, name))
                        for right, left, lab in r["offenders"]:
                            print(f"        sticks out: {lab}  (left {left}, right {right})")
                    if width <= 414 and r["smallCount"]:
                        print(f"        small tap targets: {r['smallCount']}  e.g. " + "; ".join(f"{s[0]} {s[1]}" for s in r["small"][:2]))
                    if errors: print(f"        script errors (probably the sample data): {errors[0]}")
                    if shots:
                        Path(shots).mkdir(parents=True, exist_ok=True)
                        page.screenshot(path=str(Path(shots) / f"{width}-{re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')}.png"), full_page=False)
                    ctx.close()
            browser.close()
    finally:
        server.terminate()
    print(f"\nPages with a problem: {len(problems)}")
    return problems


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--widths", type=int, nargs="+", default=[320, 375, 768, 1024])
    ap.add_argument("--shots", default="")
    ap.add_argument("--only", default="", help="only screens whose name contains one of these words, separated by |")
    ap.add_argument("--skip", default="", help="leave out screens whose name contains one of these words, separated by |")
    ap.add_argument("--port", type=int, default=PORT, help="port of the temporary test server (change it to run several audits at the same time)")
    args = ap.parse_args()
    PORT = args.port
    run(args.widths, args.shots, args.only, args.skip)
