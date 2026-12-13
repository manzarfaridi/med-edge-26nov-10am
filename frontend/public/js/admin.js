// Admin panel (/admin) — only accounts with role 'admin'. Not linked anywhere publicly.
// Tabs: Products, Add Product, CSV, Orders & Ledgers, KYC, Samples, Scheme, Site Settings.
import { adminApi, authApi, fileBlobUrl, publicApi } from "./api.js";
import { renderAccountsTab } from "./admin-accounts.js";
import { AVAILABILITY_OPTIONS } from "./availability.js";
import { bindPrint, ledgerHTML } from "./ledger-view.js";
import { formatDate, session } from "./session.js";
import { debounce, esc, formatINR, imgSrc, toast, userChip } from "./utils.js";

const listState = { q: "", page: 1 };
const orderState = { status: "pending_approval", routing: "", lead: "", q: "", page: 1 };
let distributorList = []; // loaded for the Orders tab (assign dropdown)
const kycState = { status: "pending", q: "", page: 1 };
let tabSeq = 0; // increments on every tab switch; stale async renders bail out

const root = () => document.getElementById("admin-root");
const $ = (id) => document.getElementById(id);
const content = () => $("admin-tab-content");

/* Form definition for products (also the CSV column order). */
const PRODUCT_FIELDS = [
  { section: "Basic details" },
  { name: "product_name", label: "Product Name *", required: true },
  { name: "company_name", label: "Company Name *", required: true, list: "dl-companies" },
  { name: "main_category", label: "Main Category *", required: true, list: "dl-mains" },
  { name: "sub_category", label: "Sub-category *", required: true, list: "dl-subs" },
  { name: "is_company_authenticated", label: "Company authenticated product", type: "checkbox" },
  { name: "availability", label: "Availability (shown to buyers)", type: "select", options: AVAILABILITY_OPTIONS },
  { section: "Pricing (supply price is shown only to Pro members)" },
  { name: "mrp_price", label: "MRP Price (₹)", type: "number" },
  { name: "supply_price", label: "Supply Price (₹)", type: "number" },
  { name: "tax_percentage", label: "Tax / GST %", type: "number" },
  { section: "Images (URLs)" },
  { name: "image_url_1", label: "Image URL 1 (main)" },
  { name: "image_url_2", label: "Image URL 2" },
  { name: "image_url_3", label: "Image URL 3" },
  { name: "image_url_4", label: "Image URL 4" },
  { section: "Content" },
  { name: "brief_info", label: "Brief Info (one point per line, visible to all; shown as highlighted bullet points)", type: "textarea", full: true },
  { name: "full_specifications", label: "Full Specifications (one 'Key: Value' per line)", type: "textarea", full: true },
  { name: "suture_profile_details", label: "Suture Profile (e.g. Needle type: ..., Absorption: ...)", type: "textarea" },
  { name: "comparison_specs_json", label: 'Comparison Specs JSON (e.g. [{"parameter":"Absorption","this_product":"56-70 days","alternative":"90 days"}])', type: "textarea", full: true },
  { section: "Media" },
  { name: "presentation_slide_url", label: "Presentation Slide URL (Google Slides or PDF)" },
  { name: "video_presentation_url", label: "Video Presentation URL (YouTube or .mp4)" },
  { name: "podcast_audio_url", label: "Podcast Audio URL (.mp3)" },
];
const CSV_COLUMNS = ["id", ...PRODUCT_FIELDS.filter((f) => f.name).map((f) => f.name)];

/* ---------- Auth ---------- */
function logout(message) {
  session.logout();
  renderLogin(message);
}

/** Runs an API call; shows errors as a toast and returns null instead of throwing. */
async function guarded(fn) {
  try {
    return await fn();
  } catch (err) {
    if (err.status === 401 || err.status === 403) logout("Please log in with an admin account.");
    else toast(err.message, true);
    return null;
  }
}

function renderLogin(message = "") {
  root().innerHTML = `
    <div class="admin-login">
      <form class="admin-login-card" id="admin-login-form" data-testid="admin-login-form">
        <div class="logo"><span class="logo-mark"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z"/></svg></span><span class="logo-text">Med<span>-Edge</span></span></div>
        <h1>Admin Panel</h1>
        <p>Log in with your admin account.</p>
        <label class="field"><span>Email</span><input type="email" id="admin-email" autocomplete="username" required data-testid="admin-email-input" /></label>
        <label class="field" style="margin-top:12px"><span>Password</span><input type="password" id="admin-password" autocomplete="current-password" required data-testid="admin-password-input" /></label>
        <p class="form-error" id="admin-login-error" data-testid="admin-login-error" ${message ? "" : "hidden"}>${esc(message)}</p>
        <button type="submit" class="btn btn-navy" data-testid="admin-login-btn">Log in</button>
      </form>
    </div>`;
  $("admin-login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true;
    const showErr = (m) => { $("admin-login-error").textContent = m; $("admin-login-error").hidden = false; btn.disabled = false; };
    try {
      const res = await authApi.login($("admin-email").value.trim(), $("admin-password").value);
      if (res.user.role !== "admin") return showErr("This account does not have admin access.");
      session.set(res.token, res.user);
      renderDashboard();
    } catch (err) {
      showErr(err.message);
    }
  });
  $("admin-email").focus();
}

/* ---------- Dashboard shell ---------- */
const TABS = [
  { id: "products", label: "Products" },
  { id: "form", label: "Add Product" },
  { id: "csv", label: "CSV Bulk Upload" },
  { id: "orders", label: "Order Approval & Ledgers" },
  { id: "accounts", label: "Accounts" },
  { id: "distributors", label: "Distributors & Territories" },
  { id: "reports", label: "Lead Reports" },
  { id: "kyc", label: "KYC Verification" },
  { id: "samples", label: "Sample Requisitions" },
  { id: "brands", label: "Partner Brands" },
  { id: "managers", label: "Regional Managers" },
  { id: "reviews", label: "Client Reviews" },
  { id: "inquiries", label: "Contact Inquiries" },
  { id: "scheme", label: "Scheme Settings" },
  { id: "settings", label: "Site Settings" },
];

function renderDashboard() {
  root().innerHTML = `
    <div class="admin-top"><div class="container admin-top-inner">
      <a href="/" class="logo" data-testid="admin-logo"><span class="logo-mark"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z"/></svg></span><span class="logo-text">Med<span>-Edge</span></span></a>
      <span class="tag">Admin</span>
      <div class="admin-top-actions">
        ${userChip(session.user()?.full_name || session.user()?.email, "admin-user-name")}
        <a href="/" class="btn btn-ghost-light btn-sm" target="_blank" rel="noopener" data-testid="admin-view-site-btn">View site</a>
        <button type="button" class="btn btn-ghost-light btn-sm" id="admin-logout" data-testid="admin-logout-btn">Log out</button>
      </div>
    </div></div>
    <div class="container" style="padding-bottom:48px">
      <div class="admin-tabs" role="tablist">${TABS.map((t) => `<button type="button" data-tab="${t.id}" data-testid="admin-tab-${t.id}">${t.label}</button>`).join("")}</div>
      <div id="admin-tab-content"></div>
    </div>
    <datalist id="dl-companies"></datalist><datalist id="dl-mains"></datalist><datalist id="dl-subs"></datalist>`;
  $("admin-logout").addEventListener("click", () => logout());
  root().querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
  loadDatalists();
  showTab("products");
}

const RENDERERS = {
  products: () => renderProductsTab(), form: (p) => renderFormTab(p), csv: () => renderCsvTab(),
  accounts: () => renderAccountsTab({ content, guarded, stale, getSeq: () => tabSeq, openTab: (id) => showTab(id) }),
  orders: () => renderOrdersTab(), distributors: () => renderDistributorsTab(), reports: () => renderReportsTab(), kyc: () => renderKycTab(), samples: () => renderSamplesTab(),
  scheme: () => renderSchemeTab(), settings: () => renderSettingsTab(),
  brands: () => renderBrandsTab(), managers: () => renderManagersTab(), reviews: () => renderReviewsTab(), inquiries: () => renderInquiriesTab(),
};

/* ---------- Partner brands ---------- */
function brandForm(b) {
  return `
    <form class="admin-form-grid" id="brand-form" data-testid="admin-brand-form" novalidate>
      <p class="section-label">${b ? `Edit brand: ${esc(b.name)}` : "Add partner brand"}</p>
      <label class="field"><span>Brand name *</span><input name="name" required maxlength="120" value="${esc(b?.name || "")}" data-testid="admin-brand-name-input" /></label>
      <label class="field"><span>Logo URL</span><input name="logo_url" maxlength="1000" value="${esc(b?.logo_url || "")}" data-testid="admin-brand-logo-input" /></label>
      <label class="field"><span>Product categories (comma separated)</span><input name="categories" value="${esc((b?.categories || []).join(", "))}" data-testid="admin-brand-categories-input" /></label>
      <label class="field"><span>Authorization status</span><select name="authorization_status" class="admin-filter" data-testid="admin-brand-status-select">
        <option value="authorized" ${b?.authorization_status === "authorized" ? "selected" : ""}>Authorized Distributor</option>
        <option value="partner" ${b?.authorization_status === "partner" ? "selected" : ""}>Partner Brand</option></select></label>
      <label class="field field-full"><span>Short description</span><input name="description" maxlength="500" value="${esc(b?.description || "")}" data-testid="admin-brand-desc-input" /></label>
      <div class="form-actions field-full" style="margin-top:0">${b ? '<button type="button" class="btn btn-outline" id="brand-cancel">Cancel</button>' : ""}<button type="submit" class="btn btn-navy" data-testid="admin-brand-save-btn">${b ? "Save Brand" : "Add Brand"}</button></div>
    </form>`;
}

async function renderBrandsTab(editing = null) {
  const seq = tabSeq;
  const brands = await guarded(() => publicApi.brands());
  if (!brands || stale(seq)) return;
  content().innerHTML = `
    <div class="admin-panel">
      <h2>Partner Brands</h2><p class="sub">Shown on the public /brands page.</p>
      ${brandForm(editing)}
      <div class="admin-table-wrap" style="margin-top:20px"><table class="admin-table" data-testid="admin-brands-table">
        <thead><tr><th>Brand</th><th>Status</th><th>Categories</th><th></th></tr></thead>
        <tbody>${brands.map((b) => `<tr data-testid="admin-brand-row-${b.id}"><td><strong>${esc(b.name)}</strong></td><td>${b.authorization_status === "authorized" ? "Authorized" : "Partner"}</td><td>${esc(b.categories.join(", "))}</td>
          <td><div class="row-actions"><button type="button" class="btn btn-outline btn-sm" data-brand-edit="${b.id}" data-testid="admin-brand-edit-${b.id}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm" data-brand-del="${b.id}" data-testid="admin-brand-delete-${b.id}">Delete</button></div></td></tr>`).join("") || '<tr><td colspan="4">No brands yet.</td></tr>'}</tbody>
      </table></div>
    </div>`;
  $("brand-cancel")?.addEventListener("click", () => renderBrandsTab());
  $("brand-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const body = { name: f.elements.name.value.trim(), logo_url: f.elements.logo_url.value.trim(), description: f.elements.description.value.trim(),
      authorization_status: f.elements.authorization_status.value, categories: f.elements.categories.value.split(",").map((c) => c.trim()).filter(Boolean) };
    if (!body.name) return toast("Brand name is required.", true);
    if (await guarded(() => (editing ? adminApi.updateBrand(editing.id, body) : adminApi.createBrand(body)))) { toast("Brand saved."); renderBrandsTab(); }
  });
  content().querySelector("tbody").addEventListener("click", async (e) => {
    const edit = e.target.closest("[data-brand-edit]");
    const del = e.target.closest("[data-brand-del]");
    if (edit) renderBrandsTab(brands.find((b) => b.id === edit.dataset.brandEdit));
    if (del && window.confirm("Delete this brand from the Brands page?") && (await guarded(() => adminApi.deleteBrand(del.dataset.brandDel)))) renderBrandsTab();
  });
}

