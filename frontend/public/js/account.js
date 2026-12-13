// /account — buyer dashboard: left sidebar (desktop/tablet) or accordion (mobile) + right panel.
// Default view: My Profile & Editable Dispatch Address. The amber "Complete KYC" card opens the 5-option single-proof KYC form.
import { authApi } from "./api.js";
import { openAuthModal } from "./auth-modal.js";
import { bindPrint, ledgerHTML } from "./ledger-view.js";
import { formatDate, kycBadge, session } from "./session.js";
import { esc, toast } from "./utils.js";

const root = () => document.getElementById("account-root");
const MOBILE_BP = 768;
const ALLOWED_FILE = /\.(pdf|jpe?g|png)$/i;
const MAX_BYTES = 5 * 1024 * 1024;

export const KYC_OPTIONS = [
  {
    id: "pharmacy_20a_20b",
    title: "Pharmacy Drug License (20A & 20B)",
    desc: "Retail (20B) & Wholesale (20A) Drug License issued by State Drug Control.",
    instLabel: "Pharmacy / Store Name *",
    instPlaceholder: "e.g. MedPlus Surgical & Pharmacy",
    regLabel: "Drug License Number (20A & 20B) *",
    regPlaceholder: "e.g. BR-GAY-20A/20B-12345",
    fileLabel: "Upload Drug License 20A & 20B (PDF, JPG, PNG — max 5 MB) *",
  },
  {
    id: "gst",
    title: "GST Certificate",
    desc: "Valid GST registration certificate for hospital, clinic or medical trade.",
    instLabel: "Registered Legal / Trade Name *",
    instPlaceholder: "e.g. Magadh Surgical Enterprises",
    regLabel: "15-Digit GSTIN Number *",
    regPlaceholder: "e.g. 10AABCU9603R1ZM",
    fileLabel: "Upload GST Certificate (PDF, JPG, PNG — max 5 MB) *",
  },
  {
    id: "mci",
    title: "MCI / Medical Council of India Registration",
    desc: "NMC / MCI or State Medical Council registration certificate for doctors.",
    instLabel: "Doctor Name / Clinic or Hospital Name *",
    instPlaceholder: "e.g. Dr. R. K. Verma / City Nursing Home",
    regLabel: "MCI / State Medical Council Reg. No. *",
    regPlaceholder: "e.g. MCI-45892 / BMC-11204",
    fileLabel: "Upload MCI / Medical Registration Proof (PDF, JPG, PNG — max 5 MB) *",
  },
  {
    id: "ot_nursing_ref",
    title: "O.T. / Nursing Student (Only for References)",
    desc: "For Operation Theatre & Nursing students registering for academic / reference access.",
    instLabel: "Nursing School / Hospital Training Institute Name *",
    instPlaceholder: "e.g. ANMMCH School of Nursing",
    regLabel: "Student Roll / Reference ID *",
    regPlaceholder: "e.g. NUR-2026-084",
    fileLabel: "Upload Institute ID / Reference Letter (PDF, JPG, PNG — max 5 MB) *",
  },
  {
    id: "medical_student_id",
    title: "Medical Student College ID Card",
    desc: "Valid MBBS / BDS / PG Medical College photo identity card.",
    instLabel: "Medical College Name *",
    instPlaceholder: "e.g. Anugrah Narayan Magadh Medical College",
    regLabel: "",
    regPlaceholder: "",
    fileLabel: "Upload College ID Card (PDF, JPG, PNG — max 5 MB) *",
  },
];

const state = {
  tab: "profile",
  selectedProof: KYC_OPTIONS[0].id,
  editingAddress: false,
  profile: null,
  ledgerData: null,
  alerts: [],
  mobile: window.innerWidth <= MOBILE_BP,
};

const isStaff = (p) => ["admin", "distributor", "company", "rep"].includes(p.role);
/** "none" (not sent yet), "review" (sent, waiting), "verified", "rejected". */
function kycState(p) {
  if (p.kyc_status === "verified") return "verified";
  if (p.kyc_status === "rejected") return "rejected";
  return p.kyc_submitted ? "review" : "none";
}

