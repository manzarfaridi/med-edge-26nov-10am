// Company panel (/company): a company manages its own products, files and representatives.
// New or changed products are reviewed by Med-Edge before buyers see them (unless the admin allowed auto-publish).
import { companyApi, authApi } from "./api.js";
import { session } from "./session.js";
import { AVAILABILITY_OPTIONS, availabilityBadge } from "./availability.js";
import { autoStackTables, esc, imgSrc, toast, userChip } from "./utils.js";
import { mountViewAsBanner } from "./view-as.js";

const TABS = [["dashboard", "Dashboard", "view_dashboard"], ["enquiries", "Enquiries", "view_dashboard"], ["products", "Products", "manage_products"], ["media", "Files", "upload_media"],
  ["reps", "Representatives", "manage_reps"], ["distributors", "Distributors", ""], ["activity", "Activity", ""]];
const STATUS = { published: ["Live", "won"], pending_review: ["Waiting for review", "quoted"], draft: ["Draft", "new"], rejected: ["Needs changes", "lost"] };
const state = { tab: "dashboard", q: "", status: "", page: 1, enqKind: "", enqStatus: "", enqPage: 1 };
let me = null;
let seq = 0;

const root = () => document.getElementById("company-root");
const body = () => document.getElementById("co-body");
const $ = (id) => document.getElementById(id);
const chip = (s) => `<span class="status-chip status-${STATUS[s]?.[1] || "new"}">${esc(STATUS[s]?.[0] || s)}</span>`;
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const field = (name, label, value = "", extra = "", type = "text", attrs = "") =>
  `<label class="field ${extra}"><span>${label}</span><input type="${type}" name="${name}" value="${esc(value ?? "")}" ${attrs} data-testid="co-${name}-input" /></label>`;
const area = (name, label, value = "", rows = 3) =>
  `<label class="field field-full"><span>${label}</span><textarea name="${name}" rows="${rows}" data-testid="co-${name}-input">${esc(value ?? "")}</textarea></label>`;

/* ---------- Login ---------- */
function renderLogin(message = "") {
  root().innerHTML = `
    <div class="admin-login">
      <form class="admin-login-card" id="co-login-form" data-testid="company-login-form">
        <div class="logo"><span class="logo-mark"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z"/></svg></span><span class="logo-text">Med<span>-Edge</span></span></div>
        <h1>Company Panel</h1><p>Log in with the email and password given by Med-Edge.</p>
        <label class="field"><span>Email</span><input type="email" id="co-email" autocomplete="username" required data-testid="company-email-input" /></label>
        <label class="field" style="margin-top:12px"><span>Password</span><input type="password" id="co-password" autocomplete="current-password" required data-testid="company-password-input" /></label>
        <p class="form-error" id="co-login-error" data-testid="company-login-error" ${message ? "" : "hidden"}>${esc(message)}</p>
        <button type="submit" class="btn btn-navy" data-testid="company-login-btn">Log in</button>
      </form>
    </div>`;
  $("co-login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true;
    const fail = (m) => { $("co-login-error").textContent = m; $("co-login-error").hidden = false; btn.disabled = false; };
    try {
      const res = await authApi.login($("co-email").value.trim(), $("co-password").value);
      if (res.user.role !== "company") return fail("This is not a company account.");
      session.set(res.token, res.user);
      await renderPanel();
    } catch (err) { fail(err.message); }
  });
  $("co-email").focus();
}

function logout(message) { session.logout(); renderLogin(message); }

async function guarded(fn) {
  try { return await fn(); } catch (err) {
    if (err.status === 401) logout(err.message || "Please log in again.");
    else toast(err.message, true);
    return null;
  }
}

