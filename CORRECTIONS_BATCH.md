# Corrections batch (the 20 items in med-edge_prompt.txt), applied to Med-Edge-portal-drop3c

What was run here: static checks (`tools/static_checks.py`), 65 logic tests, and real headless-Chromium checks: 31 for wording and small features,
22 for the search check (with the real server-side check code), 12 for availability and 24 for the document upload (all pass), plus the screen audit:
55 screens at 320, 375, 768 and 1024 px wide, no problems.
What was NOT run: the server with MongoDB (so the new behaviour of `GET /api/products` with a search, the search-check routes and the new settings
fields were tested as code and in the browser against a stand-in API, not against a live server), Cloudflare Turnstile / Google reCAPTCHA (the builtin check is the
default), real phones, Safari. The problems listed in the earlier review (secret placeholders, sample products on an empty database, PDF header and so on) are not part of this batch and are still open.

| # | Your correction | What was done | Where |
|---|---|---|---|
| 1 | Remove Reviews and Contact from the header | Removed. The search box can now be up to 760 px wide (was 560). Footer links are unchanged. | `index.html`, `css/base.css` |
| 2 | Footer: two places still said Bihar Drugs Agency | Brand name, the website line, and the "BDAlogo" heading now say Med-Edge Solutions / Med-Edge | `index.html` |
| 3, 7 | New sentence for the footer, hero and About intro | "Med-Edge Solutions is a surgeon-centric search and supply platform dedicated to providing hospitals with the right medical sutures." | `index.html`, `views/home.html`, `js/pages.js` |
| 4 | Footer phone 9892361177 | Done, as a tap-to-call link. The Contact page number is the same now. | `index.html`, `js/page-kit.js` |
| 5 | "Faq" to "FAQ" | Done (footer) | `index.html` |
| 6 | Headline | "Surgeon-Centric Search and Supply Platform" | `views/home.html` |
| 8 | Help buttons hide while Companies / Categories is open | A `menu-open` class hides them (and brings them back when the list closes) | `js/home.js`, `css/pages.css` |
| 9 | Available / Available on order / Not available sign, admin can update | New product field `availability`. Sign on shop cards, the product page and the comparison table. Admin: dropdown in the product list (quick change), field in the product form, CSV column (`Available`, `Available on order`, `Not available` are understood). Company panel can set it for its own products too. | `backend/models.py`, `backend/product_rules.py`, `js/availability.js`, `js/product-card.js`, `js/detail.js`, `js/admin.js`, `js/company.js` |
| 10 | "I'm not a robot" and protection when searching | Visitors who are not logged in tick a box before their first search (the pass lasts 30 minutes, per browser tab). The server checks a signed puzzle, each answer works once, and the search route refuses requests without a pass (HTTP 428). Search is also limited to 120 per minute per address, 100 characters, no control characters. Optional Cloudflare Turnstile / Google reCAPTCHA through `SEARCH_CHECK`. | `backend/searchguard.py`, `backend/routes_searchcheck.py`, `backend/routes_public.py`, `js/search-check.js`, `js/sha256.js` |
| 11 | Thin white border on the search box | Done | `css/base.css` |
| 12 | Product page responsive from 320 px to tablet | Found and fixed a real fault: with comparison, media and spec sections the page grew to 391 px on a 320 px screen. | `css/detail.css` |
| 13 | Find Sales Point button under Need Help, with a drawn way to the sales point and a close button | Done. Opens a window with a drawn map (or the admin's own picture), the address, Get directions and Call, a close button, Esc and click-outside. The admin sets name, address, links and picture in Site Settings. | `js/sales-point.js`, `js/support-widget.js`, `js/admin.js`, `backend/models.py` |
| 14 | KYC answer text | Replaced | `js/support-widget.js` |
| 15 | Pro answer as four points | Replaced with the four-point list | `js/support-widget.js` |
| 16 | Remove "Hospital Orders" | Removed from the help topics | `js/support-widget.js` |
| 17 | Brands page like the others | The grid used a fixed 300 px minimum, so on a 320 px screen the card was pushed against the edge. Now 3 / 2 / 1 columns at the same breakpoints as the rest of the site. | `css/pages.css` |
| 18 | Map on the Contact page | Google map (admin can change the link). The link is accepted only if it is a Google Maps address. Falls back to the drawn map. | `js/contact.js`, `js/sales-point.js` |
| 19 | Documents one by one | Back to one file at a time. One "Add a document" button; each file gets a type; a line says what is added and what is still missing. | `js/kyc-uploader.js` |
| 20 | New About page | Your design is in `views/about.html`. Two small additions: a Back button, and a few lines of CSS so the masked rep name does not run past a 320 px screen. A second, older `/about` route was overriding it; removed. | `views/about.html`, `js/about.js`, `js/router.js` |

## Things I did not change, or chose
- **Not changed:** the purchase-order PDF still names "Bihar Drugs Agency" as the seller (`js/po.js`), and the Contact page and policy pages still show the email/web
  "Bihardrugsagency.com" (`js/page-kit.js`). Tell me the new names and I will change them.
- **Footer line 2:** the "website" row now reads "Med-Edge Solutions" as you asked. It has a mail icon; give me an email or web address if you want that shown instead.
- **Headline wording:** I used title case ("Surgeon-Centric Search and Supply Platform") to match the old headline style.
- **"Not available" does not block ordering.** The sign is information only. Say if you want the order button disabled for those products.
- **The drawn map is an illustration** (not to scale). Use a real picture in Site Settings when you have one.
- **Default map and directions links** point at the footer address (Khairat Ahmed Road, Murarpur, Gaya). Please check them in Google Maps and change them if needed.
- **Two small round buttons below 400 px:** Need Help and Find Sales Point become icons so they do not cover the page.
- **Search check settings** (`backend/.env`): `SEARCH_CHECK=builtin|turnstile|recaptcha|off`, `SEARCH_PUZZLE_BITS` (16 = about half a second on a phone), `SEARCH_PASS_MINUTES`, and the two keys for Turnstile / reCAPTCHA.

## New tests and tools
`tools/static_checks.py`, `tools/corrections_ui_test.py`, `tools/search_check_ui_test.py`, `tools/availability_ui_test.py`, `backend/tests/test_searchguard.py`, `backend/tests/test_product_rules.py`.
The responsive audit now also checks that each screen really shows the right content (a wrong page can still fit the screen).

## Follow-up: brief info as highlighted bullet points
The product's brief info is no longer one paragraph. Each line is its own bullet point with a soft highlight (`js/brief.js`, styles in `css/pages.css`; change the colour with `.brief-line`).
- **How lines are made:** the writer puts one point per line (a typed "-", "*", a dot or "1." at the start is removed). Older text that is one paragraph is split into one point per sentence.
- **Where:** shop cards (first 3 points; first 2 on very small phones; then "+N more"), the full list on the product page, and the admin review screen. Text is always shown as plain text, never as HTML.
- **Forms:** the admin and company product forms say "one point per line". A CSV can hold several lines in one quoted cell.
- **Tests:** `node tools/brief_logic_test.mjs` (12 checks) and `python tools/brief_ui_test.py` (20 checks in a browser).

## Follow-up: no white strip above the About page
The white strip between the site header and the About page was the row that held the Back button. The Back button now sits inside the dark hero, at its top left, so the header flows straight into the hero. Nothing else on the page changed.

## Follow-up: brand page buttons
The dark-blue "View Brand Products" button on each brand card now uses the plain Back-button style (white pill with a thin border). Its text and link are unchanged. Change: `js/brands.js` (class), `css/pages.css`.

## Follow-up: footer links
Privacy Policy, Terms & Conditions and Refund & Cancellation are now in the same row as Home, Brands, Reviews, About, FAQ and Contact, with the same look. The separate bar under the footer is removed. Links and test ids are unchanged. Change: `index.html`, `css/footer.css`.

## Follow-up: the Find Sales Point map (from your edited picture)
The drawn map now follows your picture: Vivek Janch Ghar (microscope), Gouri Bhawan, SBI ATM, the location pin, Goutam Budha Road, Khairat Ahmed Road and North Dwa Mandi, with the dashed way in
(along both roads and round the SBI ATM block, passing behind the road names as in your drawing). The dome that stood in the top block is gone; a small Mazar dome now sits above the word
"Mazar" and a small Mandir above the word "Mandir". The "You are here" dot, the compass, the "Sales Point" tag and the "not to scale" line are not in your picture, so they are removed.
The place names are part of the drawing (`js/sales-point.js`). If the admin sets a picture in Site Settings, that picture replaces the drawing.