function replaceApprovedWithExecuted(html) {
  return html
    .replace(/TOTAL APPROVED ORDERS/gi, "TOTAL EXECUTED ORDERS")
    .replace(/APPROVED VOLUME/gi, "EXECUTED VOLUME")
    .replace(/Ledger Statement \(Approved Orders\)/gi, "Ledger Statement (Executed Orders)")
    .replace(/>APPROVED</gi, ">EXECUTED<")
    .replace(/\bApproved\b/g, "Executed");
}

const infoTile = (label, value, full = false) => `
  <div class="me-tile${full ? " me-tile-full" : ""}">
    <div class="me-tile-label">${esc(label)}</div>
    <div class="me-tile-value">${value}</div>
  </div>`;

function addressText(p) {
  if (!p.address) return '<span class="muted-text">No dispatch address added yet</span>';
  return `${esc(p.address)}${p.city ? `, ${esc(p.city)}` : ""}${p.pin_code ? ` - ${esc(p.pin_code)}` : ""}`;
}

/* ---------------- Sidebar pieces ---------------- */
function kycCardHTML(p) {
  if (isStaff(p)) return "";
  const k = kycState(p);
  const copy = {
    none: ["Complete KYC", "Please complete the KYC to ahead", "is-warn"],
    review: ["KYC Under Review", "Documents submitted · View details", "is-review"],
    verified: ["KYC Verified", "Your account & documents are verified", "is-ok"],
    rejected: ["Resubmit KYC", "Your KYC was not approved · Tap to resubmit", "is-bad"],
  }[k];
  return `
    <button type="button" class="me-kyc-top-card ${copy[2]} ${state.tab === "kyc" ? "is-active" : ""}" data-nav-tab="kyc"
      aria-expanded="${state.tab === "kyc"}" data-testid="account-kyc-card">
      <span class="me-kyc-row">
        <strong>${esc(copy[0])}</strong>
        ${k === "none" ? '<span class="kyc-badge kyc-pending" data-testid="kyc-status-badge">Action needed</span>' : kycBadge(p.kyc_status)}
      </span>
      <span class="me-kyc-sub">${esc(copy[1])}</span>
    </button>`;
}

function navItemHTML(tab, label) {
  const open = state.tab === tab;
  return `
    <button type="button" class="me-nav-item ${open ? "is-active" : ""}" data-nav-tab="${tab}" aria-expanded="${open}" data-testid="account-nav-${tab}">
      <span>${label}</span><span class="me-nav-caret" aria-hidden="true">${state.mobile && open ? "&#9662;" : "&rsaquo;"}</span>
    </button>`;
}

const panelIf = (tab, html) => (state.mobile && state.tab === tab ? `<section class="me-acc-main me-acc-inline" data-testid="account-panel-${tab}">${html}</section>` : "");

function sidebarHTML(p, panel) {
  const staff = isStaff(p);
  return `
    <aside class="me-acc-sidebar no-print" aria-label="Account sections" data-testid="account-sidebar">
      ${kycCardHTML(p)}${p.kyc_whatsapp_link && kycState(p) === "review" ? `<a class="me-kyc-wa" href="${esc(p.kyc_whatsapp_link)}" target="_blank" rel="noopener" data-testid="kyc-card-whatsapp-link">Notify Med-Edge on WhatsApp &rsaquo;</a>` : ""}${panelIf("kyc", panel)}
      ${navItemHTML("profile", "My Profile &amp; Dispatch Address")}${panelIf("profile", panel)}
      ${navItemHTML("ledger", "My Orders &amp; Executed Ledger")}${panelIf("ledger", panel)}
      <div class="me-sidebar-logout">
        <button type="button" class="me-logout-btn" id="sidebar-logout-btn" data-testid="account-logout-btn">Logout</button>
      </div>
      ${staff ? "" : `
      <div class="me-delete-box">
        <button type="button" class="me-delete-link ${state.tab === "delete" ? "is-active" : ""}" data-nav-tab="delete" aria-expanded="${state.tab === "delete"}" data-testid="account-nav-delete">
          <span>Delete Profile &amp; Data</span><span aria-hidden="true">${state.mobile && state.tab === "delete" ? "&#9662;" : "&rsaquo;"}</span>
        </button>
        ${panelIf("delete", panel)}
      </div>`}
    </aside>`;
}