/* ---------- Company Regional Managers (box on the Pro product page) ---------- */
function managerForm(m, brands) {
  const f = (name, label, value, extra = "", type = "text") => `<label class="field ${extra}"><span>${label}</span><input type="${type}" name="${name}" maxlength="200" value="${esc(value || "")}" data-testid="admin-mgr-${name}-input" /></label>`;
  const scope = m?.scope || "brand";
  return `
    <form class="admin-form-grid" id="mgr-form" data-testid="admin-mgr-form" novalidate>
      <p class="section-label">${m ? `Edit manager: ${esc(m.name)}` : "Add regional manager"}</p>
      <label class="field"><span>Show this manager for</span><select name="scope" class="admin-filter" ${m ? "disabled" : ""} data-testid="admin-mgr-scope-select">
        <option value="brand" ${scope === "brand" ? "selected" : ""}>A whole brand (all its products)</option>
        <option value="product" ${scope === "product" ? "selected" : ""}>One product only (overrides the brand)</option></select></label>
      <label class="field" id="mgr-brand-field"><span>Brand / company *</span><select name="company_name" class="admin-filter" ${m ? "disabled" : ""} data-testid="admin-mgr-brand-select">
        <option value="">Choose brand…</option>${brands.map((b) => `<option ${b === m?.company_name ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>
      <div class="field" id="mgr-product-field" hidden>
        <span>Product *${m?.scope === "product" ? ` (current: ${esc(m.product_name)})` : ""}</span>
        <input type="search" name="product_search" placeholder="Type product name, then pick below" ${m ? "disabled" : ""} data-testid="admin-mgr-product-search" />
        <select name="product_id" class="admin-filter" ${m ? "disabled" : ""} data-testid="admin-mgr-product-select"><option value="${esc(m?.product_id || "")}">${esc(m?.product_name || "Search first…")}</option></select>
      </div>
      ${f("name", "Manager name *", m?.name)}
      ${f("designation", "Designation", m?.designation || "Regional Manager")}
      ${f("region", "Region / states covered", m?.region)}
      ${f("phone", "Phone", m?.phone, "", "tel")}
      ${f("whatsapp", "WhatsApp number (optional)", m?.whatsapp, "", "tel")}
      ${f("email", "Email", m?.email, "", "email")}
      ${f("photo_url", "Profile photo URL (shown as the picture)", m?.photo_url, "field-full")}
      <label class="check-field field-full"><input type="checkbox" name="visible" ${m && m.visible === false ? "" : "checked"} data-testid="admin-mgr-visible-check" /> Display this box on the product page (untick = Hide / Not Display)</label>
      <div class="form-actions field-full" style="margin-top:0">${m ? '<button type="button" class="btn btn-outline" id="mgr-cancel">Cancel</button>' : ""}<button type="submit" class="btn btn-navy" data-testid="admin-mgr-save-btn">${m ? "Save Manager" : "Add Manager"}</button></div>
    </form>`;
}

async function renderManagersTab(editing = null) {
  const seq = tabSeq;
  const [list, filters] = await Promise.all([guarded(() => adminApi.managers()), publicApi.filters().catch(() => ({ companies: [] }))]);
  if (!list || stale(seq)) return;
  content().innerHTML = `
    <div class="admin-panel">
      <h2>Company Regional Managers</h2>
      <p class="sub">Shown to Pro members on the product page as "Company Regional Manager at Your Service". A manager set for one product overrides the brand's manager; a hidden entry shows no box (for that product, or for the whole brand).</p>
      ${managerForm(editing, filters.companies)}
      <div class="admin-table-wrap" style="margin-top:20px"><table class="admin-table" data-testid="admin-managers-table">
        <thead><tr><th>For</th><th>Manager</th><th>Contact</th><th>Box</th><th></th></tr></thead>
        <tbody>${list.map((m) => `<tr data-testid="admin-mgr-row-${m.id}">
          <td><strong>${esc(m.scope === "product" ? m.product_name : m.company_name)}</strong><br/><span class="cat-count">${m.scope === "product" ? `Product (${esc(m.company_name)})` : "Whole brand"}</span></td>
          <td>${m.photo_url ? `<img class="mgr-thumb" src="${esc(imgSrc(m.photo_url))}" alt="" onerror="this.style.display='none'" /> ` : ""}${esc(m.name)}<br/><span class="cat-count">${esc(m.designation)}${m.region ? ` · ${esc(m.region)}` : ""}</span></td>
          <td>${esc(m.phone || "—")}<br/><span class="cat-count">${esc(m.email || "")}</span></td>
          <td>${m.visible ? '<span class="status-chip status-approved">Shown</span>' : '<span class="status-chip status-rejected">Hidden</span>'}</td>
          <td><div class="row-actions"><button type="button" class="btn btn-outline btn-sm" data-mgr-toggle="${m.id}" data-visible="${m.visible ? 1 : 0}" data-testid="admin-mgr-toggle-${m.id}">${m.visible ? "Hide" : "Show"}</button>
          <button type="button" class="btn btn-outline btn-sm" data-mgr-edit="${m.id}" data-testid="admin-mgr-edit-${m.id}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm" data-mgr-del="${m.id}" data-testid="admin-mgr-delete-${m.id}">Delete</button></div></td></tr>`).join("") || '<tr><td colspan="5">No managers yet. No box is shown on product pages until you add one.</td></tr>'}</tbody>
      </table></div>
    </div>`;
  const form = $("mgr-form");
  const syncScope = () => {
    const product = form.elements.scope.value === "product";
    $("mgr-product-field").hidden = !product;
    $("mgr-brand-field").hidden = product;
  };
  syncScope();
  form.elements.scope.addEventListener("change", syncScope);
  const search = debounce(async () => {
    const q = form.elements.product_search.value.trim();
    if (q.length < 2) return;
    const data = await guarded(() => adminApi.list({ q, page: 1, page_size: 20 }));
    if (!data) return;
    form.elements.product_id.innerHTML = data.items.map((p) => `<option value="${esc(p.id)}">${esc(p.product_name)} (${esc(p.company_name)})</option>`).join("") || '<option value="">No match</option>';
  }, 300);
  form.elements.product_search.addEventListener("input", search);
  $("mgr-cancel")?.addEventListener("click", () => renderManagersTab());
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = form.elements;
    const scope = editing ? editing.scope : f.scope.value;
    const body = { scope, company_name: editing ? editing.company_name : f.company_name.value, product_id: editing ? editing.product_id : (scope === "product" ? f.product_id.value : ""),
      name: f.name.value.trim(), designation: f.designation.value.trim() || "Regional Manager", region: f.region.value.trim(), phone: f.phone.value.trim(),
      whatsapp: f.whatsapp.value.trim(), email: f.email.value.trim(), photo_url: f.photo_url.value.trim(), visible: f.visible.checked };
    if (!body.name) return toast("Manager name is required.", true);
    if (scope === "brand" && !body.company_name) return toast("Choose the brand.", true);
    if (scope === "product" && !body.product_id) return toast("Search and choose the product.", true);
    if (await guarded(() => (editing ? adminApi.updateManager(editing.id, body) : adminApi.createManager(body)))) { toast("Manager saved."); renderManagersTab(); }
  });
  content().querySelector("tbody").addEventListener("click", async (e) => {
    const edit = e.target.closest("[data-mgr-edit]");
    const del = e.target.closest("[data-mgr-del]");
    const tog = e.target.closest("[data-mgr-toggle]");
    if (edit) renderManagersTab(list.find((m) => m.id === edit.dataset.mgrEdit));
    if (tog && (await guarded(() => adminApi.setManagerVisible(tog.dataset.mgrToggle, tog.dataset.visible !== "1")))) renderManagersTab();
    if (del && window.confirm("Delete this manager entry?") && (await guarded(() => adminApi.deleteManager(del.dataset.mgrDel)))) renderManagersTab();
  });
}

/* ---------- Distributors & territories ---------- */
function distributorForm(d) {
  const f = (name, label, value, extra = "") => `<label class="field ${extra}"><span>${label}</span><input name="${name}" maxlength="200" value="${esc(value || "")}" data-testid="admin-dist-${name}-input" /></label>`;
  return `
    <form class="admin-form-grid" id="dist-form" data-testid="admin-dist-form" novalidate>
      <p class="section-label">${d ? `Edit distributor: ${esc(d.name)}` : "Add distributor"}</p>
      ${f("name", "Distributor / firm name *", d?.name)}
      ${f("whatsapp_number", "WhatsApp number * (10 digits, or with country code)", d?.whatsapp_number)}
      ${f("contact_person", "Contact person", d?.contact_person)}
      ${f("email", "Email", d?.email)}
      ${f("drug_license_no", "Drug licence no.", d?.drug_license_no)}
      ${f("gst_no", "GST no.", d?.gst_no)}
      <label class="field field-full"><span>Territories: PIN prefixes, comma separated (e.g. 823, 824, 800001)</span><input name="territories" value="${esc((d?.territories || []).join(", "))}" data-testid="admin-dist-territories-input" /></label>
      <label class="field"><span>Status</span><select name="status" class="admin-filter" data-testid="admin-dist-status-select">
        <option value="active" ${d?.status !== "inactive" ? "selected" : ""}>Active (receives orders)</option>
        <option value="inactive" ${d?.status === "inactive" ? "selected" : ""}>Inactive (territories treated as unassigned)</option></select></label>
      ${f("notes", "Internal notes", d?.notes)}
      ${d ? `<p class="section-label">Distributor panel login (they log in at /distributor)</p>
      <label class="field"><span>Login email</span><input type="email" name="login_email" maxlength="200" value="${esc(d.login_email || "")}" autocomplete="off" data-testid="admin-dist-login-email-input" /></label>
      <label class="field"><span>${d.login_email ? "New password (leave empty to keep the current one)" : "Password (at least 8 characters)"}</span><input type="password" name="login_password" minlength="8" maxlength="100" autocomplete="new-password" data-testid="admin-dist-login-password-input" /></label>`
      : '<p class="cat-count field-full">Save the distributor first, then press Edit to create its panel login.</p>'}
      <div class="form-actions field-full" style="margin-top:0">${d ? '<button type="button" class="btn btn-outline" id="dist-cancel">Cancel</button>' : ""}<button type="submit" class="btn btn-navy" data-testid="admin-dist-save-btn">${d ? "Save Distributor" : "Add Distributor"}</button></div>
    </form>`;
}

async function renderDistributorsTab(editing = null) {
  const seq = tabSeq;
  const list = await guarded(() => adminApi.distributors());
  if (!list || stale(seq)) return;
  distributorList = list;
  content().innerHTML = `
    <div class="admin-panel">
      <h2>Distributors &amp; Territories</h2>
      <p class="sub">One exclusive distributor per territory. A buyer's delivery PIN is matched to the longest PIN prefix; a full 6-digit PIN overrides a wider prefix. PINs nobody covers become admin enquiries (see the Orders tab, filter "Unassigned").</p>
      ${distributorForm(editing)}
      <div class="admin-table-wrap" style="margin-top:20px"><table class="admin-table" data-testid="admin-distributors-table">
        <thead><tr><th>Distributor</th><th>WhatsApp</th><th>Territories (PIN prefixes)</th><th>Licence / GST</th><th>Status</th><th></th></tr></thead>
        <tbody>${list.map((d) => `<tr data-testid="admin-dist-row-${d.id}">
          <td><strong>${esc(d.name)}</strong>${d.contact_person ? `<br/><span class="cat-count">${esc(d.contact_person)}</span>` : ""}</td>
          <td>${esc(d.whatsapp_number)}<br/><span class="cat-count">${d.login_email ? `Login: ${esc(d.login_email)}` : "No panel login yet"}</span></td>
          <td style="max-width:280px">${d.territories.length ? esc(d.territories.join(", ")) : '<span class="cat-count">None yet</span>'}</td>
          <td><span class="cat-count">${esc(d.drug_license_no || "—")}<br/>${esc(d.gst_no || "—")}</span></td>
          <td>${statusChip(d.status)}</td>
          <td><div class="row-actions"><button type="button" class="btn btn-outline btn-sm" data-dist-edit="${d.id}" data-testid="admin-dist-edit-${d.id}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm" data-dist-del="${d.id}" data-testid="admin-dist-delete-${d.id}">Delete</button></div></td></tr>`).join("") || '<tr><td colspan="6">No distributors yet. Until you add one, every order is saved as an admin enquiry.</td></tr>'}</tbody>
      </table></div>
    </div>`;
  $("dist-cancel")?.addEventListener("click", () => renderDistributorsTab());
  $("dist-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const body = { name: f.name.value.trim(), whatsapp_number: f.whatsapp_number.value.trim(), contact_person: f.contact_person.value.trim(),
      email: f.email.value.trim(), drug_license_no: f.drug_license_no.value.trim(), gst_no: f.gst_no.value.trim(),
      territories: f.territories.value, status: f.status.value, notes: f.notes.value.trim() };
    if (!body.name || !body.whatsapp_number) return toast("Name and WhatsApp number are required.", true);
    if (await guarded(() => (editing ? adminApi.updateDistributor(editing.id, body) : adminApi.createDistributor(body)))) {
      toast("Distributor saved.");
      const email = f.login_email?.value.trim().toLowerCase();
      const password = f.login_password?.value;
      if (editing && email && (password || email !== (editing.login_email || ""))) {
        const r = await guarded(() => adminApi.setDistributorLogin(editing.id, { email, ...(password ? { password } : {}) }));
        if (r) toast(r.created ? "Panel login created." : "Panel login updated.");
      }
      renderDistributorsTab();
    }
  });
  content().querySelector("tbody").addEventListener("click", async (e) => {
    const edit = e.target.closest("[data-dist-edit]");
    const del = e.target.closest("[data-dist-del]");
    if (edit) renderDistributorsTab(list.find((d) => d.id === edit.dataset.distEdit));
    if (del && window.confirm("Delete this distributor? Their PINs become unassigned for new orders; old orders keep their name.") && (await guarded(() => adminApi.deleteDistributor(del.dataset.distDel)))) renderDistributorsTab();
  });
}

/* ---------- Lead reports: overdue + reminders, weekly report, CSV export ---------- */
const WEEK_CHOICES = [[1, "Last week (Mon-Sun)"], [0, "This week so far"], [2, "2 weeks ago"], [3, "3 weeks ago"], [4, "4 weeks ago"]];
let weeklyData = null;

function reminderMessage(o) {
  return [
    "*Reminder from Med-Edge*", "",
    `Order *${o.order_reference_no}* from ${o.buyer_name} (${o.clinic_or_firm_name}, ${o.city}, PIN ${o.delivery_pin_code}) has been waiting ${Math.floor(o.hours_waiting)} hours for your response.`, "",
    `Please open your Med-Edge distributor panel (${window.location.origin}/distributor) and update the status: Contacted, Quoted, Won or Lost.`,
    "Thank you.",
  ].join("\n");
}

function repReminderMessage(l) {
  return [
    "*Reminder from Med-Edge*", "",
    `Enquiry *${l.reference}* from ${l.buyer_name} (${l.clinic_or_firm_name}, ${l.city}, PIN ${l.delivery_pin_code}) about ${l.product_name} has been waiting ${Math.floor(l.hours_waiting)} hours for your response.`, "",
    `Please open your Med-Edge representative panel (${window.location.origin}/rep) and update the status: Contacted, Quoted, Won or Lost.`,
    "Thank you.",
  ].join("\n");
}

const numCell = (v, suffix = "") => (v === null || v === undefined ? "—" : `${v}${suffix}`);

function weeklyRowHTML(r, strong = false) {
  const tag = strong ? "strong" : "span";
  return `<tr><td><${tag}>${esc(r.name)}</${tag}></td><td>${r.received}</td><td>${r.responded}</td><td>${numCell(r.response_rate, "%")}</td><td>${numCell(r.avg_response_hours, " h")}</td>
    <td>${r.overdue ? `<span class="status-chip status-lost">${r.overdue}</span>` : "0"}</td><td>${r.contacted}</td><td>${r.quoted}</td><td>${r.won}</td><td>${r.lost}</td><td>${r.reminders}</td></tr>`;
}

function repWeeklyRowHTML(r, strong = false) {
  const tag = strong ? "strong" : "span";
  return `<tr><td><${tag}>${esc(r.name)}</${tag}>${r.company ? `<br/><span class="cat-count">${esc(r.company)}</span>` : ""}</td><td>${r.received}</td><td>${r.responded}</td><td>${numCell(r.response_rate, "%")}</td><td>${numCell(r.avg_response_hours, " h")}</td>
    <td>${r.overdue ? `<span class="status-chip status-lost">${r.overdue}</span>` : "0"}</td><td>${r.contacted}</td><td>${r.quoted}</td><td>${r.won}</td><td>${r.lost}</td><td>${r.reminders}</td></tr>`;
}

function repWeeklyHTML(reps) {
  if (!reps) return "";
  return `
    <h3 style="margin:24px 0 6px">Representatives (buyers who pressed Contact rep)</h3>
    <div class="admin-table-wrap"><table class="admin-table" style="min-width:760px" data-testid="weekly-rep-report-table">
      <thead><tr><th>Representative</th><th>Enquiries</th><th>Responded</th><th>Response rate</th><th>Avg response</th><th>Overdue</th><th>Contacted</th><th>Quoted</th><th>Won</th><th>Lost</th><th>Reminders</th></tr></thead>
      <tbody>${repWeeklyRowHTML(reps.totals, true)}${reps.rows.map((r) => repWeeklyRowHTML(r)).join("")}</tbody></table></div>`;
}

function weeklyHTML(rep) {
  const t = rep.totals;
  return `
    <p class="sub" style="margin-top:8px">${esc(rep.week_start)} to ${esc(rep.week_end)} (Indian time). "Overdue" counts leads still New after ${rep.deadline_hours} hours, as of now.
      ${rep.unassigned_enquiries ? `<br/><strong>${rep.unassigned_enquiries}</strong> enquiries this week had no distributor for their PIN.` : ""}</p>
    <div class="admin-table-wrap"><table class="admin-table" style="min-width:760px" data-testid="weekly-report-table">
      <thead><tr><th>Distributor</th><th>Leads</th><th>Responded</th><th>Response rate</th><th>Avg response</th><th>Overdue</th><th>Contacted</th><th>Quoted</th><th>Won</th><th>Lost</th><th>Reminders</th></tr></thead>
      <tbody>${weeklyRowHTML(t, true)}${rep.rows.map((r) => weeklyRowHTML(r)).join("")}</tbody></table></div>${repWeeklyHTML(rep.reps)}`;
}

function weeklyShareText(rep) {
  const t = rep.totals;
  const lines = [`*Med-Edge weekly lead report* (${rep.week_start} to ${rep.week_end})`, "",
    `Leads: ${t.received} | Responded: ${t.responded} (${numCell(t.response_rate, "%")}) | Avg response: ${numCell(t.avg_response_hours, " h")}`,
    `Overdue now: ${t.overdue} | Won: ${t.won} | Lost: ${t.lost}${rep.unassigned_enquiries ? ` | No distributor: ${rep.unassigned_enquiries}` : ""}`, ""];
  rep.rows.forEach((r) => lines.push(`*${r.name}*: ${r.received} leads, ${r.responded} responded (${numCell(r.response_rate, "%")}), avg ${numCell(r.avg_response_hours, " h")}, overdue ${r.overdue}, won ${r.won}`));
  const reps = rep.reps;
  if (reps && reps.totals.received) {
    lines.push("", `*Representatives*: ${reps.totals.received} enquiries | Responded: ${reps.totals.responded} (${numCell(reps.totals.response_rate, "%")}) | Avg response: ${numCell(reps.totals.avg_response_hours, " h")} | Overdue now: ${reps.totals.overdue}`);
    reps.rows.filter((r) => r.received).forEach((r) => lines.push(`*${r.name}* (${r.company}): ${r.received} enquiries, ${r.responded} responded, overdue ${r.overdue}, won ${r.won}`));
  }
  return lines.join("\n");
}

function weeklyCsv(rep) {
  const head = ["Distributor", "Leads", "Responded", "Response rate %", "Avg response hours", "Overdue now", "Contacted", "Quoted", "Won", "Lost", "Reminders sent"];
  const body = [rep.totals, ...rep.rows].map((r) => [r.name, r.received, r.responded, r.response_rate ?? "", r.avg_response_hours ?? "", r.overdue, r.contacted, r.quoted, r.won, r.lost, r.reminders]);
  const blocks = [[head, ...body]];
  if (rep.reps) {
    const repHead = ["Representative", "Company", "Enquiries", "Responded", "Response rate %", "Avg response hours", "Overdue now", "Contacted", "Quoted", "Won", "Lost", "Reminders sent"];
    blocks.push([repHead, ...[rep.reps.totals, ...rep.reps.rows].map((r) => [r.name, r.company, r.received, r.responded, r.response_rate ?? "", r.avg_response_hours ?? "", r.overdue, r.contacted, r.quoted, r.won, r.lost, r.reminders])]);
  }
  return blocks.map((rows) => rows.map((row) => row.map(csvCell).join(",")).join("\n")).join("\n\n");
}

function saveBlob(blobUrl, filename) {
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
}

async function loadOverdue(seq) {
  const data = await guarded(() => adminApi.overdueLeads());
  if (!data || stale(seq) || !$("overdue-rows")) return;
  $("overdue-title").textContent = `Overdue distributor leads (${data.count})`;
  $("overdue-sub").textContent = `Leads where the distributor or representative has not responded within ${data.deadline_hours} hours (change this in Site Settings).`;
  $("overdue-rep-title").textContent = `Overdue representative enquiries (${data.rep_count})`;
  $("overdue-rep-rows").innerHTML = data.rep_items.length ? data.rep_items.map((l) => `
    <tr data-lead="${esc(l.id)}" data-testid="overdue-rep-row-${esc(l.reference)}">
      <td><strong>${esc(l.reference)}</strong><br/><span class="cat-count">${dateTime(l.created_at)}</span></td>
      <td>${esc(l.rep_name)}<br/><span class="cat-count">${esc(l.company_name)}</span></td>
      <td>${esc(l.buyer_name)}<br/><span class="cat-count">${esc(l.clinic_or_firm_name)} · ${esc(l.city)} · PIN ${esc(l.delivery_pin_code)}</span></td>
      <td><span class="status-chip status-lost">${Math.floor(l.hours_waiting)} h</span></td>
      <td>${l.reminder_count ? `${l.reminder_count} sent<br/><span class="cat-count">last ${dateTime(l.last_reminder_at)}</span>` : '<span class="cat-count">None yet</span>'}</td>
      <td><button type="button" class="btn btn-whatsapp btn-sm" data-remind-rep data-testid="remind-rep-${esc(l.reference)}">Send reminder on WhatsApp</button></td></tr>`).join("")
    : '<tr><td colspan="6">Nothing overdue. Every representative enquiry has been answered or is still within the deadline.</td></tr>';
  $("overdue-rep-rows").onclick = async (e) => {
    const btn = e.target.closest("[data-remind-rep]");
    if (!btn) return;
    const lead = data.rep_items.find((l) => l.id === btn.closest("[data-lead]").dataset.lead);
    btn.disabled = true;
    const tab = window.open("", "_blank"); // opened first so the browser does not block it
    const res = await guarded(() => adminApi.sendRepReminder(lead.id));
    if (!res) { tab?.close(); btn.disabled = false; return; }
    const url = waLink(res.rep.whatsapp || res.rep.phone, repReminderMessage(lead));
    if (tab) tab.location.href = url; else window.open(url, "_blank");
    toast(`Reminder #${res.lead.reminder_count} recorded for ${res.rep.name}.`);
    loadOverdue(tabSeq);
  };
  $("overdue-rows").innerHTML = data.items.length ? data.items.map((o) => `
    <tr data-order="${esc(o.id)}" data-testid="overdue-row-${esc(o.order_reference_no)}">
      <td><strong>${esc(o.order_reference_no)}</strong><br/><span class="cat-count">${dateTime(o.routed_at || o.created_at)}</span></td>
      <td>${esc(o.distributor_name)}</td>
      <td>${esc(o.buyer_name)}<br/><span class="cat-count">${esc(o.clinic_or_firm_name)} · ${esc(o.city)} · PIN ${esc(o.delivery_pin_code)}</span></td>
      <td><span class="status-chip status-lost">${Math.floor(o.hours_waiting)} h</span></td>
      <td>${o.reminder_count ? `${o.reminder_count} sent<br/><span class="cat-count">last ${dateTime(o.last_reminder_at)}</span>` : '<span class="cat-count">None yet</span>'}</td>
      <td><button type="button" class="btn btn-whatsapp btn-sm" data-remind data-testid="remind-${esc(o.order_reference_no)}">Send reminder on WhatsApp</button></td></tr>`).join("")
    : '<tr><td colspan="6">Nothing overdue. Every routed lead has been answered or is still within the deadline.</td></tr>';
  $("overdue-rows").onclick = async (e) => {
    const btn = e.target.closest("[data-remind]");
    if (!btn) return;
    const order = data.items.find((o) => o.id === btn.closest("[data-order]").dataset.order);
    btn.disabled = true;
    const tab = window.open("", "_blank"); // opened first so the browser does not block it
    const res = await guarded(() => adminApi.sendReminder(order.id));
    if (!res) { tab?.close(); btn.disabled = false; return; }
    const url = waLink(res.distributor.whatsapp_number, reminderMessage(order));
    if (tab) tab.location.href = url; else window.open(url, "_blank");
    toast(`Reminder #${res.order.reminder_count} recorded for ${res.distributor.name}.`);
    loadOverdue(tabSeq);
  };
}

