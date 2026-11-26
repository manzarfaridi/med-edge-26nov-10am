// /pricing — Pro plans (admin controlled) + Razorpay Checkout (Test Mode).
import { authApi, payApi, publicApi } from "./api.js";
import { proCta, runCta } from "./pro-modal.js";
import { formatDate, session } from "./session.js";
import { esc, formatINR, toast } from "./utils.js";

const root = () => document.getElementById("pricing-root");
const FEATURES = ["Dual pricing: MRP + Supply Price + GST", "Company slides, demo videos & podcasts",
  "Side-by-side product comparison", "Direct sample requisition", "Customised suture profiles"];

function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = resolve;
    s.onerror = () => reject(new Error("Could not load Razorpay. Check your connection."));
    document.head.appendChild(s);
  });
}

async function pay(plan, btn) {
  btn.disabled = true;
  try {
    await loadCheckout();
    const order = await payApi.createOrder(plan);
    const rzp = new window.Razorpay({
      key: order.key_id, amount: order.amount, currency: order.currency, order_id: order.order_id,
      name: "Med-Edge Pro", description: order.plan.name, prefill: order.prefill, theme: { color: "#0f2942" },
      handler: async (res) => {
        try {
          session.update(await payApi.verify(res));
          toast("Payment successful — welcome to Med-Edge Pro!");
          setTimeout(() => (window.location.href = "/account"), 1200);
        } catch (err) {
          toast(err.message, true);
        }
      },
      modal: { ondismiss: () => (btn.disabled = false) },
    });
    rzp.on("payment.failed", (r) => toast(r.error?.description || "Payment failed", true));
    rzp.open();
  } catch (err) {
    toast(err.message, true);
    btn.disabled = false;
  }
}

function planCard(plan, user, paymentsEnabled) {
  const verified = user && user.kyc_status === "verified" && user.role !== "admin";
  const cta = proCta();
  let button;
  if (verified && paymentsEnabled) button = `<button type="button" class="btn btn-teal btn-block" data-pay="${plan.id}" data-testid="pay-${plan.id}-btn">${user.is_pro ? "Extend" : "Pay"} ${formatINR(plan.price)}</button>`;
  else if (verified) button = '<button type="button" class="btn btn-outline btn-block" disabled data-testid="payments-disabled-btn">Online payment coming soon</button>';
  else if (user?.role === "admin") button = '<button type="button" class="btn btn-outline btn-block" disabled>Admins have full access</button>';
  else button = `<button type="button" class="btn btn-navy btn-block" data-cta="${cta.action}" ${cta.action === "none" ? "disabled" : ""} data-testid="plan-${plan.id}-cta-btn">${cta.label}</button>`;
  return `
    <article class="plan-card ${plan.id === "annual" ? "is-featured" : ""}" data-testid="plan-card-${plan.id}">
      ${plan.id === "annual" ? '<span class="plan-flag">Best value</span>' : ""}
      <h2>${esc(plan.name)}</h2>
      <div class="plan-price"><strong>${formatINR(plan.price)}</strong><span>/ ${plan.id === "annual" ? "year" : "month"}</span></div>
      <p class="muted-text">${plan.days} days of Pro access</p>
      <ul class="plan-features">${FEATURES.map((f) => `<li>${f}</li>`).join("")}</ul>
      ${button}
    </article>`;
}

export async function init() {
  document.title = "Med-Edge Pro Plans";
  const user = session.user() ? await authApi.me().catch(() => session.user()) : null;
  const { plans, payments_enabled: paymentsEnabled } = await publicApi.plans();
  root().innerHTML = `
    <div class="pricing-head">
      <p class="eyebrow">Med-Edge Pro</p>
      <h1>Verified surgical intelligence for Dedicated Medical Sutures Search &amp; Hospital Supply</h1>
      <p class="muted-text">Pro unlocks after your KYC documents are verified.</p>
      ${user?.is_pro && user.role !== "admin" ? `<div class="notice notice-info" data-testid="pro-active-notice">You are Pro until ${formatDate(user.pro_expires_at)}. Paying again extends your plan.<button type="button" class="banner-x" data-dismiss-banner aria-label="Close" data-testid="pro-active-notice-close">&times;</button></div>` : ""}
      ${user && user.kyc_status === "pending" ? '<div class="notice notice-info" data-testid="pricing-kyc-pending">Your KYC is under review. Plans unlock once it is verified.<button type="button" class="banner-x" data-dismiss-banner aria-label="Close" data-testid="pricing-kyc-pending-close">&times;</button></div>' : ""}
    </div>
    <div class="plan-grid">${plans.length ? plans.map((p) => planCard(p, user, paymentsEnabled)).join("") : '<p class="muted-text" data-testid="no-plans-msg">Pro plans are not available right now.</p>'}</div>
    <p class="muted-text pricing-foot">Payments are processed securely by Razorpay (Test Mode).</p>`;
  root().querySelectorAll("[data-pay]").forEach((b) => b.addEventListener("click", () => pay(b.dataset.pay, b)));
  root().querySelectorAll("[data-cta]").forEach((b) => b.addEventListener("click", () => runCta(b.dataset.cta)));
}
