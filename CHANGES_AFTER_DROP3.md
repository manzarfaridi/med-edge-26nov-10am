# Changes after Drop 3 (this zip replaces Med-Edge-portal-drop3-local.zip)

What was run here: syntax and import checks, 52 pure-logic tests (all pass), a real headless Chromium for the screen checks and the
upload-box test (19 of 19 checks pass), and the Lead Reports tab rendered with sample data. What was NOT run: the server with MongoDB
(so the new API tests in `tests/test_drop3_api.py` still need a staging run), and real phones or Safari.

## 1. Representative enquiries are now in the weekly report, overdue list, reminders and CSV
- **Weekly report** (Admin > Lead Reports): a new table "Representatives" with one row per active rep (including reps with no enquiries): enquiries, responded,
  response rate, average response time, overdue, contacted, quoted, won, lost, reminders. It is also in the WhatsApp share text and the report CSV.
- **Overdue list:** a second table, "Overdue representative enquiries". "Send reminder on WhatsApp" opens a ready message to the rep, counts the reminder, and
  writes "Reminder #n sent" into the enquiry history (the rep sees it in their panel). A reminder is refused once the rep has answered.
- **CSV:** new button "Download representative enquiries CSV" (with the From/To dates). Cells that start with = + - @ are made safe.
- Distributor requests (orders) were already counted in the distributor part of these reports.

## 2. Small-screen check of the whole app (320, 375, 414, 768, 1024 px)
`python tools/responsive_audit.py` opens 44 screens (every public page, product page, account page, sign-in / sign-up / Pro / order windows, help widget,
every tab of the admin, company, rep and distributor panels) and reports anything that sticks out of the screen or makes the page scroll sideways.
Result after the fixes: no problems at any of the five widths. Problems found and fixed:
- The company and rep panels also showed the public site header and footer (the distributor panel showed the footer). Now hidden on all four panel pages.
- At 375 px a logged-in buyer's header with a long name ran off the screen (the Logout button was cut). It now wraps up to 560 px.
- Tables in the rep and company panels are now one card per row on phones (labels from the column headings) instead of side-scrolling.
- The "Need Help?" button is a round icon below 400 px, so it no longer covers page content.
- Long button text now wraps inside its box (the "Create <company name>" button was cut off).
- The test-login labels were centred; now left aligned like the other forms.
Not covered: real phones and Safari, the "View as" banner, toast messages, the printed ledger page, and the payment pop-up.

## 3. One upload box
- **KYC documents** (sign-up and re-upload after a rejection): one "Choose files" button. The person picks all documents together; each file shows a document type
  (guessed from the file name, else the order chosen) that can be changed. It checks: a type for every file, each type once, PDF/JPG/PNG only, 5 MB each, and all
  three present at sign-up. The server still receives the same three fields, so nothing changes on the backend.
- **Product form:** one "Choose files" button for images and the brochure (images fill Image 1 to 4 in order, the PDF becomes the brochure). The link boxes stay for pasted links.
  The Files tab also accepts several files at once.
- `python tools/upload_ui_test.py` tests all of this in a browser.

## 4. Hinglish removed
`LOCAL_TRIAL.md`, the Word guide (`MedEdge-Domain-Registrant-Guide.docx`) and the two Claude Docs (Build Log, Suture-Specialised Portal Strategy) are now in simple English.
No Hinglish was found in the app code or the screens.

## New files
`tools/responsive_audit.py`, `tools/upload_ui_test.py`, `backend/tests/test_rep_reports_logic.py`, `frontend/public/js/kyc-uploader.js`, and new tests in `backend/tests/test_drop3_api.py`.
Old browser tests that look for the three separate KYC file inputs (`register-drug_license-input` and similar) must be updated to the new single input (`register-kyc-input`).
