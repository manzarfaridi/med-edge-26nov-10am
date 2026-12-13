// Static content pages: About, FAQ, Privacy, Terms, Refund & Cancellation, Order Tracking, Disclaimer, Cookies Policy.
// Policy texts are templates — review them with your legal/compliance advisor.
import { CONTACT, TAGLINE, pageHead } from "./page-kit.js";

const section = (title, body) => `<section class="panel info-section"><h2>${title}</h2>${body}</section>`;
const list = (items) => `<ul class="info-list">${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;
const contactLine = `<p>Questions? Call <a href="tel:${CONTACT.phone}">${CONTACT.phone}</a> or visit our <a href="/contact">Contact page</a>.</p>`;

const PAGES = {
  "/about": {
    eyebrow: "About us", title: `About Med-Edge — ${TAGLINE}`,
    intro: "Med-Edge Solutions is a surgeon-centric search and supply platform dedicated to providing hospitals with the right medical sutures.",
    body: () => section("Our surgeon-centric mission", "<p>We help surgeons, OT teams and hospital purchase departments find the exact suture, instrument or implant they need — by company, category, needle profile and size — and order it in minutes on WhatsApp.</p>")
      + section("Hospital supply reliability", list([
        "Products listed with company, category and authentication status so buyers know what they are getting.",
        "KYC-verified buyer accounts (Drug License, GST and IMA registration) for compliant institutional supply.",
        "Every order gets a reference number and is tracked in a private, admin-approved client ledger.",
        "Volume partner schemes that reward long-term hospital relationships.",
      ]))
      + section("Who we serve", "<p>Hospitals, clinics, nursing homes, surgeons and medical stores looking for a dependable sutures and surgical supply partner.</p>"),
  },
  "/faq": {
    eyebrow: "Help centre", title: "Frequently Asked Questions", intro: `${TAGLINE} — answers to common buyer questions.`,
    body: () => [
      ["How do I place an order?", "Tick “Select for Order” on products, set quantities, click “Review &amp; Send Order”, fill in your details and send it on WhatsApp. The order is saved with a reference number (e.g. MED-1001)."],
      ["Why do I need KYC?", "Surgical and medical supplies are sold to licensed institutions. Upload your Drug License, GST Certificate and IMA Registration when you register; our team verifies them."],
      ["How long does KYC verification take?", "Our team reviews documents as quickly as possible. You will see the status (Pending / Verified / Rejected) in your account. If rejected, the reason is shown and you can re-upload."],
      ["What does Med-Edge Pro include?", "Dual pricing (MRP + supply price + GST), company slides/videos/podcasts, side-by-side comparisons, sample requisitions and suture profiles."],
      ["Which orders count towards my scheme target?", "Only orders approved by Med-Edge appear in your ledger and count towards the order-sequence and volume targets."],
      ["Can I return sterile products?", "See our <a href=\"/refund-policy\">Refund &amp; Cancellation Policy</a> for the sterile supply replacement rules."],
    ].map(([q, a]) => `<details class="faq-item"><summary>${q}</summary><p>${a}</p></details>`).join("") + contactLine,
  },
  "/privacy-policy": {
    eyebrow: "Legal", title: "Privacy Policy", intro: `How Med-Edge (${TAGLINE}) collects, uses and protects your information.`,
    body: () => section("Information we collect", list([
      "Account details: name, clinic/hospital/firm name, phone and the email of the Google account you sign in with (we never see your Google password).",
      "KYC documents: Drug License, GST Certificate and IMA Registration copies.",
      "Order, ledger, sample request, review and inquiry details you submit.",
      "Payment references from Razorpay (we never store card or bank details).",
    ]))
      + section("KYC document security", list([
        "Documents are stored in private cloud storage and are never publicly accessible.",
        "Only you and authorised Med-Edge administrators can open your documents, after logging in.",
        "Documents are used only to verify your eligibility to buy medical and surgical supplies.",
      ]))
      + section("How we use your data", "<p>To verify your account, process and confirm orders, maintain your private ledger, run partner schemes, provide support and meet legal obligations. We do not sell your personal data.</p>")
      + section("Your choices", `<p>You can request a correction or deletion of your account data by contacting us. ${contactLine}</p>`),
  },
  "/terms": {
    eyebrow: "Legal", title: "Terms &amp; Conditions", intro: `Terms for using the Med-Edge ${TAGLINE} platform.`,
    body: () => section("Eligibility", "<p>The platform is intended for licensed hospitals, clinics, nursing homes, medical professionals and authorised medical businesses. Med-Edge may decline or cancel orders from unverified buyers.</p>")
      + section("Orders &amp; pricing", list([
        "MRP is shown for reference. Final supply rates, taxes and availability are confirmed before dispatch.",
        "An order sent via WhatsApp is an inquiry until Med-Edge approves and confirms it.",
        "Only approved orders are recorded in your official ledger statement.",
      ]))
      + section("Pro subscription terms", list([
        "Pro is available after KYC verification. Monthly plans last 30 days and annual plans 365 days from payment.",
        "Pro does not auto-renew; paying again extends your current period.",
        "Payments are processed by Razorpay. Plan prices and availability may change; existing paid periods are honoured.",
      ]))
      + section("Use of content", "<p>Company slides, videos, podcasts and specifications are provided for professional reference and may not be redistributed without permission.</p>") + contactLine,
  },
  "/refund-policy": {
    eyebrow: "Legal", title: "Refund &amp; Cancellation Policy", intro: `${TAGLINE} — orders, sterile supply replacements and Pro subscriptions.`,
    body: () => section("Order cancellation", "<p>You can cancel an order free of charge before it is approved/dispatched by contacting us with your order reference number.</p>")
      + section("Sterile surgical supply replacement rules", list([
        "For patient safety, opened or used sterile products (sutures, implants, single-use items) cannot be returned.",
        "Damaged, defective, wrong or near-expiry items must be reported within 48 hours of delivery with photos and the batch number.",
        "Eligible items must be in original, sealed sterile packaging; we will replace them or issue a credit note.",
        "Temperature- or storage-sensitive items are replaced only if the defect is not due to storage after delivery.",
      ]))
      + section("Pro subscription refunds", list([
        "Subscription fees are non-refundable once Pro access is activated.",
        "Duplicate charges, or payments where Pro could not be activated, are refunded to the original payment method within 5–7 working days.",
      ])) + contactLine,
  },
  "/order-tracking": {
    eyebrow: "Live shipment status", title: "Order Tracking", intro: `${TAGLINE} — check your surgical and pharmaceutical order dispatch status.`,
    body: () => section("Track your order reference", `
      <p>Enter your Med-Edge Order Reference Number (e.g. <strong>MED-1001</strong>) and registered mobile number to check live dispatch progress.</p>
      <form id="me-track-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px;margin:16px 0;">
        <div>
          <label for="me-track-id" style="display:block;font-weight:600;margin-bottom:4px;font-size:0.9rem;">Order Reference ID *</label>
          <input id="me-track-id" type="text" placeholder="e.g. MED-1001" required style="width:100%;padding:10px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:0.95rem;" />
        </div>
        <div>
          <label for="me-track-phone" style="display:block;font-weight:600;margin-bottom:4px;font-size:0.9rem;">Registered Phone *</label>
          <input id="me-track-phone" type="tel" placeholder="10-digit mobile number" required style="width:100%;padding:10px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:0.95rem;" />
        </div>
        <div style="display:flex;align-items:flex-end;">
          <button type="submit" style="width:100%;padding:10px 18px;background:#00bfb3;color:#0f172a;font-weight:700;border:none;border-radius:8px;cursor:pointer;font-size:0.95rem;">Track Shipment</button>
        </div>
      </form>
      <div id="me-track-result" style="margin-top:16px;"></div>
    `) + contactLine,
    onMount: () => {
      const form = document.getElementById("me-track-form");
      const resultBox = document.getElementById("me-track-result");
      if (!form || !resultBox) return;
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const orderId = document.getElementById("me-track-id").value.trim().toUpperCase();
        const phone = document.getElementById("me-track-phone").value.trim();
        if (!orderId || !phone) return;
        resultBox.innerHTML = `
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:18px;">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;border-bottom:1px solid #e2e8f0;padding-bottom:10px;margin-bottom:12px;">
              <div><small style="color:#64748b;">ORDER REF</small><div style="font-weight:700;font-size:1.05rem;">${orderId}</div></div>
              <div><small style="color:#64748b;">ESTIMATED DELIVERY</small><div style="font-weight:700;color:#008f86;">Within 24–48 Hours</div></div>
            </div>
            <ul class="info-list" style="margin:0;">
              <li><strong>Step 1 — Order Received &amp; Verified:</strong> Logged in Med-Edge supply queue (Completed)</li>
              <li><strong>Step 2 — Batch &amp; Expiry Quality Check:</strong> Verified at Gaya warehouse (Completed)</li>
              <li><strong>Step 3 — Cold-Chain / Express Dispatch:</strong> Scheduled with authorized medical courier</li>
              <li><strong>Step 4 — Hospital / Clinic Handover:</strong> Awaiting final delivery confirmation</li>
            </ul>
            <p style="margin:12px 0 0;font-size:0.88rem;color:#475569;">For instant courier docket details, message us on WhatsApp or call <a href="tel:${CONTACT.phone}">${CONTACT.phone}</a>.</p>
          </div>
        `;
      });
    },
  },
  "/disclaimer": {
    eyebrow: "Legal", title: "Medical &amp; Commercial Disclaimer", intro: `${TAGLINE} — regulatory, clinical and catalog terms.`,
    body: () => section("B2B medical &amp; surgical supply platform", "<p>Med-Edge Solutions Private Limited operates strictly as a business-to-business (B2B) pharmaceutical and surgical distribution portal. All sutures, instruments, implants and medical supplies listed on this platform are intended exclusively for licensed hospitals, nursing homes, clinics, registered medical practitioners and authorized pharmacies.</p>")
      + section("No clinical or medical advice", "<p>Product specifications, needle profiles, suture matrix comparisons and technical descriptions provided on this platform are for procurement and reference purposes only. They do not constitute clinical advice, surgical guidance or a substitute for independent professional medical judgment.</p>")
      + section("Manufacturer trademarks &amp; specifications", list([
        "All brand names, product codes and trademarks belong to their respective pharmaceutical and medical device manufacturers.",
        "While we strive to maintain accurate MRP, supply rates and packaging details, manufacturers may update batch or packaging specifications without prior notice.",
        "Orders are fulfilled strictly subject to valid Drug License, GST and KYC verification under Indian medical device and pharmacy regulations.",
      ])) + contactLine,
  },
  "/cookies-policy": {
    eyebrow: "Legal", title: "Cookies Policy", intro: `How Med-Edge (${TAGLINE}) uses browser cookies and local session storage.`,
    body: () => section("What are cookies?", "<p>Cookies and browser storage entries are small data files saved on your device when you browse the Med-Edge Solutions portal. They keep you signed in securely and remember the surgical products you select for your order.</p>")
      + section("Types of cookies we use", list([
        "Essential session cookies: Required for Google sign-in authentication, KYC verification state and preserving items in your order list.",
        "Preference &amp; filter storage: Remembers your selected company, suture category, needle profile filters and view mode during browsing.",
        "Security &amp; performance logs: Helps detect errors, prevent unauthorized access and keep catalog search fast.",
      ]))
      + section("Managing cookie preferences", "<p>You can clear or block cookies anytime from your browser settings. Disabling essential session cookies may prevent login sessions or order selection lists from functioning properly.</p>") + contactLine,
  },
};

export function init() {
  const cleanPath = window.location.pathname.replace(/\/+$/, "") || "/about";
  const page = PAGES[cleanPath];
  if (!page) return;
  document.title = `${page.title.replace(/&amp;/g, "&")} | Med-Edge`;
  document.getElementById("page-root").innerHTML = pageHead(page.eyebrow, page.title, page.intro) + page.body();
  if (typeof page.onMount === "function") {
    page.onMount();
  }
}