/* ---------- Panel shell ---------- */
async function renderPanel() {
  me = await guarded(() => companyApi.me());
  if (!me) return;
  const tabs = TABS.filter(([, , feature]) => !feature || me.features[feature]);
  if (!tabs.some(([id]) => id === state.tab)) state.tab = tabs[0][0];
  root().innerHTML = `
    <div class="admin-top"><div class="container admin-top-inner">
      <span class="logo"><span class="logo-mark"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z"/></svg></span><span class="logo-text">Med<span>-Edge</span></span></span>
      <span class="tag">Company</span>
      <div class="admin-top-actions">${userChip(me.name, "company-user-name")}<button type="button" class="btn btn-ghost-light btn-sm" id="co-logout" data-testid="company-logout-btn">Log out</button></div>
    </div></div>
    <div class="container" style="padding-bottom:48px"><div class="admin-panel">
      <h2>${esc(me.name)}</h2>
      <div class="admin-tabs" role="tablist">${tabs.map(([id, label]) => `<button type="button" data-co-tab="${id}" class="${id === state.tab ? "is-active" : ""}" data-testid="co-tab-${id}">${label}</button>`).join("")}</div>
      <div id="co-body" style="margin-top:16px"></div>
    </div></div>`;
  mountViewAsBanner(root(), me.name);
  autoStackTables($("co-body"));
  $("co-logout").addEventListener("click", () => logout());
  root().querySelectorAll("[data-co-tab]").forEach((b) => b.addEventListener("click", () => { state.tab = b.dataset.coTab; renderPanel(); }));
  seq += 1;
  const views = { dashboard: renderDashboard, enquiries: renderEnquiries, products: renderProducts, media: renderMedia, reps: renderReps, distributors: renderDistributors, activity: renderActivity };
  await views[state.tab](seq);
}

/* ---------- Dashboard ---------- */
async function renderDashboard(mine) {
  const d = await guarded(() => companyApi.dashboard());
  if (!d || mine !== seq) return;
  const card = (n, label) => `<div style="border:1px solid #E1E7EB;border-radius:10px;padding:14px;background:#fff"><strong style="font-size:28px;display:block">${n}</strong><span class="cat-count">${label}</span></div>`;
  body().innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px" data-testid="co-dashboard">
      ${card(d.products.published, "Products live")}${card(d.products.pending_review, "Waiting for review")}${card(d.products.draft, "Drafts")}
      ${card(d.products.rejected, "Need changes")}${card(d.reps.active, `Active representatives (of ${d.reps.total})`)}
    </div>
    ${enquiryBlock("Enquiries to your representatives", d.enquiries.rep, d.enquiries.deadline_hours, "co-dash-rep")}
    ${enquiryBlock("Requests to your authorised distributors", d.enquiries.distributor, d.enquiries.deadline_hours, "co-dash-dist")}`;
}

function enquiryBlock(title, s, deadline, testid) {
  const box = (n, label, warn = false) => `<div style="border:1px solid ${warn ? "#C0392B" : "#E1E7EB"};border-radius:10px;padding:14px;background:#fff"><strong style="font-size:24px;display:block">${n}</strong><span class="cat-count">${label}</span></div>`;
  return `<h3 style="margin:24px 0 8px">${title}</h3>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px" data-testid="${testid}">
      ${box(s.total, "Total")}${box(s.by_status.new, "Not answered yet")}${box(s.responded, "Answered")}
      ${box(s.avg_response_hours == null ? "-" : `${s.avg_response_hours} h`, "Average first response")}${box(s.overdue, `Overdue (more than ${deadline} h)`, s.overdue > 0)}${box(s.by_status.won, "Won")}
    </div>`;
}

/* ---------- Products ---------- */
const IMG_FIELDS = ["image_url_1", "image_url_2", "image_url_3", "image_url_4"];
const PRODUCT_TEXT = ["product_name", "main_category", "sub_category", "brief_info", "full_specifications", "comparison_specs_json", "suture_profile_details",
  "supplier_contact_details", "image_url_1", "image_url_2", "image_url_3", "image_url_4", "presentation_slide_url", "video_presentation_url", "podcast_audio_url"];

function uploader() {
  return `<div class="field field-full" data-testid="co-media-uploader"><span>Images and brochure</span>
    <div><button type="button" class="btn btn-outline btn-sm" id="co-upload-pick" data-testid="co-upload-pick-btn">Choose files</button>
      <input type="file" id="co-upload-input" multiple hidden accept="image/jpeg,image/png,image/webp,application/pdf" data-testid="co-upload-input" /></div>
    <span class="cat-count" style="font-weight:400">Choose up to 4 images and 1 PDF together. Images fill Image 1 to 4 in order and the PDF becomes the brochure. You can also paste links below.</span>
    <span class="cat-count" id="co-upload-status" role="status" data-testid="co-upload-status"></span></div>`;
}

