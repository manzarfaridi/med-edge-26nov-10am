// /account — Med-Edge Account Dashboard: Left Sidebar / Mobile Accordion + Right Dynamic Panel.
import { authApi } from "./api.js";
import { openAuthModal } from "./auth-modal.js";
import { bindPrint, ledgerHTML } from "./ledger-view.js";
import { formatDate, kycBadge, session } from "./session.js";
import { esc, toast } from "./utils.js";

const root = () => document.getElementById("account-root");

const KYC_OPTIONS = [
  {
    id: "pharmacy_20a_20b",
    title: "Pharmacy Drug License (20A & 20B)",
    desc: "Retail (20B) & Wholesale (20A) Drug License issued by State Drug Control.",
    instLabel: "Pharmacy / Store Name *",
    instPlaceholder: "e.g. MedPlus Surgical & Pharmacy",
    regLabel: "Drug License Number (20A & 20B) *",
    regPlaceholder: "e.g. BR-GAY-20A/20B-12345",
    showReg: true,
    fileLabel: "Upload Drug License 20A & 20B (PDF, JPG, PNG — Max 5 MB) *",
  },
  {
    id: "gst",
    title: "GST Certificate",
    desc: "Valid GST registration certificate for hospital, clinic, or medical trade.",
    instLabel: "Registered Legal / Trade Name *",
    instPlaceholder: "e.g. Magadh Surgical Enterprises",
    regLabel: "15-Digit GSTIN Number *",
    regPlaceholder: "e.g. 10AABCU9603R1ZM",
    showReg: true,
    fileLabel: "Upload GST Certificate (PDF, JPG, PNG — Max 5 MB) *",
  },
  {
    id: "mci",
    title: "MCI / Medical Council of India Registration",
    desc: "NMC / MCI or State Medical Council registration certificate for doctors.",
    instLabel: "Doctor Name / Clinic or Hospital Name *",
    instPlaceholder: "e.g. Dr. R. K. Verma / City Nursing Home",
    regLabel: "MCI / State Medical Council Reg. No. *",
    regPlaceholder: "e.g. MCI-45892 / BMC-11204",
    showReg: true,
    fileLabel: "Upload MCI / Medical Registration Proof (PDF, JPG, PNG — Max 5 MB) *",
  },
  {
    id: "ot_nursing_ref",
    title: "O.T. / Nursing Student (Only for References)",
    desc: "For Operation Theatre & Nursing students registering for academic/reference access.",
    instLabel: "Nursing School / Hospital Training Institute Name *",
    instPlaceholder: "e.g. ANMMCH School of Nursing",
    regLabel: "Student Roll / Reference ID *",
    regPlaceholder: "e.g. NUR-2026-084",
    showReg: true,
    fileLabel: "Upload Institute ID / Reference Letter (PDF, JPG, PNG — Max 5 MB) *",
  },
  {
    id: "medical_student_id",
    title: "Medical Student College ID Card",
    desc: "Valid MBBS / BDS / PG Medical College photo identity card.",
    instLabel: "Medical College Name *",
    instPlaceholder: "e.g. Anugrah Narayan Magadh Medical College",
    regLabel: "",
    regPlaceholder: "",
    showReg: false,
    fileLabel: "Upload College ID Card Photo / PDF (Max 5 MB) *",
  },
];

let state = {
  tab: "kyc",
  selectedProof: "pharmacy_20a_20b",
  profile: null,
  ledgerData: null,
  alerts: [],
};