async function loadWeekly(weeksAgo) {
  const seq = tabSeq;
  $("weekly-body").innerHTML = '<p class="muted-text">Loading…</p>';
  const rep = await guarded(() => adminApi.weeklyReport(weeksAgo));
  if (!rep || stale(seq) || !$("weekly-body")) return;
  weeklyData = rep;
  $("weekly-body").innerHTML = weeklyHTML(rep);
  $("weekly-actions").hidden = false;
}

async function renderReportsTab() {
  const seq = tabSeq;
  const dists = await guarded(() => adminApi.distributors());
  if (!dists || stale(seq)) return;
  const today = new Date().toISOString().slice(0, 10);
  content().innerHTML = `
    <div class="admin-panel" data-testid="admin-reports-panel">
      <h2 id="overdue-title">Overdue leads</h2><p class="sub" id="overdue-sub"></p>
      <div class="admin-table-wrap"><table class="admin-table" data-testid="overdue-table">
        <thead><tr><th>Order</th><th>Distributor</th><th>Buyer</th><th>Waiting</th><th>Reminders</th><th></th></tr></thead>
        <tbody id="overdue-rows"><tr><td colspan="6">Loading…</td></tr></tbody></table></div>
      <h3 id="overdue-rep-title" style="margin:20px 0 6px">Overdue representative enquiries</h3>
      <div class="admin-table-wrap"><table class="admin-table" data-testid="overdue-rep-table">
        <thead><tr><th>Enquiry</th><th>Representative</th><th>Buyer</th><th>Waiting</th><th>Reminders</th><th></th></tr></thead>
        <tbody id="overdue-rep-rows"><tr><td colspan="6">Loading…</td></tr></tbody></table></div>
    </div>
    <div class="admin-panel">
      <h2>Weekly lead report</h2>
      <div class="admin-toolbar">
        <select class="admin-filter" id="weekly-choice" data-testid="weekly-week-select">${WEEK_CHOICES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>
        <span id="weekly-actions" hidden>
          <button type="button" class="btn btn-outline btn-sm" id="weekly-csv" data-testid="weekly-csv-btn">Download report (CSV)</button>
          <a class="btn btn-whatsapp btn-sm" id="weekly-share" target="_blank" rel="noopener" data-testid="weekly-share-btn">Share on WhatsApp</a>
        </span>
      </div>
      <div id="weekly-body"></div>
    </div>
    <div class="admin-panel">
      <h2>Export all leads (CSV)</h2>
      <p class="sub">Every order with its distributor, and every enquiry to a representative, with status, response time and reminders. Opens in Excel. Leave the dates empty for everything.</p>
      <div class="admin-toolbar">
        <label class="field" style="min-width:150px"><span>From</span><input type="date" id="export-from" max="${today}" data-testid="export-from-input" /></label>
        <label class="field" style="min-width:150px"><span>To</span><input type="date" id="export-to" max="${today}" data-testid="export-to-input" /></label>
        <select class="admin-filter" id="export-dist" data-testid="export-distributor-select"><option value="">All distributors</option>${dists.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join("")}</select>
        <button type="button" class="btn btn-navy btn-sm" id="export-btn" data-testid="export-leads-btn">Download leads CSV</button>
        <button type="button" class="btn btn-navy btn-sm" id="export-rep-btn" data-testid="export-rep-leads-btn">Download representative enquiries CSV</button>
      </div>
    </div>`;
  loadOverdue(seq);
  loadWeekly(1);
  $("weekly-choice").value = "1";
  $("weekly-choice").addEventListener("change", (e) => loadWeekly(Number(e.target.value)));
  $("weekly-csv").addEventListener("click", () => {
    if (!weeklyData) return;
    saveBlob(URL.createObjectURL(new Blob(["﻿" + weeklyCsv(weeklyData)], { type: "text/csv;charset=utf-8" })), `med-edge-weekly-report-${weeklyData.week_start}.csv`);
  });
  $("weekly-share").addEventListener("click", (e) => {
    if (!weeklyData) return e.preventDefault();
    e.currentTarget.href = `https://wa.me/?text=${encodeURIComponent(weeklyShareText(weeklyData))}`;
  });
  $("export-btn").addEventListener("click", async (e) => {
    const from = $("export-from").value;
    const to = $("export-to").value;
    if (from && to && from > to) return toast("The From date must be before the To date.", true);
    const q = new URLSearchParams();
    if (from) q.set("date_from", from);
    if (to) q.set("date_to", to);
    if ($("export-dist").value) q.set("distributor_id", $("export-dist").value);
    e.currentTarget.disabled = true;
    const url = await guarded(() => fileBlobUrl(`/admin/reports/leads.csv?${q}`));
    e.currentTarget.disabled = false;
    if (url) saveBlob(url, `med-edge-leads-${today}.csv`);
  });
  $("export-rep-btn").addEventListener("click", async (e) => {
    const from = $("export-from").value;
    const to = $("export-to").value;
    if (from && to && from > to) return toast("The From date must be before the To date.", true);
    const q = new URLSearchParams();
    if (from) q.set("date_from", from);
    if (to) q.set("date_to", to);
    e.currentTarget.disabled = true;
    const url = await guarded(() => fileBlobUrl(`/admin/reports/rep-leads.csv?${q}`));
    e.currentTarget.disabled = false;
    if (url) saveBlob(url, `med-edge-rep-enquiries-${today}.csv`);
  });
}

