// Representative panel (/rep): a rep sees the enquiries buyers sent to them and moves each one
// through contacted -> quoted -> won / lost. There are no prices on this page.
import { authApi, repApi } from "./api.js";
import { session } from "./session.js";
import { autoStackTables, digitsOnly, esc, toast, userChip, waNumber } from "./utils.js";
import { mountViewAsBanner } from "./view-as.js";

const LABEL = { new: "New", contacted: "Contacted", quoted: "Quoted", won: "Won", lost: "Lost" };
const state = { status: "", q: "", page: 1 };
let me = null;

const root = () => document.getElementById("rep-root");
const $ = (id) => document.getElementById(id);
const chip = (s) => `<span class="status-chip status-${s}">${LABEL[s] || esc(s)}</span>`;
const when = (iso) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "");

function renderLogin(message = "") {
  root().innerHTML = `
    <div class="admin-login"><form class="admin-login-card" id="rep-login-form" data-testid="rep-login-form">
      <div class="logo"><span class="logo-mark"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z"/></svg></span><span class="logo-text">Med<span>-Edge</span></span></div>
      <h1>Representative Panel</h1><p>Log in with the email and password given to you.</p>
      <label class="field"><span>Email</span><input type="email" id="rep-email" autocomplete="username" required data-testid="rep-email-input" /></label>
      <label class="field" style="margin-top:12px"><span>Password</span><input type="password" id="rep-password" autocomplete="current-password" required data-testid="rep-password-input" /></label>
      <p class="form-error" id="rep-login-error" data-testid="rep-login-error" ${message ? "" : "hidden"}>${esc(message)}</p>
      <button type="submit" class="btn btn-navy" data-testid="rep-login-btn">Log in</button>
    </form></div>`;
  $("rep-login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true;
    const fail = (m) => { $("rep-login-error").textContent = m; $("rep-login-error").hidden = false; btn.disabled = false; };
    try {
      const res = await authApi.login($("rep-email").value.trim(), $("rep-password").value);
      if (res.user.role !== "rep") return fail("This is not a representative account.");
      session.set(res.token, res.user);
      await renderPanel();
    } catch (err) { fail(err.message); }
  });
  $("rep-email").focus();
}

function logout(message) { session.logout(); renderLogin(message); }

async function guarded(fn) {
  try { return await fn(); } catch (err) {
    if (err.status === 401) logout(err.message || "Please log in again.");
    else toast(err.message, true);
    return null;
  }
}

async function renderPanel() {
  me = await guarded(() => repApi.me());
  if (!me) return;
  root().innerHTML = `
    <div class="admin-top"><div class="container admin-top-inner">
      <span class="logo"><span class="logo-mark"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z"/></svg></span><span class="logo-text">Med<span>-Edge</span></span></span>
      <span class="tag">Representative</span>
      <div class="admin-top-actions">${userChip(me.name, "rep-user-name")}<button type="button" class="btn btn-ghost-light btn-sm" id="rep-logout" data-testid="rep-logout-btn">Log out</button></div>
    </div></div>
    <div class="container" style="padding-bottom:48px"><div class="admin-panel">
      <h2>${esc(me.name)}</h2>
      <p class="sub">${esc(me.company_name)} · ${esc(me.designation)}${me.territories.length ? ` · PIN areas: ${esc(me.territories.join(", "))}` : ""}. Please answer each new enquiry within ${me.response_deadline_hours} hours.</p>
      <div id="rep-body"></div>
    </div></div>`;
  mountViewAsBanner(root(), me.name);
  autoStackTables($("rep-body"));
  $("rep-logout").addEventListener("click", () => logout());
  await renderLeads();
}

function waLink(phone) { const n = waNumber(phone); return n ? `https://wa.me/${n}` : ""; }