function getAuthToken() {
  if (typeof session.token === "function" && session.token()) return session.token();
  for (const store of [localStorage, sessionStorage]) {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      const val = store.getItem(k);
      if (!val) continue;
      if (val.startsWith("eyJ") && val.split(".").length === 3) return val;
      try {
        const parsed = JSON.parse(val);
        if (parsed && typeof parsed.token === "string") return parsed.token;
      } catch {}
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
  const res = await fetch(path, { ...options, headers });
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

function injectDashboardStyles() {
  if (document.getElementById("me-account-dash-styles")) return;
  const style = document.createElement("style");
  style.id = "me-account-dash-styles";
  style.textContent = `
    .me-acc-shell {
      display: grid;
      grid-template-columns: 290px minmax(0, 1fr);
      gap: 24px;
      margin-top: 20px;
      align-items: start;
    }
    .me-acc-sidebar {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 16px;
      box-shadow: 0 4px 16px rgba(15, 41, 66, 0.05);
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    .me-kyc-top-card {
      padding: 14px;
      border-radius: 10px;
      cursor: pointer;
      transition: transform 0.15s ease, box-shadow 0.15s ease;
      border: 1px solid transparent;
    }
    .me-kyc-top-card.is-warn { background: #fffbeb; border-color: #fde68a; }
    .me-kyc-top-card.is-ok { background: #f0fdf4; border-color: #bbf7d0; }
    .me-kyc-top-card.is-active { box-shadow: 0 0 0 2px #0d9488; }
    .me-nav-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      text-align: left;
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid transparent;
      background: #f8fafc;
      color: #0f172a;
      font-weight: 600;
      font-size: 14px;
      cursor: pointer;
      transition: background 0.15s, border-color 0.15s, color 0.15s;
    }
    .me-nav-item:hover { background: #f1f5f9; }
    .me-nav-item.is-active {
      background: #0f2942;
      color: #ffffff;
      border-color: #0f2942;
    }
    .me-nav-item.is-danger { color: #dc2626; background: #fff5f5; border-color: #fecaca; }
    .me-nav-item.is-danger.is-active { background: #dc2626; color: #ffffff; border-color: #dc2626; }
    .me-sidebar-logout {
      margin-top: 8px;
      padding-top: 12px;
      border-top: 1px solid #e2e8f0;
    }
    .me-logout-btn {
      width: 100%;
      padding: 11px 14px;
      border-radius: 10px;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #0f172a;
      font-weight: 700;
      font-size: 14px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
    }
    .me-logout-btn:hover { background: #e2e8f0; }
    .me-acc-main {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 22px;
      box-shadow: 0 4px 16px rgba(15, 41, 66, 0.05);
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .me-proof-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 10px;
      margin: 14px 0 20px;
    }
    .me-proof-option {
      border: 1.5px solid #cbd5e1;
      border-radius: 10px;
      padding: 12px 14px;
      background: #ffffff;
      text-align: left;
      cursor: pointer;
    }
    .me-proof-option.is-selected {
      border-color: #0d9488;
      background: #f0fdfa;
      box-shadow: 0 0 0 1px #0d9488;
    }
    .me-proof-form-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 18px;
    }
  `;
  document.head.appendChild(style);
}

function sidebarHTML(p) {
  const hasKyc = (p.kyc_status === "verified" || p.kyc_status === "pending") && (p.kyc_documents?.length > 0 || p.kyc_proof_label);
  const kycTitle = p.kyc_status === "verified" ? "KYC Verified" : hasKyc ? "KYC Under Review" : "Complete KYC";
  const kycSub = p.kyc_status === "verified"
    ? "Your account & documents are verified"
    : hasKyc
      ? "Documents submitted · View details"
      : "Upload any 1 proof to unlock orders & Pro";

  return `
    <aside class="me-acc-sidebar no-print" aria-label="Account Sections">
      <div class="me-kyc-top-card ${p.kyc_status === "verified" ? "is-ok" : "is-warn"} ${state.tab === "kyc" ? "is-active" : ""}" data-nav-tab="kyc">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <strong style="font-size:15px;color:#0f172a">${esc(kycTitle)}</strong>
          ${p.role === "admin" ? '<span class="pro-pill">ADMIN</span>' : kycBadge(p.kyc_status)}
        </div>
        <div style="font-size:12px;color:#475569;margin-top:4px">${esc(kycSub)}</div>
      </div>

      <button type="button" class="me-nav-item ${state.tab === "profile" ? "is-active" : ""}" data-nav-tab="profile">
        <span>My Profile &amp; Dispatch Address</span>
        <span>&rsaquo;</span>
      </button>

      <button type="button" class="me-nav-item ${state.tab === "ledger" ? "is-active" : ""}" data-nav-tab="ledger">
        <span>My Orders &amp; Executed Ledger</span>
        <span>&rsaquo;</span>
      </button>

      ${p.role !== "admin" ? `
        <button type="button" class="me-nav-item is-danger ${state.tab === "delete" ? "is-active" : ""}" data-nav-tab="delete">
          <span>Delete Profile &amp; Data</span>
          <span>&rsaquo;</span>
        </button>` : ""}

      <div class="me-sidebar-logout">
        <button type="button" class="me-logout-btn" id="sidebar-logout-btn">
          <span>Logout</span>
        </button>
      </div>
    </aside>`;
}

function kycTabHTML(p) {
  const docs = p.kyc_documents || [];
  const docLabels = {
    drug_license: "Pharmacy Drug License (20A & 20B)",
    gst_certificate: "GST Certificate",
    ima_registration: p.kyc_proof_label || "Medical / Student Registration Proof",
  };
  const hasSubmittedKyc = (p.kyc_status === "verified" || p.kyc_status === "pending") && (docs.length > 0 || p.kyc_proof_label);

  if (hasSubmittedKyc) {
    return `
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px">
          <div>
            <p class="eyebrow" style="margin-bottom:2px">KYC Verification</p>
            <h2 style="margin:0">Your Submitted KYC Details</h2>
          </div>
          ${kycBadge(p.kyc_status)}
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px;margin-bottom:18px">
          <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0">
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Client Name</div>
            <div style="font-weight:600;color:#0f172a;margin-top:3px">${esc(p.full_name || "—")}</div>
          </div>
          <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0">
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Phone Number</div>
            <div style="font-weight:600;color:#0f172a;margin-top:3px">${esc(p.phone || "—")}</div>
          </div>
          <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0">
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Institution / Clinic / Firm</div>
            <div style="font-weight:600;color:#0f172a;margin-top:3px">${esc(p.clinic_or_firm_name || "—")}</div>
          </div>
          ${p.kyc_registration_number ? `
            <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0">
              <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Registration / License Number</div>
              <div style="font-weight:600;color:#0f172a;margin-top:3px">${esc(p.kyc_registration_number)}</div>
            </div>` : ""}
          <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0;grid-column:1 / -1">
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Registered Dispatch Address</div>
            <div style="font-weight:600;color:#0f172a;margin-top:3px">
              ${esc(p.address || "No dispatch address saved yet")}
              ${p.city ? `, ${esc(p.city)}` : ""}
              ${p.pin_code ? ` - ${esc(p.pin_code)}` : ""}
            </div>
          </div>
        </div>

        ${docs.length ? `
          <div style="margin-bottom:16px">
            <div style="font-size:12px;font-weight:700;color:#475569;margin-bottom:8px">Uploaded KYC Documents:</div>
            <div style="display:flex;flex-wrap:wrap;gap:8px">
              ${docs.map((d) => `<span class="badge badge-teal">${esc(docLabels[d.kind] || d.kind)}: ${esc(d.original_name || "Uploaded")}</span>`).join("")}
            </div>
          </div>` : ""}

        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button type="button" class="btn btn-teal btn-sm" data-nav-tab="profile">Edit Dispatch Address / Profile</button>
        </div>
      </div>`;
  }

  const opt = KYC_OPTIONS.find((o) => o.id === state.selectedProof) || KYC_OPTIONS[0];
  return `
    <div>
      <p class="eyebrow" style="margin-bottom:2px">KYC Verification</p>
      <h2 style="margin:0">Upload Any KYC Proof</h2>
      <p class="muted-text" style="margin-top:4px">
        Select your registration category below. Once clicked, the matching verification form will open.
      </p>
      ${p.kyc_status === "rejected" && p.admin_remarks ? `<div class="notice notice-danger" style="margin-top:10px"><strong>Previous KYC Rejected:</strong> ${esc(p.admin_remarks)}</div>` : ""}

      <div class="me-proof-grid" role="radiogroup" aria-label="Select KYC Proof Type">
        ${KYC_OPTIONS.map((o) => `
          <button type="button" class="me-proof-option ${o.id === opt.id ? "is-selected" : ""}" data-select-proof="${esc(o.id)}">
            <div style="font-weight:700;font-size:14px;color:#0f172a">${esc(o.title)}</div>
            <div style="font-size:12px;color:#64748b;margin-top:3px;line-height:1.4">${esc(o.desc)}</div>
          </button>
        `).join("")}
      </div>

      <form class="me-proof-form-box" id="single-kyc-form" novalidate>
        <h3 style="margin:0 0 12px;font-size:16px;color:#0f2942">${esc(opt.title)} — Registration Form</h3>
        <div class="form-grid">
          <label class="field ${opt.showReg ? "" : "field-full"}">
            <span>${esc(opt.instLabel)}</span>
            <input name="institution_name" required maxlength="140" value="${esc(p.clinic_or_firm_name || "")}" placeholder="${esc(opt.instPlaceholder)}" />
          </label>
          ${opt.showReg ? `
            <label class="field">
              <span>${esc(opt.regLabel)}</span>
              <input name="registration_number" required maxlength="80" placeholder="${esc(opt.regPlaceholder)}" />
            </label>` : ""}
          <label class="field field-full">
            <span>${esc(opt.fileLabel)}</span>
            <input type="file" name="document" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required />
          </label>
        </div>

        <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;font-size:13px;font-weight:600;color:#1e293b;margin-top:14px">
          <input type="checkbox" id="kyc-terms-checkbox" style="margin-top:3px;width:16px;height:16px" />
          <span>I confirm that the uploaded document is genuine and I agree to Med-Edge's <a href="/terms" target="_blank">Terms &amp; Conditions</a> and <a href="/privacy" target="_blank">Privacy Policy</a>.</span>
        </label>

        <p class="form-error" id="single-kyc-error" hidden style="margin-top:10px"></p>
        <div style="margin-top:14px">
          <button type="submit" class="btn btn-teal" id="single-kyc-submit-btn" disabled style="opacity:0.5;cursor:not-allowed">
            Submit KYC Proof
          </button>
        </div>
      </form>
    </div>`;
}

function profileTabHTML(p) {
  return `
    <div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px">
        <div>
          <p class="eyebrow" style="margin-bottom:2px">Profile &amp; Delivery Settings</p>
          <h2 style="margin:0">My Profile &amp; Editable Dispatch Address</h2>
        </div>
        <button type="button" class="btn btn-ghost-dark btn-sm" id="toggle-edit-address-btn">Edit Address / Details</button>
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px">
        <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Client Name</div>
          <div style="font-weight:600;color:#0f172a;margin-top:3px">${esc(p.full_name || "—")}</div>
        </div>
        <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Phone Number</div>
          <div style="font-weight:600;color:#0f172a;margin-top:3px">${esc(p.phone || "—")}</div>
        </div>
        <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Email Address</div>
          <div style="font-weight:600;color:#0f172a;margin-top:3px">${esc(p.email || "—")}</div>
        </div>
        <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Clinic / Hospital / Firm</div>
          <div style="font-weight:600;color:#0f172a;margin-top:3px">${esc(p.clinic_or_firm_name || "—")}</div>
        </div>
        <div style="background:#f8fafc;padding:12px 14px;border-radius:8px;border:1px solid #e2e8f0;grid-column:1 / -1">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b">Dispatch / Delivery Address</div>
          <div style="font-weight:600;color:#0f172a;margin-top:3px">
            ${esc(p.address || "No dispatch address added yet")}
            ${p.city ? `, ${esc(p.city)}` : ""}
            ${p.pin_code ? ` - ${esc(p.pin_code)}` : ""}
          </div>
          <div style="font-size:12px;color:#64748b;margin-top:4px">
            Edit this address anytime to dispatch orders to another hospital, clinic, or branch.
          </div>
        </div>
      </div>

      <form id="edit-address-form" style="display:none;margin-top:16px;border-top:1px solid #e2e8f0;padding-top:16px" novalidate>
        <div class="form-grid">
          <label class="field">
            <span>Full Name *</span>
            <input name="full_name" required maxlength="80" value="${esc(p.full_name || "")}" />
          </label>
          <label class="field">
            <span>Phone Number *</span>
            <input name="phone" type="tel" required maxlength="16" value="${esc(p.phone || "")}" />
          </label>
          <label class="field">
            <span>Clinic / Hospital / Firm Name *</span>
            <input name="clinic_or_firm_name" required maxlength="120" value="${esc(p.clinic_or_firm_name || "")}" />
          </label>
          <label class="field">
            <span>City</span>
            <input name="city" maxlength="60" value="${esc(p.city || "")}" placeholder="e.g. Gaya" />
          </label>
          <label class="field">
            <span>Delivery PIN Code</span>
            <input name="pin_code" maxlength="6" inputmode="numeric" value="${esc(p.pin_code || "")}" placeholder="6-digit PIN" />
          </label>
          <label class="field field-full">
            <span>Complete Dispatch Address *</span>
            <textarea name="address" rows="2" required maxlength="300" placeholder="Enter street, landmark, hospital/clinic floor or alternate dispatch address">${esc(p.address || "")}</textarea>
          </label>
        </div>
        <p class="form-error" id="edit-address-error" hidden></p>
        <div style="display:flex;gap:10px;margin-top:12px">
          <button type="submit" class="btn btn-teal btn-sm">Save Updated Address</button>
          <button type="button" class="btn btn-ghost-dark btn-sm" id="cancel-edit-address-btn">Cancel</button>
        </div>
      </form>
    </div>`;
}

function deleteTabHTML(p) {
  if (p.role === "admin") return '<p class="muted-text">Admin accounts cannot be self-deleted.</p>';
  return `
    <div style="padding:18px;border-radius:12px;border:1px solid #fecaca;background:#fff5f5">
      <p class="eyebrow" style="color:#dc2626;margin-bottom:2px">Danger Zone</p>
      <h2 style="color:#991b1b;margin:0 0 6px">Delete Profile &amp; Uploaded KYC Data</h2>
      <p style="color:#7f1d1d;font-size:13.5px;line-height:1.5;margin-bottom:14px">
        Deleting your profile will permanently remove your account details, saved dispatch address, notifications, and all uploaded KYC documents from the Med-Edge system. This action cannot be undone.
      </p>
      <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;font-size:13.5px;font-weight:600;color:#7f1d1d;margin-bottom:14px">
        <input type="checkbox" id="confirm-delete-data-checkbox" style="margin-top:3px;width:16px;height:16px" />
        <span>I confirm that I want to permanently delete my profile along with all my uploaded KYC documents and personal data from the system.</span>
      </label>
      <p class="form-error" id="delete-account-error" hidden></p>
      <button type="button" class="btn" id="delete-account-btn" disabled style="background:#dc2626;color:#fff;opacity:0.5;cursor:not-allowed">
        Permanently Delete My Profile &amp; Data
      </button>
    </div>`;
}

function ledgerTabHTML() {
  if (!state.ledgerData) return '<p class="muted-text">Loading ledger...</p>';
  return replaceApprovedWithExecuted(ledgerHTML(state.ledgerData));
}

function alertsHTML(list) {
  return list.map((n) => `
    <div class="status-alert status-alert-${esc(n.status)}">
      <span class="status-alert-icon" aria-hidden="true">${n.status === "rejected" ? "!" : "✓"}</span>
      <div><strong>${esc(n.title)}</strong><span>${esc(n.message)}</span><em>${formatDate(n.created_at)}</em></div>
      <button type="button" class="status-alert-close" data-dismiss="${esc(n.id)}" aria-label="Dismiss">&times;</button>
    </div>`).join("");
}

function renderDashboard() {
  const p = state.profile;
  const isMobile = window.innerWidth <= 768;
  const plan = p.is_pro && p.role !== "admin"
    ? `<span class="pro-pill">PRO</span> <span class="muted-text">${p.pro_plan === "annual" ? "Annual" : "Monthly"} plan · valid till ${formatDate(p.pro_expires_at)}</span>`
    : p.role === "admin" ? '<span class="pro-pill">ADMIN</span>' : '<a class="btn btn-teal btn-sm" href="/pricing">Upgrade to Pro</a>';

  let rightContent = "";
  if (state.tab === "kyc") rightContent = kycTabHTML(p);
  else if (state.tab === "profile") rightContent = profileTabHTML(p);
  else if (state.tab === "delete") rightContent = deleteTabHTML(p);
  else rightContent = ledgerTabHTML();

  const hasKyc = (p.kyc_status === "verified" || p.kyc_status === "pending") && (p.kyc_documents?.length > 0 || p.kyc_proof_label);
  const kycTitle = p.kyc_status === "verified" ? "KYC Verified" : hasKyc ? "KYC Under Review" : "Complete KYC";
  const kycSub = p.kyc_status === "verified"
    ? "Your account & documents are verified"
    : hasKyc
      ? "Documents submitted · View details"
      : "Upload any 1 proof to unlock orders & Pro";

  const mobileAccordionHTML = `
    <div class="me-acc-sidebar" style="margin-top:16px">
      <div class="me-kyc-top-card ${p.kyc_status === "verified" ? "is-ok" : "is-warn"} ${state.tab === "kyc" ? "is-active" : ""}" data-nav-tab="kyc">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <strong style="font-size:15px;color:#0f172a">${esc(kycTitle)}</strong>
          ${p.role === "admin" ? '<span class="pro-pill">ADMIN</span>' : kycBadge(p.kyc_status)}
        </div>
        <div style="font-size:12px;color:#475569;margin-top:4px">${esc(kycSub)}</div>
      </div>
      ${state.tab === "kyc" ? `<section class="me-acc-main" style="margin:6px 0 8px">${rightContent}</section>` : ""}

      <button type="button" class="me-nav-item ${state.tab === "profile" ? "is-active" : ""}" data-nav-tab="profile">
        <span>My Profile &amp; Dispatch Address</span>
        <span>${state.tab === "profile" ? "&#9662;" : "&rsaquo;"}</span>
      </button>
      ${state.tab === "profile" ? `<section class="me-acc-main" style="margin:6px 0 8px">${rightContent}</section>` : ""}

      <button type="button" class="me-nav-item ${state.tab === "ledger" ? "is-active" : ""}" data-nav-tab="ledger">
        <span>My Orders &amp; Executed Ledger</span>
        <span>${state.tab === "ledger" ? "&#9662;" : "&rsaquo;"}</span>
      </button>
      ${state.tab === "ledger" ? `<section class="me-acc-main" style="margin:6px 0 8px">${rightContent}</section>` : ""}

      ${p.role !== "admin" ? `
        <button type="button" class="me-nav-item is-danger ${state.tab === "delete" ? "is-active" : ""}" data-nav-tab="delete">
          <span>Delete Profile &amp; Data</span>
          <span>${state.tab === "delete" ? "&#9662;" : "&rsaquo;"}</span>
        </button>
        ${state.tab === "delete" ? `<section class="me-acc-main" style="margin:6px 0 8px">${rightContent}</section>` : ""}` : ""}

      <div class="me-sidebar-logout">
        <button type="button" class="me-logout-btn" id="sidebar-logout-btn">
          <span>Logout</span>
        </button>
      </div>
    </div>`;

  const desktopGridHTML = `
    <div class="me-acc-shell">
      ${sidebarHTML(p)}
      <section class="me-acc-main">${rightContent}</section>
    </div>`;

  root().innerHTML = `
    <div class="no-print" id="account-alerts">${alertsHTML(state.alerts)}</div>
    <div class="account-head">
      <div>
        <p class="eyebrow">My Account &amp; Ledger</p>
        <h1>${esc(p.full_name)}</h1>
        <p class="muted-text">${esc(p.clinic_or_firm_name)} · ${esc(p.email)} · ${esc(p.phone)}</p>
      </div>
      <div class="account-status">${plan}</div>
    </div>
    ${isMobile ? mobileAccordionHTML : desktopGridHTML}`;

  bindDashboardEvents();
}

function bindDashboardEvents() {
  root().querySelectorAll("[data-nav-tab]").forEach((el) => {
    el.addEventListener("click", () => {
      state.tab = el.dataset.navTab;
      renderDashboard();
    });
  });

  root().querySelectorAll("[data-dismiss]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      btn.closest(".status-alert").remove();
      await authApi.dismissNotification(btn.dataset.dismiss).catch(() => {});
    });
  });

  document.getElementById("sidebar-logout-btn")?.addEventListener("click", () => {
    session.logout();
    window.location.href = "/";
  });

  root().querySelectorAll("[data-select-proof]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedProof = btn.dataset.selectProof;
      renderDashboard();
    });
  });

  const termsCb = document.getElementById("kyc-terms-checkbox");
  const kycSubmitBtn = document.getElementById("single-kyc-submit-btn");
  if (termsCb && kycSubmitBtn) {
    termsCb.addEventListener("change", () => {
      kycSubmitBtn.disabled = !termsCb.checked;
      kycSubmitBtn.style.opacity = termsCb.checked ? "1" : "0.5";
      kycSubmitBtn.style.cursor = termsCb.checked ? "pointer" : "not-allowed";
    });
  }

  const singleKycForm = document.getElementById("single-kyc-form");
  if (singleKycForm) {
    singleKycForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("single-kyc-error");
      if (!termsCb?.checked) {
        errEl.textContent = "Please tick the Terms & Conditions checkbox to proceed.";
        errEl.hidden = false;
        return;
      }
      const fd = new FormData(singleKycForm);
      fd.set("proof_type", state.selectedProof);
      fd.set("terms_accepted", "true");
      const file = fd.get("document");
      if (!file || !file.name) {
        errEl.textContent = "Please select a document file (PDF, JPG, or PNG).";
        errEl.hidden = false;
        return;
      }
      errEl.hidden = true;
      kycSubmitBtn.disabled = true;
      kycSubmitBtn.textContent = "Uploading KYC...";
      try {
        const updatedUser = await apiReq("/api/me/kyc-single", { method: "POST", body: fd });
        session.update({ ...session.user(), ...updatedUser });
        toast("KYC proof uploaded successfully!");
        state.profile = await apiReq("/api/me/profile").catch(() => updatedUser);
        renderDashboard();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
        kycSubmitBtn.disabled = false;
        kycSubmitBtn.textContent = "Submit KYC Proof";
      }
    });
  }

  const toggleAddrBtn = document.getElementById("toggle-edit-address-btn");
  const cancelAddrBtn = document.getElementById("cancel-edit-address-btn");
  const editAddrForm = document.getElementById("edit-address-form");
  if (toggleAddrBtn && editAddrForm) {
    toggleAddrBtn.addEventListener("click", () => {
      editAddrForm.style.display = editAddrForm.style.display === "none" ? "block" : "none";
    });
    cancelAddrBtn?.addEventListener("click", () => {
      editAddrForm.style.display = "none";
    });
    editAddrForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("edit-address-error");
      const payload = Object.fromEntries(new FormData(editAddrForm).entries());
      if (!payload.full_name.trim() || !payload.phone.trim() || !payload.clinic_or_firm_name.trim() || !payload.address.trim()) {
        errEl.textContent = "Please fill in all required (*) fields.";
        errEl.hidden = false;
        return;
      }
      errEl.hidden = true;
      try {
        const updated = await apiReq("/api/me/address", {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        session.update({ ...session.user(), ...updated });
        state.profile = { ...state.profile, ...updated };
        toast("Dispatch address updated.");
        renderDashboard();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      }
    });
  }

  const delCb = document.getElementById("confirm-delete-data-checkbox");
  const delBtn = document.getElementById("delete-account-btn");
  const delErr = document.getElementById("delete-account-error");
  if (delCb && delBtn) {
    delCb.addEventListener("change", () => {
      delBtn.disabled = !delCb.checked;
      delBtn.style.opacity = delCb.checked ? "1" : "0.5";
      delBtn.style.cursor = delCb.checked ? "pointer" : "not-allowed";
    });
    delBtn.addEventListener("click", async () => {
      if (!delCb.checked) return;
      if (!window.confirm("Are you sure? Your account and all uploaded KYC documents will be permanently deleted.")) return;
      delBtn.disabled = true;
      delBtn.textContent = "Deleting account...";
      try {
        await apiReq("/api/me/account", {
          method: "DELETE",
          body: JSON.stringify({ confirm_delete_data: true }),
        });
        session.logout();
        alert("Your profile and all uploaded KYC documents have been permanently deleted.");
        window.location.href = "/";
      } catch (err) {
        delErr.textContent = err.message;
        delErr.hidden = false;
        delBtn.disabled = false;
        delBtn.textContent = "Permanently Delete My Profile & Data";
      }
    });
  }

  if (state.tab === "ledger") {
    bindPrint(root());
  }
}