/* ---------------- Right panel tabs ---------------- */
function kycSubmittedHTML(p) {
  const docs = p.kyc_documents || [];
  return `
    <div data-testid="kyc-submitted-view">
      <div class="me-panel-head">
        <div><p class="eyebrow">KYC Verification</p><h2>Your Submitted KYC Details</h2></div>
        ${kycBadge(p.kyc_status)}
      </div>
      ${kycState(p) === "review" ? '<div class="notice notice-info me-notice">Your document is with the Med-Edge team. You will see an alert here once it is reviewed.</div>' : ""}
      <div class="me-tiles">
        ${infoTile("Proof Type", esc(p.kyc_proof_label || "KYC documents"))}
        ${infoTile("Institution / Clinic / Firm", esc(p.kyc_institution_name || p.clinic_or_firm_name || "—"))}
        ${p.kyc_registration_number ? infoTile("Registration / Licence No.", esc(p.kyc_registration_number)) : ""}
        ${p.kyc_submitted_at ? infoTile("Submitted On", esc(formatDate(p.kyc_submitted_at))) : ""}
        ${docs.length ? infoTile("Uploaded Documents", docs.map((d) => `<span class="badge badge-teal">${esc(d.original_name || "Document")}</span>`).join(" "), true) : ""}
      </div>
      <div class="me-actions">
        ${kycWhatsAppBtn(p, "Notify Med-Edge on WhatsApp")}
        <button type="button" class="btn btn-teal btn-sm" data-nav-tab="profile" data-testid="kyc-edit-profile-btn">Edit Dispatch Address / Profile</button>
      </div>
    </div>`;
}

const kycWhatsAppBtn = (p, label) => (p.kyc_whatsapp_link
  ? `<a class="btn btn-whatsapp btn-sm" href="${esc(p.kyc_whatsapp_link)}" target="_blank" rel="noopener" data-testid="kyc-whatsapp-btn">${esc(label)}</a>` : "");

function kycFormInnerHTML(opt, values = {}) {
  return `
    <h3 class="me-form-title" data-testid="kyc-form-title">${esc(opt.title)} — Verification Form</h3>
    <div class="form-grid">
      <label class="field ${opt.regLabel ? "" : "field-full"}"><span>${esc(opt.instLabel)}</span>
        <input name="institution_name" required minlength="2" maxlength="140" value="${esc(values.institution_name || "")}" placeholder="${esc(opt.instPlaceholder)}" data-testid="kyc-institution-input" /></label>
      ${opt.regLabel ? `<label class="field"><span>${esc(opt.regLabel)}</span>
        <input name="registration_number" required maxlength="80" value="${esc(values.registration_number || "")}" placeholder="${esc(opt.regPlaceholder)}" data-testid="kyc-registration-input" /></label>` : ""}
      <label class="field field-full"><span>${esc(opt.fileLabel)}</span>
        <input type="file" name="document" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required data-testid="kyc-file-input" /></label>
    </div>`;
}

