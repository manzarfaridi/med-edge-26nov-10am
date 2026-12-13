// /pricing — Pro plans (admin controlled) + Razorpay Standard Checkout (all UPI, cards, netbanking, wallets).
// With no Razorpay keys on a trial server (RAZORPAY_SIMULATION=1) a Simulated Test Checkout runs the same verify + Pro activation.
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

// Every Indian instrument the account has enabled: UPI (intent / QR / UPI ID), cards (Visa, Mastercard, RuPay, Amex,
// international), netbanking and wallets. The blocks only order them; Razorpay hides any method not enabled on the account.
const CHECKOUT_CONFIG = {
  display: {
    blocks: {
      upi: { name: "Pay using UPI (Google Pay, PhonePe, Paytm, BHIM, Amazon Pay, CRED)", instruments: [{ method: "upi" }] },
      cards: { name: "Debit / Credit Cards (Visa, Mastercard, RuPay, Amex)", instruments: [{ method: "card" }] },
      banks: { name: "NetBanking & Wallets", instruments: [{ method: "netbanking" }, { method: "wallet" }] },
    },
    sequence: ["block.upi", "block.cards", "block.banks"],
    preferences: { show_default_blocks: true },
  },
};

async function activated(user) {
  session.update(user);
  toast("Payment successful — welcome to Med-Edge Pro!");
  setTimeout(() => (window.location.href = "/account"), 1200);
}

async function payReal(order, btn) {
  await loadCheckout();
  const rzp = new window.Razorpay({
    key: order.key_id, amount: order.amount, currency: order.currency, order_id: order.order_id,
    name: "Med-Edge Pro", description: order.plan.name, prefill: order.prefill, theme: { color: "#0f2942" },
    method: { upi: true, card: true, netbanking: true, wallet: true },
    config: CHECKOUT_CONFIG,
    handler: async (res) => {
      try { await activated(await payApi.verify(res)); } catch (err) { toast(err.message, true); btn.disabled = false; }
    },
    modal: { ondismiss: () => (btn.disabled = false) },
  });
  rzp.on("payment.failed", (r) => toast(r.error?.description || "Payment failed", true));
  rzp.open();
}

const SIM_METHODS = [
  { id: "upi", label: "UPI", hint: "Google Pay · PhonePe · Paytm · BHIM · Amazon Pay · CRED (Intent, QR or UPI ID)" },
  { id: "card", label: "Cards", hint: "Visa · Mastercard · RuPay · Amex · International" },
  { id: "netbanking", label: "NetBanking", hint: "SBI · HDFC · ICICI · Axis · Kotak & more" },
  { id: "wallet", label: "Wallets", hint: "Paytm · PhonePe · Amazon Pay · Mobikwik" },
];

/** Simulated Test Checkout (no Razorpay keys yet): the server signs the payment, then the normal /verify activates Pro. */
function paySimulated(order, btn) {
  document.getElementById("sim-checkout")?.remove();
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal" id="sim-checkout" role="dialog" aria-modal="true" aria-labelledby="sim-title" data-testid="sim-checkout">
      <div class="modal-backdrop" data-sim-close></div>
      <div class="modal-panel sim-panel">
        <div class="modal-head">
          <div><p class="eyebrow">Razorpay · Simulated Test Checkout</p><h2 id="sim-title">${esc(order.plan.name)} · ${formatINR(order.amount / 100)}</h2></div>
          <button type="button" class="icon-btn" data-sim-close aria-label="Close" data-testid="sim-close-btn">&times;</button>
        </div>
        <div class="modal-body">
          <p class="otp-dev-badge">Test mode — no real money moves. Add Razorpay keys to take real payments.</p>
          <div class="sim-methods" role="radiogroup" aria-label="Payment method">
            ${SIM_METHODS.map((m, i) => `
              <label class="sim-method" data-testid="sim-method-${m.id}">
                <input type="radio" name="sim-method" value="${m.id}" ${i === 0 ? "checked" : ""} />
                <span><strong>${m.label}</strong><small>${m.hint}</small></span>
              </label>`).join("")}
          </div>
          <button type="button" class="btn btn-teal btn-block" id="sim-pay-btn" data-testid="sim-pay-btn">Pay ${formatINR(order.amount / 100)} (Test)</button>
          <p class="cat-count" style="text-align:center;margin:10px 0 0">Order ${esc(order.order_id)} · INR</p>
        </div>
      </div>
    </div>`);
  document.body.classList.add("modal-open");
  const modal = document.getElementById("sim-checkout");
  const close = () => { modal.remove(); document.body.classList.remove("modal-open"); btn.disabled = false; };
  modal.querySelectorAll("[data-sim-close]").forEach((el) => el.addEventListener("click", close));
  const payBtn = document.getElementById("sim-pay-btn");
  payBtn.addEventListener("click", async () => {
    payBtn.disabled = true;
    payBtn.textContent = "Processing payment…";
    try {
      const method = modal.querySelector("[name=sim-method]:checked").value;
      const signed = await payApi.simulatePay(order.order_id, method);
      const user = await payApi.verify(signed);
      modal.remove();
      document.body.classList.remove("modal-open");
      await activated(user);
    } catch (err) {
      toast(err.message, true);
      payBtn.disabled = false;
      payBtn.textContent = `Pay ${formatINR(order.amount / 100)} (Test)`;
    }
  });
}

async function pay(plan, btn) {
  btn.disabled = true;
  try {
    const order = await payApi.createOrder(plan);
    if (order.simulated) paySimulated(order, btn);
    else await payReal(order, btn);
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
  const { plans, payments_enabled: paymentsEnabled, simulated } = await publicApi.plans();
  root().innerHTML = `
    <div class="pricing-head">
      <p class="eyebrow">Med-Edge Pro</p>
      <h1>Verified surgical intelligence for Dedicated Medical Sutures Search &amp; Hospital Supply</h1>
      <p class="muted-text">Pro unlocks after your KYC documents are verified.</p>
      ${user?.is_pro && user.role !== "admin" ? `<div class="notice notice-info" data-testid="pro-active-notice">You are Pro until ${formatDate(user.pro_expires_at)}. Paying again extends your plan.<button type="button" class="banner-x" data-dismiss-banner aria-label="Close" data-testid="pro-active-notice-close">&times;</button></div>` : ""}
      ${user && user.kyc_status === "pending" ? '<div class="notice notice-info" data-testid="pricing-kyc-pending">Your KYC is under review. Plans unlock once it is verified.<button type="button" class="banner-x" data-dismiss-banner aria-label="Close" data-testid="pricing-kyc-pending-close">&times;</button></div>' : ""}
    </div>
    <div class="plan-grid">${plans.length ? plans.map((p) => planCard(p, user, paymentsEnabled)).join("") : '<p class="muted-text" data-testid="no-plans-msg">Pro plans are not available right now.</p>'}</div>
    <p class="muted-text pricing-foot" data-testid="pricing-foot">${simulated ? "Simulated Test Checkout — no real payment is taken until Razorpay keys are added." : "Payments are processed securely by Razorpay: UPI, cards, netbanking & wallets."}</p>`;
  root().querySelectorAll("[data-pay]").forEach((b) => b.addEventListener("click", () => pay(b.dataset.pay, b)));
  root().querySelectorAll("[data-cta]").forEach((b) => b.addEventListener("click", () => runCta(b.dataset.cta)));
}