async function renderLeads() {
  const res = await guarded(() => repApi.leads({ status: state.status, q: state.q, page: state.page }));
  if (!res) return;
  const deadlineMs = me.response_deadline_hours * 3600 * 1000;
  const overdue = (l) => l.lead_status === "new" && Date.now() - new Date(l.created_at).getTime() >= deadlineMs;
  $("rep-body").innerHTML = `
    <div class="lead-counts" data-testid="rep-counts">${Object.keys(LABEL).map((s) => `<button type="button" class="status-chip status-${s}" data-filter="${s}" style="cursor:pointer;${state.status === s ? "outline:2px solid #0F2A3D" : ""}">${LABEL[s]}: ${res.counts[s] || 0}</button>`).join(" ")}
      ${state.status ? '<button type="button" class="btn btn-outline btn-sm" data-filter="">Show all</button>' : ""}</div>
    <div class="admin-toolbar"><label class="field"><input type="search" id="rep-q" placeholder="Search buyer, hospital, PIN, product" value="${esc(state.q)}" data-testid="rep-search" /></label></div>
    <div class="admin-table-wrap"><table class="admin-table table-stack" data-testid="rep-leads-table">
      <thead><tr><th>Enquiry</th><th>Buyer</th><th>Product and message</th><th>Status</th><th>Update</th></tr></thead>
      <tbody>${res.items.map((l) => `<tr data-testid="rep-lead-${l.id}">
        <td><strong>${esc(l.reference)}</strong><br /><span class="cat-count">${esc(when(l.created_at))}</span>${overdue(l) ? '<br /><span class="status-chip status-lost">Overdue</span>' : ""}</td>
        <td><strong>${esc(l.buyer_name)}</strong>${l.buyer_kyc_verified ? ' <span class="badge badge-verified">KYC Verified</span>' : ""}<br />${esc(l.clinic_or_firm_name)}<br /><span class="cat-count">${esc(l.city)} ${esc(l.delivery_pin_code)}</span><br />
          ${l.phone ? `<a href="tel:${esc(digitsOnly(l.phone))}">Call</a>${waLink(l.phone) ? ` · <a href="${esc(waLink(l.phone))}" target="_blank" rel="noopener">WhatsApp</a>` : ""}` : ""}</td>
        <td>${esc(l.product_name)}${l.message ? `<br /><span class="cat-count">&ldquo;${esc(l.message)}&rdquo;</span>` : ""}</td>
        <td>${chip(l.lead_status)}${l.lead_note ? `<br /><span class="cat-count">${esc(l.lead_note)}</span>` : ""}${l.response_hours != null ? `<br /><span class="cat-count">Answered in ${l.response_hours} h</span>` : ""}</td>
        <td><div class="row-actions">${["contacted", "quoted", "won", "lost"].map((s) => `<button type="button" class="btn btn-outline btn-sm" data-lead="${l.id}" data-to="${s}" ${l.lead_status === s ? "disabled" : ""}>${LABEL[s]}</button>`).join("")}</div>
          <details><summary class="cat-count">History</summary>${l.history.map((h) => `<div class="cat-count">${esc(when(h.at))}: ${esc(h.by)} ${esc(h.event)} ${esc(h.detail)}</div>`).join("")}</details></td></tr>`).join("") || '<tr><td colspan="5">No enquiries yet. When a buyer in your area contacts you through the portal, it will appear here.</td></tr>'}</tbody>
    </table></div>
    <p class="cat-count">Page ${res.page} of ${res.pages} · ${res.total} enquiries ${res.page > 1 ? '<button type="button" class="btn btn-outline btn-sm" id="rep-prev">Prev</button>' : ""} ${res.page < res.pages ? '<button type="button" class="btn btn-outline btn-sm" id="rep-next">Next</button>' : ""}</p>`;
  $("rep-body").querySelectorAll("[data-filter]").forEach((b) => b.addEventListener("click", () => { state.status = b.dataset.filter; state.page = 1; renderLeads(); }));
  $("rep-q").addEventListener("keydown", (e) => { if (e.key === "Enter") { state.q = e.target.value.trim(); state.page = 1; renderLeads(); } });
  $("rep-prev")?.addEventListener("click", () => { state.page -= 1; renderLeads(); });
  $("rep-next")?.addEventListener("click", () => { state.page += 1; renderLeads(); });
  $("rep-body").querySelectorAll("[data-lead]").forEach((b) => b.addEventListener("click", async () => {
    const note = ["quoted", "lost"].includes(b.dataset.to) ? (window.prompt(b.dataset.to === "lost" ? "Why was it lost? (optional)" : "Rate or note (optional)") ?? null) : "";
    if (note === null) return;
    if (await guarded(() => repApi.updateLead(b.dataset.lead, { status: b.dataset.to, note: note.trim() }))) { toast("Updated."); renderLeads(); }
  }));
}

export async function init() {
  document.title = "Representative Panel | Med-Edge";
  if (session.user()?.role === "rep") await renderPanel();
  else renderLogin();
}
