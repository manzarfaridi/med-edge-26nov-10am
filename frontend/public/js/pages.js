// Static content pages: About, Blogs, FAQ, Privacy, Terms, Refund & Cancellation, Order Tracking, Disclaimer, Cookies Policy.
import { CONTACT, TAGLINE, pageHead } from "./page-kit.js";
import { bindTrackShare, trackShareHTML } from "./track-share.js";

const section = (title, body) => `<section class="panel info-section"><h2>${title}</h2>${body}</section>`;
const list = (items) => `<ul class="info-list">${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;
const contactLine = `<p>Questions? Call ${CONTACT.phone} or visit our <a href="/contact">Contact page</a>.</p>`;

const escapeHtml = (str) =>
  String(str || "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));

const PAGES = {
  "/about": {
    eyebrow: "About us",
    title: `About Med-Edge — ${TAGLINE}`,
    intro: "Med-Edge Solutions is a surgeon-centric search and supply platform dedicated to providing hospitals with the right medical sutures.",
    body: () =>
      section(
        "Our surgeon-centric mission",
        "<p>We help surgeons, OT teams and hospital purchase departments find the exact suture, instrument or implant they need — by company, category, needle profile and size — and order it in minutes on WhatsApp.</p>"
      ) +
      section(
        "Hospital supply reliability",
        list([
          "Products listed with company, category and authentication status so buyers know what they are getting.",
          "KYC-verified buyer accounts (Drug License, GST and IMA registration) for compliant institutional supply.",
          "Every order gets a reference number and is tracked in a private, admin-approved client ledger.",
          "Volume partner schemes that reward long-term hospital relationships.",
        ])
      ) +
      section(
        "Who we serve",
        "<p>Hospitals, clinics, nursing homes, surgeons and medical stores looking for a dependable sutures and surgical supply partner.</p>"
      ),
  },
  "/blogs": {
    eyebrow: "Knowledge Hub",
    title: "Medical &amp; Surgical Blogs",
    intro: "Clinical procurement guides, surgical suture selection notes, and hospital supply updates from Med-Edge Solutions.",
    body: () => `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px;margin-bottom:24px;">
        <article class="panel info-section" style="margin:0;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <span class="badge badge-teal" style="margin-bottom:10px;display:inline-block;">SUTURE GUIDE</span>
            <h2 style="margin-top:4px;">Absorbable vs. Non-Absorbable Sutures: OT Selection Matrix</h2>
            <p style="color:#475569;line-height:1.6;">A practical overview comparing Polyglactin 910, Polydioxanone (PDS), Monocryl, Polypropylene, and Silk across tensile strength retention, tissue reactivity, and surgical specialties.</p>
          </div>
          <p style="font-size:0.84rem;color:#64748b;margin-top:16px;padding-top:12px;border-top:1px solid #e2e8f0;">Category: Surgical Sutures &bull; 4 min read</p>
        </article>

        <article class="panel info-section" style="margin:0;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <span class="badge badge-teal" style="margin-bottom:10px;display:inline-block;">NEEDLE PROFILES</span>
            <h2 style="margin-top:4px;">Understanding Taper Point, Reverse Cutting &amp; Tapercut Needles</h2>
            <p style="color:#475569;line-height:1.6;">How needle curvature (1/2 circle, 3/8 circle) and point geometry prevent tissue trauma in general surgery, cardiovascular, ophthalmic, and subcuticular closures.</p>
          </div>
          <p style="font-size:0.84rem;color:#64748b;margin-top:16px;padding-top:12px;border-top:1px solid #e2e8f0;">Category: Needle Engineering &bull; 5 min read</p>
        </article>

        <article class="panel info-section" style="margin:0;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <span class="badge badge-teal" style="margin-bottom:10px;display:inline-block;">HOSPITAL PROCUREMENT</span>
            <h2 style="margin-top:4px;">Batch Traceability, Sterile Storage &amp; Cold-Chain Compliance</h2>
            <p style="color:#475569;line-height:1.6;">Best practices for hospital purchase teams and nursing home stores to audit expiry windows, maintain EO-sterilized pack integrity, and streamline GST ledger reconciliation.</p>
          </div>
          <p style="font-size:0.84rem;color:#64748b;margin-top:16px;padding-top:12px;border-top:1px solid #e2e8f0;">Category: Hospital Supply &bull; 3 min read</p>
        </article>
      </div>
      ${section(
        "Contribute or Request a Topic",
        '<p>Are you a surgeon, OT in-charge, or hospital procurement officer looking for a technical comparison sheet on specific suture codes? <a href="/contact">Send us a request on our Contact page</a>.</p>'
      )}
    `,
  },
  "/faq": {
    eyebrow: "Help centre",
    title: "Frequently Asked Questions",
    intro: `${TAGLINE} — answers to common buyer questions.`,
    body: () => {
      const items = [
        [
          "How do I place an order?",
          'Tick "Select for Order" on products, set quantities, click "Review &amp; Send Order", fill in your details and send it on WhatsApp. The order is saved with a reference number (e.g. MED-1001).',
        ],
        [
          "Why do I need KYC?",
          "Surgical and medical supplies are sold to licensed institutions. Upload your Drug License, GST Certificate and IMA Registration when you register; our team verifies them.",
        ],
        [
          "How long does KYC verification take?",
          "Our team reviews documents as quickly as possible. You will see the status (Pending / Verified / Rejected) in your account. If rejected, the reason is shown and you can re-upload.",
        ],
        [
          "What does Med-Edge Pro include?",
          "Dual pricing (MRP + supply price + GST), company slides/videos/podcasts, side-by-side comparisons, sample requisitions and suture profiles.",
        ],
        [
          "Which orders count towards my scheme target?",
          "Only orders approved by Med-Edge appear in your ledger and count towards the order-sequence and volume targets.",
        ],
        [
          "Can I return sterile products?",
          'See our <a href="/refund-policy">Refund &amp; Cancellation Policy</a> for the sterile supply replacement rules.',
        ],
      ];
      return items.map(([q, a]) => `<details class="faq-item"><summary>${q}</summary><p>${a}</p></details>`).join("") + contactLine;
    },
  },
  "/privacy-policy": {
    eyebrow: "Legal",
    title: "Privacy Policy",
    intro: `How Med-Edge (${TAGLINE}) collects, uses and protects your information.`,
    body: () =>
      section(
        "Information we collect",
        list([
          "Account details: name, clinic/hospital/firm name, phone and the email of the Google account you sign in with (we never see your Google password).",
          "KYC documents: Drug License, GST Certificate and IMA Registration copies.",
          "Order, ledger, sample request, review and inquiry details you submit.",
          "Payment references from Razorpay (we never store card or bank details).",
        ])
      ) +
      section(
        "KYC document security",
        list([
          "Documents are stored in private cloud storage and are never publicly accessible.",
          "Only you and authorised Med-Edge administrators can open your documents, after logging in.",
          "Documents are used only to verify your eligibility to buy medical and surgical supplies.",
        ])
      ) +
      section(
        "How we use your data",
        "<p>To verify your account, process and confirm orders, maintain your private ledger, run partner schemes, provide support and meet legal obligations. We do not sell your personal data.</p>"
      ) +
      section(
        "Your choices",
        `<p>You can request a correction or deletion of your account data by contacting us. ${contactLine}</p>`
      ),
  },
  "/terms": {
    eyebrow: "Legal",
    title: "Terms &amp; Conditions",
    intro: `Terms for using the Med-Edge ${TAGLINE} platform.`,
    body: () =>
      section(
        "Eligibility",
        "<p>The platform is intended for licensed hospitals, clinics, nursing homes, medical professionals and authorised medical businesses. Med-Edge may decline or cancel orders from unverified buyers.</p>"
      ) +
      section(
        "Orders &amp; pricing",
        list([
          "MRP is shown for reference. Final supply rates, taxes and availability are confirmed before dispatch.",
          "An order sent via WhatsApp is an inquiry until Med-Edge approves and confirms it.",
          "Only approved orders are recorded in your official ledger statement.",
        ])
      ) +
      section(
        "Pro subscription terms",
        list([
          "Pro is available after KYC verification. Monthly plans last 30 days and annual plans 365 days from payment.",
          "Pro does not auto-renew; paying again extends your current period.",
          "Payments are processed by Razorpay. Plan prices and availability may change; existing paid periods are honoured.",
        ])
      ) +
      section(
        "Use of content",
        "<p>Company slides, videos, podcasts and specifications are provided for professional reference and may not be redistributed without permission.</p>"
      ) +
      contactLine,
  },
  "/refund-policy": {
    eyebrow: "Legal",
    title: "Refund &amp; Cancellation Policy",
    intro: `${TAGLINE} — orders, sterile supply replacements and Pro subscriptions.`,
    body: () =>
      section(
        "Order cancellation",
        "<p>You can cancel an order free of charge before it is approved/dispatched by contacting us with your order reference number.</p>"
      ) +
      section(
        "Sterile surgical supply replacement rules",
        list([
          "For patient safety, opened or used sterile products (sutures, implants, single-use items) cannot be returned.",
          "Damaged, defective, wrong or near-expiry items must be reported within 48 hours of delivery with photos and the batch number.",
          "Eligible items must be in original, sealed sterile packaging; we will replace them or issue a credit note.",
          "Temperature- or storage-sensitive items are replaced only if the defect is not due to storage after delivery.",
        ])
      ) +
      section(
        "Pro subscription refunds",
        list([
          "Subscription fees are non-refundable once Pro access is activated.",
          "Duplicate charges, or payments where Pro could not be activated, are refunded to the original payment method within 5–7 working days.",
        ])
      ) +
      contactLine,
  },
  "/order-tracking": {
    eyebrow: "Live Shipment Status",
    title: "Order Tracking",
    intro: "Enter your Med-Edge Order Reference Number (e.g. MED-1001) and registered phone number to view live order & dispatch status.",
    body: () => `
      <section class="panel info-section">
        <form id="live-order-track-form" data-testid="order-track-form" novalidate style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;align-items:end;">
          <label class="field">
            <span>Order Reference No. *</span>
            <input type="text" id="track-order-id" data-testid="order-track-ref-input" maxlength="20" placeholder="e.g. MED-1001" required style="padding:10px 12px;border:1px solid #cbd5e1;border-radius:8px;width:100%;" />
          </label>
          <label class="field">
            <span>Registered Phone Number *</span>
            <input type="tel" id="track-phone" data-testid="order-track-phone-input" maxlength="16" inputmode="tel" placeholder="10-digit mobile number" required style="padding:10px 12px;border:1px solid #cbd5e1;border-radius:8px;width:100%;" />
          </label>
          <div>
            <button type="submit" id="track-submit-btn" data-testid="order-track-submit-btn" class="btn btn-teal" style="padding:10px 22px;border-radius:8px;font-weight:600;cursor:pointer;">Track Order</button>
          </div>
        </form>
        <p id="track-error" data-testid="order-track-error" role="alert" style="color:#dc2626;margin-top:12px;font-weight:500;display:none;"></p>
        <div id="track-result" data-testid="order-track-result" style="margin-top:22px;display:none;border-top:1px solid #e2e8f0;padding-top:18px;"></div>
      </section>
      ${contactLine}
    `,
    onMount: () => {
      const form = document.getElementById("live-order-track-form");
      if (!form) return;
      const errEl = document.getElementById("track-error");
      const resEl = document.getElementById("track-result");
      const btn = document.getElementById("track-submit-btn");

      const qs = new URLSearchParams(window.location.search);
      const qRef = (qs.get("ref") || "").trim().toUpperCase().slice(0, 20);
      const qPhone = (qs.get("phone") || "").replace(/\D/g, "").slice(-10);
      if (qRef) document.getElementById("track-order-id").value = qRef;
      if (qPhone) document.getElementById("track-phone").value = qPhone;
      if (qRef && qPhone) setTimeout(() => form.requestSubmit(), 0); // shared tracking link: show the status straight away

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const ref = document.getElementById("track-order-id").value.trim().toUpperCase();
        const phone = document.getElementById("track-phone").value.trim();
        errEl.style.display = "none";
        resEl.style.display = "none";

        if (!ref || !phone) {
          errEl.textContent = "Please enter both Order Reference Number and Phone Number.";
          errEl.style.display = "block";
          return;
        }
        if (phone.replace(/\D/g, "").length < 10) {
          errEl.textContent = "Please enter the 10-digit phone number used for the order.";
          errEl.style.display = "block";
          return;
        }

        btn.disabled = true;
        btn.textContent = "Checking...";
        try {
          const url = `/api/orders/track?order_ref=${encodeURIComponent(ref)}&phone=${encodeURIComponent(phone)}`;
          const r = await fetch(url);
          const data = await r.json().catch(() => ({}));
          if (!r.ok) {
            const msg = r.status === 429 ? "Too many attempts. Please wait a few minutes and try again."
              : typeof data.detail === "string" ? data.detail : "Order not found. Please check your Order ID and phone number.";
            throw new Error(msg);
          }
          const when = (iso) => { const d = new Date(iso); return iso && !isNaN(d) ? d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""; };

          const approvalBadge =
            data.approval_status === "approved"
              ? '<span style="background:#dcfce7;color:#166534;padding:3px 10px;border-radius:12px;font-weight:600;font-size:0.85rem;">Approved</span>'
              : data.approval_status === "rejected"
              ? '<span style="background:#fee2e2;color:#991b1b;padding:3px 10px;border-radius:12px;font-weight:600;font-size:0.85rem;">Declined</span>'
              : '<span style="background:#fef3c7;color:#92400e;padding:3px 10px;border-radius:12px;font-weight:600;font-size:0.85rem;">Pending Verification</span>';

          const timelineHTML = (data.timeline || [])
            .map(
              (ev) => `
              <div style="display:flex;gap:12px;margin-bottom:12px;align-items:flex-start;">
                <span style="width:10px;height:10px;border-radius:50%;background:#00bfb3;margin-top:6px;flex-shrink:0;"></span>
                <div>
                  <strong style="display:block;color:#0f172a;">${escapeHtml(ev.note || ev.action || "Order Update")}</strong>
                  <span style="font-size:0.82rem;color:#64748b;">${escapeHtml(when(ev.at))}</span>
                </div>
              </div>`
            )
            .join("");

          resEl.innerHTML = `
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;background:#f8fafc;padding:16px;border-radius:10px;border:1px solid #e2e8f0;margin-bottom:16px;">
              <div>
                <span style="font-size:0.8rem;color:#64748b;display:block;">ORDER REFERENCE</span>
                <strong style="font-size:1.15rem;color:#0f172a;">${escapeHtml(data.order_reference_no)}</strong>
              </div>
              <div>
                <span style="font-size:0.8rem;color:#64748b;display:block;">STATUS</span>
                ${approvalBadge}
              </div>
              <div>
                <span style="font-size:0.8rem;color:#64748b;display:block;">ASSIGNED DISTRIBUTOR</span>
                <strong style="color:#0f172a;">${escapeHtml(data.distributor_name || "Central Supply Desk")}</strong>
              </div>
              <div>
                <span style="font-size:0.8rem;color:#64748b;display:block;">TOTAL ITEMS QTY</span>
                <strong style="color:#0f172a;">${escapeHtml(data.total_quantity)} Units</strong>
              </div>
            </div>
            <h3 style="font-size:1rem;margin:0 0 12px;color:#0f172a;">Shipment &amp; Activity Timeline</h3>
            <div>${timelineHTML || "<p>Order logged and awaiting confirmation.</p>"}</div>
            <p class="cat-count" style="margin:16px 0 8px">Share live tracking with your team or the hospital store:</p>
            ${trackShareHTML(data.order_reference_no, phone, "order-track")}
          `;
          resEl.style.display = "block";
          bindTrackShare(resEl);
          const shareable = new URL(window.location.href);
          shareable.searchParams.set("ref", data.order_reference_no);
          shareable.searchParams.set("phone", phone.replace(/\D/g, "").slice(-10));
          window.history.replaceState(null, "", shareable);
        } catch (err) {
          errEl.textContent = err.message || "Unable to fetch order status right now.";
          errEl.style.display = "block";
        } finally {
          btn.disabled = false;
          btn.textContent = "Track Order";
        }
      });
    },
  },
  "/disclaimer": {
    eyebrow: "Legal",
    title: "Medical &amp; Commercial Disclaimer",
    intro: `${TAGLINE} — regulatory compliance and clinical information notice.`,
    body: () =>
      section(
        "B2B Medical & Surgical Supply Platform",
        "<p>Med-Edge Solutions Private Limited operates strictly as a business-to-business (B2B) pharmaceutical and surgical products supply portal. All surgical sutures, medical devices, and hospital consumables listed on this platform are intended exclusively for licensed hospitals, nursing homes, clinics, registered medical practitioners, and authorised pharmacies.</p>"
      ) +
      section(
        "No Clinical or Medical Advice",
        "<p>Product specifications, suture matrix comparisons, technical descriptions, slides, and catalog materials provided on this website are for professional procurement reference only. They do not constitute clinical advice, surgical guidance, or a substitute for independent professional medical judgment.</p>"
      ) +
      section(
        "Regulatory & KYC Compliance",
        "<p>Orders are fulfilled subject to valid Drug License, GST Certificate, and IMA / institutional KYC verification under applicable Indian medical device and pharmaceutical regulations.</p>"
      ) +
      contactLine,
  },
  "/cookies-policy": {
    eyebrow: "Legal",
    title: "Cookies Policy",
    intro: `How Med-Edge (${TAGLINE}) uses browser cookies and local session storage.`,
    body: () =>
      section(
        "What Are Cookies?",
        "<p>Cookies and local browser storage are small data files saved on your device when you browse the Med-Edge portal. They keep your login session active and preserve items added to your order selection list.</p>"
      ) +
      section(
        "Types of Cookies We Use",
        list([
          "Essential Session Storage: Required for account authentication tokens, KYC status checks, and maintaining selected products in your order bar.",
          "Search & Filter Preferences: Remembers category filters, company selections, and comparison states while you browse the catalog.",
          "Security & Rate-Limit Tokens: Protects public search and order endpoints against automated abuse.",
        ])
      ) +
      section(
        "Managing Cookies",
        "<p>You can clear or block cookies anytime through your browser settings. Please note that disabling browser storage may log you out or reset your selected order items.</p>"
      ) +
      contactLine,
  },
};

export function init() {
  const path = window.location.pathname.replace(/\/+$/, "");
  const page = PAGES[path] || PAGES["/about"];
  document.title = `${page.title.replace(/&amp;/g, "&")} | Med-Edge`;
  document.getElementById("page-root").innerHTML = pageHead(page.eyebrow, page.title, page.intro) + page.body();
  if (typeof page.onMount === "function") {
    page.onMount();
  }
}