function kycFormHTML(p) {
  const opt = KYC_OPTIONS.find((o) => o.id === state.selectedProof) || KYC_OPTIONS[0];
  return `
    <div data-testid="kyc-form-view">
      <p class="eyebrow">KYC Verification</p>
      <h2>Complete Your KYC — Upload Any One Proof</h2>
      <p class="muted-text">Choose your registration category. The matching form opens below.</p>
      ${p.kyc_status === "rejected" && p.admin_remarks ? `<div class="notice notice-danger me-notice" data-testid="kyc-rejected-remarks"><strong>Previous KYC rejected:</strong> ${esc(p.admin_remarks)}<div style="margin-top:8px">${kycWhatsAppBtn(p, "Ask Med-Edge on WhatsApp")}</div></div>` : ""}
      <div class="me-proof-grid" role="radiogroup" aria-label="KYC proof type">
        ${KYC_OPTIONS.map((o) => `
          <button type="button" role="radio" aria-checked="${o.id === opt.id}" class="me-proof-option ${o.id === opt.id ? "is-selected" : ""}" data-select-proof="${o.id}" data-testid="kyc-option-${o.id}">
            <span class="me-proof-title">${esc(o.title)}</span>
            <span class="me-proof-desc">${esc(o.desc)}</span>
          </button>`).join("")}
      </div>
      <form class="me-proof-form-box" id="single-kyc-form" novalidate data-testid="kyc-form">
        <div id="kyc-form-fields">${kycFormInnerHTML(opt, { institution_name: p.clinic_or_firm_name })}</div>
        <label class="me-check">
          <input type="checkbox" id="kyc-terms-checkbox" data-testid="kyc-terms-checkbox" />
          <span>I confirm that the uploaded document is genuine and I agree to Med-Edge's <a href="/terms" target="_blank" rel="noopener">Terms &amp; Conditions</a> and <a href="/privacy-policy" target="_blank" rel="noopener">Privacy Policy</a>.</span>
        </label>
        <p class="form-error" id="single-kyc-error" hidden data-testid="kyc-error"></p>
        <button type="submit" class="btn btn-teal" id="single-kyc-submit-btn" disabled data-testid="kyc-submit-btn">Submit KYC Proof</button>
      </form>
    </div>`;
}

const kycTabHTML = (p) => (["review", "verified"].includes(kycState(p)) ? kycSubmittedHTML(p) : kycFormHTML(p));

function profileTabHTML(p) {
  return `
    <div data-testid="profile-view">
      <div class="me-panel-head">
        <div><p class="eyebrow">Profile &amp; Delivery Settings</p><h2>My Profile &amp; Editable Dispatch Address</h2></div>
        <button type="button" class="btn btn-outline btn-sm" id="toggle-edit-address-btn" data-testid="edit-address-toggle-btn">${state.editingAddress ? "Close Editor" : "Edit Address / Details"}</button>
      </div>
      <div class="me-tiles">
        ${infoTile("Client Name", esc(p.full_name || "—"))}
        ${infoTile("Phone Number", esc(p.phone || "—"))}
        ${infoTile("Email Address", esc(p.email || "—"))}
        ${infoTile("Clinic / Hospital / Firm", esc(p.clinic_or_firm_name || "—"))}
        ${infoTile("Dispatch / Delivery Address", `${addressText(p)}<div class="me-tile-hint">Edit this anytime to dispatch orders to another hospital, clinic or branch.</div>`, true)}
      </div>
      <form id="edit-address-form" class="me-edit-form" ${state.editingAddress ? "" : "hidden"} novalidate data-testid="edit-address-form">
        <div class="form-grid">
          <label class="field"><span>Full Name *</span><input name="full_name" required maxlength="80" value="${esc(p.full_name || "")}" data-testid="address-name-input" /></label>
          <label class="field"><span>Phone Number *</span><input name="phone" type="tel" required maxlength="16" value="${esc(p.phone || "")}" data-testid="address-phone-input" /></label>
          <label class="field"><span>Clinic / Hospital / Firm Name *</span><input name="clinic_or_firm_name" required maxlength="120" value="${esc(p.clinic_or_firm_name || "")}" data-testid="address-firm-input" /></label>
          <label class="field"><span>City</span><input name="city" maxlength="60" value="${esc(p.city || "")}" placeholder="e.g. Gaya" data-testid="address-city-input" /></label>
          <label class="field"><span>Delivery PIN Code</span><input name="pin_code" maxlength="6" inputmode="numeric" value="${esc(p.pin_code || "")}" placeholder="6-digit PIN" data-testid="address-pin-input" /></label>
          <label class="field field-full"><span>Complete Dispatch Address *</span>
            <textarea name="address" rows="2" required maxlength="300" placeholder="Street, landmark, hospital / clinic floor or alternate dispatch address" data-testid="address-text-input">${esc(p.address || "")}</textarea></label>
        </div>
        <p class="form-error" id="edit-address-error" hidden data-testid="address-error"></p>
        <div class="me-actions">
          <button type="submit" class="btn btn-teal btn-sm" data-testid="address-save-btn">Save Updated Address</button>
          <button type="button" class="btn btn-outline btn-sm" id="cancel-edit-address-btn" data-testid="address-cancel-btn">Cancel</button>
        </div>
      </form>
    </div>`;
}

