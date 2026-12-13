# Drop 3: rep panel, "Contact rep" / "Request via distributor", company-wise distributor authorisation

Built on Drop 2. **Not run end to end here** (no MongoDB / FastAPI in the build environment).
What WAS run: syntax, undefined-name and "does every imported name really exist" checks on every backend file touched,
JS syntax check on every frontend file, and 41 pure-logic tests (`tests.test_accounts_logic` 16 + `tests.test_drop2_logic` 16 +
`tests.test_drop3_logic` 9, all pass). `tests/test_drop3_api.py` is written but NOT run: please run it on staging.
By code reading only: the screens in a real browser, and the WhatsApp links opening.

## What is new

**Product page: "Talk to <company>"** (full product page only). The buyer enters a delivery PIN and sees the company's
representative for that area (name, designation, photo, area) and, if one exists, the company's authorised distributor.
- **Contact rep:** saves the enquiry first (reference `REP-1001`...), then opens WhatsApp to the rep with a ready message.
- **Request via distributor:** quantity + PIN. Saves a normal order (reference `MED-...`, marked as a company request), routed to the
  distributor THIS company authorised for that PIN, then opens WhatsApp to that distributor. It appears in the distributor's
  normal panel and in the admin Orders tab (with its approval, overdue and reminder handling).
- **Who sees the buttons:** only logged-in buyers who are **KYC-verified AND have full access**. Full access follows your existing
  Pro switch: while all paid plans are hidden, every KYC-verified buyer; once you turn Pro on, only Pro members. An unverified Pro member is refused.

**Distributor authorisations.** Admin > Accounts > Authorisations: which distributor serves which company in which PIN prefixes.
A prefix has one distributor per company (the same PIN may have a different distributor for another company). There is NO fallback to the
portal-wide territories: until you authorise a distributor, "Request via distributor" answers "no authorised distributor yet".
Companies see their own list (read-only, no contact details) in their panel under Distributors.

**Representative panel `/rep`.** Login (created in Accounts or by the company). Shows only the enquiries sent to THAT rep (not other reps of the
same company), with buyer, hospital, city, PIN, phone (call / WhatsApp), product, the buyer's message, an Overdue marker, and buttons
Contacted / Quoted / Won / Lost with a note. Every change goes to the enquiry's history; the first move off "New" is the response time.

**Company panel.** New **Enquiries** tab (everything buyers asked its reps and distributors, with status and response time; the buyer's phone
is hidden on distributor requests), real numbers on the **Dashboard** (total, not answered, answered, average first response, overdue, won) and a
**Distributors** tab.

**Admin.** Accounts > **Enquiries** (every enquiry to a rep, with summary and overdue flags). "View as" now also works for reps.

## Do these steps (in order)

1. Back up the database (`mongodump`). Deploy, restart the backend (new indexes are created at startup).
2. Authorise at least one distributor for a test company (Accounts > Authorisations), and give a rep a PIN prefix (Accounts > Representatives).
3. Tests on staging:
   `python -m unittest tests.test_drop3_logic -v`, then the API tests (they need a STAGING server started with `BUYER_PASSWORD_LOGIN=1`, because they create a test buyer):
   `python -m pytest tests/test_drop3_api.py -v`. They clean up what they can; the test buyer and the enquiries/orders they create stay on staging. Never run them on production.
4. Manual check, as a verified buyer: open a published product, enter a PIN, press Contact rep and Request via distributor; then look at the rep panel, the distributor panel,
   the company's Enquiries tab and Dashboard, and Accounts > Enquiries.

## Things to know

- "Request via distributor" creates a normal order. It goes through the usual admin approval and, once approved, counts towards the buyer's scheme/ledger like any order.
- Rep enquiries are not yet in the weekly report or the admin reminder list (distributor requests are, since they are orders). Say if you want that next.
- The rep's WhatsApp/phone is shown to eligible buyers (that is the point of the feature). The distributor's number is only given once a request is saved.
- A suspended company, or a suspended rep, gets no new enquiries. An inactive distributor is skipped.
- Only the admin sets authorisations (a company cannot see other distributors on the portal, so competitors cannot learn who else supplies whom).
- Still open from before: tests hardcode the old admin password, login lockout is in memory (one worker), file links are public to anyone with the link.

## Next: Drop 4 (VPS readiness)

Env-driven upload folder and backups, Nginx config (`/admin`, `/company`, `/rep`, `/distributor` to `index.html`, `/api` to the app, upload size),
CORS that refuses to start unconfigured in production, HTTPS, MongoDB bound to localhost with authentication, `systemd` unit, restore test.
