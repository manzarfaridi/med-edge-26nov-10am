// "Unlock Med-Edge Pro" benefits popup with a smart CTA based on login/KYC state.
import { goBack } from "./utils.js";
import { openAuthModal } from "./auth-modal.js";
import { session } from "./session.js";

const BENEFITS = [
  ["&#10003;", "Company-Authenticated Media", "Official slides, demo videos & podcasts with Verified Badges."],
  ["&#8377;", "Dual Pricing", "See MRP and Hospital Supply Price + GST tax, plus net landing price."],
  ["&#8644;", "Side-by-Side Comparison", "Compare products in the same sub-category on price & material."],
  ["&#9993;", "Direct Sample Requisition", "Request trial samples straight from the product page."],
  ["&#10022;", "Customised Suture Profiles", "Needle type, USP size, absorption profile and thread length."],
];

/** CTA depends on the visitor: logged out -> register, KYC pending -> under review, verified -> upgrade. */
export function proCta() {
  const user = session.user();
  if (!user) return { label: "Register & Upload KYC", action: "register" };
  if (user.kyc_status === "pending") return { label: "KYC Under Review", action: "none" };
  if (user.kyc_status === "rejected") return { label: "Re-upload KYC Documents", action: "account" };
  return { label: "Upgrade to Pro Now", action: "pricing" };
}

export function runCta(action) {
  if (action === "register") openAuthModal("register");
  if (action === "account") window.location.href = "/account";
  if (action === "pricing") window.location.href = "/pricing";
}

function markup() {
  const cta = proCta();
  return `
  <div class="modal" id="pro-modal" data-testid="pro-benefits-modal" role="dialog" aria-modal="true" aria-labelledby="pro-modal-title">
    <div class="modal-backdrop" data-close-pro></div>
    <div class="modal-panel pro-panel">
      <button type="button" class="pro-close" data-close-pro aria-label="Close" data-testid="pro-modal-close-btn">&times;</button>
      <div class="pro-hero">
        <span class="pro-pill">PRO</span>
        <h2 id="pro-modal-title">Unlock Med-Edge Pro — Verified Surgical Intelligence &amp; Direct Hospital Supply</h2>
        <p>Built for hospital procurement teams that need verified data before they buy.</p>
      </div>
      <ul class="pro-benefits">
        ${BENEFITS.map(([icon, title, text]) => `<li><span class="pro-icon" aria-hidden="true">${icon}</span><div><strong>${title}</strong><span>${text}</span></div></li>`).join("")}
      </ul>
      <div class="pro-actions">
        <button type="button" class="btn btn-outline btn-lg pro-back" id="pro-back" data-testid="pro-modal-back-btn">&larr; Back</button>
        <button type="button" class="btn btn-teal btn-lg" id="pro-cta" ${cta.action === "none" ? "disabled" : ""} data-testid="pro-cta-btn">${cta.label}</button>
        ${session.user() ? "" : '<button type="button" class="btn btn-outline btn-lg" id="pro-login" data-testid="pro-login-btn">I already have an account</button>'}
      </div>
    </div>
  </div>`;
}

export function openProModal() {
  document.getElementById("pro-modal")?.remove();
  document.body.insertAdjacentHTML("beforeend", markup());
  document.body.classList.add("modal-open");
  const close = () => {
    document.getElementById("pro-modal")?.remove();
    document.body.classList.remove("modal-open");
  };
  document.querySelectorAll("[data-close-pro]").forEach((el) => el.addEventListener("click", close));
  document.addEventListener("keydown", function onEsc(e) {
    if (e.key !== "Escape") return;
    close();
    document.removeEventListener("keydown", onEsc);
  });
  // Back: dismiss and return to the previous Med-Edge page (catalog if opened directly)
  document.getElementById("pro-back").addEventListener("click", () => {
    close();
    goBack();
  });
  document.getElementById("pro-cta").addEventListener("click", () => {
    close();
    runCta(proCta().action);
  });
  document.getElementById("pro-login")?.addEventListener("click", () => {
    close();
    openAuthModal("login");
  });
}
