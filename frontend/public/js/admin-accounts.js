// Admin "Accounts" hub: add, edit, suspend and bulk-add companies, their representatives and (read-only here)
// distributors, plus the audit log. Distributors are edited in the "Distributors & Territories" tab.
import { adminApi, VIEW_AS_KEY } from "./api.js";
import { briefListHTML } from "./brief.js";
import { formatDate } from "./session.js";
import { esc, imgSrc, toast } from "./utils.js";

const SUBS = [["companies", "Companies"], ["reps", "Representatives"], ["distributors", "Distributors"], ["auth", "Authorisations"], ["enquiries", "Enquiries"], ["review", "Product review"], ["audit", "Audit log"]];
const FEATURES = {
  company: [["manage_products", "Add and edit products"], ["upload_media", "Upload images and documents"], ["manage_reps", "Manage own representatives"], ["view_dashboard", "See the enquiry dashboard"], ["auto_publish", "Publish products without admin review"]],
  rep: [["view_leads", "See the enquiries sent to them"]],
};
const COMPANY_COLS = ["name", "contact_person", "email", "phone", "whatsapp", "website", "address", "notes"];
const REP_COLS = ["company", "name", "designation", "region", "phone", "whatsapp", "email", "photo_url", "territories"];
const state = { authCompany: "", enqCompany: "", enqStatus: "", enqPage: 1, reviewStatus: "pending_review", sub: "companies", repCompany: "", auditPage: 1, auditCompany: "", auditQ: "", csvNote: null };

const body = () => document.getElementById("acc-body");
const chip = (s) => `<span class="status-chip ${s === "active" ? "status-won" : "status-lost"}">${s === "active" ? "Active" : "Suspended"}</span>`;
const field = (name, label, value = "", extra = "", type = "text") =>
  `<label class="field ${extra}"><span>${label}</span><input type="${type}" name="${name}" maxlength="300" value="${esc(value || "")}" data-testid="acc-${name}-input" /></label>`;
const featureBoxes = (role, current) => FEATURES[role].map(([k, l]) =>
  `<label class="cat-count" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-feat="${k}" ${current?.[k] === false ? "" : "checked"} /> ${l}</label>`).join("");
const readFeatures = (form) => Object.fromEntries([...form.querySelectorAll("[data-feat]")].map((c) => [c.dataset.feat, c.checked]));
const sameFeatures = (a, b) => Object.keys(b).every((k) => a?.[k] === b[k]);
const csvTemplate = (cols, file) => `<a href="data:text/csv;charset=utf-8,${encodeURIComponent(cols.join(",") + "\n")}" download="${file}">Download CSV template</a>`;

function csvNoteHTML() {
  const n = state.csvNote;
  state.csvNote = null;
  if (!n) return "";
  const errs = (n.errors || []).map((e) => `<li>Row ${e.row}: ${esc(e.error)}</li>`).join("");
  return `<div class="admin-panel" style="margin-bottom:16px" data-testid="acc-csv-result"><strong>${n.added} added${n.error_count ? `, ${n.error_count} row(s) not added` : ""}.</strong>${errs ? `<ul>${errs}</ul>` : ""}</div>`;
}

function csvCard(id, cols, file, extraHint) {
  return `<div class="admin-panel" style="margin-top:20px"><p class="section-label">Bulk add from CSV</p>
    <p class="cat-count">Columns: ${cols.join(", ")}. ${extraHint} ${csvTemplate(cols, file)}</p>
    <div class="admin-toolbar"><input type="file" id="${id}-file" accept=".csv,text/csv" data-testid="${id}-file-input" />
    <button type="button" class="btn btn-outline" id="${id}-btn" data-testid="${id}-upload-btn">Upload CSV</button></div></div>`;
}

function bindCsv(ctx, id, uploader, reload) {
  document.getElementById(`${id}-btn`).addEventListener("click", async () => {
    const file = document.getElementById(`${id}-file`).files[0];
    if (!file) return toast("Choose a CSV file first.", true);
    const r = await ctx.guarded(() => uploader(file));
    if (!r) return;
    state.csvNote = r;
    reload();
  });
}

/* ---------- Shell ---------- */
export async function renderAccountsTab(ctx) {
  ctx.content().innerHTML = `
    <div class="admin-panel" data-testid="admin-accounts">
      <h2>Accounts</h2>
      <p class="sub">Add and manage the companies, their representatives and the distributors on the portal. Suspending an account blocks its login at once.</p>
      <div class="admin-tabs" role="tablist">${SUBS.map(([id, label]) => `<button type="button" data-sub="${id}" class="${id === state.sub ? "is-active" : ""}" data-testid="acc-sub-${id}">${label}</button>`).join("")}</div>
      <div id="acc-body" style="margin-top:16px"></div>
    </div>`;
  ctx.content().querySelectorAll("[data-sub]").forEach((b) => b.addEventListener("click", () => { state.sub = b.dataset.sub; renderAccountsTab(ctx); }));
  const views = { companies: renderCompanies, reps: renderReps, distributors: renderDistributors, auth: renderAuth, enquiries: renderEnquiries, review: renderReview, audit: renderAudit };
  await views[state.sub](ctx, ctx.getSeq());
}