function productForm(p) {
  const autoPublish = me.features.auto_publish;
  return `
    <form class="admin-form-grid" id="co-product-form" data-testid="co-product-form" novalidate>
      <p class="section-label">${p ? `Edit product: ${esc(p.product_name)}` : "Add product"}</p>
      ${p?.listing_status === "rejected" && p.review_note ? `<p class="form-error field-full">Med-Edge asked for changes: ${esc(p.review_note)}</p>` : ""}
      ${field("product_name", "Product name *", p?.product_name)}${field("main_category", "Main category *", p?.main_category)}${field("sub_category", "Sub category *", p?.sub_category)}
      <label class="field"><span>Availability</span><select name="availability" data-testid="co-availability-select">${AVAILABILITY_OPTIONS.map(([v, l]) => `<option value="${v}" ${(p?.availability || "available") === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      ${field("mrp_price", "MRP (Rs.)", p?.mrp_price ?? 0, "", "number", 'min="0" step="0.01"')}${field("supply_price", "Supply price (Rs.)", p?.supply_price ?? 0, "", "number", 'min="0" step="0.01"')}
      ${field("tax_percentage", "GST %", p?.tax_percentage ?? 12, "", "number", 'min="0" max="100" step="0.01"')}
      ${area("brief_info", "Short description (one point per line; shown as highlighted bullet points)", p?.brief_info, 4)}${area("full_specifications", "Full specifications (one 'Name: value' per line)", p?.full_specifications, 6)}
      ${area("suture_profile_details", "Suture profile details", p?.suture_profile_details, 4)}${area("comparison_specs_json", "Comparison specs (JSON, optional)", p?.comparison_specs_json, 3)}
      ${area("supplier_contact_details", "Contact details shown to verified buyers", p?.supplier_contact_details, 2)}
      ${uploader()}
      ${IMG_FIELDS.map((f, i) => field(f, `Image ${i + 1} link`, p?.[f], "field-full")).join("")}
      ${field("presentation_slide_url", "Brochure / IFU (PDF) link", p?.presentation_slide_url, "field-full")}
      ${field("video_presentation_url", "Video link (https://...)", p?.video_presentation_url, "field-full")}${field("podcast_audio_url", "Audio link (https://...)", p?.podcast_audio_url, "field-full")}
      <div class="form-actions field-full" style="margin-top:0">${p ? '<button type="button" class="btn btn-outline" id="co-product-cancel">Cancel</button>' : ""}
        <button type="submit" value="draft" class="btn btn-outline" data-testid="co-product-draft-btn">Save as draft</button>
        <button type="submit" value="submit" class="btn btn-navy" data-testid="co-product-submit-btn">${autoPublish ? "Publish" : "Send for review"}</button></div>
    </form>`;
}

async function renderProducts(mine, editing = null) {
  const res = await guarded(() => companyApi.products({ q: state.q, status: state.status, page: state.page }));
  if (!res || mine !== seq) return;
  const reload = () => renderProducts(seq);
  body().innerHTML = `${productForm(editing)}
    <div class="admin-toolbar" style="margin-top:20px">
      <label class="field"><input type="search" id="co-q" placeholder="Search your products" value="${esc(state.q)}" data-testid="co-search" /></label>
      <select class="admin-filter" id="co-status" data-testid="co-status-filter"><option value="">All statuses</option>${Object.entries(STATUS).map(([v, [l]]) => `<option value="${v}" ${state.status === v ? "selected" : ""}>${l}</option>`).join("")}</select>
    </div>
    <div class="admin-table-wrap"><table class="admin-table table-stack" data-testid="co-products-table">
      <thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Status</th><th></th></tr></thead>
      <tbody>${res.items.map((p) => `<tr><td><strong>${esc(p.product_name)}</strong><br />${availabilityBadge(p.availability)}</td><td>${esc(p.main_category)} / ${esc(p.sub_category)}</td>
        <td>Rs. ${esc(p.supply_price)}</td><td>${chip(p.listing_status)}${p.listing_status === "rejected" && p.review_note ? `<br/><span class="cat-count">${esc(p.review_note)}</span>` : ""}</td>
        <td><div class="row-actions"><button type="button" class="btn btn-outline btn-sm" data-edit="${p.id}">Edit</button><button type="button" class="btn btn-danger btn-sm" data-del="${p.id}">Delete</button></div></td></tr>`).join("") || '<tr><td colspan="5">No products yet. Add your first product above.</td></tr>'}</tbody>
    </table></div>
    <p class="cat-count">Page ${res.page} of ${res.pages} · ${res.total} products ${res.page > 1 ? '<button type="button" class="btn btn-outline btn-sm" id="co-prev">Prev</button>' : ""} ${res.page < res.pages ? '<button type="button" class="btn btn-outline btn-sm" id="co-next">Next</button>' : ""}</p>`;
  $("co-product-cancel")?.addEventListener("click", reload);
  $("co-q").addEventListener("keydown", (e) => { if (e.key === "Enter") { state.q = e.target.value.trim(); state.page = 1; reload(); } });
  $("co-status").addEventListener("change", (e) => { state.status = e.target.value; state.page = 1; reload(); });
  $("co-prev")?.addEventListener("click", () => { state.page -= 1; reload(); });
  $("co-next")?.addEventListener("click", () => { state.page += 1; reload(); });
  $("co-upload-pick").addEventListener("click", () => $("co-upload-input").click());
  $("co-upload-input").addEventListener("change", async (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    const set = (name) => document.querySelector(`#co-product-form [name="${name}"]`);
    const status = $("co-upload-status");
    let done = 0;
    for (const file of files) {
      status.textContent = `Uploading ${done + 1} of ${files.length}...`;
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      const slot = isPdf ? "presentation_slide_url" : IMG_FIELDS.find((f) => !set(f).value.trim());
      if (!slot) { toast("All four image slots are full. Clear one of the image links first.", true); continue; }
      const r = await guarded(() => companyApi.uploadMedia(file));
      if (r) { set(slot).value = r.url; done += 1; }
    }
    status.textContent = done ? `${done} of ${files.length} file(s) uploaded and added to the form.` : "";
  });
  $("co-product-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const data = Object.fromEntries(PRODUCT_TEXT.map((k) => [k, f[k].value.trim()]));
    ["mrp_price", "supply_price", "tax_percentage"].forEach((k) => { data[k] = Number(f[k].value || 0); });
    data.availability = f.availability.value;
    if (!data.product_name || !data.main_category || !data.sub_category) return toast("Name and both categories are required.", true);
    data.submit = e.submitter?.value !== "draft";
    const saved = await guarded(() => (editing ? companyApi.updateProduct(editing.id, data) : companyApi.createProduct(data)));
    if (!saved) return;
    toast(saved.listing_status === "published" ? "Product is live." : saved.listing_status === "draft" ? "Saved as a draft." : "Sent to Med-Edge for review.");
    reload();
  });
  body().querySelector("tbody").addEventListener("click", async (e) => {
    const edit = e.target.closest("[data-edit]"), del = e.target.closest("[data-del]");
    if (edit) { renderProducts(seq, res.items.find((p) => p.id === edit.dataset.edit)); window.scrollTo({ top: 0, behavior: "smooth" }); }
    if (del && window.confirm("Delete this product?") && (await guarded(() => companyApi.deleteProduct(del.dataset.del)))) reload();
  });
}

