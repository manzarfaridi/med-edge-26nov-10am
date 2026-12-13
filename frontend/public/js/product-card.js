// Product box markup (grid/list card + compact mobile strip card) and their
// checkbox / quantity behaviour. Any element with data-product-id is kept in
// sync with the order selection, so the same product shown twice stays consistent.
import { availabilityBadge } from "./availability.js";
import { briefListHTML } from "./brief.js";
import { cart } from "./cart.js";
import { clampQty, esc, formatINR, imgSrc } from "./utils.js";

const registry = new Map(); // product id -> product object

export function registerProducts(list) {
  list.forEach((p) => registry.set(p.id, p));
}

function detailUrl(id) {
  return `/product-detail?id=${encodeURIComponent(id)}`;
}

export function qtyHTML(id, prefix, extraClass = "") {
  const qty = cart.get(id)?.qty || 1;
  return `
    <div class="qty ${extraClass}">
      <button type="button" data-qty-step="-1" aria-label="Decrease quantity" data-testid="${prefix}qty-dec-${id}">&minus;</button>
      <input type="number" min="1" value="${qty}" inputmode="numeric" data-role="qty" aria-label="Quantity" data-testid="${prefix}qty-input-${id}" />
      <button type="button" data-qty-step="1" aria-label="Increase quantity" data-testid="${prefix}qty-inc-${id}">+</button>
    </div>`;
}

function selectHTML(id, prefix) {
  const checked = cart.get(id) ? "checked" : "";
  return `<label class="pb-select"><input type="checkbox" data-role="select" ${checked} data-testid="${prefix}select-checkbox-${id}" /> Select for Order</label>`;
}

/** Main catalog card (grid on all screens, list row on desktop). */
export function productCardHTML(p, index = 0) {
  const id = esc(p.id);
  const selected = cart.get(p.id) ? "is-selected" : "";
  return `
  <article class="product-box ${selected}" data-product-id="${id}" data-testid="product-card-${id}" style="animation-delay:${Math.min(index, 12) * 30}ms">
    <div class="pb-top">
      ${selectHTML(id, "")}
      ${p.is_company_authenticated ? '<span class="badge badge-verified" title="Company authenticated">&#10003; Authentic</span>' : ""}
    </div>
    <a class="pb-media" href="${detailUrl(p.id)}" tabindex="-1" aria-hidden="true">
      <img src="${esc(imgSrc(p.image_url_1))}" alt="${esc(p.product_name)}" loading="lazy" onerror="this.onerror=null;this.src='/images/placeholder.svg'" />
    </a>
    <div class="pb-body">
      <div class="pb-info">
        <div class="pb-company" data-testid="product-company-${id}">${esc(p.company_name)}</div>
        <div class="pb-badges">
          <span class="badge">${esc(p.main_category)}</span>
          <span class="badge badge-teal">${esc(p.sub_category)}</span>
        </div>
        <h3 class="pb-name" data-testid="product-name-${id}"><a href="${detailUrl(p.id)}">${esc(p.product_name)}</a></h3>
        <div class="pb-brief">${briefListHTML(p.brief_info, { max: window.matchMedia("(max-width: 400px)").matches ? 2 : 3 })}</div>
        <div class="pb-avail">${availabilityBadge(p.availability)}</div>
        <div class="pb-price"><strong>${formatINR(p.mrp_price)}</strong><span>MRP</span></div>
      </div>
      <div class="pb-side pb-actions">
        <div class="qty-row"><label>Quantity</label>${qtyHTML(id, "")}</div>
        <a class="btn btn-navy" href="${detailUrl(p.id)}" data-testid="view-more-btn-${id}">View More Information</a>
      </div>
    </div>
  </article>`;
}

/** Update every product box on screen from the current selection. */
export function syncSelections() {
  document.querySelectorAll("[data-product-id]").forEach((box) => {
    const item = cart.get(box.dataset.productId);
    box.classList.toggle("is-selected", !!item);
    const checkbox = box.querySelector('[data-role="select"]');
    if (checkbox) checkbox.checked = !!item;
    const input = box.querySelector('[data-role="qty"]');
    if (item && input && document.activeElement !== input) input.value = item.qty;
  });
}

function selectWithQty(id, qty) {
  if (cart.get(id)) cart.setQty(id, qty);
  else cart.add(registry.get(id), qty); // changing qty auto-checks "Select for Order"
}

let bound = false;

/** Event delegation for all product boxes (call once per page). */
export function initCardEvents() {
  if (bound) return;
  bound = true;

  document.addEventListener("click", (e) => {
    const step = e.target.closest("[data-product-id] [data-qty-step]");
    if (!step) return;
    const box = step.closest("[data-product-id]");
    const input = box.querySelector('[data-role="qty"]');
    const next = clampQty(clampQty(input.value) + Number(step.dataset.qtyStep));
    input.value = next;
    selectWithQty(box.dataset.productId, next);
  });

  document.addEventListener("change", (e) => {
    const box = e.target.closest("[data-product-id]");
    if (!box) return;
    const id = box.dataset.productId;
    if (e.target.matches('[data-role="select"]')) {
      const input = box.querySelector('[data-role="qty"]');
      if (e.target.checked) cart.add(registry.get(id), clampQty(input?.value));
      else cart.remove(id);
    } else if (e.target.matches('[data-role="qty"]')) {
      e.target.value = clampQty(e.target.value);
      selectWithQty(id, Number(e.target.value));
    }
  });

  document.addEventListener("input", (e) => {
    if (!e.target.matches('[data-product-id] [data-role="qty"]')) return;
    const n = parseInt(e.target.value, 10);
    if (n >= 1) selectWithQty(e.target.closest("[data-product-id]").dataset.productId, clampQty(n));
  });

  document.addEventListener("cart:change", syncSelections);
}
