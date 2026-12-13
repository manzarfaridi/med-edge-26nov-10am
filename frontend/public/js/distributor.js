// Distributor panel (/distributor) — accounts with role 'distributor' (created by the admin).
// Shows only the orders routed to this distributor (no prices) and lets them track each lead:
// new -> contacted -> quoted -> won / lost. Every change is saved in the lead's history for the admin.
import { distributorApi, authApi } from "./api.js";
import { session } from "./session.js";
import { digitsOnly, esc, toast, userChip, waNumber } from "./utils.js";
import { mountViewAsBanner } from "./view-as.js";

const state = { status: "", q: "", page: 1 };
let me = null;
let seq = 0; // bumps on every load; slower stale responses are ignored

const root = () => document.getElementById("distributor-root");
const $ = (id) => document.getElementById(id);

const STATUS_LABELS = { new: "New", contacted: "Contacted", quoted: "Quoted", won: "Won", lost: "Lost" };
const FIELD_LABELS = { contacted: "Contacted", quoted: "Quoted", won: "Won (order confirmed)", lost: "Lost" };

const isOverdue = (l) => l.lead_status === "new" && Date.now() - new Date(l.routed_at || l.created_at).getTime() >= (me.response_deadline_hours || 6) * 3600000;

const chip = (s) => `<span class="status-chip status-${esc(s)}">${esc(STATUS_LABELS[s] || s)}</span>`;

function formatDateTime(iso) {
  return iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
}

