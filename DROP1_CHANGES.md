# Drop 1: accounts foundation, company isolation, admin Accounts hub

Built on the Step 6 project. **Not run end to end here** (no MongoDB / FastAPI in the build environment).
What WAS run: Python syntax + undefined-name check on every backend file I touched, JS syntax check on the
three frontend files I touched, and 16 pure-logic tests (`tests/test_accounts_logic.py`, all pass).
The API tests in `tests/test_accounts_api.py` are written but have NOT been run: please run them on staging.

## What is new

**Roles and status.** Roles `company` and `rep` added. Every user has `status` (active / suspended). A suspended
user cannot log in, and an old token stops working on the next request. Suspending a company also suspends its
login and all its reps' logins; re-activating brings back only the reps that are themselves active.
Company / rep / distributor / admin logins are never shown in the buyer KYC list (one shared `STAFF_ROLES` list).

**Companies and reps (admin-managed).** New collections `companies`, `reps`, `audit_log` (indexes are created
at startup). Products get `company_id`, set automatically from the company name typed on the product
(spelling and capitals ignored). `company_id` is hidden from the public product API.

**Isolation layer (`scope.py`).** `CompanyScope` wraps a collection and forces `company_id` onto every filter and
new document; it refuses empty company ids, whole-document replacement and any update that touches `company_id`.
The company and rep panels (next drops) must use it for ALL their database access.

**Panel access helpers (`panel_auth.py`).** `require_company`, `require_rep`, and per-feature switches. Used by the panels in the next drops.

**Admin > Accounts tab.** Companies, Representatives, Distributors (read-only list, edit in its own tab), Audit log.
Add / edit / suspend / delete, panel login create + password reset, feature switches, CSV bulk add (with template),
"products whose company has no account yet" helper. A rep's PIN prefixes are unique inside their own company only.
Every change is written to the audit log (passwords are never logged).

## Do these steps (in order)

1. **Back up the database**: `mongodump --db <your_db> --out backup-before-drop1`
2. Deploy the new code, restart the backend (indexes are created in the background).
3. **Migration (dry run first):**
   `cd backend && python migrate_companies.py` then, if the list looks right, `python migrate_companies.py --apply`
   It creates one company per company name used on products (spelling variants merge) and links the products.
   Safe to run again. New products typed with a name that has no company stay unlinked until you create it
   (Accounts > Companies shows a button for each).
4. Run the tests on a staging copy:
   - logic (no server needed): `cd backend && python -m unittest tests.test_accounts_logic -v`
   - API: set `API_BASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (see the top of `tests/test_accounts_api.py`) then
     `python -m pytest tests/test_accounts_api.py -v`. They create and delete their own test data.
5. Manual check in the browser: Admin > Accounts > add a company, Edit it, create its login, turn a switch off,
   add a rep with PIN prefixes, suspend / activate, upload a small CSV, open the Audit log.

## Things to know

- The `/company` and `/rep` panels do not exist yet (Drops 2 and 3). Logins can be created now; they cannot open
  a panel until those drops. The Accounts forms say so.
- Changing a company's name also renames it on its products and on its Regional Manager cards.
- A company cannot be deleted while it has products or reps (suspend it instead).
- The existing tests still contain the hardcoded admin password `Admin@123`; that is still to be made env-driven.
  Make sure production `ADMIN_PASSWORD` is strong (the server resets the admin password from `.env` at startup).
- Login lockout still lives in memory (resets on restart; run one worker).
- "Partner Brands" and "Regional Managers" tabs are untouched. They will be folded into companies and reps in a later drop.

## Next: Drop 2

Company panel (`/company`): products, safe media upload, own reps, dashboard, plus admin "View as" (read-only,
audit-logged, visible to the company).