function deleteTabHTML(p) {
  if (isStaff(p)) return '<p class="muted-text">Staff accounts cannot be self-deleted.</p>';
  return `
    <div class="me-danger-zone" data-testid="delete-view">
      <p class="eyebrow">Danger Zone</p>
      <h2>Delete Profile &amp; Uploaded KYC Data</h2>
      <p>Deleting your profile permanently removes your account details, saved dispatch address, notifications and all uploaded KYC documents. This cannot be undone.</p>
      <label class="me-check">
        <input type="checkbox" id="confirm-delete-data-checkbox" data-testid="delete-confirm-checkbox" />
        <span>I want to permanently delete my profile, all uploaded KYC documents and personal data.</span>
      </label>
      <p class="form-error" id="delete-account-error" hidden data-testid="delete-error"></p>
      <button type="button" class="btn btn-danger" id="delete-account-btn" disabled data-testid="delete-account-btn">Permanently Delete My Profile &amp; Data</button>
    </div>`;
}

const ledgerTabHTML = () => (state.ledgerData ? replaceApprovedWithExecuted(ledgerHTML(state.ledgerData)) : '<p class="muted-text">Loading ledger…</p>');

function alertsHTML(list) {
  return list.map((n) => `
    <div class="status-alert status-alert-${esc(n.status)}">
      <span class="status-alert-icon" aria-hidden="true">${n.status === "rejected" ? "!" : "✓"}</span>
      <div><strong>${esc(n.title)}</strong><span>${esc(n.message)}</span><em>${formatDate(n.created_at)}</em></div>
      <button type="button" class="status-alert-close" data-dismiss="${esc(n.id)}" aria-label="Dismiss">&times;</button>
    </div>`).join("");
}

function panelHTML(p) {
  if (state.tab === "kyc") return isStaff(p) ? profileTabHTML(p) : kycTabHTML(p);
  if (state.tab === "delete") return deleteTabHTML(p);
  if (state.tab === "ledger") return ledgerTabHTML();
  return profileTabHTML(p);
}

function renderDashboard() {
  const p = state.profile;
  const plan = isStaff(p)
    ? `<span class="pro-pill">${esc(p.role.toUpperCase())}</span>`
    : p.is_pro
      ? `<span class="pro-pill">PRO</span> <span class="muted-text">${p.pro_plan === "annual" ? "Annual" : "Monthly"} plan · valid till ${formatDate(p.pro_expires_at)}</span>`
      : '<a class="btn btn-teal btn-sm" href="/pricing" data-testid="account-upgrade-btn">Upgrade to Pro</a>';
  const panel = panelHTML(p);
  root().innerHTML = `
    <div class="no-print" id="account-alerts">${alertsHTML(state.alerts)}</div>
    <div class="account-head">
      <div>
        <p class="eyebrow">My Account &amp; Ledger</p>
        <h1 data-testid="account-name">${esc(p.full_name)}</h1>
        <p class="muted-text">${[p.clinic_or_firm_name, p.email, p.phone].filter(Boolean).map(esc).join(" · ")}</p>
      </div>
      <div class="account-status">${plan}</div>
    </div>
    <div class="me-acc-shell ${state.mobile ? "is-mobile" : ""}">
      ${sidebarHTML(p, panel)}
      ${state.mobile ? "" : `<section class="me-acc-main" data-testid="account-panel-${state.tab}">${panel}</section>`}
    </div>`;
  bindDashboardEvents();
}

