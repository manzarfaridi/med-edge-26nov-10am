# Med-Edge — PRD

## Original problem statement
Phase 1: "Build a fast, clean, and mobile-responsive B2B Surgical & Medical Product Directory & Ordering Web App ("Med-Edge") capable of handling 1000+ products across multiple Companies, Main Categories, and Sub-categories, with a Hero Shop Banner, instant search, multi-product selection, quantity controls, and a WhatsApp Order Form." (Plain HTML/CSS/vanilla JS, FastAPI, config in .env; products & site settings schema; 10 seed products from Ethicon, B. Braun, Aesculap, Synthes; hero "Sutures Material Supplier to Hospital" with Call Now tel: link; Companies checkbox dropdown + nested Categories; 24/page server pagination; grid/list desktop, 2-col grid + bottom auto-scroll strip on mobile; product box with Select checkbox, qty -/+, View More Information; floating order bar; order modal; Send Order via WhatsApp; /admin with settings, product CRUD, CSV upload + sample CSV.)

Phase 2: "Expand the existing Med-Edge web app by adding User Authentication with KYC Document Uploads, Strict Private Client Order Ledger & Scheme Target Tracking (post-Admin approval), Dedicated Premium Product Learning & Comparison Page (/product-detail), Persuasive Pro Benefits Popup, and Razorpay Subscription Paywall. Keep all Phase 1 features intact." (Users, Orders_Ledger, Sample_Requisitions tables, scheme settings; registration with Drug License / GST / IMA uploads; orders saved before WhatsApp with MED-xxxx ref; /api/my-ledger own-data only (403 otherwise); summary cards, approved ledger with running total, print; scheme progress bars; locked detail page + Pro popup with smart CTA; Pro full page: 4-image gallery, dual pricing, media tabs, suture profile, comparison chart, sample form; Razorpay Monthly ₹499 / Annual ₹2999 test mode; admin tabs for Orders, KYC, Samples, Scheme. Seed admin admin@med-edge.in / Admin@123.)

User choices: plain HTML/CSS/JS; visitors see MRP only; no Admin link anywhere public; Emergent managed storage for KYC docs; order value = supply price + GST; Pro lasts 30 / 365 days; admin can set Monthly/Annual prices and show/hide each plan (price 0 hides it).

## Architecture
- Frontend: vanilla ES modules in /app/frontend/public (index.html shell, js/router.js routes /, /product-detail, /account, /pricing, /admin; views/*.html; css/*.css). CRA only serves the static files.
- Backend: FastAPI modules: config, database, models, auth (bcrypt+JWT, roles), storage (Emergent object storage), catalog (filters, ledger builder), routes_public, routes_auth, routes_orders, routes_payments (Razorpay), routes_admin, seed.
- MongoDB collections: products, site_settings, users, orders_ledger, counters, sample_requisitions, files, payments.

## User personas
Hospital/clinic procurement buyers (guest, free, Pro); Med-Edge admin.

## Core requirements (static)
B2B catalog only; MRP public, supply price Pro-only; WhatsApp ordering; strict per-client ledger isolation; admin-only /admin hidden from public.

## What's been implemented
- 2026-11-16 Phase 1: catalog, hero, search, filters, pagination, grid/list, mobile strip, order bar/modal, WhatsApp order, admin CRUD/CSV/settings.
- 2026-11-18 Phase 2: KYC registration + login, private KYC file access, order logging with MED refs, private ledger + scheme tracker + print, locked/Pro detail page with popup, comparison, samples, pricing page with Razorpay Test Mode (inert until keys are added), admin orders/KYC/samples/scheme/plan settings. Phase 1 test bugs fixed. Tested (iteration_2), then fixed: timezone-less Pro expiry crash, server-side KYC reject remarks, orphan file cleanup, lockout per email+IP, early login click.

## Prioritized backlog
- P0: Add Razorpay test keys and run a real test payment.
- P1: Friendly field labels for admin settings validation errors; buyer password reset; change admin password from the panel.
- P2: Shared lockout store (Mongo TTL) for multi-worker deploys; email/WhatsApp notifications on KYC/order decisions.

## Next tasks
Collect RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET, test the payment flow end to end.

## 2026-12 Production polish
- Quick buyer sign-up (no KYC in modal): Full Name, Clinic/Firm, Phone (+ Email/Password on trial servers) -> /account.
- /account: Profile & Dispatch Address default; amber "Complete KYC" card opens 5-option single-proof KYC (POST /api/me/kyc-single, T&C unchecked by default).
- Restored POST /api/auth/google (Google login was missing); added GET /api/orders/track (ref + 10-digit phone, rate limited).
- BUYER_PASSWORD_LOGIN=1 set for this preview only — set to 0 before going live.
