// /account — the logged-in client's OWN summary, KYC details & editable dispatch address, scheme tracker, ledger, and account deletion.
import { authApi } from "./api.js";
import { openAuthModal } from "./auth-modal.js";
import { initKycUploader, kycUploaderHTML } from "./kyc-uploader.js";
import { bindPrint, ledgerHTML } from "./ledger-view.js";
import { formatDate, kycBadge, session } from "./session.js";
import { esc, toast } from "./utils.js";

const root = () => document.getElementById("account-root");

function getAuthToken() {
  if (typeof session.token === "function" && session.token()) return session.token();
  if (session.token && typeof session.token === "string") return session.token;
  for (const store of [sessionStorage, localStorage]) {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      const v = store.getItem(k);
      if (!v) continue;
      if (v.startsWith("eyJ") && v.split(".").length === 3) return v;
      if (v.startsWith("{")) {
        try {
          const parsed = JSON.parse(v);
          if (parsed && typeof parsed.token === "string" && parsed.token.length > 10) return parsed.token;
        } catch {}
      }
    }
  }
  return "";
}

async function apiReq(path, options = {}) {
  const token = getAuthToken();
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(path, { ...options, headers, credentials: "same-origin" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || "Request failed");
  return data;
}

function replaceApprovedWithExecuted(html) {
  return html
    .replace(/TOTAL APPROVED ORDERS/gi, "TOTAL EXECUTED ORDERS")
    .replace(/APPROVED VOLUME/gi, "EXECUTED VOLUME")
    .replace(/Ledger Statement \(Approved Orders\)/gi, "Ledger Statement (Executed Orders)")
    .replace(/>APPROVED</gi, ">EXECUTED<")
    .replace(/\bApproved\b/g, "Executed");
}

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

function kycDetailsCardHTML(profile) {
  const docs = profile.kyc_documents || [];
  const docLabels = {
    drug_license: "Drug License",
    gst_certificate: "GST Certificate",
    ima_registration: "IMA / Medical Registration",
  };

  return `
    <section class="panel" style="margin-top:20px" data-testid="kyc-profile-card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px">
        <div>
          <p class="eyebrow" style="margin-bottom:2px">KYC &amp; Dispatch Profile</p>
          <h2 style="margin:0">Registered KYC Details &amp; Delivery Address</h2>
        </div>
        <button type="button" class="btn btn-ghost-dark btn-sm" id="toggle-edit-address-btn" data-testid="toggle-edit-address-btn">Edit Address / Details</button>
      </div>

      <div id="kyc-readonly-view" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px">
        <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Client Name</div>
          <div style="font-weight:600;color:#0f172a;margin-top:3px" data-testid="kyc-detail-name">${esc(profile.full_name || "—")}</div>
        </div>
        <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Registered Phone Number</div>
          <div style="font-weight:600;color:#0f172a;margin-top:3px" data-testid="kyc-detail-phone">${esc(profile.phone || "—")}</div>
        </div>
        <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Clinic / Hospital / Firm</div>
          <div style="font-weight:600;color:#0f172a;margin-top:3px" data-testid="kyc-detail-firm">${esc(profile.clinic_or_firm_name || "—")}</div>
        </div>
        <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0;grid-column:1 / -1">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Dispatch / Delivery Address</div>
          <div style="font-weight:600;color:#0f172a;margin-top:3px" data-testid="kyc-detail-address">
            ${esc(profile.address || "No dispatch address added yet")}
            ${profile.city ? `, ${esc(profile.city)}` : ""}
            ${profile.pin_code ? ` - ${esc(profile.pin_code)}` : ""}
          </div>
          <div style="font-size:12px;color:#64748b;margin-top:4px">
            You can update this address anytime to dispatch orders to another hospital, clinic, or branch.
          </div>
        </div>
      </div>

      <form id="edit-address-form" style="display:none;margin-top:14px;border-top:1px solid #e2e8f0;padding-top:16px" data-testid="edit-address-form" novalidate>
        <div class="form-grid">
          <label class="field">
            <span>Full Name *</span>
            <input name="full_name" required maxlength="80" value="${esc(profile.full_name || "")}" />
          </label>
          <label class="field">
            <span>Phone Number *</span>
            <input name="phone" type="tel" required maxlength="16" value="${esc(profile.phone || "")}" />
          </label>
          <label class="field">
            <span>Clinic / Hospital / Firm Name *</span>
            <input name="clinic_or_firm_name" required maxlength="120" value="${esc(profile.clinic_or_firm_name || "")}" />
          </label>
          <label class="field">
            <span>City</span>
            <input name="city" maxlength="60" value="${esc(profile.city || "")}" placeholder="e.g. Gaya" />
          </label>
          <label class="field">
            <span>Delivery PIN Code</span>
            <input name="pin_code" maxlength="6" inputmode="numeric" value="${esc(profile.pin_code || "")}" placeholder="6-digit PIN" />
          </label>
          <label class="field field-full">
            <span>Complete Dispatch Address *</span>
            <textarea name="address" rows="2" required maxlength="300" placeholder="Enter street, landmark, hospital/clinic floor or alternate dispatch address">${esc(profile.address || "")}</textarea>
          </label>
        </div>
        <p class="form-error" id="edit-address-error" hidden></p>
        <div style="display:flex;gap:10px;margin-top:12px">
          <button type="submit" class="btn btn-teal btn-sm" data-testid="save-address-btn">Save Updated Address</button>
          <button type="button" class="btn btn-ghost-dark btn-sm" id="cancel-edit-address-btn">Cancel</button>
        </div>
      </form>

      ${docs.length ? `
        <div style="margin-top:14px;padding-top:12px;border-top:1px solid #e2e8f0">
          <div style="font-size:12px;font-weight:700;color:#475569;margin-bottom:6px">Uploaded KYC Documents (${docs.length}):</div>
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            ${docs.map((d) => `<span class="badge badge-teal">${esc(docLabels[d.kind] || d.kind)}: ${esc(d.original_name || "Uploaded")}</span>`).join("")}
          </div>
        </div>` : ""}
    </section>`;
}

function deleteAccountCardHTML(u) {
  if (u.role === "admin") return "";
  return `
    <section class="panel no-print" style="margin-top:24px;border:1px solid #fecaca;background:#fff5f5" data-testid="delete-account-section">
      <p class="eyebrow" style="color:#dc2626">Danger Zone</p>
      <h2 style="color:#991b1b;margin-top:2px">Delete Profile &amp; Uploaded KYC Data</h2>
      <p style="color:#7f1d1d;font-size:14px;line-height:1.5;margin-bottom:14px">
        Deleting your profile will permanently remove your account details, saved dispatch address, notifications, and all uploaded KYC documents (Drug License, GST, IMA Registration) from the Med-Edge system. This action cannot be undone.
      </p>
      <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;font-size:14px;font-weight:600;color:#7f1d1d;margin-bottom:14px">
        <input type="checkbox" id="confirm-delete-data-checkbox" style="margin-top:3px;width:16px;height:16px" data-testid="confirm-delete-data-checkbox" />
        <span>I confirm that I want to permanently delete my profile along with all my uploaded KYC documents and personal data from the system.</span>
      </label>
      <p class="form-error" id="delete-account-error" hidden></p>
      <button type="button" class="btn" id="delete-account-btn" disabled style="background:#dc2626;color:#fff;opacity:0.5;cursor:not-allowed" data-testid="delete-account-btn">
        Permanently Delete My Profile &amp; Data
      </button>
    </section>`;
}

function reuploadHTML(u) {
  return `
    <form class="notice notice-danger kyc-reupload" id="kyc-reupload-form" data-testid="kyc-reupload-form" novalidate>
      <strong>Your KYC was rejected.</strong> ${u.admin_remarks ? `Reason: ${esc(u.admin_remarks)}` : ""}
      <p>Upload corrected documents (PDF, JPG or PNG, max 5 MB each). You can replace one, two or all three.</p>
      ${kycUploaderHTML("reupload", "Add the corrected documents one at a time, then check the type shown next to each file.")}
      <p class="form-error" id="reupload-error" hidden></p>
      <button type="submit" class="btn btn-navy" data-testid="reupload-submit-btn">Re-upload Documents</button>
    </form>`;
}

function bindReupload() {
  const form = document.getElementById("kyc-reupload-form");
  if (!form) return;
  const kyc = initKycUploader(form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("reupload-error");
    const error = kyc.validate(false);
    errEl.textContent = error;
    errEl.hidden = !error;
    if (error) return;
    const data = new FormData();
    kyc.appendTo(data);
    try {
      session.update(await authApi.reuploadKyc(data));
      window.location.reload();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });
}

function bindAddressEditor() {
  const toggleBtn = document.getElementById("toggle-edit-address-btn");
  const cancelBtn = document.getElementById("cancel-edit-address-btn");
  const form = document.getElementById("edit-address-form");
  if (!toggleBtn || !form) return;

  toggleBtn.addEventListener("click", () => {
    form.style.display = form.style.display === "none" ? "block" : "none";
  });
  cancelBtn?.addEventListener("click", () => {
    form.style.display = "none";
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("edit-address-error");
    const fd = Object.fromEntries(new FormData(form).entries());
    if (!fd.full_name.trim() || !fd.phone.trim() || !fd.clinic_or_firm_name.trim() || !fd.address.trim()) {
      errEl.textContent = "Please fill in all required (*) fields.";
      errEl.hidden = false;
      return;
    }
    errEl.hidden = true;
    try {
      const updated = await apiReq("/api/me/address", {
        method: "PUT",
        body: JSON.stringify(fd),
      });
      session.update({ ...session.user(), ...updated });
      toast("Dispatch address and details updated.");
      init();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });
}

function bindDeleteAccount() {
  const checkbox = document.getElementById("confirm-delete-data-checkbox");
  const btn = document.getElementById("delete-account-btn");
  const errEl = document.getElementById("delete-account-error");
  if (!checkbox || !btn) return;

  checkbox.addEventListener("change", () => {
    btn.disabled = !checkbox.checked;
    btn.style.opacity = checkbox.checked ? "1" : "0.5";
    btn.style.cursor = checkbox.checked ? "pointer" : "not-allowed";
  });

  btn.addEventListener("click", async () => {
    if (!checkbox.checked) return;
    if (!window.confirm("Are you sure? Your account and all uploaded KYC documents will be permanently deleted.")) {
      return;
    }
    btn.disabled = true;
    btn.textContent = "Deleting account...";
    try {
      await apiReq("/api/me/account", {
        method: "DELETE",
        body: JSON.stringify({ confirm_delete_data: true }),
      });
      session.logout();
      alert("Your profile and all uploaded KYC documents have been permanently deleted.");
      window.location.href = "/";
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
      btn.disabled = false;
      btn.textContent = "Permanently Delete My Profile & Data";
    }
  });
}

function alertsHTML(list) {
  return list.map((n) => `
    <div class="status-alert status-alert-${esc(n.status)}" data-testid="status-alert-${esc(n.kind)}-${esc(n.status)}">
      <span class="status-alert-icon" aria-hidden="true">${n.status === "rejected" ? "!" : "✓"}</span>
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
    const [data, alerts, profile] = await Promise.all([
      authApi.myLedger(),
      authApi.notifications().catch(() => []),
      apiReq("/api/me/profile").catch(() => user),
    ]);
    const executedLedgerHTML = replaceApprovedWithExecuted(ledgerHTML(data));
    root().innerHTML =
      `<div class="no-print" id="account-alerts">${alertsHTML(alerts)}</div>` +
      profileHTML(profile) +
      kycDetailsCardHTML(profile) +
      executedLedgerHTML +
      deleteAccountCardHTML(profile);
    bindAlerts();
    bindReupload();
    bindAddressEditor();
    bindDeleteAccount();
    bindPrint(root());
  } catch (err) {
    root().insertAdjacentHTML("beforeend", `<p class="form-error">${esc(err.message)}</p>`);
  }
  document.title = "My Account & Ledger | Med-Edge";
}