function timeAgo(iso) {
  if (!iso) return "";
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins} min ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)} h ago`;
  return `${Math.floor(mins / 1440)} d ago`;
}

function eventLabel(e) {
  if (e.event.startsWith("status:")) return `Marked ${STATUS_LABELS[e.event.slice(7)] || e.event.slice(7)}`;
  return { created: "Order placed", routed: "Sent to distributor", assigned: "Assigned by admin", unassigned: "Waiting for distributor", reminder: "Reminder sent" }[e.event] || e.event;
}

/* ---------- Login ---------- */
function renderLogin(message = "") {
  root().innerHTML = `
    <div class="admin-login">
      <form class="admin-login-card" id="dist-login-form" data-testid="distributor-login-form">
        <div class="logo"><span class="logo-mark"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z"/></svg></span><span class="logo-text">Med<span>-Edge</span></span></div>
        <h1>Distributor Panel</h1>
        <p>Log in with the email and password given by Med-Edge.</p>
        <label class="field"><span>Email</span><input type="email" id="dist-email" autocomplete="username" required data-testid="distributor-email-input" /></label>
        <label class="field" style="margin-top:12px"><span>Password</span><input type="password" id="dist-password" autocomplete="current-password" required data-testid="distributor-password-input" /></label>
        <p class="form-error" id="dist-login-error" data-testid="distributor-login-error" ${message ? "" : "hidden"}>${esc(message)}</p>
        <button type="submit" class="btn btn-navy" data-testid="distributor-login-btn">Log in</button>
      </form>
    </div>`;
  $("dist-login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true;
    const showErr = (m) => { $("dist-login-error").textContent = m; $("dist-login-error").hidden = false; btn.disabled = false; };
    try {
      const res = await authApi.login($("dist-email").value.trim(), $("dist-password").value);
      if (res.user.role !== "distributor") return showErr("This is not a distributor account.");
      session.set(res.token, res.user);
      await renderPanel();
    } catch (err) {
      showErr(err.message);
    }
  });
  $("dist-email").focus();
}

function logout(message) {
  session.logout();
  renderLogin(message);
}

async function guarded(fn) {
  try {
    return await fn();
  } catch (err) {
    if (err.status === 401 || err.status === 403) logout(err.message || "Please log in again.");
    else toast(err.message, true);
    return null;
  }
}

/* ---------- Panel ---------- */
async function renderPanel() {
  me = await guarded(() => distributorApi.me());
  if (!me) return;
  root().innerHTML = `
    <div class="admin-top"><div class="container admin-top-inner">
      <span class="logo"><span class="logo-mark"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z"/></svg></span><span class="logo-text">Med<span>-Edge</span></span></span>
      <span class="tag">Distributor</span>
      <div class="admin-top-actions">${userChip(me.name, "distributor-user-name")}<button type="button" class="btn btn-ghost-light btn-sm" id="dist-logout" data-testid="distributor-logout-btn">Log out</button></div>
    </div></div>
    <div class="container" style="padding-bottom:48px">
      <div class="admin-panel" data-testid="distributor-welcome">
        <h2>${esc(me.name)}</h2>
        <p class="sub">Your territory (PIN prefixes): <strong>${me.territories.length ? esc(me.territories.join(", ")) : "none assigned yet"}</strong>. Orders from these areas come to you. Please respond to each new lead within ${esc(me.response_deadline_hours)} hours and update its status so Med-Edge knows you are on it.</p>
        <div class="lead-counts" id="lead-counts" data-testid="lead-counts"></div>
        <div class="admin-toolbar">
          <label class="field"><input type="search" id="lead-search" placeholder="Search order no., buyer, city, PIN, phone" data-testid="lead-search-input" /></label>
          <select class="admin-filter" id="lead-status-filter" data-testid="lead-status-filter">
            <option value="">All statuses</option>
            ${Object.entries(STATUS_LABELS).map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}
          </select>
        </div>
        <div id="lead-list" data-testid="lead-list"><p class="muted-text">Loading…</p></div>
        <nav class="pagination" id="lead-pager"></nav>
      </div>
    </div>`;
  mountViewAsBanner(root(), me.name);
  $("dist-logout").addEventListener("click", () => logout());
  let timer;
  $("lead-search").addEventListener("input", (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; loadLeads(); }, 300);
  });
  $("lead-status-filter").value = state.status;
  $("lead-status-filter").addEventListener("change", (e) => { state.status = e.target.value; state.page = 1; loadLeads(); });
  $("lead-counts").addEventListener("click", (e) => {
    const b = e.target.closest("[data-status]");
    if (!b) return;
    state.status = state.status === b.dataset.status ? "" : b.dataset.status;
    state.page = 1;
    $("lead-status-filter").value = state.status;
    loadLeads();
  });
  $("lead-pager").addEventListener("click", (e) => {
    const b = e.target.closest("[data-p]");
    if (b && !b.disabled) { state.page = Number(b.dataset.p); loadLeads(); }
  });
  $("lead-list").addEventListener("click", onLeadClick);
  await loadLeads();
}

function historyHTML(history) {
  return `<ul class="lead-history">${[...history].reverse().map((e) => `<li><span>${formatDateTime(e.at)}</span> <strong>${esc(eventLabel(e))}</strong> <em>${esc(e.by)}</em>${e.detail ? ` — ${esc(e.detail)}` : ""}</li>`).join("")}</ul>`;
}

function leadCard(l) {
  const phone = digitsOnly(l.phone);
  const waText = `Hello ${l.buyer_name}, this is ${me.name}. I am contacting you about your Med-Edge order ${l.order_reference_no}.`;
  const options = Object.entries(FIELD_LABELS).map(([v, label]) => `<option value="${v}" ${v === l.lead_status ? "selected" : ""}>${label}</option>`).join("");
  return `
    <article class="lead-card" data-lead="${esc(l.id)}" data-testid="lead-card-${esc(l.order_reference_no)}">
      <header>
        <div><strong>${esc(l.order_reference_no)}</strong> ${chip(l.lead_status)}${isOverdue(l) ? ' <span class="status-chip status-lost" data-testid="lead-overdue-badge">Overdue: please respond</span>' : ""}
          ${l.buyer_kyc_verified ? '<span class="kyc-badge kyc-verified">KYC Verified buyer</span>' : ""}</div>
        <span class="cat-count">Received ${esc(formatDateTime(l.routed_at || l.created_at))} (${esc(timeAgo(l.routed_at || l.created_at))})</span>
      </header>
      <div class="lead-buyer">
        <div><strong>${esc(l.buyer_name)}</strong><br/>${esc(l.clinic_or_firm_name)}<br/><span class="cat-count">${esc(l.city)} · PIN ${esc(l.delivery_pin_code)}</span></div>
        <div class="lead-contact">
          <a class="btn btn-whatsapp btn-sm" href="https://wa.me/${esc(waNumber(l.phone))}?text=${encodeURIComponent(waText)}" target="_blank" rel="noopener" data-testid="lead-wa-${esc(l.order_reference_no)}">WhatsApp buyer</a>
          <a class="btn btn-outline btn-sm" href="tel:${esc(phone)}">Call ${esc(l.phone)}</a>
        </div>
      </div>
      <table class="lead-items"><thead><tr><th>Product</th><th>Company</th><th>Qty</th></tr></thead>
        <tbody>${l.items.map((i) => `<tr><td>${esc(i.product_name)}<br/><span class="cat-count">${esc(i.sub_category)}</span></td><td>${esc(i.company_name)}</td><td>${esc(i.quantity)}</td></tr>`).join("")}</tbody></table>
      ${l.notes ? `<p class="lead-notes"><strong>Buyer's notes:</strong> ${esc(l.notes)}</p>` : ""}
      <div class="lead-update">
        <select class="admin-filter" data-status-select data-testid="lead-status-select-${esc(l.order_reference_no)}"><option value="">Change status…</option>${options}</select>
        <input class="inline-note" maxlength="300" placeholder="Note (optional, e.g. rate quoted, reason lost)" value="" data-note data-testid="lead-note-${esc(l.order_reference_no)}" />
        <button type="button" class="btn btn-navy btn-sm" data-update data-testid="lead-update-${esc(l.order_reference_no)}">Update</button>
      </div>
      ${l.lead_note ? `<p class="cat-count">Last note: ${esc(l.lead_note)}</p>` : ""}
      <details><summary>History</summary>${historyHTML(l.history)}</details>
    </article>`;
}

async function loadLeads() {
  const mine = ++seq;
  const data = await guarded(() => distributorApi.leads({ status: state.status, q: state.q, page: state.page }));
  if (!data || mine !== seq || !$("lead-list")) return;
  $("lead-counts").innerHTML = Object.entries(STATUS_LABELS).map(([s, label]) => `
    <button type="button" class="lead-count status-${s} ${state.status === s ? "is-active" : ""}" data-status="${s}" data-testid="lead-count-${s}"><strong>${data.counts[s]}</strong><span>${label}</span></button>`).join("");
  $("lead-list").innerHTML = data.items.length ? data.items.map(leadCard).join("")
    : `<p class="muted-text">${state.status || state.q ? "No leads match this filter." : "No leads yet. Orders from your territory will appear here."}</p>`;
  $("lead-pager").innerHTML = data.pages > 1
    ? `<button type="button" class="btn btn-outline btn-sm" data-p="${data.page - 1}" ${data.page <= 1 ? "disabled" : ""}>Previous</button><span>Page ${data.page} of ${data.pages}</span><button type="button" class="btn btn-outline btn-sm" data-p="${data.page + 1}" ${data.page >= data.pages ? "disabled" : ""}>Next</button>`
    : "";
}

async function onLeadClick(e) {
  const btn = e.target.closest("[data-update]");
  if (!btn) return;
  const card = btn.closest("[data-lead]");
  const status = card.querySelector("[data-status-select]").value;
  if (!status) return toast("Choose a status first.", true);
  btn.disabled = true;
  const res = await guarded(() => distributorApi.setStatus(card.dataset.lead, { status, note: card.querySelector("[data-note]").value.trim() }));
  btn.disabled = false;
  if (res) {
    toast(`Marked ${STATUS_LABELS[status]}.`);
    loadLeads();
  }
}

export async function init() {
  document.title = "Distributor Panel | Med-Edge";
  if (session.user()?.role === "distributor") await renderPanel();
  else renderLogin();
}