/* ---------------- Events ---------------- */
/** Keeps the opened section in view after a re-render (mobile accordion opens it inline). */
function revealActive() {
  const target = state.mobile ? root().querySelector(`[data-nav-tab="${state.tab}"]`) : root().querySelector(".me-acc-shell");
  if (!target) return;
  const top = target.getBoundingClientRect().top;
  if (top < 70 || top > window.innerHeight * 0.6) window.scrollTo({ top: window.scrollY + top - 84, behavior: "smooth" });
}

function setTab(tab) {
  // on mobile, tapping the open section again folds it back to the profile view
  state.tab = state.mobile && state.tab === tab && tab !== "profile" ? "profile" : tab;
  state.editingAddress = false;
  renderDashboard();
  revealActive();
}

function bindKycForm() {
  const form = document.getElementById("single-kyc-form");
  if (!form) return;
  const terms = document.getElementById("kyc-terms-checkbox");
  const btn = document.getElementById("single-kyc-submit-btn");
  const errEl = document.getElementById("single-kyc-error");
  const showErr = (msg) => { errEl.textContent = msg; errEl.hidden = !msg; };

  root().querySelectorAll("[data-select-proof]").forEach((el) => el.addEventListener("click", () => {
    state.selectedProof = el.dataset.selectProof;
    root().querySelectorAll("[data-select-proof]").forEach((b) => {
      const on = b === el;
      b.classList.toggle("is-selected", on);
      b.setAttribute("aria-checked", String(on));
    });
    const keep = { institution_name: form.elements.institution_name?.value, registration_number: "" };
    document.getElementById("kyc-form-fields").innerHTML = kycFormInnerHTML(KYC_OPTIONS.find((o) => o.id === state.selectedProof), keep);
    showErr("");
    form.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }));

  terms.addEventListener("change", () => { btn.disabled = !terms.checked; });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const opt = KYC_OPTIONS.find((o) => o.id === state.selectedProof);
    const fd = new FormData(form);
    const file = fd.get("document");
    const inst = String(fd.get("institution_name") || "").trim();
    let error = "";
    if (!terms.checked) error = "Please tick the Terms & Conditions checkbox to proceed.";
    else if (inst.length < 2) error = `Please enter the ${opt.instLabel.replace(" *", "").toLowerCase()}.`;
    else if (opt.regLabel && String(fd.get("registration_number") || "").trim().length < 2) error = `Please enter the ${opt.regLabel.replace(" *", "")}.`;
    else if (!file || !file.name) error = "Please choose the document file (PDF, JPG or PNG).";
    else if (!ALLOWED_FILE.test(file.name)) error = "Only PDF, JPG or PNG files are allowed.";
    else if (file.size > MAX_BYTES) error = "The file must be 5 MB or smaller.";
    showErr(error);
    if (error) return;
    fd.set("institution_name", inst);
    fd.set("proof_type", opt.id);
    fd.set("terms_accepted", "true");
    btn.disabled = true;
    btn.textContent = "Uploading KYC…";
    try {
      const updated = await authApi.submitKyc(fd);
      session.update({ ...session.user(), ...updated });
      state.profile = await authApi.profile().catch(() => ({ ...state.profile, ...updated }));
      toast("KYC proof submitted. Our team will review it shortly.");
      renderDashboard();
      revealActive();
    } catch (err) {
      showErr(err.message);
      btn.disabled = !terms.checked;
      btn.textContent = "Submit KYC Proof";
    }
  });
}