/* ---------- Files ---------- */
async function renderMedia(mine) {
  const rows = await guarded(() => companyApi.media());
  if (!rows || mine !== seq) return;
  body().innerHTML = `
    <div class="admin-toolbar"><input type="file" id="co-file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" data-testid="co-file-input" />
      <button type="button" class="btn btn-navy" id="co-upload" data-testid="co-upload-btn">Upload</button></div>
    <p class="cat-count">JPG, PNG, WEBP images (up to 5 MB, shrunk to 2000 px) and PDF files (up to 15 MB). Anyone with a file's link can open it, so do not upload anything confidential. Use the link in a product's image or brochure field.</p>
    <div class="admin-table-wrap"><table class="admin-table table-stack" data-testid="co-media-table">
      <thead><tr><th></th><th>File</th><th>Size</th><th>Link</th><th></th></tr></thead>
      <tbody>${rows.map((m) => `<tr><td>${m.kind === "image" ? `<img src="${esc(imgSrc(m.url))}" alt="" width="56" height="56" style="object-fit:cover;border-radius:6px" />` : "PDF"}</td>
        <td>${esc(m.original_name)}</td><td>${fmtSize(m.size)}</td><td><button type="button" class="btn btn-outline btn-sm" data-copy="${esc(m.url)}">Copy link</button></td>
        <td><button type="button" class="btn btn-danger btn-sm" data-del-media="${esc(m.media_id)}">Delete</button></td></tr>`).join("") || '<tr><td colspan="5">No files yet.</td></tr>'}</tbody>
    </table></div>`;
  $("co-upload").addEventListener("click", async () => {
    const files = [...$("co-file").files];
    if (!files.length) return toast("Choose one or more files first.", true);
    let done = 0;
    for (const file of files) if (await guarded(() => companyApi.uploadMedia(file))) done += 1;
    if (done) { toast(`${done} file(s) uploaded.`); renderMedia(seq); }
  });
  body().querySelector("tbody").addEventListener("click", async (e) => {
    const copy = e.target.closest("[data-copy]"), del = e.target.closest("[data-del-media]");
    if (copy) { await navigator.clipboard?.writeText(window.location.origin + copy.dataset.copy); toast("Link copied."); }
    if (del && window.confirm("Delete this file? Products that use its link will lose it.") && (await guarded(() => companyApi.deleteMedia(del.dataset.delMedia)))) renderMedia(seq);
  });
}

