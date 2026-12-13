// Home page: hero banner, Companies/Categories menus, server-side paginated
// catalog (24 per page), grid/list toggle and .
import { publicApi } from "./api.js";
import { initCardEvents, productCardHTML, registerProducts, syncSelections } from "./product-card.js";
import { esc, safeUrl, slug } from "./utils.js";

const PAGE_SIZE = 24;
const VIEW_KEY = "medEdgeView";
const state = { q: "", companies: new Set(), main: "", sub: "", page: 1, view: localStorage.getItem(VIEW_KEY) || "grid" };
let filters = { companies: [], categories: [] };
let requestSeq = 0;

const $ = (id) => document.getElementById(id);

/* ---------- Hero ---------- */
function renderHero(settings) {
  const bg = safeUrl(settings.hero_bg_image_url);
  if (bg) $("hero").style.backgroundImage = `url("${bg.replace(/"/g, "%22")}")`;
  $("hero-call-btn").href = `tel:${settings.shop_phone_number.replace(/\s/g, "")}`;
}

function renderStats() {
  const total = filters.categories.reduce((sum, c) => sum + c.count, 0);
  $("stat-products").textContent = total.toLocaleString("en-IN");
  $("stat-companies").textContent = filters.companies.length;
  $("stat-categories").textContent = filters.categories.reduce((sum, c) => sum + c.sub_categories.length, 0);
}

/* ---------- Dropdown menus ---------- */
function setMenuOpen(menu, open) {
  menu.classList.toggle("is-open", open);
  menu.querySelector(".menu-panel").hidden = !open;
  menu.querySelector(".menu-trigger").setAttribute("aria-expanded", String(open));
  // the floating help buttons would cover the open list, so they hide while a menu is open
  document.body.classList.toggle("menu-open", !!document.querySelector(".menu.is-open"));
}

function bindMenus() {
  const menus = [$("companies-menu"), $("categories-menu")];
  menus.forEach((menu) => {
    menu.querySelector(".menu-trigger").addEventListener("click", () => {
      const open = !menu.classList.contains("is-open");
      menus.forEach((m) => setMenuOpen(m, false));
      setMenuOpen(menu, open);
      if (open && menu.id === "companies-menu") $("companies-search").focus();
    });
  });
  document.addEventListener("click", (e) => {
    menus.forEach((m) => !m.contains(e.target) && setMenuOpen(m, false));
  });
  document.addEventListener("keydown", (e) => e.key === "Escape" && menus.forEach((m) => setMenuOpen(m, false)));
}

function renderCompanyList() {
  const term = $("companies-search").value.trim().toLowerCase();
  const list = filters.companies.filter((c) => c.toLowerCase().includes(term));
  $("companies-list").innerHTML = list.length
    ? list.map((c) => `
      <li><label class="menu-check"><input type="checkbox" value="${esc(c)}" ${state.companies.has(c) ? "checked" : ""} data-testid="company-checkbox-${slug(c)}" /> ${esc(c)}</label></li>`).join("")
    : '<li class="menu-empty">No companies match.</li>';
  const n = state.companies.size;
  $("companies-count").hidden = n === 0;
  $("companies-count").textContent = n;
}

function bindCompanies() {
  $("companies-search").addEventListener("input", renderCompanyList);
  $("companies-list").addEventListener("change", (e) => {
    const name = e.target.value;
    e.target.checked ? state.companies.add(name) : state.companies.delete(name);
    applyFilters();
  });
  $("companies-clear").addEventListener("click", () => {
    state.companies.clear();
    applyFilters();
  });
  $("companies-done").addEventListener("click", () => setMenuOpen($("companies-menu"), false));
}

