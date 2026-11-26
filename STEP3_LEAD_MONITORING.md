# Step 3: overdue leads, reminders, weekly report, CSV export

New admin tab: **Lead Reports**.

## Overdue leads + reminder
- A lead is **overdue** when it is still "New" after the response deadline (default **6 hours**, change it in
  Site Settings > "Distributor response deadline (hours)", 1-168).
- The Lead Reports tab lists overdue leads, longest-waiting first, with the hours waited and how many reminders
  were already sent.
- **Send reminder on WhatsApp** opens WhatsApp to that distributor with a ready message (order, buyer, PIN, hours
  waiting, link to /distributor). The reminder is recorded in the lead's history (count + time).
  You still press Send in WhatsApp: the portal cannot send WhatsApp messages by itself (that needs the WhatsApp
  Business API).
- Distributors see an "Overdue: please respond" badge on those leads in their own panel.

## Weekly report
- Weeks run Monday to Sunday, Indian time. Choose last week, this week so far, or up to 4 weeks back.
- Per distributor and in total: leads received, responded, response rate, average response time, overdue now,
  contacted / quoted / won / lost, reminders sent. Distributors with no leads are still listed (so silent ones show).
- Also shows how many enquiries had no distributor for their PIN.
- **Download report (CSV)** and **Share on WhatsApp** (a text summary you can send to any chat).
- Statuses are the lead's current status, so re-opening an old week shows how its leads ended up.

## Export all leads
- One CSV row per order: reference, times, routing, distributor, lead status, first response and response hours,
  reminders, buyer, firm, city, PIN, phone, items, quantity, approval, order value. Optional From / To dates
  (Indian dates) and distributor filter. Cells starting with = + - @ are neutralised so Excel cannot run them
  as formulas.

## Not automatic
Reminders and reports are sent by the admin with one click. Fully automatic weekly messages and reminders need
email (distributors have an email on their login) or the WhatsApp Business API: that is the next phase.

## Files
- backend (new): `reports.py`, `routes_reports.py`, `tests/test_reports.py`
- backend (changed): `models.py` (deadline setting, reminder fields), `server.py`, `routes_distributor_panel.py`
- frontend (changed): `js/admin.js`, `js/api.js`, `js/distributor.js`