/* ---------- Representatives ---------- */
function repForm(r) {
  return `
    <form class="admin-form-grid" id="co-rep-form" data-testid="co-rep-form" novalidate>
      <p class="section-label">${r ? `Edit representative: ${esc(r.name)}` : "Add representative"}</p>
      ${field("name", "Name *", r?.name)}${field("designation", "Designation", r?.designation || "Representative")}${field("region", "Region / area", r?.region)}
      ${field("phone", "Phone", r?.phone)}${field("whatsapp", "WhatsApp number", r?.whatsapp)}${field("email", "Email", r?.email)}
      ${field("photo_url", "Photo link (https://...)", r?.photo_url, "field-full")}
      <label class="field field-full"><span>Territories: PIN prefixes, comma separated (e.g. 823, 824, 800001)</span><input name="territories" value="${esc((r?.territories || []).join(", "))}" data-testid="co-territories-input" /></label>
      ${r ? `<p class="section-label">Panel login for this representative</p>${field("login_email", "Login email", r.login_email, "", "email")}
        <label class="field"><span>${r.login_email ? "New password (leave empty to keep)" : "Password (at least 8 characters)"}</span><input type="password" name="login_password" minlength="8" maxlength="100" autocomplete="new-password" /></label>`
        : '<p class="cat-count field-full">Save first, then press Edit to give this representative a login.</p>'}
      <div class="form-actions field-full" style="margin-top:0">${r ? '<button type="button" class="btn btn-outline" id="co-rep-cancel">Cancel</button>' : ""}<button type="submit" class="btn btn-navy" data-testid="co-rep-save-btn">${r ? "Save" : "Add representative"}</button></div>
    </form>`;
}