/* ---------- Companies ---------- */
function companyForm(c) {
  return `
    <form class="admin-form-grid" id="company-form" data-testid="acc-company-form" novalidate>
      <p class="section-label">${c ? `Edit company: ${esc(c.name)}` : "Add company"}</p>
      ${field("name", "Company name *", c?.name)}${field("contact_person", "Contact person", c?.contact_person)}
      ${field("email", "Email", c?.email)}${field("phone", "Phone", c?.phone)}
      ${field("whatsapp", "WhatsApp number", c?.whatsapp)}${field("website", "Website (https://...)", c?.website)}
      ${field("address", "Address", c?.address, "field-full")}${field("notes", "Internal notes", c?.notes, "field-full")}
      ${c ? `<p class="section-label">Company panel login (works at /company once that panel is live; the login is saved now)</p>
        ${field("login_email", "Login email", c.login_email, "", "email")}
        <label class="field"><span>${c.login_email ? "New password (leave empty to keep the current one)" : "Password (at least 8 characters)"}</span><input type="password" name="login_password" minlength="8" maxlength="100" autocomplete="new-password" data-testid="acc-company-password-input" /></label>
        <p class="section-label">What this company may do</p><div class="field-full" style="display:grid;gap:6px">${featureBoxes("company", c.features)}</div>`
      : '<p class="cat-count field-full">Save the company first, then press Edit to create its panel login and set what it may do.</p>'}
      <div class="form-actions field-full" style="margin-top:0">${c ? '<button type="button" class="btn btn-outline" id="company-cancel">Cancel</button>' : ""}<button type="submit" class="btn btn-navy" data-testid="acc-company-save-btn">${c ? "Save company" : "Add company"}</button></div>
    </form>`;
}

