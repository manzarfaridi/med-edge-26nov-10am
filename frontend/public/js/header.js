// Shared header + footer: instant search, premium account icon, sharp support popover, and live footer brands sync.
import { ensureSearchCheck } from "./search-check.js";
import { openAuthModal } from "./auth-modal.js";
import { publicApi } from "./api.js";
import { session } from "./session.js";
import { debounce, esc, waNumber } from "./utils.js";

function injectHeaderSupportStyles() {
  if (document.getElementById("mededge-header-support-styles")) return;
  const style = document.createElement("style");
  style.id = "mededge-header-support-styles";
  style.textContent = `
    .site-header .header-inner {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    @media (min-width: 769px) {
      .site-header .search {
        flex: 1 1 560px !important;
        max-width: none !important;
      }
    }

    .me-support-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
    }
    button.me-support-trigger,
    #mededge-support-btn {
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      gap: 7px !important;
      height: 36px !important;
      padding: 0 13px !important;
      border-radius: 999px !important;
      border: 1px solid rgba(255, 255, 255, 0.28) !important;
      background: rgba(255, 255, 255, 0.1) !important;
      background-color: rgba(255, 255, 255, 0.1) !important;
      color: #ffffff !important;
      font-family: inherit !important;
      font-size: 13.5px !important;
      font-weight: 600 !important;
      line-height: 1 !important;
      cursor: pointer !important;
      box-shadow: none !important;
      transition: background 0.18s ease, border-color 0.18s ease, transform 0.12s ease !important;
      white-space: nowrap !important;
    }
    button.me-support-trigger:hover,
    button.me-support-trigger[aria-expanded="true"],
    #mededge-support-btn:hover,
    #mededge-support-btn[aria-expanded="true"] {
      background: rgba(255, 255, 255, 0.18) !important;
      background-color: rgba(255, 255, 255, 0.18) !important;
      border-color: rgba(111, 214, 205, 0.65) !important;
      color: #ffffff !important;
    }
    .me-support-trigger svg {
      width: 16px !important;
      height: 16px !important;
      color: #6fd6cd !important;
      flex-shrink: 0 !important;
    }

    /* Premium Circular Account Icon Button */
    .me-account-icon-btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 38px;
      height: 38px;
      border-radius: 50%;
      border: 1.5px solid rgba(111, 214, 205, 0.55);
      background: linear-gradient(135deg, rgba(20, 184, 166, 0.24), rgba(15, 41, 66, 0.85));
      color: #ffffff;
      text-decoration: none;
      transition: transform 0.15s ease, border-color 0.18s ease, box-shadow 0.18s ease;
      flex-shrink: 0;
    }
    .me-account-icon-btn:hover {
      transform: translateY(-1px);
      border-color: #6fd6cd;
      box-shadow: 0 4px 14px rgba(111, 214, 205, 0.28);
      color: #ffffff;
    }
    .me-account-icon-btn svg {
      width: 19px;
      height: 19px;
      color: #e2f8f6;
    }
    .me-account-online-dot {
      position: absolute;
      bottom: 0;
      right: 0;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #10b981;
      border: 2px solid #0f2942;
    }

    /* Sharp, Non-Blurred Centered / Anchored Support Popover */
    .me-support-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.42);
      z-index: 9998;
      display: none;
    }
    .me-support-backdrop.is-open {
      display: block;
    }

    .me-support-popover {
      position: fixed;
      top: 70px;
      right: 24px;
      width: 356px;
      max-width: calc(100vw - 24px);
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      box-shadow: 0 22px 48px rgba(15, 23, 42, 0.24), 0 4px 12px rgba(15, 23, 42, 0.08);
      padding: 18px;
      z-index: 10000;
      color: #0f172a;
      display: none;
      text-align: left;
    }
    .me-support-popover.is-open {
      display: block;
      animation: mePopIn 0.16s ease-out;
    }
    @keyframes mePopIn {
      from { opacity: 0; transform: translateY(-6px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }

    .me-sp-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding-bottom: 12px;
      border-bottom: 1px solid #f1f5f9;
    }
    .me-sp-title {
      font-size: 16px;
      font-weight: 700;
      color: #0f2942;
      margin: 0;
    }
    .me-sp-sub {
      font-size: 12px;
      color: #64748b;
      margin: 3px 0 0;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .me-sp-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #10b981;
      display: inline-block;
      flex-shrink: 0;
    }
    .me-sp-close {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      border: none;
      background: #f1f5f9;
      color: #475569;
      font-size: 18px;
      line-height: 1;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .me-sp-close:hover {
      background: #e2e8f0;
      color: #0f172a;
    }

    .me-sp-wa-card {
      margin-top: 14px;
      background: linear-gradient(135deg, #ecfdf5 0%, #f0fdf4 100%);
      border: 1px solid #bbf7d0;
      border-radius: 12px;
      padding: 14px;
    }
    .me-sp-wa-top {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 10px;
    }
    .me-sp-wa-icon {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: #16a34a;
      color: #ffffff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .me-sp-wa-title {
      font-size: 14.5px;
      font-weight: 700;
      color: #14532d;
      margin: 0;
    }
    .me-sp-wa-desc {
      font-size: 12px;
      color: #166534;
      margin: 2px 0 0;
    }
    .me-sp-wa-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      width: 100%;
      padding: 10px 14px;
      border-radius: 9px;
      background: #16a34a;
      color: #ffffff !important;
      font-size: 13.5px;
      font-weight: 600;
      text-decoration: none;
      transition: background 0.15s ease;
    }
    .me-sp-wa-btn:hover {
      background: #15803d;
    }

    .me-sp-list {
      margin-top: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .me-sp-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 11px 12px;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      background: #f8fafc;
    }
    .me-sp-row-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .me-sp-badge-icon {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .me-sp-badge-call {
      background: #e0f2fe;
      color: #0369a1;
    }
    .me-sp-badge-mail {
      background: #fef3c7;
      color: #b45309;
    }
    .me-sp-label {
      font-size: 11.5px;
      font-weight: 600;
      color: #64748b;
      margin: 0;
    }
    .me-sp-value {
      font-size: 13.5px;
      font-weight: 700;
      color: #0f172a;
      margin: 2px 0 0;
      word-break: break-word;
    }
    .me-sp-action-pill {
      padding: 7px 12px;
      border-radius: 8px;
      font-size: 12.5px;
      font-weight: 600;
      text-decoration: none;
      white-space: nowrap;
      flex-shrink: 0;
      transition: opacity 0.15s ease;
    }
    .me-sp-action-pill:hover {
      opacity: 0.9;
    }
    .me-sp-pill-call {
      background: #0f2942;
      color: #ffffff !important;
    }
    .me-sp-pill-mail {
      background: #ffffff;
      color: #0f2942 !important;
      border: 1px solid #cbd5e1;
    }

    /* Mobile Single-Row Top Bar: Logo (1) -> Support (2) -> Account/Login (3), Search (4) */
    @media (max-width: 768px) {
      .site-header .header-inner {
        display: flex !important;
        flex-wrap: wrap !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 8px 6px !important;
      }
      .site-header .logo {
        order: 1 !important;
        flex: 0 1 auto !important;
      }
      .site-header .me-support-wrap {
        order: 2 !important;
        margin-left: auto !important;
        flex: 0 0 auto !important;
      }
      .site-header .header-account {
        order: 3 !important;
        flex: 0 0 auto !important;
        display: inline-flex !important;
        align-items: center !important;
      }
      .site-header .search {
        order: 4 !important;
        flex: 1 1 100% !important;
        width: 100% !important;
        max-width: 100% !important;
      }
      .site-header .main-nav {
        order: 5 !important;
        width: 100% !important;
      }
      button.me-support-trigger,
      #mededge-support-btn {
        height: 32px !important;
        padding: 0 9px !important;
        font-size: 12px !important;
        gap: 4px !important;
      }
      .site-header .header-account .btn {
        padding: 6px 9px !important;
        font-size: 12px !important;
      }
      .me-account-icon-btn {
        width: 34px !important;
        height: 34px !important;
      }
      .me-support-popover {
        top: 50% !important;
        left: 50% !important;
        right: auto !important;
        transform: translate(-50%, -50%) !important;
        width: calc(100vw - 28px) !important;
        max-width: 360px !important;
      }
      .me-support-popover.is-open {
        animation: none !important;
      }
    }
  `;
  document.head.appendChild(style);
}