async function renderReps(mine, editing = null) {
  const reps = await guarded(() => companyApi.reps());
  if (!reps || mine !== seq) return;
  const reload = () => renderReps(seq);
  body().innerHTML = `${repForm(editing)}
    <div class="admin-table-wrap" style="margin-top:20px"><table class="admin-table table-stack" data-testid="co-reps-table">
      <thead><tr><th>Representative</th><th>Contact</th><th>Territories</th><th>Login</th><th>Status</th><th></th></tr></thead>
      <tbody>${reps.map((r) => `<tr><td><strong>${esc(r.name)}</strong><br/><span class="cat-count">${esc(r.designation)}${r.region ? ` · ${esc(r.region)}` : ""}</span></td>
        <td>${esc(r.whatsapp || r.phone)}</td><td style="max-width:200px">${r.territories.length ? esc(r.territories.join(", ")) : '<span class="cat-count">None</span>'}</td>
        <td>${r.login_email ? esc(r.login_email) : '<span class="cat-count">No login</span>'}</td>
        <td><span class="status-chip ${r.status === "active" ? "status-won" : "status-lost"}">${r.status === "active" ? "Active" : "Suspended"}</span></td>
        <td><div class="row-actions"><button type="button" class="btn btn-outline btn-sm" data-edit="${r.id}">Edit</button>
          <button type="button" class="btn btn-outline btn-sm" data-status="${r.id}" data-to="${r.status === "active" ? "suspended" : "active"}">${r.status === "active" ? "Suspend" : "Activate"}</button>
          <button type="button" class="btn btn-danger btn-sm" data-del="${r.id}">Delete</button></div></td></tr>`).join("") || '<tr><td colspan="6">No representatives yet.</td></tr>'}</tbody>
    </table></div>`;
  $("co-rep-cancel")?.addEventListener("click", reload);
  $("co-rep-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const data = { name: f.name.value.trim(), designation: f.designation.value.trim() || "Representative", region: f.region.value.trim(), phone: f.phone.value.trim(),
      whatsapp: f.whatsapp.value.trim(), email: f.email.value.trim(), photo_url: f.photo_url.value.trim(), territories: f.territories.value };
    if (data.name.length < 2) return toast("Name is required.", true);
    const saved = await guarded(() => (editing ? companyApi.updateRep(editing.id, data) : companyApi.createRep(data)));
    if (!saved) return;
    toast("Representative saved.");
    if (editing) {
      const email = f.login_email.value.trim().toLowerCase(), password = f.login_password.value;
      if (email && (password || email !== (editing.login_email || ""))) {
        const r = await guarded(() => companyApi.setRepLogin(editing.id, { email, ...(password ? { password } : {}) }));
        if (r) toast(r.created ? "Login created." : "Login updated.");
      }
    }
    reload();
  });
  body().querySelector("tbody").addEventListener("click", async (e) => {
    const edit = e.target.closest("[data-edit]"), st = e.target.closest("[data-status]"), del = e.target.closest("[data-del]");
    if (edit) renderReps(seq, reps.find((r) => r.id === edit.dataset.edit));
    if (st && (await guarded(() => companyApi.setRepStatus(st.dataset.status, st.dataset.to)))) reload();
    if (del && window.confirm("Delete this representative and their login?") && (await guarded(() => companyApi.deleteRep(del.dataset.del)))) reload();
  });
}

