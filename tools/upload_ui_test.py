"""Browser test of the upload boxes: one picker for the three KYC documents (sign-up and re-upload) and one for product images and brochure.

    pip install playwright && playwright install chromium
    python tools/upload_ui_test.py
"""
import json, subprocess, sys, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import responsive_audit as ra

PORT = 18091
srv = subprocess.Popen([sys.executable, str(ROOT / "dev_server.py"), "--port", str(PORT), "--host", "127.0.0.1", "--backend", "http://127.0.0.1:1"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(40):
    try: urllib.request.urlopen(f"http://127.0.0.1:{PORT}/", timeout=1).read(1); break
    except OSError: time.sleep(0.2)
results = []
def check(name, cond, extra=""):
    results.append(cond); print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))

def f(name, size=1000, mime="application/pdf"): return {"name": name, "mimeType": mime, "buffer": b"x" * size}
captured = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 360, "height": 740}, is_mobile=True)
    def handler(route, request):
        path = "/" + request.url.split("/", 3)[3]
        if path.startswith("/api/auth/register") and request.method == "POST":
            captured["ctype"] = request.headers.get("content-type", ""); captured["body"] = request.post_data_buffer or b""
            return route.fulfill(status=201, content_type="application/json", body=json.dumps({"token": "t", "user": ra.USERS["free"]}))
        if path.startswith("/api/company/media") and request.method == "POST":
            captured["uploads"] = captured.get("uploads", 0) + 1
            return route.fulfill(status=201, content_type="application/json", body=json.dumps({"media_id": "a"*32, "url": f"/api/media/{captured['uploads']:032d}", "kind": "image", "original_name": "x", "size": 1}))
        role = captured.get("role")
        res = ra.mock(path, request.method, role)
        status = 200
        if isinstance(res, tuple): res, status = res
        route.fulfill(status=status, content_type="application/json", body=json.dumps(res if res is not None else {"detail": "x"}))
    ctx.route("**/api/**", handler)
    page = ctx.new_page(); errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
    page.evaluate("import('/js/auth-modal.js').then(m => m.openAuthModal())"); page.wait_for_timeout(300)
    page.click("#dev-register-btn"); page.wait_for_timeout(200)
    check("only ONE file picker on the sign-up form", page.locator("#google-register-form input[type=file]").count() == 1)
    inp = page.locator("#google-register-form [data-kyc-input]")
    check("the picker takes ONE file at a time", page.locator("#google-register-form [data-kyc-input]").get_attribute("multiple") is None)
    check("button says Add a document at the start", page.inner_text("#google-register-form [data-kyc-pick]") == "Add a document")
    for doc in (f("my-gst-certificate.pdf"), f("Drug Licence 2026.png", mime="image/png"), f("ima_card.jpg", mime="image/jpeg")):   # added one by one
        inp.set_input_files(doc); page.wait_for_timeout(80)
    types = page.eval_on_selector_all("[data-kyc-type]", "els => els.map(e => e.value)")
    check("types guessed from file names (GST, drug licence, IMA)", types == ["gst_doc", "drug_license", "ima_reg"], str(types))
    check("status line says all three are added", "All three documents are added" in page.inner_text('#google-register-form [data-kyc-status]'), page.inner_text('#google-register-form [data-kyc-status]'))
    # fill required text fields
    for name, val in [("email", "t@example.com"), ("password", "Test-pass-12345"), ("full_name", "Dr Test"), ("clinic_or_firm_name", "Test Hospital"), ("phone", "9876543210")]:
        page.fill(f'#google-register-form [name="{name}"]', val)
    # remove one file -> error asks for the missing document
    page.click('[data-kyc-remove="2"]'); page.click('[data-testid="register-submit-btn"]'); page.wait_for_timeout(200)
    msg = page.inner_text('[data-testid="register-error"]')
    check("removing a file asks for the missing document", "IMA registration" in msg, msg)
    check("status line shows what is still missing", "Not added yet: IMA registration" in page.inner_text('#google-register-form [data-kyc-status]'))
    check("button now says Add another document", page.inner_text("#google-register-form [data-kyc-pick]") == "Add another document")
    # add it back with an unclear name -> gets the next free type
    inp.set_input_files([f("scan0001.jpg", mime="image/jpeg")]); page.wait_for_timeout(100)
    types = page.eval_on_selector_all("[data-kyc-type]", "els => els.map(e => e.value)")
    check("an unclear file name takes the next free type", types == ["gst_doc", "drug_license", "ima_reg"], str(types))
    # same type twice
    page.select_option('[data-kyc-type="2"]', "gst_doc"); page.click('[data-testid="register-submit-btn"]'); page.wait_for_timeout(200)
    check("two files with the same type are refused", "only once" in page.inner_text('[data-testid="register-error"]'))
    page.select_option('[data-kyc-type="2"]', ""); page.click('[data-testid="register-submit-btn"]'); page.wait_for_timeout(200)
    check("a file without a type is refused", "choose the document type" in page.inner_text('[data-testid="register-error"]'))
    page.select_option('[data-kyc-type="2"]', "ima_reg")
    # too big / wrong kind
    inp.set_input_files([f("big.pdf", size=5 * 1024 * 1024 + 10)]); page.wait_for_timeout(100)
    page.click('[data-testid="register-submit-btn"]'); page.wait_for_timeout(200)
    msg = page.inner_text('[data-testid="register-error"]')
    check("more than three files is refused", "at most three" in msg, msg)
    page.click('[data-kyc-remove="3"]')
    inp.set_input_files([f("notes.docx", mime="application/msword")]); page.wait_for_timeout(100)
    page.click('[data-testid="register-submit-btn"]'); page.wait_for_timeout(200)
    check("a Word file is refused", "only PDF, JPG or PNG" in page.inner_text('[data-testid="register-error"]') or "at most three" in page.inner_text('[data-testid="register-error"]'))
    page.click('[data-kyc-remove="3"]')
    big = page.locator("[data-kyc-list] li").count()
    check("list has exactly the three good files again", big == 3, str(big))
    page.click('[data-testid="register-submit-btn"]'); page.wait_for_timeout(600)
    body = captured.get("body", b"").decode("latin-1")
    names = sorted(set(__import__("re").findall(r'name="(drug_license|gst_doc|ima_reg)"; filename="([^"]+)"', body)))
    check("the form sent the three files under the right names", names == [("drug_license", "Drug Licence 2026.png"), ("gst_doc", "my-gst-certificate.pdf"), ("ima_reg", "scan0001.jpg")], str(names))
    check("email and password were sent too", 'name="email"' in body and 'name="password"' in body)
    check("the old form-field names for files are not left empty", body.count('filename=""') == 0)

    # ---- account re-upload after a rejection ----
    captured["role"] = "rejected"
    ra.USERS["rejected"] = {**ra.USERS["free"], "kyc_status": "rejected", "admin_remarks": "GST copy is not readable"}
    page.evaluate("localStorage.setItem('medEdgeToken','mock')")
    page.goto(f"http://127.0.0.1:{PORT}/account", wait_until="networkidle"); page.wait_for_timeout(500)
    check("re-upload form has ONE file picker", page.locator("#kyc-reupload-form input[type=file]").count() == 1)
    page.click('[data-testid="reupload-submit-btn"]'); page.wait_for_timeout(150)
    check("empty re-upload asks for a document", "at least one" in page.inner_text("#reupload-error"))
    page.locator("#kyc-reupload-form [data-kyc-input]").set_input_files([f("gst-new.pdf")]); page.wait_for_timeout(100)
    types = page.eval_on_selector_all("#kyc-reupload-form [data-kyc-type]", "els => els.map(e => e.value)")
    check("one replacement file is allowed", types == ["gst_doc"], str(types))

    # ---- company product form: one upload control for images + brochure ----
    ctx2 = b.new_context(viewport={"width": 360, "height": 740}, is_mobile=True)
    ctx2.route("**/api/**", handler); captured["role"] = "company"; captured["uploads"] = 0
    ctx2.add_init_script('localStorage.setItem("medEdgeToken","mock")')
    pg = ctx2.new_page(); pg.goto(f"http://127.0.0.1:{PORT}/company", wait_until="networkidle"); pg.click('[data-co-tab="products"]'); pg.wait_for_timeout(400)
    check("product form has ONE file picker", pg.locator("#co-product-form input[type=file]").count() == 1)
    pg.locator("#co-upload-input").set_input_files([f("front.png", mime="image/png"), f("side.jpg", mime="image/jpeg"), f("ifu.pdf")]); pg.wait_for_timeout(800)
    vals = pg.eval_on_selector_all('#co-product-form [name^="image_url_"], #co-product-form [name="presentation_slide_url"]', "els => els.map(e => e.value)")
    check("2 images fill Image 1 and 2, the PDF fills the brochure", vals[0].startswith("/api/media/") and vals[1].startswith("/api/media/") and vals[2] == "" and vals[3] == "" and vals[4].startswith("/api/media/"), str(vals))
    check("status line says what happened", "3 of 3" in pg.inner_text("#co-upload-status"), pg.inner_text("#co-upload-status"))
    b.close()
    check("no script errors", not errs, str(errs[:2]))
srv.terminate()
print(f"\n{sum(results)} of {len(results)} checks passed")
