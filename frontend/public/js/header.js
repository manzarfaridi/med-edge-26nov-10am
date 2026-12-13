// Shared header + footer: instant search, account area (login / ledger / Pro), live synced footer brands.
import { publicApi } from "./api.js";
import { ensureSearchCheck } from "./search-check.js";
import { openAuthModal } from "./auth-modal.js";
import { kycBadge, session } from "./session.js";
import { debounce, esc, userChip } from "./utils.js";

function renderAccountArea() {
  const area = document.getElementById("header-account");
  const user = session.user();
  area.classList.toggle("is-user", !!user);
  if (!user) {
    area.innerHTML = '<button type="button" class="btn btn-ghost-light btn-sm" id="login-register-btn" data-testid="login-register-btn">Login / Register</button>';
    document.getElementById("login-register-btn").addEventListener("click", () => openAuthModal("login"));
    return;
  }
  area.innerHTML = `
    ${userChip(user.full_name || user.email)}
    ${["admin", "distributor"].includes(user.role) ? "" : kycBadge(user.kyc_status, "header-kyc-badge")}
    ${user.is_pro ? '<span class="pro-pill" data-testid="header-pro-pill">PRO</span>' : ["admin", "distributor"].includes(user.role) ? "" : '<a href="/pricing" class="btn btn-teal btn-sm" data-testid="header-go-pro-btn">Go Pro</a>'}
    <a href="/account" class="btn btn-ghost-light btn-sm" data-testid="my-account-ledger-btn"><span class="hide-sm">My Account Summary &amp; </span>Ledger</a>
    <button type="button" class="btn btn-ghost-light btn-sm" id="logout-btn" data-testid="logout-btn">Logout</button>`;
  document.getElementById("logout-btn").addEventListener("click", () => {
    session.logout();
    window.location.href = "/";
  });
}

async function syncFooterBrands() {
  const listEl = document.getElementById("footer-brands-list");
  if (!listEl) return;

  try {
    const brands = await publicApi.brands();
    if (Array.isArray(brands) && brands.length > 0) {
      listEl.innerHTML = brands
        .map(
          (b) =>
            `<li><a href="/?company=${encodeURIComponent(b.name)}#catalog" data-testid="footer-brand-${esc(b.id || b.name)}">${esc(b.name)}</a></li>`
        )
        .join("");
    }
  } catch {
    // Keep existing fallback items if offline
  }
}

export function initHeader(settings, page) {
  const input = document.getElementById("global-search-input");
  const clearBtn = document.getElementById("global-search-clear");
  const form = document.getElementById("global-search-form");

  input.value = new URLSearchParams(window.location.search).get("q") || "";
  clearBtn.hidden = !input.value;

  // On the home page search is instant; elsewhere it jumps to the home catalog.
  const emit = debounce((q) => document.dispatchEvent(new CustomEvent("search:change", { detail: q })), 250);
  // Visitors who are not logged in confirm they are not a robot the first time they use search (valid for a while).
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