function renderCategoryList() {
  $("categories-list").innerHTML = filters.categories.map((cat, i) => {
    const open = state.main === cat.name;
    const subs = cat.sub_categories.map((sub) => `
      <li><button type="button" class="cat-sub ${state.sub === sub && open ? "is-active" : ""}" data-main="${esc(cat.name)}" data-sub="${esc(sub)}" data-testid="subcategory-${slug(sub)}">${esc(sub)}</button></li>`).join("");
    return `
      <li class="cat-item ${open ? "is-open" : ""}" data-index="${i}">
        <button type="button" class="cat-main" data-toggle-main data-testid="main-category-${slug(cat.name)}">
          <span>${esc(cat.name)} <span class="cat-count">(${cat.count})</span></span>
          <span class="chev" aria-hidden="true">&#8250;</span>
        </button>
        <ul class="cat-subs" ${open ? "" : "hidden"}>
          <li><button type="button" class="cat-sub ${open && !state.sub ? "is-active" : ""}" data-main="${esc(cat.name)}" data-sub="" data-testid="all-in-${slug(cat.name)}">All in ${esc(cat.name)}</button></li>
          ${subs}
        </ul>
      </li>`;
  }).join("");
  $("categories-count").hidden = !state.main;
}

function bindCategories() {
  $("categories-list").addEventListener("click", (e) => {
    const toggle = e.target.closest("[data-toggle-main]");
    if (toggle) {
      const item = toggle.closest(".cat-item");
      const isOpen = item.classList.toggle("is-open");
      item.querySelector(".cat-subs").hidden = !isOpen;
      return;
    }
    const subBtn = e.target.closest(".cat-sub");
    if (!subBtn) return;
    state.main = subBtn.dataset.main;
    state.sub = subBtn.dataset.sub;
    setMenuOpen($("categories-menu"), false);
    applyFilters();
  });
  $("categories-all").addEventListener("click", () => {
    state.main = "";
    state.sub = "";
    setMenuOpen($("categories-menu"), false);
    applyFilters();
  });
}

/* ---------- Active filter chips ---------- */
function renderChips() {
  const chips = [];
  if (state.q) chips.push({ key: "q", label: `Search: “${state.q}”` });
  state.companies.forEach((c) => chips.push({ key: "company", value: c, label: c }));
  if (state.main) chips.push({ key: "category", label: state.sub ? `${state.main} › ${state.sub}` : state.main });
  $("active-chips").innerHTML = chips.map((c, i) => `
    <span class="chip">${esc(c.label)}<button type="button" data-chip="${i}" aria-label="Remove filter" data-testid="remove-chip-${slug(c.label)}">&times;</button></span>`).join("")
    + (chips.length > 1 ? '<button type="button" class="chip-clear" data-chip-clear data-testid="clear-all-filters-btn">Clear all filters</button>' : "");
  $("active-chips").onclick = (e) => {
    if (e.target.closest("[data-chip-clear]")) return resetFilters();
    const btn = e.target.closest("[data-chip]");
    if (!btn) return;
    const chip = chips[Number(btn.dataset.chip)];
    if (chip.key === "q") clearSearch();
    if (chip.key === "company") state.companies.delete(chip.value);
    if (chip.key === "category") { state.main = ""; state.sub = ""; }
    applyFilters();
  };
  $("catalog-title").textContent = state.sub || state.main || "All Products";
}

function clearSearch() {
  state.q = "";
  const input = $("global-search-input");
  input.value = "";
  $("global-search-clear").hidden = true;
}

function resetFilters() {
  clearSearch();
  state.companies.clear();
  state.main = "";
  state.sub = "";
  applyFilters();
}

function applyFilters() {
  state.page = 1;
  renderCompanyList();
  renderCategoryList();
  loadProducts();
}

/* ---------- Grid / list toggle ---------- */
function applyView() {
  $("product-grid").classList.toggle("is-list", state.view === "list");
  document.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("is-active", b.dataset.view === state.view));
}

function bindViewToggle() {
  document.querySelectorAll("[data-view]").forEach((btn) => btn.addEventListener("click", () => {
    state.view = btn.dataset.view;
    localStorage.setItem(VIEW_KEY, state.view);
    applyView();
  }));
  applyView();
}

/* ---------- Products + pagination ---------- */
function showSkeleton() {
  $("product-grid").innerHTML = Array.from({ length: 8 }, () => '<div class="skeleton skeleton-card"></div>').join("");
}