function initSupportPopover(settings) {
  injectHeaderSupportStyles();
  const headerInner = document.querySelector("#site-header .header-inner");
  const accountArea = document.getElementById("header-account");
  if (!headerInner || !accountArea) return;

  if (!document.getElementById("mededge-support-wrap")) {
    const wrap = document.createElement("div");
    wrap.className = "me-support-wrap";
    wrap.id = "mededge-support-wrap";
    wrap.innerHTML = `
      <button type="button" class="me-support-trigger" id="mededge-support-btn" aria-expanded="false" aria-controls="mededge-support-popover" data-testid="header-support-btn">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 18v-6a9 9 0 0 1 18 0v6"></path>
          <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"></path>
        </svg>
        <span>Support</span>
      </button>
    `;
    headerInner.insertBefore(wrap, accountArea);
  }

  const rawWa = (settings && settings.whatsapp_order_number) || "919892361177";
  const cleanWa = waNumber(rawWa);
  const rawPhone = (settings && settings.contact_phone) || "9892361177";
  const displayPhone = String(rawPhone).replace(/^\+91/, "").trim() || "9892361177";
  const dialPhone = "+91" + displayPhone.replace(/\D/g, "").slice(-10);
  const supportEmail = (settings && settings.contact_email) || "info@med-edge.in";
  const waText = encodeURIComponent("Hello Med-Edge Support, I need assistance with surgical products / order.");

  if (!document.getElementById("mededge-support-backdrop")) {
    const backdrop = document.createElement("div");
    backdrop.className = "me-support-backdrop";
    backdrop.id = "mededge-support-backdrop";
    document.body.appendChild(backdrop);
  }

  if (!document.getElementById("mededge-support-popover")) {
    const pop = document.createElement("div");
    pop.className = "me-support-popover";
    pop.id = "mededge-support-popover";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "Med-Edge Support Desk");
    pop.innerHTML = `
      <div class="me-sp-head">
        <div>
          <h3 class="me-sp-title">Need help? We're here.</h3>
          <p class="me-sp-sub"><span class="me-sp-dot"></span>Med-Edge Desk · Mon–Sat, 9:30 AM – 6:30 PM</p>
        </div>
        <button type="button" class="me-sp-close" id="mededge-support-close" aria-label="Close support">&times;</button>
      </div>

      <div class="me-sp-wa-card">
        <div class="me-sp-wa-top">
          <div class="me-sp-wa-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path>
            </svg>
          </div>
          <div>
            <p class="me-sp-wa-title">WhatsApp Surgical Desk</p>
            <p class="me-sp-wa-desc">Instant order quotes, product codes &amp; PO help</p>
          </div>
        </div>
        <a class="me-sp-wa-btn" href="https://wa.me/${cleanWa}?text=${waText}" target="_blank" rel="noopener">
          Chat on WhatsApp
        </a>
      </div>

      <div class="me-sp-list">
        <div class="me-sp-row">
          <div class="me-sp-row-left">
            <div class="me-sp-badge-icon me-sp-badge-call" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>
              </svg>
            </div>
            <div>
              <p class="me-sp-label">Call us</p>
              <p class="me-sp-value">${esc(displayPhone)}</p>
            </div>
          </div>
          <a class="me-sp-action-pill me-sp-pill-call" href="tel:${esc(dialPhone)}">Call Now</a>
        </div>

        <div class="me-sp-row">
          <div class="me-sp-row-left">
            <div class="me-sp-badge-icon me-sp-badge-mail" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="2" y="4" width="20" height="16" rx="2"></rect>
                <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path>
              </svg>
            </div>
            <div>
              <p class="me-sp-label">Email us · Replies within 24 hrs</p>
              <p class="me-sp-value">${esc(supportEmail)}</p>
            </div>
          </div>
          <a class="me-sp-action-pill me-sp-pill-mail" href="mailto:${esc(supportEmail)}">Send Email</a>
        </div>
      </div>
    `;
    document.body.appendChild(pop);
  }

  const btn = document.getElementById("mededge-support-btn");
  const pop = document.getElementById("mededge-support-popover");
  const backdrop = document.getElementById("mededge-support-backdrop");
  const closeBtn = document.getElementById("mededge-support-close");

  function setOpen(open) {
    pop.classList.toggle("is-open", open);
    backdrop.classList.toggle("is-open", open);
    btn.setAttribute("aria-expanded", open ? "true" : "false");
  }

  btn.onclick = (e) => {
    e.stopPropagation();
    setOpen(!pop.classList.contains("is-open"));
  };
  closeBtn.onclick = () => setOpen(false);
  backdrop.onclick = () => setOpen(false);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && pop.classList.contains("is-open")) {
      setOpen(false);
    }
  });
}

