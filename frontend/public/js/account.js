// /account — the logged-in client's OWN summary, scheme tracker and ledger, plus KYC status.
import { authApi } from "./api.js";
import { openAuthModal, validateKycFiles } from "./auth-modal.js";
import { bindPrint, ledgerHTML } from "./ledger-view.js";
import { formatDate, kycBadge, session } from "./session.js";
import { esc } from "./utils.js";

const root = () => document.getElementById("account-root");

function profileHTML(u) {
  const plan = u.is_pro && u.role !== "admin"
    ? `<span class="pro-pill">PRO</span> <span class="muted-text">${u.pro_plan === "annual" ? "Annual" : "Monthly"} plan · valid till ${formatDate(u.pro_expires_at)}</span>`
    : u.role === "admin" ? '<span class="pro-pill">ADMIN</span>' : '<a class="btn btn-teal btn-sm" href="/pricing" data-testid="account-go-pro-btn">Upgrade to Pro</a>';
  return `
    <div class="account-head">
      <div>
        <p class="eyebrow">My Account Summary &amp; Ledger</p>
        <h1 data-testid="account-name">${esc(u.full_name)}</h1>
        <p class="muted-text">${esc(u.clinic_or_firm_name)} · ${esc(u.email)} · ${esc(u.phone)}</p>
      </div>
      <div class="account-status">${u.role === "admin" ? "" : kycBadge(u.kyc_status, "account-kyc-badge")} ${plan}</div>
    </div>
    ${u.kyc_status === "pending" && u.role !== "admin" ? '<div class="notice notice-info" data-testid="kyc-pending-notice">Your KYC documents are under review. You can still send orders; Pro features unlock after verification.<button type="button" class="banner-x" data-dismiss-banner aria-label="Close" data-testid="kyc-pending-notice-close">&times;</button></div>' : ""}
    ${u.kyc_status === "rejected" ? reuploadHTML(u) : ""}`;
}

function reuploadHTML(u) {
  return `
    <form class="notice notice-danger kyc-reupload" id="kyc-reupload-form" data-testid="kyc-reupload-form" novalidate>
      <strong>Your KYC was rejected.</strong> ${u.admin_remarks ? `Reason: ${esc(u.admin_remarks)}` : ""}
      <p>Upload corrected documents (PDF, JPG or PNG, max 5 MB). Choose only the ones you want to replace.</p>
      <div class="kyc-uploads">
        <label class="file-field"><span>Drug License Copy</span><input type="file" name="drug_license" accept=".pdf,.jpg,.jpeg,.png" data-testid="reupload-drug_license-input" /></label>
        <label class="file-field"><span>GST Certificate</span><input type="file" name="gst_doc" accept=".pdf,.jpg,.jpeg,.png" data-testid="reupload-gst_doc-input" /></label>
        <label class="file-field"><span>IMA Registration</span><input type="file" name="ima_reg" accept=".pdf,.jpg,.jpeg,.png" data-testid="reupload-ima_reg-input" /></label>
      </div>
      <p class="form-error" id="reupload-error" hidden></p>
      <button type="submit" class="btn btn-navy" data-testid="reupload-submit-btn">Re-upload Documents</button>
    </form>`;
}

function bindReupload() {
  const form = document.getElementById("kyc-reupload-form");
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("reupload-error");
    const data = new FormData(form);
    const chosen = ["drug_license", "gst_doc", "ima_reg"].some((k) => form.elements[k].files.length);
    const error = chosen ? validateKycFiles(form, false) : "Please choose at least one document.";
    errEl.textContent = error;
    errEl.hidden = !error;
    if (error) return;
    ["drug_license", "gst_doc", "ima_reg"].forEach((k) => !form.elements[k].files.length && data.delete(k));
    try {
      session.update(await authApi.reuploadKyc(data));
      window.location.reload();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });
}

function alertsHTML(list) {
  return list.map((n) => `
    <div class="status-alert status-alert-${esc(n.status)}" data-testid="status-alert-${esc(n.kind)}-${esc(n.status)}">
      <span class="status-alert-icon" aria-hidden="true">${n.status === "rejected" ? "!" : "&#10003;"}</span>
      <div><strong>${esc(n.title)}</strong><span>${esc(n.message)}</span><em>${formatDate(n.created_at)}</em></div>
      <button type="button" class="status-alert-close" data-dismiss="${esc(n.id)}" aria-label="Dismiss" data-testid="dismiss-alert-${esc(n.id)}">&times;</button>
    </div>`).join("");
}

function bindAlerts() {
  root().querySelectorAll("[data-dismiss]").forEach((btn) => btn.addEventListener("click", async () => {
    btn.closest(".status-alert").remove();
    await authApi.dismissNotification(btn.dataset.dismiss).catch(() => {});
  }));
}

export async function init() {
  const user = session.user();
  if (!user) {
    root().innerHTML = `
      <div class="empty-state" style="margin-top:32px" data-testid="account-login-required">
        <h3>Log in to see your account</h3><p>Your private order ledger and scheme progress are visible only to you.</p>
        <button type="button" class="btn btn-navy btn-sm" id="account-login" data-testid="account-login-btn">Login / Register</button>
      </div>`;
    document.getElementById("account-login").addEventListener("click", () => openAuthModal("login"));
    return;
  }
  root().innerHTML = `${profileHTML(user)}<div class="skeleton detail-skeleton" style="margin-top:24px"></div>`;
  bindReupload();
  try {
    const [data, alerts] = await Promise.all([authApi.myLedger(), authApi.notifications().catch(() => [])]);
    root().innerHTML = `<div class="no-print" id="account-alerts">${alertsHTML(alerts)}</div>` + profileHTML(user) + ledgerHTML(data);
    bindAlerts();
    bindReupload();
    bindPrint(root());
  } catch (err) {
    root().insertAdjacentHTML("beforeend", `<p class="form-error">${esc(err.message)}</p>`);
  }
  document.title = "My Account & Ledger | Med-Edge";
}