/* ---------- Client reviews approval ---------- */
async function renderReviewsTab(status = "pending") {
  const seq = tabSeq;
  const items = await guarded(() => adminApi.reviews({ status }));
  if (!items || stale(seq)) return;
  content().innerHTML = `
    <div class="admin-panel">
      <h2>Client Reviews</h2><p class="sub">Approve reviews from KYC-verified buyers.</p>
      <div class="admin-toolbar"><select class="admin-filter" id="review-status" data-testid="admin-review-status-filter">
        <option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="">All</option></select></div>
      <div class="admin-table-wrap"><table class="admin-table" data-testid="admin-reviews-table">
        <thead><tr><th>Reviewer</th><th>Rating</th><th>Review</th><th>Status</th><th></th></tr></thead>
        <tbody>${items.map((r) => `<tr data-review="${r.id}" data-testid="admin-review-row-${r.id}"><td><strong>${esc(r.reviewer_name)}</strong>${r.is_sample ? ' <span class="sample-tag">Sample</span>' : ""}<br/><span class="cat-count">${esc(r.hospital_name)} · ${esc(r.city)} · ${formatDate(r.created_at)}</span></td>
          <td>${r.rating} ★</td><td style="max-width:360px">${esc(r.review_text)}</td><td>${statusChip(r.approval_status)}</td>
          <td><div class="row-actions"><button type="button" class="btn btn-teal btn-sm" data-rs="approved" data-testid="admin-review-approve-${r.id}">Approve</button>
          <button type="button" class="btn btn-outline btn-sm" data-rs="rejected" data-testid="admin-review-reject-${r.id}">Reject</button>
          <button type="button" class="btn btn-danger btn-sm" data-rdel data-testid="admin-review-delete-${r.id}">Delete</button></div></td></tr>`).join("") || '<tr><td colspan="5">No reviews here.</td></tr>'}</tbody>
      </table></div>
    </div>`;
  $("review-status").value = status;
  $("review-status").addEventListener("change", (e) => renderReviewsTab(e.target.value));
  content().querySelector("tbody").addEventListener("click", async (e) => {
    const row = e.target.closest("[data-review]");
    if (!row) return;
    const set = e.target.closest("[data-rs]");
    if (set && (await guarded(() => adminApi.reviewStatus(row.dataset.review, set.dataset.rs)))) { toast(`Review ${set.dataset.rs}.`); renderReviewsTab(status); }
    if (e.target.closest("[data-rdel]") && window.confirm("Delete this review?") && (await guarded(() => adminApi.deleteReview(row.dataset.review)))) renderReviewsTab(status);
  });
}