export async function init() {
  injectDashboardStyles();
  const user = session.user();
  if (!user) {
    root().innerHTML = `
      <div class="empty-state" style="margin-top:32px">
        <h3>Log in to see your account</h3>
        <p>Your private order ledger, KYC verification, and dispatch settings are visible only to you.</p>
        <button type="button" class="btn btn-navy btn-sm" id="account-login">Login / Register</button>
      </div>`;
    document.getElementById("account-login").addEventListener("click", () => openAuthModal("login"));
    return;
  }

  root().innerHTML = '<div class="skeleton detail-skeleton" style="margin-top:24px"></div>';
  try {
    const [ledgerData, alerts, profile] = await Promise.all([
      authApi.myLedger(),
      authApi.notifications().catch(() => []),
      apiReq("/api/me/profile").catch(() => user),
    ]);
    state.ledgerData = ledgerData;
    state.alerts = alerts;
    state.profile = profile;
    const hasKyc = (profile.kyc_status === "verified" || profile.kyc_status === "pending") && (profile.kyc_documents?.length > 0 || profile.kyc_proof_label);
    state.tab = hasKyc ? "profile" : "kyc";
    renderDashboard();
  } catch (err) {
    root().innerHTML = `<p class="form-error">${esc(err.message)}</p>`;
  }
  document.title = "My Account & Ledger | Med-Edge";
}