/* ---------- Enquiries (read-only: what buyers asked your representatives and distributors) ---------- */
async function renderEnquiries(mine) {
  const res = await guarded(() => companyApi.enquiries({ kind: state.enqKind, status: state.enqStatus, page: state.enqPage }));
  if (!res || mine !== seq) return;
  const reload = () => renderEnquiries(seq);
  const label = { new: "New", contacted: "Contacted", quoted: "Quoted", won: "Won", lost: "Lost" };
  body().innerHTML = `
    <div class="admin-toolbar">
      <select class="admin-filter" id="enq-kind" data-testid="co-enq-kind"><option value="">Representatives and distributors</option><option value="rep" ${state.enqKind === "rep" ? "selected" : ""}>Representatives only</option><option value="distributor" ${state.enqKind === "distributor" ? "selected" : ""}>Distributors only</option></select>
      <select class="admin-filter" id="enq-status" data-testid="co-enq-status"><option value="">Any status</option>${Object.entries(label).map(([v, l]) => `<option value="${v}" ${state.enqStatus === v ? "selected" : ""}>${l}</option>`).join("")}</select>
    </div>
    <div class="admin-table-wrap"><table class="admin-table table-stack" data-testid="co-enquiries-table">
      <thead><tr><th>Reference</th><th>Buyer</th><th>Product</th><th>Handled by</th><th>Status</th><th>First response</th></tr></thead>
      <tbody>${res.items.map((e) => `<tr><td><strong>${esc(e.reference)}</strong><br /><span class="cat-count">${esc(new Date(e.created_at).toLocaleString("en-IN"))} · ${e.kind === "rep" ? "Representative" : "Distributor"}</span></td>
        <td>${esc(e.buyer_name)}<br />${esc(e.clinic_or_firm_name)}<br /><span class="cat-count">${esc(e.city)} ${esc(e.delivery_pin_code)}${e.phone ? ` · ${esc(e.phone)}` : ""}</span></td>
        <td>${esc(e.product_name)}${e.quantity ? ` x ${esc(e.quantity)}` : ""}</td><td>${esc(e.handled_by)}</td>
        <td><span class="status-chip status-${e.lead_status}">${label[e.lead_status] || esc(e.lead_status)}</span></td>
        <td>${e.response_hours == null ? '<span class="cat-count">Not yet</span>' : `${e.response_hours} h`}</td></tr>`).join("") || '<tr><td colspan="6">No enquiries yet.</td></tr>'}</tbody>
    </table></div>
    <p class="cat-count">Page ${res.page} of ${res.pages} · ${res.total} enquiries ${res.page > 1 ? '<button type="button" class="btn btn-outline btn-sm" id="enq-prev">Prev</button>' : ""} ${res.page < res.pages ? '<button type="button" class="btn btn-outline btn-sm" id="enq-next">Next</button>' : ""}</p>`;
  $("enq-kind").addEventListener("change", (e) => { state.enqKind = e.target.value; state.enqPage = 1; reload(); });
  $("enq-status").addEventListener("change", (e) => { state.enqStatus = e.target.value; state.enqPage = 1; reload(); });
  $("enq-prev")?.addEventListener("click", () => { state.enqPage -= 1; reload(); });
  $("enq-next")?.addEventListener("click", () => { state.enqPage += 1; reload(); });
}

/* ---------- Distributors (set by Med-Edge; read-only here) ---------- */
async function renderDistributors(mine) {
  const rows = await guarded(() => companyApi.authorisations());
  if (!rows || mine !== seq) return;
  body().innerHTML = `<p class="cat-count">These are the distributors Med-Edge has authorised to serve your products, and the PIN areas each one covers. When a buyer presses &ldquo;Request via distributor&rdquo;, the request goes to the distributor for the buyer&rsquo;s PIN. To change this list, please contact Med-Edge.</p>
    <div class="admin-table-wrap"><table class="admin-table table-stack" data-testid="co-authorisations-table"><thead><tr><th>Distributor</th><th>PIN areas</th><th>Status</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td><strong>${esc(r.distributor_name)}</strong></td><td style="max-width:360px">${r.territories.length ? esc(r.territories.join(", ")) : '<span class="cat-count">None yet</span>'}</td>
      <td><span class="status-chip ${r.status === "active" ? "status-won" : "status-lost"}">${r.status === "active" ? "Active" : "Suspended"}</span></td></tr>`).join("") || '<tr><td colspan="3">No distributor has been authorised for you yet.</td></tr>'}</tbody></table></div>`;
}

/* ---------- Activity (when Med-Edge staff looked at this panel) ---------- */
async function renderActivity(mine) {
  const rows = await guarded(() => companyApi.accessLog());
  if (!rows || mine !== seq) return;
  const label = { "view_as.start": "Med-Edge staff opened this panel (read-only)", "view_as.page": "Page viewed" };
  body().innerHTML = `<p class="cat-count">Med-Edge staff can look at this panel in read-only mode to help you. They cannot change anything. Every time is recorded here.</p>
    <div class="admin-table-wrap"><table class="admin-table table-stack" data-testid="co-activity-table"><thead><tr><th>When</th><th>What</th><th>Details</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${esc(new Date(r.when).toLocaleString("en-IN"))}</td><td>${esc(label[r.action] || r.action)}</td><td>${esc(r.detail)}</td></tr>`).join("") || '<tr><td colspan="3">No staff views recorded.</td></tr>'}</tbody></table></div>`;
}

export async function init() {
  document.title = "Company Panel | Med-Edge";
  if (session.user()?.role === "company") await renderPanel();
  else renderLogin();
}