async function renderCompanies(ctx, seq, editing = null) {
  const [list, unlinked] = await Promise.all([ctx.guarded(() => adminApi.companies()), ctx.guarded(() => adminApi.unlinkedProducts())]);
  if (!list || ctx.stale(seq)) return;
  const reload = () => renderCompanies(ctx, ctx.getSeq());
  const unlinkedHTML = (unlinked || []).length ? `<div class="admin-panel" style="margin-bottom:16px" data-testid="acc-unlinked">
      <p class="section-label">Products whose company has no account yet</p>
      <p class="cat-count">${unlinked.slice(0, 10).map((u) => `<button type="button" class="btn btn-outline btn-sm" data-create-from="${esc(u.company_name)}">Create &ldquo;${esc(u.company_name)}&rdquo; (${u.count})</button>`).join(" ")}
      <button type="button" class="btn btn-outline btn-sm" id="acc-relink" data-testid="acc-relink-btn">Link products to existing companies</button></p></div>` : "";
  body().innerHTML = `${csvNoteHTML()}${unlinkedHTML}${companyForm(editing)}
    <div class="admin-table-wrap" style="margin-top:20px"><table class="admin-table" data-testid="acc-companies-table">
      <thead><tr><th>Company</th><th>Contact</th><th>Products / Reps</th><th>Panel login</th><th>Status</th><th></th></tr></thead>
      <tbody>${list.map((c) => `<tr data-testid="acc-company-row-${c.id}">
        <td><strong>${esc(c.name)}</strong><br/><span class="cat-count">${esc(c.slug)}</span></td>
        <td>${esc(c.contact_person)}<br/><span class="cat-count">${esc(c.whatsapp || c.phone)}${c.email ? ` · ${esc(c.email)}` : ""}</span></td>
        <td>${c.product_count} / ${c.rep_count}</td>
        <td>${c.login_email ? esc(c.login_email) : '<span class="cat-count">No login yet</span>'}</td>
        <td>${chip(c.status)}</td>
        <td><div class="row-actions"><button type="button" class="btn btn-outline btn-sm" data-co-edit="${c.id}">Edit</button>${c.login_email ? `<button type="button" class="btn btn-outline btn-sm" data-co-view="${c.id}" data-testid="acc-view-as-${c.id}">View as</button>` : ""}
          <button type="button" class="btn btn-outline btn-sm" data-co-status="${c.id}" data-to="${c.status === "active" ? "suspended" : "active"}">${c.status === "active" ? "Suspend" : "Activate"}</button>
          <button type="button" class="btn btn-danger btn-sm" data-co-del="${c.id}">Delete</button></div></td></tr>`).join("") || '<tr><td colspan="6">No companies yet. Add one above, or bulk add from a CSV.</td></tr>'}</tbody>
    </table></div>
    ${csvCard("co-csv", COMPANY_COLS, "companies-template.csv", "Only name is required.")}`;
  bindCsv(ctx, "co-csv", adminApi.uploadCompaniesCsv, reload);
  document.getElementById("company-cancel")?.addEventListener("click", () => renderCompanies(ctx, ctx.getSeq()));
  document.getElementById("acc-relink")?.addEventListener("click", async () => {
    const r = await ctx.guarded(() => adminApi.relinkProducts());
    if (r) { toast(`${r.linked} product(s) linked.`); reload(); }
  });
  body().querySelectorAll("[data-create-from]").forEach((b) => b.addEventListener("click", () => { document.querySelector('#company-form [name="name"]').value = b.dataset.createFrom; document.querySelector('#company-form [name="name"]').focus(); }));
  document.getElementById("company-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const data = Object.fromEntries(COMPANY_COLS.map((k) => [k, f[k].value.trim()]));
    if (data.name.length < 2) return toast("Company name is required.", true);
    const saved = await ctx.guarded(() => (editing ? adminApi.updateCompany(editing.id, { ...data, status: editing.status }) : adminApi.createCompany(data)));
    if (!saved) return;
    toast("Company saved.");
    if (editing) {
      const email = f.login_email.value.trim().toLowerCase();
      const password = f.login_password.value;
      if (email && (password || email !== (editing.login_email || ""))) {
        const r = await ctx.guarded(() => adminApi.setCompanyLogin(editing.id, { email, ...(password ? { password } : {}) }));
        if (r) toast(r.created ? "Panel login created." : "Panel login updated.");
      }
      const feats = readFeatures(e.target);
      if (!sameFeatures(editing.features, feats)) await ctx.guarded(() => adminApi.setCompanyFeatures(editing.id, feats));
    }
    reload();
  });
  body().querySelector("tbody").addEventListener("click", async (e) => {
    const edit = e.target.closest("[data-co-edit]"), st = e.target.closest("[data-co-status]"), del = e.target.closest("[data-co-del]"), view = e.target.closest("[data-co-view]");
    if (view) return viewAs(ctx, "company", view.dataset.coView);
    if (edit) return renderCompanies(ctx, ctx.getSeq(), list.find((c) => c.id === edit.dataset.coEdit));
    if (st) {
      if (st.dataset.to === "suspended" && !window.confirm("Suspend this company? Its login and all its representatives lose access immediately.")) return;
      if (await ctx.guarded(() => adminApi.setCompanyStatus(st.dataset.coStatus, st.dataset.to))) reload();
    }
    if (del && window.confirm("Delete this company and its login? This cannot be undone.") && (await ctx.guarded(() => adminApi.deleteCompany(del.dataset.coDel)))) reload();
  });
}

