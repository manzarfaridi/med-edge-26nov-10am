// Small shared helpers (escaping, money, toast, quantities, safe URLs).

export const PLACEHOLDER_IMG = "/images/placeholder.svg";

/** Escape text before putting it into innerHTML. */
export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Only allow http(s) or site-relative URLs (blocks javascript: etc.). */
export function safeUrl(url) {
  const u = String(url || "").trim();
  return /^(https?:)?\/\//i.test(u) || u.startsWith("/") ? u : "";
}

export function imgSrc(url) {
  return safeUrl(url) || PLACEHOLDER_IMG;
}

export function formatINR(n) {
  return "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

export function clampQty(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 99999) : 1;
}

export function digitsOnly(value) {
  return String(value || "").replace(/\D/g, "");
}

/** Digits ready for wa.me: leading zeros dropped, and a 10-digit number is treated as Indian (+91). */
export function waNumber(value) {
  const d = digitsOnly(value).replace(/^0+/, "");
  return d.length === 10 ? `91${d}` : d;
}

/** Name chip for the top-right corner: a round initial plus the logged-in person's name. */
export function userChip(name, testid = "header-user-name") {
  const label = String(name || "").trim() || "Account";
  return `<span class="user-chip" title="${esc(label)}" data-testid="${testid}"><span class="user-avatar" aria-hidden="true">${esc(label.charAt(0).toUpperCase())}</span><span class="user-name">${esc(label)}</span></span>`;
}

export function slug(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

let toastTimer;
export function toast(message, isError = false) {
  const el = document.getElementById("toast");
  if (!el) return;
  const text = document.createElement("span");
  text.textContent = message;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "toast-x";
  close.setAttribute("aria-label", "Close message");
  close.setAttribute("data-testid", "toast-close-btn");
  close.innerHTML = "&times;";
  close.addEventListener("click", () => { clearTimeout(toastTimer); el.classList.remove("is-visible"); });
  el.replaceChildren(text, close);
  el.classList.toggle("is-error", isError);
  el.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("is-visible"), isError ? 6000 : 3500);
}

/** Plain Back: one step back in the browser history. If the page was opened directly (no earlier Med-Edge
 *  page to return to, e.g. from a WhatsApp link), go to the home page instead. */
export function goBack() {
  let fromSite = false;
  try { fromSite = !!document.referrer && new URL(document.referrer).origin === window.location.origin; } catch { /* ignore */ }
  if (fromSite && window.history.length > 1) window.history.back();
  else window.location.href = "/";
}

/** The same Back button (same look as the old "Back to Catalog" pill) for every page. */
export function backButtonHTML() {
  return '<button type="button" class="back-link" data-back aria-label="Go back" data-testid="back-btn">&larr; Back</button>';
}

/** Puts each column heading on its cells (data-label) so a "table-stack" table can show them as labels on phones. */
export function stackTables(root = document) {
  root.querySelectorAll("table.table-stack").forEach((table) => {
    const labels = [...table.querySelectorAll("thead th")].map((th) => th.textContent.trim());
    table.querySelectorAll("tbody tr").forEach((tr) => {
      [...tr.children].forEach((td, i) => { if (td.colSpan <= 1 && labels[i]) td.dataset.label = labels[i]; });
    });
  });
}

/** Keeps the labels up to date whenever a panel redraws its content. */
export function autoStackTables(container) {
  if (container) new MutationObserver(() => stackTables(container)).observe(container, { childList: true, subtree: true });
}
