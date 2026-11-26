# Step 2: distributor panel, lead status, lead history

## How it works
1. **Admin creates the login.** Admin panel > Distributors & Territories > Edit a distributor > "Distributor panel login":
   enter an email and a password (8+ characters) and save. The same form changes the email or resets the password.
2. **Distributor logs in at `/distributor`** with that email and password.
3. **They see only their own leads**: orders whose PIN is in their territory (or that admin assigned to them).
   Each lead shows buyer name, firm, city, PIN, phone, items and quantities, and a "KYC Verified buyer" badge when
   the buyer's KYC is verified. **No prices are shown** (supply prices stay private).
4. **Status:** the distributor sets Contacted, Quoted, Won or Lost, with an optional note (rate quoted, reason lost).
   "New" is only the starting state; they cannot set it back.
5. **WhatsApp / Call buttons** on each lead open a chat or call with the buyer (pre-filled greeting).
6. **Admin sees everything**: in Order Approval & Ledgers, each routed order shows its distributor, lead status,
   "No response yet" (with the time it was sent) and a full **Lead history** (placed, sent, assigned, every status change,
   who did it and when). New filter: lead status.

## Rules
- A distributor marked **Inactive** is locked out of the panel; deleting a distributor deletes the login too.
- Distributor logins never appear in the KYC / buyers list, and have no admin or Pro rights.
- When admin assigns or re-assigns an order, its lead status goes back to New and the response clock restarts.
- Orders saved before this step have no lead status; they count as New.

## Files
- backend (new): `routes_distributor_panel.py`; changed: `models.py`, `routes_distributors.py`, `routes_orders.py`,
  `routes_admin.py`, `server.py`; tests: `tests/test_leads_logic.py`
- frontend (new): `views/distributor.html`, `js/distributor.js`; changed: `js/router.js`, `js/api.js`, `js/admin.js`,
  `js/header.js`, `css/admin.css`

## Deploy note
`/distributor` is a client-side route like `/admin`: if your host lists routes explicitly, add it there
(it must serve the same index page).

## Next (Step 3)
Overdue leads (default 6 hours with no response) with a one-click WhatsApp reminder, a weekly lead report,
and CSV export of all leads.