/* ---------- Representatives ---------- */
function repForm(r, companies) {
  const opts = companies.map((c) => `<option value="${c.id}" ${(r?.company_id || state.repCompany) === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("");
  return `
    <form class="admin-form-grid" id="rep-form" data-testid="acc-rep-form" novalidate>
      <p class="section-label">${r ? `Edit representative: ${esc(r.name)}` : "Add representative"}</p>
      <label class="field"><span>Company *</span><select name="company_id" class="admin-filter" ${r ? "disabled" : ""} data-testid="acc-rep-company-select">${opts}</select></label>
      ${field("name", "Name *", r?.name)}${field("designation", "Designation", r?.designation || "Representative")}
      ${field("region", "Region / area", r?.region)}${field("phone", "Phone", r?.phone)}${field("whatsapp", "WhatsApp number", r?.whatsapp)}
      ${field("email", "Email", r?.email)}${field("photo_url", "Photo link (https://...)", r?.photo_url, "field-full")}
      <label class="field field-full"><span>Territories: PIN prefixes, comma separated (e.g. 823, 824, 800001). Unique inside this company only.</span><input name="territories" value="${esc((r?.territories || []).join(", "))}" data-testid="acc-rep-territories-input" /></label>
      ${r ? `<p class="section-label">Representative panel login (works at /rep once that panel is live; the login is saved now)</p>
        ${field("login_email", "Login email", r.login_email, "", "email")}
        <label class="field"><span>${r.login_email ? "New password (leave empty to keep the current one)" : "Password (at least 8 characters)"}</span><input type="password" name="login_password" minlength="8" maxlength="100" autocomplete="new-password" /></label>
        <p class="section-label">What this representative may do</p><div class="field-full">${featureBoxes("rep", r.features)}</div>`
      : '<p class="cat-count field-full">Save the representative first, then press Edit to create the login.</p>'}
      <div class="form-actions field-full" style="margin-top:0">${r ? '<button type="button" class="btn btn-outline" id="rep-cancel">Cancel</button>' : ""}<button type="submit" class="btn btn-navy" data-testid="acc-rep-save-btn">${r ? "Save representative" : "Add representative"}</button></div>
    </form>`;
}

async function renderReps(ctx, seq, editing = null) {
  const companies = await ctx.guarded(() => adminApi.companies());
  if (!companies || ctx.stale(seq)) return;
  const reps = await ctx.guarded(() => adminApi.reps({ company_id: state.repCompany }));
  if (!reps || ctx.stale(seq)) return;
  const reload = () => renderReps(ctx, ctx.getSeq());
  if (!companies.length) { body().innerHTML = '<p class="cat-count">Add a company first (Companies tab), then add its representatives here.</p>'; return; }
  body().innerHTML = `${csvNoteHTML()}
    <div class="admin-toolbar"><label class="field"><span>Show</span><select id="rep-filter" class="admin-filter" data-testid="acc-rep-filter"><option value="">All companies</option>${companies.map((c) => `<option value="${c.id}" ${state.repCompany === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label></div>
    ${repForm(editing, companies)}
    <div class="admin-table-wrap" style="margin-top:20px"><table class="admin-table" data-testid="acc-reps-table">
      <thead><tr><th>Representative</th><th>Company</th><th>Contact</th><th>Territories</th><th>Login</th><th>Status</th><th></th></tr></thead>
      <tbody>${reps.map((r) => `<tr data-testid="acc-rep-row-${r.id}">
        <td><strong>${esc(r.name)}</strong><br/><span class="cat-count">${esc(r.designation)}${r.region ? ` · ${esc(r.region)}` : ""}</span></td>
        <td>${esc(r.company_name)}</td><td>${esc(r.whatsapp || r.phone)}${r.email ? `<br/><span class="cat-count">${esc(r.email)}</span>` : ""}</td>
        <td style="max-width:220px">${r.territories.length ? esc(r.territories.join(", ")) : '<span class="cat-count">None</span>'}</td>
        <td>${r.login_email ? esc(r.login_email) : '<span class="cat-count">No login yet</span>'}</td><td>${chip(r.status)}</td>
        <td><div class="row-actions"><button type="button" class="btn btn-outline btn-sm" data-rep-edit="${r.id}">Edit</button>${r.login_email ? `<button type="button" class="btn btn-outline btn-sm" data-rep-view="${r.id}" data-testid="acc-view-as-rep-${r.id}">View as</button>` : ""}
          <button type="button" class="btn btn-outline btn-sm" data-rep-status="${r.id}" data-to="${r.status === "active" ? "suspended" : "active"}">${r.status === "active" ? "Suspend" : "Activate"}</button>
          <button type="button" class="btn btn-danger btn-sm" data-rep-del="${r.id}">Delete</button></div></td></tr>`).join("") || '<tr><td colspan="7">No representatives yet.</td></tr>'}</tbody>
    </table></div>
    ${csvCard("rep-csv", REP_COLS, "representatives-template.csv", "company (its exact name) and name are required.")}`;
  bindCsv(ctx, "rep-csv", adminApi.uploadRepsCsv, reload);
  document.getElementById("rep-filter").addEventListener("change", (e) => { state.repCompany = e.target.value; reload(); });
  document.getElementById("rep-cancel")?.addEventListener("click", reload);
  document.getElementById("rep-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const data = { company_id: editing ? editing.company_id : f.company_id.value, name: f.name.value.trim(), designation: f.designation.value.trim() || "Representative",
      region: f.region.value.trim(), phone: f.phone.value.trim(), whatsapp: f.whatsapp.value.trim(), email: f.email.value.trim(), photo_url: f.photo_url.value.trim(),
      territories: f.territories.value, status: editing?.status || "active" };
    if (data.name.length < 2) return toast("Name is required.", true);
    const saved = await ctx.guarded(() => (editing ? adminApi.updateRep(editing.id, data) : adminApi.createRep(data)));
    if (!saved) return;
    toast("Representative saved.");
    if (editing) {
      const email = f.login_email.value.trim().toLowerCase();
      const password = f.login_password.value;
      if (email && (password || email !== (editing.login_email || ""))) {
        const r = await ctx.guarded(() => adminApi.setRepLogin(editing.id, { email, ...(password ? { password } : {}) }));
        if (r) toast(r.created ? "Panel login created." : "Panel login updated.");
      }
      const feats = readFeatures(e.target);
      if (!sameFeatures(editing.features, feats)) await ctx.guarded(() => adminApi.setRepFeatures(editing.id, feats));
    }
    reload();
  });
  body().querySelector("tbody").addEventListener("click", async (e) => {
    const edit = e.target.closest("[data-rep-edit]"), st = e.target.closest("[data-rep-status]"), del = e.target.closest("[data-rep-del]"), view = e.target.closest("[data-rep-view]");
    if (view) return viewAs(ctx, "rep", view.dataset.repView);
    if (edit) return renderReps(ctx, ctx.getSeq(), reps.find((r) => r.id === edit.dataset.repEdit));
    if (st) {
      if (st.dataset.to === "suspended" && !window.confirm("Suspend this representative? Their login stops working immediately.")) return;
      if (await ctx.guarded(() => adminApi.setRepStatus(st.dataset.repStatus, st.dataset.to))) reload();
    }
    if (del && window.confirm("Delete this representative and their login?") && (await ctx.guarded(() => adminApi.deleteRep(del.dataset.repDel)))) reload();
  });
}

/* ---------- Distributors (read-only list; editing stays in its own tab) ---------- */
async function renderDistributors(ctx, seq) {
  const list = await ctx.guarded(() => adminApi.distributors());
  if (!list || ctx.stale(seq)) return;
  body().innerHTML = `
    <p class="cat-count">Distributors are added and edited in the <strong>Distributors &amp; Territories</strong> tab (territories, licence, panel login). <button type="button" class="btn btn-outline btn-sm" id="acc-open-dist" data-testid="acc-open-distributors">Open Distributors &amp; Territories</button></p>
    <div class="admin-table-wrap"><table class="admin-table" data-testid="acc-distributors-table">
      <thead><tr><th>Distributor</th><th>WhatsApp</th><th>Territories</th><th>Panel login</th><th>Status</th><th></th></tr></thead>
      <tbody>${list.map((d) => `<tr><td><strong>${esc(d.name)}</strong></td><td>${esc(d.whatsapp_number)}</td><td>${d.territories.length}</td>
        <td>${d.login_email ? esc(d.login_email) : '<span class="cat-count">No login yet</span>'}</td>
        <td><span class="status-chip ${d.status === "active" ? "status-won" : "status-lost"}">${d.status === "active" ? "Active" : "Inactive"}</span></td><td>${d.login_email ? `<button type="button" class="btn btn-outline btn-sm" data-dist-view="${d.id}">View as</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="6">No distributors yet.</td></tr>'}</tbody>
    </table></div>`;
  document.getElementById("acc-open-dist").addEventListener("click", () => ctx.openTab("distributors"));
  body().querySelectorAll("[data-dist-view]").forEach((b) => b.addEventListener("click", () => viewAs(ctx, "distributor", b.dataset.distView)));
}

/* ---------- Audit log ---------- */
async function renderAudit(ctx, seq) {
  const [companies, log] = await Promise.all([ctx.guarded(() => adminApi.companies()),
    ctx.guarded(() => adminApi.auditLog({ company_id: state.auditCompany, q: state.auditQ, page: state.auditPage }))]);
  if (!companies || !log || ctx.stale(seq)) return;
  body().innerHTML = `
    <div class="admin-toolbar">
      <label class="field"><span>Company</span><select id="audit-company" class="admin-filter"><option value="">All</option>${companies.map((c) => `<option value="${c.id}" ${state.auditCompany === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
      <label class="field"><input type="search" id="audit-q" placeholder="Search who or what..." value="${esc(state.auditQ)}" data-testid="acc-audit-search" /></label>
    </div>
    <div class="admin-table-wrap"><table class="admin-table" data-testid="acc-audit-table">
      <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr></thead>
      <tbody>${log.items.map((a) => `<tr><td>${formatDate(a.created_at)}</td><td>${esc(a.actor_name)}<br/><span class="cat-count">${esc(a.actor_role)}</span></td><td>${esc(a.action)}</td><td>${esc(a.detail)}</td></tr>`).join("") || '<tr><td colspan="4">Nothing logged yet.</td></tr>'}</tbody>
    </table></div>
    <div class="pager" style="margin-top:12px"><button type="button" id="audit-prev" ${log.page <= 1 ? "disabled" : ""}>&lsaquo; Prev</button> <span class="cat-count">Page ${log.page} of ${log.pages} · ${log.total}</span> <button type="button" id="audit-next" ${log.page >= log.pages ? "disabled" : ""}>Next &rsaquo;</button></div>`;
  const reload = () => renderAudit(ctx, ctx.getSeq());
  document.getElementById("audit-company").addEventListener("change", (e) => { state.auditCompany = e.target.value; state.auditPage = 1; reload(); });
  document.getElementById("audit-q").addEventListener("keydown", (e) => { if (e.key === "Enter") { state.auditQ = e.target.value.trim(); state.auditPage = 1; reload(); } });
  document.getElementById("audit-prev").addEventListener("click", () => { state.auditPage -= 1; reload(); });
  document.getElementById("audit-next").addEventListener("click", () => { state.auditPage += 1; reload(); });
}

/* ---------- View as: a read-only look inside a panel (opens in a new tab, 30 minutes, recorded) ---------- */
async function viewAs(ctx, kind, id) {
  const r = await ctx.guarded(() => adminApi.viewAs({ kind, id }));
  if (!r) return;
  sessionStorage.setItem(VIEW_AS_KEY, r.token); // a new tab opened from here starts with a copy of this tab's sessionStorage
  const tab = window.open({ company: "/company", rep: "/rep", distributor: "/distributor" }[kind], "_blank");
  sessionStorage.removeItem(VIEW_AS_KEY);        // this (admin) tab must never keep it
  if (tab) toast(`Read-only view of ${r.name} opened for ${Math.round(r.expires_in / 60)} minutes.`);
  else toast("Your browser blocked the new tab. Allow pop-ups for this site and try again.", true);
}

/* ---------- Product review (products companies sent for approval) ---------- */
async function renderReview(ctx, seq) {
  const items = await ctx.guarded(() => adminApi.reviewProducts({ status: state.reviewStatus }));
  if (!items || ctx.stale(seq)) return;
  const waiting = state.reviewStatus === "pending_review";
  body().innerHTML = `
    <div class="admin-toolbar"><select id="rv-status" class="admin-filter" data-testid="acc-review-filter">
      <option value="pending_review" ${waiting ? "selected" : ""}>Waiting for review</option><option value="rejected" ${waiting ? "" : "selected"}>Sent back to the company</option></select></div>
    ${items.map((p) => `
      <div class="admin-panel" style="margin-bottom:12px" data-testid="rv-card-${p.id}">
        <strong>${esc(p.product_name)}</strong>
        <p class="cat-count">${esc(p.company_name)} · ${esc(p.main_category)} / ${esc(p.sub_category)} · MRP ${esc(p.mrp_price)} · supply ${esc(p.supply_price)} · GST ${esc(p.tax_percentage)}%</p>
        ${briefListHTML(p.brief_info)}
        ${p.review_note ? `<p class="form-error">Sent back: ${esc(p.review_note)}</p>` : ""}
        <details><summary>See all details</summary>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0">${["image_url_1", "image_url_2", "image_url_3", "image_url_4"].filter((k) => p[k]).map((k) => `<img src="${esc(imgSrc(p[k]))}" alt="" width="96" height="96" style="object-fit:cover;border-radius:6px" />`).join("")}</div>
          <pre style="white-space:pre-wrap">${esc(p.full_specifications)}</pre>
          <pre style="white-space:pre-wrap">${esc(p.suture_profile_details)}</pre>
          <p class="cat-count">Brochure: ${esc(p.presentation_slide_url) || "none"} · Video: ${esc(p.video_presentation_url) || "none"} · Audio: ${esc(p.podcast_audio_url) || "none"} (links shown as text, check them before approving)</p>
        </details>
        ${waiting ? `<div class="row-actions"><button type="button" class="btn btn-navy btn-sm" data-rv-ok="${p.id}" data-testid="rv-approve-${p.id}">Approve and publish</button>
          <button type="button" class="btn btn-danger btn-sm" data-rv-no="${p.id}" data-testid="rv-reject-${p.id}">Send back</button></div>` : ""}
      </div>`).join("") || `<p class="cat-count">${waiting ? "Nothing is waiting for review." : "No products are sent back."}</p>`}`;
  const reload = () => renderReview(ctx, ctx.getSeq());
  document.getElementById("rv-status").addEventListener("change", (e) => { state.reviewStatus = e.target.value; reload(); });
  body().querySelectorAll("[data-rv-ok]").forEach((b) => b.addEventListener("click", async () => {
    if (await ctx.guarded(() => adminApi.reviewProduct(b.dataset.rvOk, { decision: "approve" }))) { toast("Product published."); reload(); }
  }));
  body().querySelectorAll("[data-rv-no]").forEach((b) => b.addEventListener("click", async () => {
    const note = (window.prompt("What should the company fix? They will see this note.") || "").trim();
    if (!note) return;
    if (await ctx.guarded(() => adminApi.reviewProduct(b.dataset.rvNo, { decision: "reject", note }))) { toast("Sent back to the company."); reload(); }
  }));
}

/* ---------- Authorisations: which distributor serves which company in which PIN areas ---------- */
async function renderAuth(ctx, seq, editing = null) {
  const [companies, dists] = await Promise.all([ctx.guarded(() => adminApi.companies()), ctx.guarded(() => adminApi.distributors())]);
  if (!companies || !dists || ctx.stale(seq)) return;
  const list = await ctx.guarded(() => adminApi.authorisations({ company_id: state.authCompany }));
  if (!list || ctx.stale(seq)) return;
  const reload = () => renderAuth(ctx, ctx.getSeq());
  const opt = (items, selected) => items.map((i) => `<option value="${i.id}" ${selected === i.id ? "selected" : ""}>${esc(i.name)}</option>`).join("");
  if (!companies.length || !dists.length) { body().innerHTML = '<p class="cat-count">Add at least one company and one distributor first.</p>'; return; }
  body().innerHTML = `
    <p class="cat-count">The distributor listed here receives &ldquo;Request via distributor&rdquo; orders for that company&rsquo;s products from buyers in the PIN areas below. A PIN prefix has one distributor per company; another company may use the same PIN with its own distributor. Nothing falls back to the portal-wide territories.</p>
    <form class="admin-form-grid" id="auth-form" data-testid="acc-auth-form" novalidate>
      <p class="section-label">${editing ? `Edit: ${esc(editing.company_name)} / ${esc(editing.distributor_name)}` : "Authorise a distributor for a company"}</p>
      <label class="field"><span>Company *</span><select name="company_id" class="admin-filter" ${editing ? "disabled" : ""} data-testid="acc-auth-company">${opt(companies, editing?.company_id || state.authCompany)}</select></label>
      <label class="field"><span>Distributor *</span><select name="distributor_id" class="admin-filter" ${editing ? "disabled" : ""} data-testid="acc-auth-distributor">${opt(dists, editing?.distributor_id)}</select></label>
      <label class="field field-full"><span>PIN prefixes, comma separated (e.g. 823, 824, 800001)</span><input name="territories" value="${esc((editing?.territories || []).join(", "))}" data-testid="acc-auth-territories" /></label>
      <label class="field"><span>Status</span><select name="status" class="admin-filter"><option value="active" ${editing?.status === "suspended" ? "" : "selected"}>Active</option><option value="suspended" ${editing?.status === "suspended" ? "selected" : ""}>Suspended</option></select></label>
      <div class="form-actions field-full" style="margin-top:0">${editing ? '<button type="button" class="btn btn-outline" id="auth-cancel">Cancel</button>' : ""}<button type="submit" class="btn btn-navy" data-testid="acc-auth-save-btn">${editing ? "Save" : "Authorise"}</button></div>
    </form>
    <div class="admin-toolbar" style="margin-top:20px"><label class="field"><span>Show</span><select id="auth-filter" class="admin-filter"><option value="">All companies</option>${opt(companies, state.authCompany)}</select></label></div>
    <div class="admin-table-wrap"><table class="admin-table" data-testid="acc-auth-table">
      <thead><tr><th>Company</th><th>Distributor</th><th>PIN prefixes</th><th>Status</th><th></th></tr></thead>
      <tbody>${list.map((a) => `<tr><td>${esc(a.company_name)}</td><td>${esc(a.distributor_name)}</td><td style="max-width:260px">${a.territories.length ? esc(a.territories.join(", ")) : '<span class="cat-count">None yet</span>'}</td><td>${chip(a.status)}</td>
        <td><div class="row-actions"><button type="button" class="btn btn-outline btn-sm" data-auth-edit="${a.id}">Edit</button>
          <button type="button" class="btn btn-outline btn-sm" data-auth-status="${a.id}" data-to="${a.status === "active" ? "suspended" : "active"}">${a.status === "active" ? "Suspend" : "Activate"}</button>
          <button type="button" class="btn btn-danger btn-sm" data-auth-del="${a.id}">Delete</button></div></td></tr>`).join("") || '<tr><td colspan="5">No authorisations yet.</td></tr>'}</tbody>
    </table></div>`;
  document.getElementById("auth-cancel")?.addEventListener("click", reload);
  document.getElementById("auth-filter").addEventListener("change", (e) => { state.authCompany = e.target.value; reload(); });
  document.getElementById("auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const data = { company_id: editing ? editing.company_id : f.company_id.value, distributor_id: editing ? editing.distributor_id : f.distributor_id.value,
      territories: f.territories.value, status: f.status.value };
    const saved = await ctx.guarded(() => (editing ? adminApi.updateAuthorisation(editing.id, data) : adminApi.createAuthorisation(data)));
    if (saved) { toast("Saved."); reload(); }
  });
  body().querySelector("tbody").addEventListener("click", async (e) => {
    const edit = e.target.closest("[data-auth-edit]"), st = e.target.closest("[data-auth-status]"), del = e.target.closest("[data-auth-del]");
    if (edit) return renderAuth(ctx, ctx.getSeq(), list.find((a) => a.id === edit.dataset.authEdit));
    if (st) {
      const a = list.find((x) => x.id === st.dataset.authStatus);
      if (await ctx.guarded(() => adminApi.updateAuthorisation(a.id, { company_id: a.company_id, distributor_id: a.distributor_id, territories: a.territories, status: st.dataset.to }))) reload();
    }
    if (del && window.confirm("Delete this authorisation? Buyers in these PIN areas can no longer ask this distributor for this company's products.") && (await ctx.guarded(() => adminApi.deleteAuthorisation(del.dataset.authDel)))) reload();
  });
}

/* ---------- Enquiries to representatives (requests to distributors are in the Orders tab) ---------- */
async function renderEnquiries(ctx, seq) {
  const companies = await ctx.guarded(() => adminApi.companies());
  const res = await ctx.guarded(() => adminApi.repLeads({ company_id: state.enqCompany, status: state.enqStatus, page: state.enqPage }));
  if (!companies || !res || ctx.stale(seq)) return;
  const reload = () => renderEnquiries(ctx, ctx.getSeq());
  const s = res.summary;
  const label = { new: "New", contacted: "Contacted", quoted: "Quoted", won: "Won", lost: "Lost" };
  const overdue = (l) => l.lead_status === "new" && Date.now() - new Date(l.created_at).getTime() >= res.deadline_hours * 3600000;
  body().innerHTML = `
    <p class="cat-count" data-testid="acc-enq-summary"><strong>${s.total}</strong> enquiries · <strong>${s.responded}</strong> answered · average first response <strong>${s.avg_response_hours == null ? "-" : s.avg_response_hours + " h"}</strong> · <strong>${s.overdue}</strong> overdue (more than ${res.deadline_hours} h). Buyer requests to distributors are in the Orders tab.</p>
    <div class="admin-toolbar"><select id="enq-company" class="admin-filter"><option value="">All companies</option>${companies.map((c) => `<option value="${c.id}" ${state.enqCompany === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
      <select id="enq-status" class="admin-filter"><option value="">Any status</option>${Object.entries(label).map(([v, l]) => `<option value="${v}" ${state.enqStatus === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <div class="admin-table-wrap"><table class="admin-table" data-testid="acc-enquiries-table">
      <thead><tr><th>Reference</th><th>Company / rep</th><th>Buyer</th><th>Product</th><th>Status</th><th>First response</th></tr></thead>
      <tbody>${res.items.map((l) => `<tr><td><strong>${esc(l.reference)}</strong><br /><span class="cat-count">${esc(new Date(l.created_at).toLocaleString("en-IN"))}</span></td>
        <td>${esc(l.company_name)}<br /><span class="cat-count">${esc(l.rep_name)}</span></td>
        <td>${esc(l.buyer_name)}<br />${esc(l.clinic_or_firm_name)}<br /><span class="cat-count">${esc(l.city)} ${esc(l.delivery_pin_code)} · ${esc(l.phone)}</span></td>
        <td>${esc(l.product_name)}${l.message ? `<br /><span class="cat-count">${esc(l.message)}</span>` : ""}</td>
        <td><span class="status-chip status-${l.lead_status}">${label[l.lead_status] || esc(l.lead_status)}</span>${overdue(l) ? ' <span class="status-chip status-lost">Overdue</span>' : ""}</td>
        <td>${l.response_hours == null ? '<span class="cat-count">Not yet</span>' : `${l.response_hours} h`}</td></tr>`).join("") || '<tr><td colspan="6">No enquiries yet.</td></tr>'}</tbody>
    </table></div>
    <div class="pager" style="margin-top:12px"><button type="button" id="enq-prev" ${res.page <= 1 ? "disabled" : ""}>&lsaquo; Prev</button> <span class="cat-count">Page ${res.page} of ${res.pages} · ${res.total}</span> <button type="button" id="enq-next" ${res.page >= res.pages ? "disabled" : ""}>Next &rsaquo;</button></div>`;
  document.getElementById("enq-company").addEventListener("change", (e) => { state.enqCompany = e.target.value; state.enqPage = 1; reload(); });
  document.getElementById("enq-status").addEventListener("change", (e) => { state.enqStatus = e.target.value; state.enqPage = 1; reload(); });
  document.getElementById("enq-prev").addEventListener("click", () => { state.enqPage -= 1; reload(); });
  document.getElementById("enq-next").addEventListener("click", () => { state.enqPage += 1; reload(); });
}
