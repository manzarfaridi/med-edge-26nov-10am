// Account summary cards, scheme progress and ledger tables (used by /account and the admin panel).
import { formatDate } from "./session.js";
import { esc, formatINR } from "./utils.js";

function card(label, value, sub, testid) {
  return `<div class="sum-card" data-testid="${testid}"><span>${label}</span><strong>${value}</strong>${sub ? `<em>${sub}</em>` : ""}</div>`;
}

function itemsList(items) {
  return `<ul class="ledger-items">${items.map((i) => `<li>${esc(i.product_name)} <span>× ${i.quantity}</span></li>`).join("")}</ul>`;
}

function progress(label, done, target, pct, testid) {
  return `
    <div class="progress-block" data-testid="${testid}">
      <div class="progress-head"><span>${label}</span><strong>${done} / ${target}</strong></div>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      <span class="progress-pct">${pct}% complete</span>
    </div>`;
}

export function ledgerHTML(data, { showPrint = true } = {}) {
  const { summary: s, scheme: sc, ledger, pending, rejected } = data;
  const met = [sc.orders_target_met && `Order Sequence Target (${sc.orders_done} / ${sc.target_orders} orders)`,
    sc.volume_target_met && `Volume Target (${formatINR(sc.volume_done)} / ${formatINR(sc.target_volume)})`].filter(Boolean);
  return `
  ${sc.milestone_achieved ? `
  <div class="milestone-banner" data-testid="scheme-milestone-banner">
    <span class="gold-badge" data-testid="scheme-milestone-badge">&#9733; Scheme Milestone Achieved</span>
    <div><strong>Congratulations! ${esc(sc.title)} milestone reached.</strong>
      <span>Completed: ${met.join(" and ")}.${sc.eligible ? " Both targets are complete — you are fully eligible for the scheme." : ""}</span></div>
    <button type="button" class="banner-x" data-dismiss-banner aria-label="Close" data-testid="scheme-milestone-close">&times;</button>
  </div>` : ""}
  <div class="sum-grid">
    ${card("Total Approved Orders", s.approved_orders, "Order sequence count", "summary-approved-orders")}
    ${card("Approved Volume", formatINR(s.approved_value), `${s.approved_quantity.toLocaleString("en-IN")} units`, "summary-approved-value")}
    ${card("Pending Approval", s.pending_orders, "Not counted in ledger", "summary-pending-orders")}
    ${card("Scheme Status", sc.eligible ? "Eligible" : sc.milestone_achieved ? "Milestone Achieved" : "In Progress", esc(sc.title), "summary-scheme-status")}
  </div>

  <section class="panel scheme-panel">
    <h2>${esc(sc.title)}</h2>
    <div class="scheme-grid">
      ${progress("Order Sequence Target", sc.orders_done, `${sc.target_orders} Orders`, sc.orders_pct, "scheme-orders-progress")}
      ${progress("Volume Target", formatINR(sc.volume_done), formatINR(sc.target_volume), sc.volume_pct, "scheme-volume-progress")}
    </div>
  </section>

  <section class="panel ledger-panel" id="ledger-statement">
    <div class="ledger-head">
      <h2>Ledger Statement (Approved Orders)</h2>
      ${showPrint ? '<button type="button" class="btn btn-outline btn-sm no-print" id="print-ledger" data-testid="print-ledger-btn">Print / Download Statement</button>' : ""}
    </div>
    ${ledger.length ? `
    <div class="admin-table-wrap"><table class="admin-table ledger-table" data-testid="ledger-table">
      <thead><tr><th>Seq</th><th>Order Ref</th><th>Approved</th><th>Products</th><th>Qty</th><th>Order Value</th><th>Running Total</th></tr></thead>
      <tbody>${ledger.map((r) => `
        <tr data-testid="ledger-row-${esc(r.order_reference_no)}">
          <td><strong>#${r.sequence}</strong></td><td>${esc(r.order_reference_no)}</td><td>${formatDate(r.approved_at)}</td>
          <td>${itemsList(r.items)}</td><td>${r.total_quantity}</td><td>${formatINR(r.total_amount)}</td><td><strong>${formatINR(r.running_total)}</strong></td>
        </tr>`).join("")}</tbody>
    </table></div>` : '<p class="muted-text" data-testid="ledger-empty">No approved orders yet. Orders appear here once Med-Edge approves them.</p>'}
  </section>

  <section class="panel">
    <h2>Pending Verification</h2>
    ${pending.length ? `
    <div class="admin-table-wrap"><table class="admin-table" data-testid="pending-orders-table">
      <thead><tr><th>Order Ref</th><th>Placed</th><th>Products</th><th>Qty</th><th>Status</th></tr></thead>
      <tbody>${pending.map((o) => `<tr><td>${esc(o.order_reference_no)}</td><td>${formatDate(o.created_at)}</td><td>${itemsList(o.items)}</td><td>${o.total_quantity}</td><td><span class="kyc-badge kyc-pending">Awaiting approval</span></td></tr>`).join("")}</tbody>
    </table></div>` : '<p class="muted-text">No orders waiting for approval.</p>'}
  </section>

  ${rejected.length ? `
  <section class="panel">
    <h2>Rejected Orders</h2>
    <div class="admin-table-wrap"><table class="admin-table">
      <thead><tr><th>Order Ref</th><th>Placed</th><th>Products</th><th>Qty</th><th>Note</th></tr></thead>
      <tbody>${rejected.map((o) => `<tr><td>${esc(o.order_reference_no)}</td><td>${formatDate(o.created_at)}</td><td>${itemsList(o.items)}</td><td>${o.total_quantity}</td><td>${esc(o.admin_note) || "—"}</td></tr>`).join("")}</tbody>
    </table></div>
  </section>` : ""}`;
}

/** Prints ONLY the given container on A4: it is copied into a print sheet and everything else is hidden. */
export function bindPrint(root) {
  root.querySelector("#print-ledger")?.addEventListener("click", () => {
    document.getElementById("print-sheet")?.remove();
    const sheet = document.createElement("div");
    sheet.id = "print-sheet";
    sheet.innerHTML = `<div class="print-head"><strong>Med-Edge — Account Summary &amp; Ledger Statement</strong><span>Printed on ${new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</span></div>${root.innerHTML}`;
    document.body.appendChild(sheet);
    document.body.classList.add("print-ledger-only");
    const cleanup = () => {
      document.body.classList.remove("print-ledger-only");
      sheet.remove();
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
  });
}
