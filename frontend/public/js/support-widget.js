// Floating "Need Help?" support widget — rule-based instant answers (no paid APIs) + WhatsApp.
import { openSalesPoint } from "./sales-point.js";
import { digitsOnly } from "./utils.js";

const ANSWERS = [
  ["KYC Verification Process", "Register with your Drug License, GST Certificate and IMA Registration (PDF/JPG/PNG, max 5 MB each). Once submitted, our team will review your documents. You can track your status (Pending, Verified, or Rejected) anytime. If a document is rejected, we’ll show the reason so you can quickly re-upload it in My Account."],
  ["Business Volume Schemes", "Approved orders build your private ledger. Your account shows progress towards the active scheme's order-count and volume (₹) targets. Only admin-approved orders count."],
  ["Pro Membership Benefits", `<ul class="support-list">
      <li><strong>Zero-Middleman Pricing:</strong> View transparent MRP, supply price, and GST with instant on-the-go grand totals.</li>
      <li><strong>Seamless Ordering &amp; Tracking:</strong> Send Purchase Orders (POs) on the go and track order patterns through a dedicated ledger.</li>
      <li><strong>Direct Brand Access:</strong> Connect and enquire directly with authorized company representatives.</li>
      <li><strong>Clinical Decision Tools:</strong> Explore in-depth suture profiles and place sample requisitions with ease.</li>
    </ul>`],
];

export function initSupportWidget(settings) {
  if (document.getElementById("support-widget")) return;
  const wa = `https://wa.me/${digitsOnly(settings.whatsapp_order_number)}?text=${encodeURIComponent("Hello Med-Edge, I need help with ")}`;
  document.body.insertAdjacentHTML("beforeend", `
    <div class="support-widget" id="support-widget">
      <div class="support-panel" id="support-panel" hidden data-testid="support-panel" role="dialog" aria-label="Help">
        <div class="support-head"><strong>Need Help?</strong><span>Medical Sutures Search &amp; Hospital Supply</span>
          <button type="button" class="support-x" id="support-close" aria-label="Close help" data-testid="support-close-btn">&times;</button></div>
        <div class="support-body" id="support-body"><p class="support-msg">Hi! Pick a topic for an instant answer.</p></div>
        <div class="support-chips">${ANSWERS.map(([q], i) => `<button type="button" data-q="${i}" data-testid="support-chip-${i}">${q}</button>`).join("")}</div>
        <a class="btn btn-whatsapp btn-block" href="${wa}" target="_blank" rel="noopener" data-testid="support-whatsapp-btn">Chat on WhatsApp</a>
      </div>
      <button type="button" class="support-fab" id="support-fab" aria-label="Need help?" aria-expanded="false" data-testid="support-widget-btn">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.9 14.6L2 22l5.5-1.1A10 10 0 1 0 12 2zm1 15h-2v-2h2v2zm1.6-6.2-.9.9c-.6.6-.7 1-.7 1.8h-2v-.5c0-1 .4-1.7 1-2.3l1.2-1.2a1.5 1.5 0 1 0-2.6-1H8.6a3.5 3.5 0 1 1 6 2.3z"/></svg>
        <span class="support-fab-text">Need Help?</span>
      </button>
      <button type="button" class="support-fab support-fab-alt" id="sales-fab" aria-label="Find sales point" data-testid="find-sales-point-btn">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>
        <span class="support-fab-text">Find Sales Point</span>
      </button>
    </div>`);
  const panel = document.getElementById("support-panel");
  const fab = document.getElementById("support-fab");
  const toggle = (open) => { panel.hidden = !open; fab.setAttribute("aria-expanded", String(open)); };
  fab.addEventListener("click", () => toggle(panel.hidden));
  document.getElementById("support-close").addEventListener("click", () => toggle(false));
  const salesFab = document.getElementById("sales-fab");
  salesFab.addEventListener("click", () => { toggle(false); openSalesPoint(settings, salesFab); });
  panel.querySelectorAll("[data-q]").forEach((chip) => chip.addEventListener("click", () => {
    const [q, a] = ANSWERS[Number(chip.dataset.q)];
    const body = document.getElementById("support-body");
    body.insertAdjacentHTML("beforeend", `<p class="support-msg is-user">${q}</p><div class="support-msg" data-testid="support-answer">${a}</div>`);
    body.scrollTop = body.scrollHeight;
  }));
}