/* ---------- Contact inquiries ---------- */
async function renderInquiriesTab() {
  const seq = tabSeq;
  const data = await guarded(() => adminApi.inquiries());
  if (!data || stale(seq)) return;
  content().innerHTML = `
    <div class="admin-panel">
      <h2>Contact Inquiries</h2><p class="sub">Hospital / Supplier Inquiry Form submissions from /contact.</p>
      <div class="admin-table-wrap"><table class="admin-table" data-testid="admin-inquiries-table">
        <thead><tr><th>Received</th><th>From</th><th>Type</th><th>Contact</th><th>Message</th><th>Status</th></tr></thead>
        <tbody>${data.items.map((q) => `<tr data-testid="admin-inquiry-row-${q.id}"><td>${formatDate(q.created_at)}</td><td><strong>${esc(q.name)}</strong><br/><span class="cat-count">${esc(q.organization)}${q.city ? ` · ${esc(q.city)}` : ""}</span></td>
          <td>${q.inquiry_type === "hospital" ? "Hospital" : "Supplier"}</td><td><a href="tel:${esc(q.phone)}">${esc(q.phone)}</a>${q.email ? `<br/><span class="cat-count">${esc(q.email)}</span>` : ""}</td>
          <td style="max-width:360px">${esc(q.message)}</td>
          <td><select class="admin-filter" data-inq="${q.id}" data-testid="admin-inquiry-status-${q.id}"><option value="new" ${q.status === "new" ? "selected" : ""}>New</option><option value="resolved" ${q.status === "resolved" ? "selected" : ""}>Resolved</option></select></td></tr>`).join("") || '<tr><td colspan="6">No inquiries yet.</td></tr>'}</tbody>
      </table></div>
    </div>`;
  content().querySelector("tbody").addEventListener("change", async (e) => {
    const sel = e.target.closest("[data-inq]");
    if (sel && (await guarded(() => adminApi.inquiryStatus(sel.dataset.inq, sel.value)))) toast("Status updated.");
  });
}


function showTab(id, product = null) {
  tabSeq += 1;
  root().querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("is-active", b.dataset.tab === id));
  root().querySelector('[data-tab="form"]').textContent = product ? "Edit Product" : "Add Product";
  RENDERERS[id](product);
}

/** True if the user switched tabs while an async render was waiting. */
const stale = (seq) => seq !== tabSeq || !content();

async function loadDatalists() {
  const f = await publicApi.filters().catch(() => ({ companies: [], categories: [] }));
  if (!$("dl-companies")) return;
  const opts = (arr) => arr.map((v) => `<option value="${esc(v)}"></option>`).join("");
  $("dl-companies").innerHTML = opts(f.companies);
  $("dl-mains").innerHTML = opts(f.categories.map((c) => c.name));
  $("dl-subs").innerHTML = opts([...new Set(f.categories.flatMap((c) => c.sub_categories))]);
}

function pagerHTML(data, prefix) {
  return data.pages > 1 ? `
    <button type="button" data-p="${data.page - 1}" ${data.page <= 1 ? "disabled" : ""} data-testid="${prefix}-prev-btn">&lsaquo; Prev</button>
    <span class="cat-count">Page ${data.page} of ${data.pages} · ${data.total}</span>
    <button type="button" data-p="${data.page + 1}" ${data.page >= data.pages ? "disabled" : ""} data-testid="${prefix}-next-btn">Next &rsaquo;</button>` : `<span class="cat-count">${data.total} total</span>`;
}

function bindPager(nav, state, reload) {
  nav.onclick = (e) => {
    const b = e.target.closest("[data-p]");
    if (b && !b.disabled) { state.page = Number(b.dataset.p); reload(); }
  };
}

/* ---------- Products tab ---------- */
function renderProductsTab() {
  content().innerHTML = `
    <div class="admin-panel">
      <h2>Products</h2><p class="sub">Search, edit or delete catalog products.</p>
      <div class="admin-toolbar">
        <label class="field"><input type="search" id="admin-search" placeholder="Search by name, company or category…" value="${esc(listState.q)}" data-testid="admin-product-search-input" /></label>
        <button type="button" class="btn btn-teal" id="admin-add-btn" data-testid="admin-add-product-btn">+ Add Product</button>
      </div>
      <div class="admin-table-wrap"><table class="admin-table" data-testid="admin-products-table">
        <thead><tr><th></th><th>Product</th><th>Company</th><th>Category</th><th>Availability</th><th>MRP</th><th>Supply</th><th>GST</th><th></th></tr></thead>
        <tbody id="admin-rows"><tr><td colspan="9">Loading…</td></tr></tbody>
      </table></div>
      <nav class="pagination" id="admin-pagination"></nav>
    </div>`;
  $("admin-search").addEventListener("input", debounce((e) => { listState.q = e.target.value.trim(); listState.page = 1; loadRows(); }, 250));
  $("admin-add-btn").addEventListener("click", () => showTab("form"));
  $("admin-rows").addEventListener("click", onRowAction);
  $("admin-rows").addEventListener("change", async (e) => {  // quick change of the availability sign from the list
    const sel = e.target.closest("[data-avail]");
    const product = sel && rowItems.find((p) => p.id === sel.dataset.avail);
    if (!product) return;
    sel.disabled = true;
    const done = await guarded(() => adminApi.update(product.id, { ...product, availability: sel.value }));
    sel.disabled = false;
    if (done) { product.availability = sel.value; toast("Availability updated."); } else sel.value = product.availability || "available";
  });
  loadRows();
}

let rowItems = [];

async function loadRows() {
  const seq = tabSeq;
  const data = await guarded(() => adminApi.list({ q: listState.q, page: listState.page, page_size: 25 }));
  if (!data || stale(seq) || !$("admin-rows")) return;
  rowItems = data.items;
  $("admin-rows").innerHTML = data.items.length ? data.items.map((p) => `
    <tr data-testid="admin-row-${p.id}">
      <td><img src="${esc(imgSrc(p.image_url_1))}" alt="" onerror="this.onerror=null;this.src='/images/placeholder.svg'" /></td>
      <td><strong>${esc(p.product_name)}</strong></td><td>${esc(p.company_name)}</td>
      <td>${esc(p.main_category)} › ${esc(p.sub_category)}</td>
      <td><select class="avail-select avail-${esc(p.availability || "available")}" data-avail="${esc(p.id)}" aria-label="Availability of ${esc(p.product_name)}" data-testid="admin-availability-${esc(p.id)}">${AVAILABILITY_OPTIONS.map(([v, l]) => `<option value="${v}" ${(p.availability || "available") === v ? "selected" : ""}>${l}</option>`).join("")}</select></td>
      <td>${formatINR(p.mrp_price)}</td><td>${formatINR(p.supply_price)}</td><td>${p.tax_percentage}%</td>
      <td><div class="row-actions">
        <button type="button" class="btn btn-outline btn-sm" data-edit="${p.id}" data-testid="admin-edit-btn-${p.id}">Edit</button>
        <button type="button" class="btn btn-danger btn-sm" data-delete="${p.id}" data-name="${esc(p.product_name)}" data-testid="admin-delete-btn-${p.id}">Delete</button>
      </div></td>
    </tr>`).join("") : '<tr><td colspan="9">No products found.</td></tr>';
  $("admin-pagination").innerHTML = pagerHTML(data, "admin");
  bindPager($("admin-pagination"), listState, loadRows);
}

async function onRowAction(e) {
  const edit = e.target.closest("[data-edit]");
  const del = e.target.closest("[data-delete]");
  if (edit) {
    const product = await guarded(() => adminApi.get(edit.dataset.edit));
    if (product) showTab("form", product);
  } else if (del && window.confirm(`Delete “${del.dataset.name}”? This cannot be undone.`)) {
    if (await guarded(() => adminApi.remove(del.dataset.delete))) {
      toast("Product deleted.");
      loadRows();
    }
  }
}

