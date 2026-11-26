# Step 5: slider, headline, manager box, Pro tax calculator, PO PDF, Google login

1. Bottom product slider removed (home page, CSS, JS).
2. Headline: "Trusted Medical Sutures Search & Supply Partner for Hospitals." Description (hero, footer, About):
   "Med-Edge is a Dedicated Medical Sutures Search Platform which is Surgeon-Centric, engaged in the distribution and export of medical sutures."
3. "Company Regional Manager at Your Service" card replaces "Supplier Contact" (Pro product page). Admin > **Regional Managers** tab:
   add / edit / delete, and a Hide / Show toggle. One entry per brand or per product; a product entry overrides the brand entry;
   a hidden entry shows no box. Photo = image URL (initial letter shown if empty).
4. Pro order window shows "Grand Sum & Tax Breakdown": per-line amounts, subtotal, CGST/SGST by GST rate, total GST, final total
   (server-side: `POST /api/pro/quote`, supply price + GST).
5. After an order is saved: Download PO (PDF) and Share PO on WhatsApp. PDF has client details, itemised table, and a diagonal
   "Med-edge.in" watermark on every page. Pro buyers' PDF also has rates, GST and totals. Built in the browser (no extra library).
   On phones the PDF itself is shared to WhatsApp; on a computer it downloads and WhatsApp opens (attach the PDF there).
6. "Med-Edge Solutions" no longer appears anywhere.
7. Buyers log in / sign up with Google (no password). New buyers add firm, phone and KYC once after Google sign-in.
   Admin and distributor panels keep email + password (a Gmail distributor email can also use Google).

## Setup needed for Google login (backend/.env)
GOOGLE_CLIENT_ID=<OAuth client ID, type "Web application", from console.cloud.google.com>
Add your site address (e.g. https://bihardrugsagency.com) under "Authorised JavaScript origins".
Optional: BUYER_PASSWORD_LOGIN=1 lets old buyer accounts with a password keep using it during migration.

## Step 6: mobile + robots.txt
- Every page and popup was checked at 320 / 360 / 390 px wide (home, content pages, product detail for Pro and free, pricing, account,
  order window with Pro quote and PO buttons, login window, Pro benefits popup, help widget, admin tabs, distributor panel): no sideways overflow.
- New `css/mobile.css` (loaded last): admin/distributor top bar wraps, login card fits 320 px, admin forms shrink to the screen,
  Pro quote table becomes stacked cards, popups never exceed the screen, toasts fit.
- Fixed: distributor panel was also showing the public site header/footer; now hidden like in admin.
- `robots.txt`: allows public pages, blocks /admin, /distributor, /account and /api/. Add the Sitemap line when sitemap.xml exists.
