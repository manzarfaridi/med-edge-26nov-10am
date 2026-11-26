# Phase 1: PIN-code routing to one exclusive distributor per territory

## How it works
1. The order form now asks for a **6-digit delivery PIN code**.
2. The backend finds the active distributor who owns that PIN (longest matching prefix wins:
   `823001` beats `823`, which beats `82`). One prefix can belong to only one distributor.
3. **PIN covered:** the order is saved, then WhatsApp opens to that distributor's number with the itemised message.
4. **PIN not covered:** the order is saved as an **enquiry for admin** (`routing_status = unassigned`).
   WhatsApp does not open and the buyer sees a confirmation message.
5. Admin: **Distributors & Territories** tab to add distributors and PIN prefixes. In **Order Approval & Ledgers**,
   filter "Unassigned PIN", pick a distributor, press Assign, then send the order to them on WhatsApp.

## Files changed
- backend: `territory.py` (new, pure routing logic), `routes_distributors.py` (new), `models.py`, `catalog.py`,
  `routes_orders.py` (adds `GET /api/pin-route`), `routes_admin.py` (routing filter), `database.py`, `server.py`
- frontend: `index.html`, `js/order.js`, `js/admin.js`, `js/api.js`, `js/utils.js`, `js/contact.js`, `css/base.css`
- tests: `backend/tests/test_territory.py` (new); existing order tests now send `delivery_pin_code`

## Notes
- The site-settings WhatsApp number is no longer used for orders (only the Contact page and support widget).
- WhatsApp numbers are stored with country code; a 10-digit number gets `91` added.
- Orders placed before this change show as "Before PIN routing" in admin.
- Deleting a distributor makes its PINs unassigned for new orders; old orders keep the name.
- The buyer still has to press Send in WhatsApp. Sending automatically needs the WhatsApp Business API (Phase 3).