/* ---------- Add / edit product tab ---------- */
function fieldHTML(f, product) {
  if (f.section) return `<p class="section-label">${esc(f.section)}</p>`;
  const value = product ? product[f.name] : f.name === "tax_percentage" ? 12 : "";
  const tid = `admin-field-${f.name}`;
  if (f.type === "checkbox") {
    return `<label class="field check-field field-full"><input type="checkbox" name="${f.name}" ${value ? "checked" : ""} data-testid="${tid}" /> ${esc(f.label)}</label>`;
  }
  const cls = `field ${f.full ? "field-full" : ""}`;
  if (f.type === "select") {
    const current = value || f.options[0][0];
    return `<label class="${cls}"><span>${esc(f.label)}</span><select name="${f.name}" data-testid="${tid}">${f.options.map(([v, l]) => `<option value="${esc(v)}" ${current === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
  }
  if (f.type === "textarea") {
    return `<label class="${cls}"><span>${esc(f.label)}</span><textarea name="${f.name}" rows="${f.full ? 4 : 3}" data-testid="${tid}">${esc(value ?? "")}</textarea></label>`;
  }
  const type = f.type === "number" ? 'type="number" min="0" step="0.01"' : 'type="text"';
  return `<label class="${cls}"><span>${esc(f.label)}</span><input ${type} name="${f.name}" value="${esc(value ?? "")}" ${f.required ? "required" : ""} ${f.list ? `list="${f.list}"` : ""} data-testid="${tid}" /></label>`;
}

function renderFormTab(product) {
  content().innerHTML = `
    <form class="admin-panel" id="product-form" data-testid="admin-product-form" novalidate>
      <h2>${product ? "Edit Product" : "Add Product"}</h2>
      <p class="sub">${product ? esc(product.product_name) : "Fill in the details. Fields marked * are required."}</p>
      <div class="admin-form-grid">${PRODUCT_FIELDS.map((f) => fieldHTML(f, product)).join("")}</div>
      <p class="form-error" id="product-form-error" data-testid="admin-product-form-error" hidden></p>
      <div class="form-actions">
        <button type="button" class="btn btn-outline" id="product-form-cancel" data-testid="admin-product-cancel-btn">Cancel</button>
        <button type="submit" class="btn btn-navy" data-testid="admin-product-save-btn">${product ? "Save Changes" : "Add Product"}</button>
      </div>
    </form>`;
  $("product-form-cancel").addEventListener("click", () => showTab("products"));
  $("product-form").addEventListener("submit", (e) => saveProduct(e, product));
}

function readProductForm(form) {
  const body = {};
  PRODUCT_FIELDS.filter((f) => f.name).forEach((f) => {
    const el = form.elements[f.name];
    if (f.type === "checkbox") body[f.name] = el.checked;
    else if (f.type === "number") body[f.name] = el.value === "" ? 0 : Number(el.value);
    else body[f.name] = el.value.trim();
  });
  return body;
}

async function saveProduct(e, product) {
  e.preventDefault();
  const body = readProductForm(e.target);
  const errEl = $("product-form-error");
  const missing = PRODUCT_FIELDS.filter((f) => f.required && !body[f.name]).map((f) => f.label.replace(" *", ""));
  let error = missing.length ? `Required: ${missing.join(", ")}` : "";
  if (!error && body.comparison_specs_json) {
    try { JSON.parse(body.comparison_specs_json); } catch { error = "Comparison Specs must be valid JSON (or leave it empty)."; }
  }
  errEl.textContent = error;
  errEl.hidden = !error;
  if (error) return;
  try {
    if (product) await adminApi.update(product.id, body);
    else await adminApi.create(body);
    toast(product ? "Product updated." : "Product added.");
    loadDatalists();
    showTab("products");
  } catch (err) {
    if (err.status === 401 || err.status === 403) return logout("Please log in with an admin account.");
    errEl.textContent = err.message;
    errEl.hidden = false;
  }
}

/* ---------- CSV tab ---------- */
function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadSampleCsv() {
  const samples = [
    { product_name: "Vicryl 1 Absorbable Suture 90cm", company_name: "Ethicon", main_category: "Surgical Sutures", sub_category: "Absorbable Sutures", is_company_authenticated: "true", availability: "Available", mrp_price: 5200, supply_price: 3900, tax_percentage: 12, image_url_1: "https://example.com/vicryl.jpg", brief_info: "Braided absorbable suture, box of 12.", full_specifications: "Size: USP 1\nLength: 90 cm", supplier_contact_details: "Sales desk" },
    { product_name: "Mayo Scissors Straight 170mm", company_name: "Aesculap", main_category: "Surgical Instruments", sub_category: "Surgical Scissors", is_company_authenticated: "false", availability: "Available on order", mrp_price: 4100, supply_price: 3000, tax_percentage: 12, brief_info: "Stainless steel straight scissors." },
  ];
  const lines = [CSV_COLUMNS.join(","), ...samples.map((row) => CSV_COLUMNS.map((c) => csvCell(row[c])).join(","))];
  const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "med-edge-sample-products.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}

function renderCsvTab() {
  content().innerHTML = `
    <div class="admin-panel">
      <h2>CSV Bulk Upload</h2>
      <p class="sub">Add hundreds of products at once. Leave <b>id</b> empty for new products; fill it to update an existing product.</p>
      <div class="csv-drop">
        <button type="button" class="btn btn-outline" id="csv-sample" data-testid="download-sample-csv-btn">Download Sample CSV</button>
        <input type="file" id="csv-file" accept=".csv,text/csv" data-testid="csv-file-input" />
        <button type="button" class="btn btn-navy" id="csv-upload" data-testid="csv-upload-btn">Upload CSV</button>
      </div>
      <div id="csv-result" data-testid="csv-upload-result"></div>
      <p class="csv-cols" style="margin-top:20px">${CSV_COLUMNS.join(", ")}</p>
    </div>`;
  $("csv-sample").addEventListener("click", downloadSampleCsv);
  $("csv-upload").addEventListener("click", async (e) => {
    const file = $("csv-file").files[0];
    if (!file) return toast("Choose a CSV file first.", true);
    e.target.disabled = true;
    const res = await guarded(() => adminApi.uploadCsv(file));
    e.target.disabled = false;
    if (!res || !$("csv-result")) return;
    $("csv-result").innerHTML = `
      <div class="csv-result"><b>${res.inserted}</b> added · <b>${res.updated}</b> updated · <b>${res.error_count}</b> rows skipped
      ${res.errors.length ? `<ul>${res.errors.map((er) => `<li>Row ${er.row}: ${esc(er.error)}</li>`).join("")}</ul>` : ""}</div>`;
    loadDatalists();
  });
}

/* ---------- Orders approval & client ledgers ---------- */
const statusChip = (s) => `<span class="status-chip status-${esc(s)}">${esc(s.replace("_", " "))}</span>`;

/** wa.me link to a buyer; 10-digit numbers are treated as Indian (+91). */
function waLink(phone, text) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 10) digits = `91${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function orderMessage(o) {
  const ok = o.approval_status === "approved";
  return [
    `Hello ${o.buyer_name},`,
    `Your Med-Edge order *${o.order_reference_no}* has been *${ok ? "APPROVED" : "REJECTED"}*.`,
    `Items: ${o.items_json.length} products, Total Qty ${o.total_quantity}`,
    ok ? `Order Value: ${formatINR(o.total_amount)} (added to your ledger)` : "",
    o.admin_note ? `${ok ? "Note" : "Reason"}: ${o.admin_note}` : "",
    ok ? "Thank you for ordering with Med-Edge." : "Please contact us if you have any questions.",
  ].filter(Boolean).join("\n");
}

function kycMessage(u) {
  const proof = u.kyc_proof_label || "documents";
  if (u.kyc_status === "verified") return `Hello ${u.full_name},\nYour Med-Edge KYC (${proof}) is *VERIFIED*.\nYou can now unlock Med-Edge Pro: ${window.location.origin}/pricing`;
  if (u.kyc_status === "rejected") return `Hello ${u.full_name},\nYour Med-Edge KYC (${proof}) was *NOT APPROVED*.\nReason: ${u.admin_remarks || "-"}\nPlease resubmit from your account: ${window.location.origin}/account`;
  return `Hello ${u.full_name},\nWe have received your Med-Edge KYC (${proof}). It is *UNDER REVIEW*; we will update you shortly.`;
}

const notifyBtn = (href, testid, label = "Notify Buyer via WhatsApp") => `<a class="btn btn-whatsapp btn-sm" href="${esc(href)}" target="_blank" rel="noopener" data-testid="${testid}">${esc(label)}</a>`;

function notifyPanel(id, text, href, testid, label) {
  $(id).innerHTML = `<div class="notify-panel" data-testid="${testid}-panel"><span>${esc(text)}</span>${notifyBtn(href, testid, label)}<button type="button" class="banner-x" data-dismiss-banner aria-label="Close" data-testid="${testid}-close">&times;</button></div>`;
}

/** Itemised order text for a distributor (no prices: supply prices stay private). */
function distributorMessage(o) {
  const lines = [
    `*Order Ref: ${o.order_reference_no}*`, "*New Order Inquiry - Med-Edge*", "",
    `*Buyer:* ${o.buyer_name}`, `*Clinic/Hospital/Firm:* ${o.clinic_or_firm_name}`, `*City:* ${o.city}`,
    `*Delivery PIN:* ${o.delivery_pin_code}`, `*Phone:* ${o.phone}`, "",
    `*Items (${o.items_json.length} products, Total Qty: ${o.total_quantity})*`,
  ];
  o.items_json.forEach((i, n) => {
    lines.push(`${n + 1}. ${i.product_name}`, `   Company: ${i.company_name} | Sub-category: ${i.sub_category}`, `   Qty: ${i.quantity}`);
  });
  if (o.notes) lines.push("", `*Delivery Notes:* ${o.notes}`);
  lines.push("", "Please confirm availability and supply rates.");
  return lines.join("\n");
}

const dateTime = (iso) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
const EVENT_LABELS = { created: "Order placed", routed: "Sent to distributor", assigned: "Assigned by admin", unassigned: "Waiting for distributor", reminder: "Reminder sent" };
const eventLabel = (e) => (e.event.startsWith("status:") ? `Marked ${e.event.slice(7)}` : EVENT_LABELS[e.event] || e.event);

/** Audit trail of a lead: who did what, when. */
const historyHTML = (o) => (o.lead_history?.length
  ? `<details class="lead-details"><summary>Lead history (${o.lead_history.length})</summary><ul class="lead-history">${[...o.lead_history].reverse().map((e) => `<li><span>${dateTime(e.at)}</span> <strong>${esc(eventLabel(e))}</strong> <em>${esc(e.by)}</em>${e.detail ? ` — ${esc(e.detail)}` : ""}</li>`).join("")}</ul></details>`
  : "");

const routingCell = (o) => o.routing_status === "routed"
  ? `<span class="cat-count">PIN ${esc(o.delivery_pin_code)} · Distributor: <strong>${esc(o.distributor_name)}</strong></span><br/>${statusChip(o.lead_status)}${o.lead_note ? ` <span class="cat-count">${esc(o.lead_note)}</span>` : ""}${o.first_response_at ? "" : ` <span class="cat-count">No response yet · sent ${dateTime(o.routed_at)}</span>`}${historyHTML(o)}`
  : o.routing_status === "unassigned"
    ? `<span class="status-chip status-pending_approval">No distributor</span> <span class="cat-count">PIN ${esc(o.delivery_pin_code)}</span>${historyHTML(o)}`
    : '<span class="cat-count">Placed before PIN routing</span>';

function renderOrdersTab() {
  content().innerHTML = `
    <div class="admin-panel">
      <h2>Order Approval &amp; Ledger Management</h2>
      <p class="sub">Only approved orders count in a client's ledger and scheme targets. Values are Supply Price + GST.</p>
      <div class="admin-toolbar">
        <select class="admin-filter" id="order-status" data-testid="admin-order-status-filter">
          <option value="pending_approval">Pending approval</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="">All orders</option>
        </select>
        <select class="admin-filter" id="order-routing" data-testid="admin-order-routing-filter">
          <option value="">All routing</option><option value="unassigned">Unassigned PIN (needs distributor)</option><option value="routed">Routed to distributor</option><option value="legacy">Before PIN routing</option>
        </select>
        <select class="admin-filter" id="order-lead" data-testid="admin-order-lead-filter">
          <option value="">All lead statuses</option><option value="new">New (no response)</option><option value="contacted">Contacted</option><option value="quoted">Quoted</option><option value="won">Won</option><option value="lost">Lost</option>
        </select>
        <label class="field"><input type="search" id="order-search" placeholder="Search order ref (MED-1001)…" value="${esc(orderState.q)}" data-testid="admin-order-search-input" /></label>
      </div>
      <div id="order-notify"></div>
      <div class="admin-table-wrap"><table class="admin-table" data-testid="admin-orders-table">
        <thead><tr><th>Ref</th><th>Placed</th><th>Buyer</th><th>Products</th><th>Qty</th><th>Value</th><th>Status</th><th>Note / Actions</th></tr></thead>
        <tbody id="order-rows"><tr><td colspan="8">Loading…</td></tr></tbody>
      </table></div>
      <nav class="pagination" id="order-pagination"></nav>
    </div>
    <div id="client-ledger"></div>`;
  $("order-status").value = orderState.status;
  $("order-status").addEventListener("change", (e) => { orderState.status = e.target.value; orderState.page = 1; loadOrders(); });
  $("order-lead").value = orderState.lead;
  $("order-lead").addEventListener("change", (e) => { orderState.lead = e.target.value; orderState.page = 1; loadOrders(); });
  $("order-routing").value = orderState.routing;
  $("order-routing").addEventListener("change", (e) => { orderState.routing = e.target.value; orderState.page = 1; loadOrders(); });
  $("order-search").addEventListener("input", debounce((e) => { orderState.q = e.target.value.trim(); orderState.page = 1; loadOrders(); }, 250));
  $("order-rows").addEventListener("click", onOrderAction);
  loadOrders();
}

async function loadOrders() {
  const seq = tabSeq;
  const [data, dists] = await Promise.all([
    guarded(() => adminApi.orders({ status: orderState.status, routing: orderState.routing, lead: orderState.lead, q: orderState.q, page: orderState.page })),
    guarded(() => adminApi.distributors()),
  ]);
  if (!data || stale(seq) || !$("order-rows")) return;
  distributorList = dists || distributorList;
  const activeOptions = distributorList.filter((d) => d.status === "active").map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join("");
  $("order-rows").innerHTML = data.items.length ? data.items.map((o) => `
    <tr data-order="${o.id}" data-testid="admin-order-row-${esc(o.order_reference_no)}">
      <td><strong>${esc(o.order_reference_no)}</strong></td>
      <td>${formatDate(o.created_at)}</td>
      <td>${esc(o.buyer_name)}<br/><span class="cat-count">${esc(o.clinic_or_firm_name)} · ${esc(o.city)} · ${esc(o.phone)}</span>
        <br/>${routingCell(o)}
        ${o.user_id ? `<br/><button type="button" class="ot-remove" style="color:var(--teal-700)" data-ledger="${o.user_id}" data-testid="admin-view-ledger-${esc(o.order_reference_no)}">View client ledger</button>` : '<br/><span class="cat-count">Guest (no account)</span>'}</td>
      <td><ul class="ledger-items">${o.items_json.map((i) => `<li>${esc(i.product_name)} <span>× ${i.quantity} @ ${formatINR(i.unit_price)}</span></li>`).join("")}</ul></td>
      <td>${o.total_quantity}</td><td><strong>${formatINR(o.total_amount)}</strong></td>
      <td>${statusChip(o.approval_status)}</td>
      <td>${o.routing_status === "unassigned" ? `
        <div class="row-actions" style="justify-content:flex-start;margin-bottom:8px">
          <select class="admin-filter" data-assign-select data-testid="admin-assign-select-${esc(o.order_reference_no)}"><option value="">Assign distributor…</option>${activeOptions}</select>
          <button type="button" class="btn btn-navy btn-sm" data-assign data-testid="admin-assign-${esc(o.order_reference_no)}">Assign</button>
        </div>` : ""}${o.approval_status === "pending_approval" ? `
        <input class="inline-note" placeholder="Note (optional)" data-note data-testid="admin-order-note-${esc(o.order_reference_no)}" />
        <div class="row-actions" style="justify-content:flex-start;margin-top:6px">
          <button type="button" class="btn btn-teal btn-sm" data-approve data-testid="admin-approve-${esc(o.order_reference_no)}">Approve</button>
          <button type="button" class="btn btn-danger btn-sm" data-reject data-testid="admin-reject-${esc(o.order_reference_no)}">Reject</button>
        </div>` : `<span class="cat-count">${esc(o.admin_note) || "—"}${o.approved_at ? `<br/>Approved ${formatDate(o.approved_at)}` : ""}</span><div style="margin-top:6px">${notifyBtn(waLink(o.phone, orderMessage(o)), `admin-notify-order-${esc(o.order_reference_no)}`)}</div>`}</td>
    </tr>`).join("") : '<tr><td colspan="8">No orders here.</td></tr>';
  $("order-pagination").innerHTML = pagerHTML(data, "orders");
  bindPager($("order-pagination"), orderState, loadOrders);
}

async function onOrderAction(e) {
  const row = e.target.closest("[data-order]");
  if (!row) return;
  const ledgerBtn = e.target.closest("[data-ledger]");
  if (ledgerBtn) return showClientLedger(ledgerBtn.dataset.ledger);
  if (e.target.closest("[data-assign]")) {
    const distributorId = row.querySelector("[data-assign-select]").value;
    if (!distributorId) return toast("Choose a distributor first.", true);
    const res = await guarded(() => adminApi.assignDistributor(row.dataset.order, distributorId));
    if (res) {
      toast(`Order ${res.order.order_reference_no} assigned to ${res.distributor.name}.`);
      notifyPanel("order-notify", `Order ${res.order.order_reference_no} assigned to ${res.distributor.name}. Send them the order on WhatsApp.`,
        waLink(res.distributor.whatsapp_number, distributorMessage(res.order)), "admin-forward-order", "Send to Distributor via WhatsApp");
      loadOrders();
    }
    return;
  }
  const approve = e.target.closest("[data-approve]");
  const reject = e.target.closest("[data-reject]");
  if (!approve && !reject) return;
  const note = row.querySelector("[data-note]").value.trim();
  const res = await guarded(() => (approve ? adminApi.approveOrder : adminApi.rejectOrder)(row.dataset.order, note));
  if (res) {
    toast(`Order ${res.order_reference_no} ${approve ? "approved" : "rejected"}.`);
    notifyPanel("order-notify", `Order ${res.order_reference_no} ${approve ? "approved" : "rejected"}. The buyer sees an alert on their dashboard.`,
      waLink(res.phone, orderMessage(res)), "admin-notify-latest-order");
    loadOrders();
  }
}

async function showClientLedger(userId) {
  const seq = tabSeq;
  const data = await guarded(() => adminApi.ledger(userId));
  const box = $("client-ledger");
  if (!data || stale(seq) || !box) return;
  box.innerHTML = `
    <div class="admin-panel" data-testid="admin-client-ledger">
      <div class="ledger-head"><div><h2>${esc(data.user.full_name)} — Client Ledger</h2>
        <p class="sub" style="margin:0">${esc(data.user.clinic_or_firm_name)} · ${esc(data.user.email)} · ${esc(data.user.phone)}</p></div>
        <button type="button" class="btn btn-outline btn-sm" id="close-ledger" data-testid="admin-close-ledger-btn">Close</button></div>
      ${ledgerHTML(data)}
    </div>`;
  bindPrint(box);
  $("close-ledger").addEventListener("click", () => (box.innerHTML = ""));
  box.scrollIntoView({ behavior: "smooth" });
}

/* ---------- KYC verification ---------- */
const DOC_FIELDS = [["drug_license_url", "Drug License"], ["gst_doc_url", "GST"], ["ima_reg_url", "MCI / Student ID"]];

function renderKycTab() {
  content().innerHTML = `
    <div class="admin-panel">
      <h2>KYC Verification</h2><p class="sub">Preview the documents, then approve or reject. Rejected buyers can re-upload.</p>
      <div class="admin-toolbar">
        <select class="admin-filter" id="kyc-status" data-testid="admin-kyc-status-filter">
          <option value="pending">Pending</option><option value="verified">Verified</option><option value="rejected">Rejected</option><option value="">All buyers</option>
        </select>
        <label class="field"><input type="search" id="kyc-search" placeholder="Search name, email, firm, phone…" value="${esc(kycState.q)}" data-testid="admin-kyc-search-input" /></label>
      </div>
      <div id="kyc-notify"></div>
      <div class="admin-table-wrap"><table class="admin-table" data-testid="admin-kyc-table">
        <thead><tr><th>Buyer</th><th>Firm</th><th>Registered</th><th>Plan</th><th>KYC</th><th>Documents</th><th>Remarks / Actions</th></tr></thead>
        <tbody id="kyc-rows"><tr><td colspan="7">Loading…</td></tr></tbody>
      </table></div>
      <nav class="pagination" id="kyc-pagination"></nav>
    </div>
    <div id="client-ledger"></div>`;
  $("kyc-status").value = kycState.status;
  $("kyc-status").addEventListener("change", (e) => { kycState.status = e.target.value; kycState.page = 1; loadKyc(); });
  $("kyc-search").addEventListener("input", debounce((e) => { kycState.q = e.target.value.trim(); kycState.page = 1; loadKyc(); }, 250));
  $("kyc-rows").addEventListener("click", onKycAction);
  loadKyc();
}

async function loadKyc() {
  const seq = tabSeq;
  const data = await guarded(() => adminApi.users({ kyc_status: kycState.status, q: kycState.q, page: kycState.page }));
  if (!data || stale(seq) || !$("kyc-rows")) return;
  $("kyc-rows").innerHTML = data.items.length ? data.items.map((u) => `
    <tr data-user="${u.id}" data-testid="admin-kyc-row-${u.id}">
      <td><strong>${esc(u.full_name)}</strong><br/><span class="cat-count">${esc(u.email)} · ${esc(u.phone)}</span></td>
      <td>${esc(u.clinic_or_firm_name)}</td><td>${formatDate(u.created_at)}</td>
      <td>${u.is_pro ? `<span class="pro-pill">PRO</span><br/><span class="cat-count">till ${formatDate(u.pro_expires_at)}</span>` : "Free"}</td>
      <td>${u.kyc_submitted ? statusChip(u.kyc_status) : '<span class="cat-count">Not submitted</span>'}</td>
      <td>${u.kyc_proof_label ? `<div class="cat-count" data-testid="admin-kyc-proof-${u.id}"><strong>${esc(u.kyc_proof_label)}</strong>${u.kyc_institution_name ? ` · ${esc(u.kyc_institution_name)}` : ""}${u.kyc_registration_number ? ` · No. ${esc(u.kyc_registration_number)}` : ""}</div>` : ""}<div class="doc-links">${DOC_FIELDS.map(([f, label]) => u[f] ? `<button type="button" class="btn btn-outline btn-sm" data-doc="${esc(u[f])}" data-testid="admin-doc-${f}-${u.id}">${label}</button>` : `<span class="cat-count">${label}: —</span>`).join("")}</div>
        <button type="button" class="ot-remove" style="color:var(--teal-700)" data-ledger="${u.id}" data-testid="admin-kyc-ledger-${u.id}">View ledger</button></td>
      <td>
        <input class="inline-note" placeholder="Remarks (shown to buyer)" value="${esc(u.admin_remarks)}" data-remarks data-testid="admin-kyc-remarks-${u.id}" />
        ${u.kyc_submitted ? `<div class="row-actions" style="justify-content:flex-start;margin-top:6px">
          <button type="button" class="btn btn-teal btn-sm" data-kyc="verified" data-testid="admin-kyc-approve-${u.id}">Approve</button>
          <button type="button" class="btn btn-danger btn-sm" data-kyc="rejected" data-testid="admin-kyc-reject-${u.id}">Reject</button>
        </div>` : '<div class="cat-count" style="margin-top:6px">Waiting for the buyer to submit KYC</div>'}
        ${u.kyc_submitted ? `<div style="margin-top:6px">${notifyBtn(waLink(u.phone, kycMessage(u)), `admin-notify-kyc-${u.id}`, u.kyc_status === "pending" ? "Acknowledge on WhatsApp" : "Notify Buyer via WhatsApp")}</div>` : ""}
      </td>
    </tr>`).join("") : '<tr><td colspan="7">No buyers here.</td></tr>';
  $("kyc-pagination").innerHTML = pagerHTML(data, "kyc");
  bindPager($("kyc-pagination"), kycState, loadKyc);
}

async function openDoc(path) {
  const tab = window.open("", "_blank");
  try {
    const url = await fileBlobUrl(path);
    if (tab) tab.location.href = url;
    else window.location.href = url;
  } catch (err) {
    if (tab) tab.close();
    toast(err.message, true);
  }
}

async function onKycAction(e) {
  const row = e.target.closest("[data-user]");
  if (!row) return;
  const doc = e.target.closest("[data-doc]");
  if (doc) return openDoc(doc.dataset.doc);
  const ledgerBtn = e.target.closest("[data-ledger]");
  if (ledgerBtn) return showClientLedger(ledgerBtn.dataset.ledger);
  const decide = e.target.closest("[data-kyc]");
  if (!decide) return;
  const remarks = row.querySelector("[data-remarks]").value.trim();
  if (decide.dataset.kyc === "rejected" && !remarks) return toast("Please add a remark so the buyer knows what to fix.", true);
  const res = await guarded(() => adminApi.decideKyc(row.dataset.user, decide.dataset.kyc, remarks));
  if (res) {
    toast(`KYC ${res.kyc_status} for ${res.full_name}.`);
    notifyPanel("kyc-notify", `KYC ${res.kyc_status} for ${res.full_name}. The buyer sees an alert on their dashboard.`,
      res.whatsapp_link || waLink(res.phone, kycMessage(res)), "admin-notify-latest-kyc");
    loadKyc();
  }
}

/* ---------- Sample requisitions ---------- */
function renderSamplesTab() {
  content().innerHTML = `
    <div class="admin-panel">
      <h2>Sample Requisitions</h2><p class="sub">Trial sample requests from Pro members.</p>
      <div class="admin-table-wrap"><table class="admin-table" data-testid="admin-samples-table">
        <thead><tr><th>Requested</th><th>Product</th><th>Hospital</th><th>Buyer</th><th>Qty</th><th>Remarks</th><th>Status</th></tr></thead>
        <tbody id="sample-rows"><tr><td colspan="7">Loading…</td></tr></tbody>
      </table></div>
    </div>`;
  $("sample-rows").addEventListener("change", async (e) => {
    const sel = e.target.closest("[data-sample]");
    if (sel && (await guarded(() => adminApi.sampleStatus(sel.dataset.sample, sel.value)))) toast("Status updated.");
  });
  loadSamples();
}

async function loadSamples() {
  const seq = tabSeq;
  const data = await guarded(() => adminApi.samples({ page: 1, page_size: 100 }));
  if (!data || stale(seq) || !$("sample-rows")) return;
  $("sample-rows").innerHTML = data.items.length ? data.items.map((s) => `
    <tr data-testid="admin-sample-row-${s.id}">
      <td>${formatDate(s.created_at)}</td><td><a href="/product-detail?id=${esc(s.product_id)}" target="_blank" rel="noopener">${esc(s.product_name)}</a></td>
      <td>${esc(s.hospital_name)}</td><td>${esc(s.buyer_name)}<br/><span class="cat-count">${esc(s.phone)}</span></td>
      <td>${s.required_qty}</td><td>${esc(s.remarks) || "—"}</td>
      <td><select class="admin-filter" data-sample="${s.id}" data-testid="admin-sample-status-${s.id}">
        <option value="pending" ${s.status === "pending" ? "selected" : ""}>Pending</option>
        <option value="dispatched" ${s.status === "dispatched" ? "selected" : ""}>Dispatched</option>
      </select></td>
    </tr>`).join("") : '<tr><td colspan="7">No sample requests yet.</td></tr>';
}

/* ---------- Scheme + site settings ---------- */
async function settingsForm(title, sub, fieldsHtml, testid, read) {
  const seq = tabSeq;
  const s = await guarded(() => publicApi.settings());
  if (!s || stale(seq)) return;
  content().innerHTML = `
    <form class="admin-panel" id="settings-form" data-testid="${testid}">
      <h2>${title}</h2><p class="sub">${sub}</p>
      <div class="admin-form-grid">${fieldsHtml(s)}</div>
      <div class="form-actions"><button type="submit" class="btn btn-navy" data-testid="settings-save-btn">Save Settings</button></div>
    </form>`;
  const form = $("settings-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (await guarded(() => adminApi.saveSettings(read(form)))) toast("Settings saved.");
  });
  return form;
}

function renderSchemeTab() {
  settingsForm("Scheme Settings", "Long-term business scheme shown on every client's account page.", (s) => `
    <label class="field field-full"><span>Active Scheme Title</span><input name="active_scheme_title" value="${esc(s.active_scheme_title)}" maxlength="150" data-testid="settings-scheme-title-input" /></label>
    <label class="field"><span>Target Volume Amount (₹)</span><input name="target_volume_amount" type="number" min="0" step="1" value="${s.target_volume_amount}" data-testid="settings-target-volume-input" /></label>
    <label class="field"><span>Target Order Sequence Count</span><input name="target_order_sequence_count" type="number" min="0" step="1" value="${s.target_order_sequence_count}" data-testid="settings-target-orders-input" /></label>`,
  "admin-scheme-form", (f) => ({
    active_scheme_title: f.elements.active_scheme_title.value.trim(),
    target_volume_amount: Number(f.elements.target_volume_amount.value || 0),
    target_order_sequence_count: parseInt(f.elements.target_order_sequence_count.value || "0", 10),
  }));
}

async function renderSettingsTab() {
  const form = await settingsForm("Site Settings", "Contact numbers, banner image and Pro plan pricing.", (s) => `
    <label class="field"><span>WhatsApp Order Number (with country code)</span><input name="whatsapp_order_number" value="${esc(s.whatsapp_order_number)}" required data-testid="settings-whatsapp-input" /></label>
    <label class="field"><span>Shop Phone Number (Call Now button)</span><input name="shop_phone_number" value="${esc(s.shop_phone_number)}" required data-testid="settings-phone-input" /></label>
    <label class="field field-full"><span>Hero Background Image URL</span><input name="hero_bg_image_url" value="${esc(s.hero_bg_image_url)}" data-testid="settings-hero-input" />
      <div class="settings-preview" id="hero-preview" style="background-image:url('${esc(imgSrc(s.hero_bg_image_url))}')"></div></label>
    <p class="section-label">Distributor leads</p>
    <label class="field"><span>Distributor response deadline (hours)</span><input name="lead_response_hours" type="number" min="1" max="168" step="1" value="${s.lead_response_hours ?? 6}" data-testid="settings-lead-hours-input" /></label>
    <p class="section-label">Sales point and map (the Find Sales Point button and the Contact page)</p>
    <label class="field"><span>Sales point name</span><input name="sales_point_name" maxlength="120" value="${esc(s.sales_point_name)}" data-testid="settings-sp-name-input" /></label>
    <label class="field field-full"><span>Address</span><input name="sales_point_address" maxlength="400" value="${esc(s.sales_point_address)}" data-testid="settings-sp-address-input" /></label>
    <label class="field field-full"><span>"Get directions" link (a Google Maps link starting with https://)</span><input name="sales_point_directions_url" maxlength="1000" value="${esc(s.sales_point_directions_url)}" data-testid="settings-sp-directions-input" /></label>
    <label class="field field-full"><span>Contact page map: in Google Maps choose Share > Embed a map, then paste the link inside src="..." here</span><input name="map_embed_url" maxlength="1500" value="${esc(s.map_embed_url)}" data-testid="settings-sp-embed-input" /></label>
    <label class="field field-full"><span>Picture showing the way to the sales point (optional link). When set, it replaces the drawn map.</span><input name="sales_point_image_url" maxlength="1000" value="${esc(s.sales_point_image_url)}" data-testid="settings-sp-image-input" /></label>
    <p class="section-label">Pro subscription plans (a plan priced 0 is hidden automatically)</p>
    <label class="field"><span>Monthly Subscription Price (₹)</span><input name="monthly_price" type="number" min="0" step="1" value="${s.monthly_price}" data-testid="settings-monthly-price-input" /></label>
    <label class="field"><span>Annual Subscription Price (₹)</span><input name="annual_price" type="number" min="0" step="1" value="${s.annual_price}" data-testid="settings-annual-price-input" /></label>
    <label class="field toggle-field"><input type="checkbox" name="monthly_enabled" ${s.monthly_enabled ? "checked" : ""} data-testid="settings-monthly-enabled-toggle" /> Show Monthly plan</label>
    <label class="field toggle-field"><input type="checkbox" name="annual_enabled" ${s.annual_enabled ? "checked" : ""} data-testid="settings-annual-enabled-toggle" /> Show Annual plan</label>`,
  "admin-settings-form", (f) => ({
    whatsapp_order_number: f.elements.whatsapp_order_number.value.trim(),
    shop_phone_number: f.elements.shop_phone_number.value.trim(),
    hero_bg_image_url: f.elements.hero_bg_image_url.value.trim(),
    lead_response_hours: Number(f.elements.lead_response_hours.value || 6),
    sales_point_name: f.elements.sales_point_name.value.trim(),
    sales_point_address: f.elements.sales_point_address.value.trim(),
    sales_point_directions_url: f.elements.sales_point_directions_url.value.trim(),
    map_embed_url: f.elements.map_embed_url.value.trim(),
    sales_point_image_url: f.elements.sales_point_image_url.value.trim(),
    monthly_price: Number(f.elements.monthly_price.value || 0),
    annual_price: Number(f.elements.annual_price.value || 0),
    monthly_enabled: f.elements.monthly_enabled.checked,
    annual_enabled: f.elements.annual_enabled.checked,
  }));
  form?.elements.hero_bg_image_url.addEventListener("input", (e) => {
    $("hero-preview").style.backgroundImage = `url('${imgSrc(e.target.value).replace(/'/g, "%27")}')`;
  });
}

/* ---------- Page entry ---------- */
export async function init() {
  const meta = document.createElement("meta");
  meta.name = "robots";
  meta.content = "noindex, nofollow";
  document.head.appendChild(meta);
  document.title = "Admin | Med-Edge";
  if (session.user()?.role === "admin") renderDashboard();
  else renderLogin();
}