function pageNumbers(current, pages) {
  const set = new Set([1, pages, current, current - 1, current + 1].filter((n) => n >= 1 && n <= pages));
  const sorted = [...set].sort((a, b) => a - b);
  const out = [];
  sorted.forEach((n, i) => {
    if (i && n - sorted[i - 1] > 1) out.push("…");
    out.push(n);
  });
  return out;
}

function renderPagination({ page, pages }) {
  const nav = $("pagination");
  if (pages <= 1) { nav.innerHTML = ""; return; }
  nav.innerHTML = `
    <button type="button" data-page="${page - 1}" ${page <= 1 ? "disabled" : ""} data-testid="pagination-prev-btn">&lsaquo; Prev</button>
    ${pageNumbers(page, pages).map((n) => n === "…" ? '<span class="ellipsis">…</span>'
      : `<button type="button" data-page="${n}" class="${n === page ? "is-active" : ""}" data-testid="pagination-page-${n}">${n}</button>`).join("")}
    <button type="button" data-page="${page + 1}" ${page >= pages ? "disabled" : ""} data-testid="pagination-next-btn">Next &rsaquo;</button>`;
  nav.onclick = (e) => {
    const btn = e.target.closest("[data-page]");
    if (!btn || btn.disabled) return;
    state.page = Number(btn.dataset.page);
    loadProducts();
    $("catalog").scrollIntoView({ behavior: "smooth" });
  };
}

function renderEmpty() {
  $("product-grid").innerHTML = `
    <div class="empty-state" style="grid-column:1/-1" data-testid="no-products-msg">
      <h3>No products found</h3><p>Try another search word or clear the filters.</p>
      <button type="button" class="btn btn-outline btn-sm" id="empty-reset" data-testid="empty-reset-btn">Clear filters</button>
    </div>`;
  $("empty-reset").addEventListener("click", resetFilters);
}

async function loadProducts() {
  const seq = ++requestSeq;
  renderChips();
  showSkeleton();
  try {
    const data = await publicApi.products({
      q: state.q, company: [...state.companies], main_category: state.main,
      sub_category: state.sub, page: state.page, page_size: PAGE_SIZE,
    });
    if (seq !== requestSeq) return; // a newer request is in flight
    registerProducts(data.items);
    $("result-count").textContent = `${data.total.toLocaleString("en-IN")} product${data.total === 1 ? "" : "s"} · Page ${data.page} of ${data.pages}`;
    if (!data.items.length) renderEmpty();
    else $("product-grid").innerHTML = data.items.map(productCardHTML).join("");
    renderPagination(data);
  } catch (err) {
    if (seq !== requestSeq) return;
    $("product-grid").innerHTML = `<div class="empty-state" style="grid-column:1/-1"><h3>Could not load products</h3><p>${esc(err.message)}</p></div>`;
  }
}

async function loadFilters() {
  try {
    filters = await publicApi.filters();
  } catch {
    filters = { companies: [], categories: [] };
  }
  renderCompanyList();
  renderCategoryList();
  renderStats();
}

/* ---------- Page entry ---------- */
export async function init(settings) {
  renderHero(settings);
  state.q = new URLSearchParams(window.location.search).get("q") || "";
  new URLSearchParams(window.location.search).getAll("company").forEach((c) => state.companies.add(c)); // from /brands
  initCardEvents();
  bindMenus();
  bindCompanies();
  bindCategories();
  bindViewToggle();

  document.addEventListener("search:change", (e) => {
    state.q = e.detail;
    state.page = 1;
    loadProducts();
    const top = $("catalog").getBoundingClientRect().top;
    if (state.q && top > window.innerHeight * 0.5) $("catalog").scrollIntoView({ behavior: "smooth" });
  });

  await Promise.all([loadFilters(), loadProducts()]);
  if (window.location.hash === "#catalog" || state.q || state.companies.size) $("catalog").scrollIntoView();
}