function renderAccountArea() {
  const area = document.getElementById("header-account");
  if (!area) return;
  const user = session.user();
  area.classList.toggle("is-user", !!user);
  if (!user) {
    area.innerHTML = '<button type="button" class="btn btn-ghost-light btn-sm" id="login-register-btn" data-testid="login-register-btn">Login / Register</button>';
    document.getElementById("login-register-btn").addEventListener("click", () => openAuthModal("login"));
    return;
  }
  const label = esc(user.full_name || user.email || "My Account & Ledger");
  area.innerHTML = `
    <a href="/account" class="me-account-icon-btn" title="${label} — My Account &amp; Ledger" aria-label="My Account &amp; Ledger" data-testid="header-account-icon-btn">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
        <circle cx="12" cy="7" r="4"></circle>
      </svg>
      <span class="me-account-online-dot" aria-hidden="true"></span>
    </a>`;
}

async function syncFooterBrands() {
  const list = document.getElementById("footer-brands-list");
  if (!list) return;
  try {
    const brands = await publicApi.brands();
    if (Array.isArray(brands) && brands.length > 0) {
      list.innerHTML = brands
        .map((b) => `<li><a href="/?company=${encodeURIComponent(b.name)}#catalog">${esc(b.name)}</a></li>`)
        .join("");
    }
  } catch {
    // Keep default fallback list if API is temporarily unreachable
  }
}

export function initHeader(settings, page) {
  initSupportPopover(settings || {});

  const input = document.getElementById("global-search-input");
  const clearBtn = document.getElementById("global-search-clear");
  const form = document.getElementById("global-search-form");

  input.value = new URLSearchParams(window.location.search).get("q") || "";
  clearBtn.hidden = !input.value;

  const emit = debounce((q) => document.dispatchEvent(new CustomEvent("search:change", { detail: q })), 250);
  input.addEventListener("focus", async () => {
    if (!(await ensureSearchCheck())) input.blur();
  });
  input.addEventListener("input", () => {
    clearBtn.hidden = !input.value;
    if (page === "home") emit(input.value.trim());
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (q && !(await ensureSearchCheck())) return;
    if (page === "home") emit(q);
    else window.location.href = `/?q=${encodeURIComponent(q)}#catalog`;
  });
  clearBtn.addEventListener("click", () => {
    input.value = "";
    clearBtn.hidden = true;
    if (page === "home") emit("");
    input.focus();
  });

  renderAccountArea();
  syncFooterBrands();
}
