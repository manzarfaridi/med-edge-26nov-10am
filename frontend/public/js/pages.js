// Static content pages: About, FAQ, Privacy, Terms, Refund & Cancellation.
// Policy texts are templates — review them with your legal/compliance advisor.
import { CONTACT, TAGLINE, pageHead } from "./page-kit.js";

const section = (title, body) => `<section class="panel info-section"><h2>${title}</h2>${body}</section>`;
const list = (items) => `<ul class="info-list">${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;
const contactLine = `<p>Questions? Call <a href="tel:${CONTACT.phone}">${CONTACT.phone}</a> or visit our <a href="/contact">Contact page</a>.</p>`;

const PAGES = {
  "/about": {
    eyebrow: "About us", title: `About Med-Edge — ${TAGLINE}`,
    intro: "Med-Edge is a Dedicated Medical Sutures Search Platform which is Surgeon-Centric, engaged in the distribution and export of medical sutures.",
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
};

export function init() {
  const page = PAGES[window.location.pathname.replace(/\/+$/, "")];
  document.title = `${page.title.replace(/&amp;/g, "&")} | Med-Edge`;
  document.getElementById("page-root").innerHTML = pageHead(page.eyebrow, page.title, page.intro) + page.body();
}