function bindAddressForm() {
  const form = document.getElementById("edit-address-form");
  if (!form) return;
  document.getElementById("toggle-edit-address-btn").addEventListener("click", () => {
    state.editingAddress = !state.editingAddress;
    renderDashboard();
    if (state.editingAddress) document.getElementById("edit-address-form")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  document.getElementById("cancel-edit-address-btn").addEventListener("click", () => { state.editingAddress = false; renderDashboard(); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("edit-address-error");
    const body = Object.fromEntries([...new FormData(form).entries()].map(([k, v]) => [k, String(v).trim()]));
    let error = "";
    if (!body.full_name || !body.phone || !body.clinic_or_firm_name || !body.address) error = "Please fill in all required (*) fields.";
    else if (body.phone.replace(/\D/g, "").length < 10) error = "Please enter a valid 10-digit phone number.";
    else if (body.pin_code && !/^\d{6}$/.test(body.pin_code)) error = "The PIN code must be 6 digits.";
    else if (body.address.length < 3) error = "Please enter the complete dispatch address.";
    errEl.textContent = error;
    errEl.hidden = !error;
    if (error) return;
    const btn = form.querySelector("[type=submit]");
    btn.disabled = true;
    try {
      const updated = await authApi.updateAddress(body);
      session.update({ ...session.user(), ...updated });
      state.profile = { ...state.profile, ...updated };
      state.editingAddress = false;
      toast("Dispatch address updated.");
      renderDashboard();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
      btn.disabled = false;
    }
  });
}

function bindDelete() {
  const cb = document.getElementById("confirm-delete-data-checkbox");
  const btn = document.getElementById("delete-account-btn");
  if (!cb || !btn) return;
  const errEl = document.getElementById("delete-account-error");
  cb.addEventListener("change", () => { btn.disabled = !cb.checked; });
  btn.addEventListener("click", async () => {
    if (!cb.checked || !window.confirm("Are you sure? Your account and all uploaded KYC documents will be permanently deleted.")) return;
    btn.disabled = true;
    btn.textContent = "Deleting account…";
    try {
      await authApi.deleteAccount();
      session.logout();
      toast("Your profile and documents have been permanently deleted.");
      setTimeout(() => { window.location.href = "/"; }, 900);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
      btn.disabled = false;
      btn.textContent = "Permanently Delete My Profile & Data";
    }
  });
}

function bindDashboardEvents() {
  root().querySelectorAll("[data-nav-tab]").forEach((el) => el.addEventListener("click", () => setTab(el.dataset.navTab)));
  root().querySelectorAll("[data-dismiss]").forEach((btn) => btn.addEventListener("click", async () => {
    btn.closest(".status-alert").remove();
    state.alerts = state.alerts.filter((a) => a.id !== btn.dataset.dismiss);
    await authApi.dismissNotification(btn.dataset.dismiss).catch(() => {});
  }));
  document.getElementById("sidebar-logout-btn")?.addEventListener("click", () => {
    session.logout();
    window.location.href = "/";
  });
  bindKycForm();
  bindAddressForm();
  bindDelete();
  if (state.tab === "ledger") bindPrint(root());
}

let resizeBound = false;
function bindResize() {
  if (resizeBound) return;
  resizeBound = true;
  let t;
  window.addEventListener("resize", () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const mobile = window.innerWidth <= MOBILE_BP;
      if (mobile !== state.mobile && state.profile && root()) {
        state.mobile = mobile;
        // keep anything the buyer is typing: only re-render when no form field is focused
        if (!root().contains(document.activeElement) || document.activeElement.tagName === "BUTTON") renderDashboard();
      }
    }, 150);
  });
}

export async function init() {
  document.title = "My Account & Ledger | Med-Edge";
  const user = session.user();
  if (!user) {
    root().innerHTML = `
      <div class="empty-state" style="margin-top:32px" data-testid="account-logged-out">
        <h3>Log in to see your account</h3>
        <p>Your private order ledger, KYC verification and dispatch settings are visible only to you.</p>
        <button type="button" class="btn btn-navy btn-sm" id="account-login" data-testid="account-login-btn">Login / Register</button>
      </div>`;
    document.getElementById("account-login").addEventListener("click", () => openAuthModal());
    return;
  }
  root().innerHTML = '<div class="skeleton detail-skeleton" style="margin-top:24px"></div>';
  try {
    const [ledgerData, alerts, profile] = await Promise.all([
      authApi.myLedger(),
      authApi.notifications().catch(() => []),
      authApi.profile().catch(() => user),
    ]);
    Object.assign(state, { ledgerData, alerts, profile, tab: new URLSearchParams(location.search).get("tab") === "kyc" ? "kyc" : "profile" });
    renderDashboard();
    bindResize();
  } catch (err) {
    root().innerHTML = `<p class="form-error">${esc(err.message)}</p>`;
  }
}
