# Drop 2: company panel, safe file upload, product review, admin "View as"

Built on Drop 1. **Not run end to end here** (no MongoDB / FastAPI in the build environment).
What WAS run: syntax + undefined-name check on every backend file touched, JS syntax check on every frontend file
touched, and 32 pure-logic tests (`tests.test_accounts_logic` 16 + `tests.test_drop2_logic` 16, all pass), including
real Pillow image processing. `tests/test_company_panel_api.py` (isolation, review, uploads, view-as) is written but
NOT run: please run it on staging. Two checks are by code reading only: that an unpublished product cannot be ordered
or quoted (`routes_orders.py`), and the Accounts-hub screens in a real browser.

## What is new

**Company panel `/company`.** Login with the email and password the admin created. Tabs: Dashboard, Products, Files,
Representatives, Activity. Which tabs show depends on the switches the admin set for that company.
- *Products:* add, edit, delete, search, filter by status. "Save as draft" or "Send for review".
- *Files:* upload images (JPG/PNG/WEBP) and PDFs, copy a file's link, delete. Upload buttons next to each image and
  brochure field fill the link in for you.
- *Representatives:* the company adds and manages its own reps, PIN prefixes (unique inside the company), and can give a rep a login.
- *Activity:* every time Med-Edge staff looked at the panel with "View as".

**Review before buyers see a product.** Products have `listing_status`: draft, pending_review, published, rejected.
Buyers only ever see published ones (old products count as published). A company's new product, and ANY edit to a
product, goes to "pending_review" and disappears from the shop until you approve it (Admin > Accounts > Product review;
rejecting needs a short note the company sees). Turn on the switch **"Publish products without admin review"** for a
trusted company to skip this. A company can never set its own name on a product or the verified badge.

**Safe uploads (`media_store.py`).** The file type is read from the file's real first bytes (not its name): SVG, HTML,
programs and anything else are refused. Images are decoded and re-saved (hidden data removed, shrunk to 2000 px,
5 MB limit); PDFs up to 15 MB, and PDFs that ask to run scripts are refused. Files get random names on disk. Per company: 300 files / 1 GB.
Product links must be `https://...` or an uploaded file; `javascript:` and similar are refused.

**Admin "View as".** Accounts > Companies (and Distributors) > "View as" opens that panel in a NEW TAB, read-only,
for 30 minutes. A server-wide guard refuses every request that could change data while it is active. Each view and each
distinct page opened is written to the audit log, and the company sees it under Activity. The admin's own login is never touched.

**Found and fixed while doing this.** In Drop 1 the product page for visitors who are not Pro still included the
internal `company_id`. Now `company_id`, `listing_status`, `review_note` and `updated_at` are removed from every public product response.

## Do these steps (in order)

1. Back up the database (`mongodump`). Deploy, restart the backend.
2. Make sure the server allows uploads: if you use Nginx, set `client_max_body_size 16m;`.
3. Set `MEDIA_DIR` in `backend/.env` to a folder OUTSIDE the project (for example `/var/lib/mededge/media`) that the
   app can write to, and include it in your backups. (Default: `backend/local_uploads/media`.)
4. Tests on staging: `python -m unittest tests.test_drop2_logic -v`, then the API tests
   `python -m pytest tests/test_company_panel_api.py -v` (same environment variables as before).
5. Manual check: create a company with a login (Accounts), open `/company`, add a product, upload an image, send for
   review, approve it in Accounts > Product review, see it in the shop; try "View as" and the company's Activity tab.

## Things to know

- **File links are public to anyone who has the link** (the link is 128 random bits and is listed nowhere), so
  companies should not upload confidential files. The panel says so. Private files would need a different design; say if you want it.
- Editing a live product hides it until approved again. For companies you trust, use the auto-publish switch.
- "View as" needs the browser to allow a pop-up tab. For distributors it opens `/distributor`.
- Company dashboard shows product and rep counts only. Enquiry numbers arrive with Drop 3 ("Contact rep").
- Deleting a company also deletes its uploaded files. Deleting a file that a product uses breaks that product's image.
- Still open from before: tests hardcode the old admin password, lockout is in memory (one worker), and the `/rep` panel does not exist yet.

## Next: Drop 3

Rep panel `/rep`; "Contact rep" and "Request via distributor" buttons for KYC-verified buyers (following your Pro on/off
switch); company-wise distributor authorisation; real enquiry numbers on the company dashboard.
