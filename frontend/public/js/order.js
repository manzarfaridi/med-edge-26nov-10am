// Floating order bar + "Review & Send Order" modal + WhatsApp message builder.
import { publicApi } from "./api.js";
import { cart } from "./cart.js";
import { buildPO, downloadPO, money, sharePO } from "./po.js";
import { session } from "./session.js";
import { bindTrackShare, trackShareHTML, trackingUrl } from "./track-share.js";
import { clampQty, debounce, digitsOnly, esc, formatINR, imgSrc, toast, waNumber } from "./utils.js";

const BUYER_KEY = "medEdgeBuyer";
let settingsRef = {};

const $ = (id) => document.getElementById(id);

function renderBar() {
  const count = cart.count();
  $("order-bar").hidden = count === 0;
  document.body.classList.toggle("has-order-bar", count > 0);
  $("order-bar-summary").textContent = `${count} Product${count === 1 ? "" : "s"} Selected (Total Qty: ${cart.totalQty()})`;
}

function rowHTML(item) {
  const id = esc(item.id);
  return `
  <tr data-order-id="${id}" data-testid="order-row-${id}">
    <td><div class="ot-product"><img src="${esc(imgSrc(item.image_url_1))}" alt="" onerror="this.onerror=null;this.src='/images/placeholder.svg'" /><div><strong>${esc(item.product_name)}</strong><div class="cat-count">MRP ${formatINR(item.mrp_price)}</div></div></div></td>
    <td data-label="Company">${esc(item.company_name)}</td>
    <td data-label="Sub-category">${esc(item.sub_category)}</td>
    <td>
      <div class="qty qty-sm">
        <button type="button" data-order-step="-1" aria-label="Decrease" data-testid="order-qty-dec-${id}">&minus;</button>
        <input type="number" min="1" value="${item.qty}" data-order-qty aria-label="Quantity" data-testid="order-qty-input-${id}" />
        <button type="button" data-order-step="1" aria-label="Increase" data-testid="order-qty-inc-${id}">+</button>
      </div>
    </td>
    <td><button type="button" class="ot-remove" data-order-remove data-testid="order-remove-${id}">Remove</button></td>
  </tr>`;
}

function renderTable() {
  const items = cart.all();
  $("order-items").innerHTML = items.map(rowHTML).join("");
  $("order-empty").hidden = items.length > 0;
  $("order-modal-total").textContent = items.length ? `${items.length} products · Total Qty ${cart.totalQty()}` : "";
}

/* ---------- Pro: Grand Sum & Tax Breakdown (computed on the server from supply price + GST) ---------- */
let quoteAllowed = true; // flips to false when the server says this account is not Pro
let quoteSeq = 0;

async function fetchQuote() {
  if (!session.user() || !quoteAllowed || !cart.count()) return null;
  try {
    return await publicApi.proQuote(cart.all().map((i) => ({ product_id: i.id, quantity: i.qty })));
  } catch (err) {
    if (err.status === 403 || err.status === 401) quoteAllowed = false;
    return null;
  }
}

function quoteHTML(q) {
  const rows = q.lines.map((l) => `<tr><td>${esc(l.product_name)}</td><td class="num" data-label="Qty">${l.quantity}</td><td class="num" data-label="Supply rate">${money(l.unit_price)}</td><td class="num" data-label="GST">${l.gst_rate}%</td><td class="num" data-label="Amount">${money(l.line_total)}</td></tr>`).join("");
  const gst = q.gst_breakdown.map((g) => `
    <div class="qt-row"><span>CGST ${g.rate / 2}% on ${money(g.taxable)}</span><strong>${money(g.cgst)}</strong></div>
    <div class="qt-row"><span>SGST ${g.rate / 2}% on ${money(g.taxable)}</span><strong>${money(g.sgst)}</strong></div>`).join("");
  return `
    <div class="quote-table-wrap"><table class="quote-table"><thead><tr><th>Product</th><th class="num">Qty</th><th class="num">Supply rate</th><th class="num">GST</th><th class="num">Amount</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="quote-sum" data-testid="quote-summary">
      <div class="qt-row"><span>Subtotal (before GST)</span><strong data-testid="quote-subtotal">${money(q.subtotal)}</strong></div>
      ${gst}
      <div class="qt-row"><span>Total GST</span><strong data-testid="quote-total-gst">${money(q.total_gst)}</strong></div>
      <div class="qt-row qt-grand"><span>Final Total</span><strong data-testid="quote-grand-total">${money(q.grand_total)}</strong></div>
    </div>
    <p class="cat-count">Intra-state supply: GST splits into CGST + SGST. Other states: IGST (same total). Final rates are confirmed by the distributor.</p>`;
}

const refreshQuote = debounce(async () => {
  const box = $("order-quote");
  if ($("order-modal").hidden || !session.user() || !quoteAllowed || !cart.count()) { box.hidden = true; return; }
  const seq = ++quoteSeq;
  const q = await fetchQuote();
  if (seq !== quoteSeq) return;
  box.hidden = !q;
  if (q) $("order-quote-body").innerHTML = quoteHTML(q);
}, 250);

/* ---------- Purchase Order PDF ---------- */
let lastPO = null; // { file, text, waUrl } of the order just saved

function showPoActions(file, refNo, buyer, waUrl) {
  if (!file) return;
  lastPO = { file, waUrl, text: `Purchase Order ${refNo} from ${buyer.firm_name} (PIN ${buyer.pin_code}). PDF attached - Med-edge.in` };
  $("order-po-actions").hidden = false;
}

const DEFAULT_SUBMIT_LABEL = "Send Order via WhatsApp";
const tableWrap = () => document.querySelector("#order-modal .order-table-wrap");

function resetModalView() {
  tableWrap().style.display = "";
  $("order-form").style.display = "";
  $("order-result").hidden = true;
  $("order-po-actions").hidden = true;
  let trackShare = $("order-track-share");
  if (!trackShare && $("order-result")) {
    trackShare = document.createElement("div");
    trackShare.id = "order-track-share";
    $("order-result").appendChild(trackShare);
  }
  if (trackShare) {
    trackShare.hidden = true;
    trackShare.innerHTML = "";
  }
  lastPO = null;
  $("order-pin-route").hidden = true;
  $("order-submit-label").textContent = DEFAULT_SUBMIT_LABEL;
}

/** Replaces the form with a final message (used when no distributor covers the PIN). */
function showResult(title, text) {
  $("order-result-title").textContent = title;
  $("order-result-text").textContent = text;
  tableWrap().style.display = "none";
  $("order-quote").hidden = true;
  $("order-form").style.display = "none";
  $("order-result").hidden = false;
}

/** Order confirmation: "Track your order" link with Copy + WhatsApp share. */
function showTrackShare(ref, phone) {
  const box = $("order-track-share");
  box.innerHTML = `<p class="cat-count">Track this order anytime: <a href="${esc(trackingUrl(ref, phone))}" target="_blank" rel="noopener" data-testid="order-track-link">${esc(ref)} live status</a></p>${trackShareHTML(ref, phone, "order-confirm")}`;
  box.hidden = false;
  bindTrackShare(box);
}

let pinSeq = 0;
/** Tells the buyer, before sending, who will receive the order for this PIN. */
async function updatePinRoute(pin) {
  const note = $("order-pin-route");
  const label = $("order-submit-label");
  if (!/^[1-9][0-9]{5}$/.test(pin)) {
    note.hidden = true;
    label.textContent = DEFAULT_SUBMIT_LABEL;
    return;
  }
  const seq = ++pinSeq;
  try {
    const r = await publicApi.pinRoute(pin);
    if (seq !== pinSeq) return;
    note.hidden = false;
    note.classList.toggle("is-covered", r.covered);
    note.classList.toggle("is-uncovered", !r.covered);
    note.textContent = r.covered
      ? `Your order will go to our distributor for this area: ${r.distributor_name}.`
      : "We have no distributor for this PIN code yet. Your order will be saved as an enquiry and our team will contact you. WhatsApp will not open.";
    label.textContent = r.covered ? DEFAULT_SUBMIT_LABEL : "Send Enquiry to Admin";
  } catch {
    if (seq !== pinSeq) return; // the order can still be sent; the server routes it
    note.hidden = true;
    label.textContent = DEFAULT_SUBMIT_LABEL;
  }
}

function openModal() {
  resetModalView();
  renderTable();
  $("order-form-error").hidden = true;
  $("order-modal").hidden = false;
  document.body.classList.add("modal-open");
  refreshQuote();
}

function closeModal() {
  $("order-modal").hidden = true;
  document.body.classList.remove("modal-open");
}

export function openOrderModal() {
  openModal();
}

/** Builds the itemised WhatsApp text. */
function buildMessage(buyer, refNo, distributorName = "") {
  const items = cart.all();
  const lines = [
    `*Order Ref: ${refNo}*`,
    "*New Order Inquiry - Med-Edge (Dedicated Medical Sutures Search & Hospital Supply)*",
    "",
    `*Buyer:* ${buyer.buyer_name}`,
    `*Clinic/Hospital/Firm:* ${buyer.firm_name}`,
    `*City:* ${buyer.city}`,
    `*Phone:* ${buyer.phone}`,
    `*Delivery PIN:* ${buyer.pin_code}`,
    ...(distributorName ? [`*Distributor:* ${distributorName}`] : []),
    "",
    `*Items (${items.length} products, Total Qty: ${cart.totalQty()})*`,
  ];
  items.forEach((item, i) => {
    lines.push(`${i + 1}. ${item.product_name}`);
    lines.push(`   Company: ${item.company_name} | Sub-category: ${item.sub_category}`);
    lines.push(`   Qty: ${item.qty} | MRP: ${formatINR(item.mrp_price)}`);
  });
  if (buyer.notes) lines.push("", `*Delivery Notes:* ${buyer.notes}`);
  lines.push("", "Please confirm availability and supply rates.");
  return lines.join("\n");
}

function readBuyer(form) {
  const data = Object.fromEntries(new FormData(form).entries());
  Object.keys(data).forEach((k) => (data[k] = String(data[k]).trim()));
  return data;
}

function validate(form, buyer) {
  form.querySelectorAll(".field").forEach((f) => f.classList.remove("has-error"));
  const missing = ["buyer_name", "firm_name", "city", "pin_code", "phone"].filter((k) => !buyer[k]);
  missing.forEach((k) => form.elements[k].closest(".field").classList.add("has-error"));
  if (!cart.count()) return "Please select at least one product.";
  if (missing.length) return "Please fill in all required (*) fields.";
  if (!/^[1-9][0-9]{5}$/.test(buyer.pin_code)) {
    form.elements.pin_code.closest(".field").classList.add("has-error");
    return "Please enter a valid 6-digit delivery PIN code.";
  }
  const digits = digitsOnly(buyer.phone);
  if (digits.length < 10 || digits.length > 15) {
    form.elements.phone.closest(".field").classList.add("has-error");
    return "Please enter a valid phone number (10-15 digits).";
  }
  return "";
}

function showFormError(msg) {
  $("order-form-error").textContent = msg;
  $("order-form-error").hidden = !msg;
}

/** 1) save the order, 2) if a distributor owns the PIN open WhatsApp to them, otherwise keep it as an admin enquiry. */
async function onSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const buyer = readBuyer(form);
  buyer.pin_code = digitsOnly(buyer.pin_code);
  const error = validate(form, buyer);
  showFormError(error);
  if (error) return;
  localStorage.setItem(BUYER_KEY, JSON.stringify({ buyer_name: buyer.buyer_name, firm_name: buyer.firm_name, phone: buyer.phone }));

  const btn = form.querySelector("[type=submit]");
  btn.disabled = true;
  const tab = window.open("", "_blank"); // opened now so popup blockers allow it
  try {
    const saved = await publicApi.createOrder({
      buyer_name: buyer.buyer_name, clinic_or_firm_name: buyer.firm_name, city: buyer.city,
      phone: buyer.phone, delivery_pin_code: buyer.pin_code, notes: buyer.notes,
      items: cart.all().map((i) => ({ product_id: i.id, quantity: i.qty })),
    });
    // Snapshot for the Purchase Order BEFORE the cart is cleared
    const items = cart.all().map((i) => ({ ...i }));
    const quote = await fetchQuote();
    let po = null; // a PDF problem must never look like a failed order: the order is already saved
    try { po = buildPO({ refNo: saved.order_reference_no, date: new Date(), buyer, distributorName: saved.distributor?.name || "",
      items: items.map((i) => ({ id: i.id, product_name: i.product_name, company_name: i.company_name, sub_category: i.sub_category, qty: i.qty })), quote }); } catch { po = null; }
    const message = buildMessage(buyer, saved.order_reference_no, saved.distributor?.name || "");
    const waUrl = saved.routed && saved.distributor ? `https://wa.me/${waNumber(saved.distributor.whatsapp_number)}?text=${encodeURIComponent(message)}` : "";
    cart.clear();
    form.elements.notes.value = "";
    if (!waUrl) {
      // No distributor owns this PIN yet: nothing goes to WhatsApp, admin follows up.
      if (tab) tab.close();
      showResult(`Enquiry ${saved.order_reference_no} received`,
        `We don't have a distributor for PIN ${buyer.pin_code} yet. Our team has your order and will contact you on ${buyer.phone} once a distributor is assigned. Nothing was sent on WhatsApp. You can download your Purchase Order below.`);
      showPoActions(po, saved.order_reference_no, buyer, "");
      showTrackShare(saved.order_reference_no, buyer.phone);
      return;
    }
    if (tab) {
      tab.opener = null;
      tab.location.href = waUrl;
    } else {
      window.location.href = waUrl;
    }
    showResult(`Order ${saved.order_reference_no} saved${saved.linked_to_account ? " to your account" : ""}`,
      "WhatsApp has opened with your order: tap Send there to place it. Your Purchase Order (PDF) is ready below to download or share.");
    showPoActions(po, saved.order_reference_no, buyer, waUrl);
    showTrackShare(saved.order_reference_no, buyer.phone);
  } catch (err) {
    if (tab) tab.close();
    showFormError(`Could not save your order: ${err.message}`);
  } finally {
    btn.disabled = false;
  }
}

function bindTableEvents() {
  const tbody = $("order-items");
  tbody.addEventListener("click", (e) => {
    const row = e.target.closest("[data-order-id]");
    if (!row) return;
    const id = row.dataset.orderId;
    if (e.target.closest("[data-order-remove]")) {
      cart.remove(id);
    } else if (e.target.closest("[data-order-step]")) {
      const step = Number(e.target.closest("[data-order-step]").dataset.orderStep);
      cart.setQty(id, clampQty(cart.get(id).qty + step));
    }
  });
  tbody.addEventListener("change", (e) => {
    if (!e.target.matches("[data-order-qty]")) return;
    cart.setQty(e.target.closest("[data-order-id]").dataset.orderId, clampQty(e.target.value));
  });
}

function restoreBuyer(form) {
  try {
    const saved = JSON.parse(localStorage.getItem(BUYER_KEY)) || {};
    ["buyer_name", "firm_name", "phone"].forEach((k) => saved[k] && (form.elements[k].value = saved[k])); // City is never pre-filled
  } catch {
    /* ignore corrupt data */
  }
  const user = session.user(); // logged-in buyers: auto-fill from the account
  if (user) {
    form.elements.buyer_name.value = user.full_name;
    form.elements.firm_name.value = user.clinic_or_firm_name;
    form.elements.phone.value = user.phone;
  }
}

export function initOrder(settings) {
  settingsRef = settings;
  const form = $("order-form");
  restoreBuyer(form);
  form.addEventListener("submit", onSubmit);
  const checkPin = debounce((pin) => updatePinRoute(pin), 300);
  form.elements.pin_code.addEventListener("input", (e) => {
    e.target.value = digitsOnly(e.target.value).slice(0, 6);
    checkPin(e.target.value);
  });
  bindTableEvents();
  $("po-download").addEventListener("click", () => lastPO && downloadPO(lastPO.file));
  $("po-share").addEventListener("click", async () => {
    if (!lastPO) return;
    const how = await sharePO(lastPO.file, lastPO.text, lastPO.waUrl);
    if (how === "downloaded") toast("PDF downloaded. Attach it in WhatsApp (paperclip) and send.");
  });

  $("order-bar-review").addEventListener("click", openModal);
  $("order-bar-clear").addEventListener("click", () => cart.clear());
  document.querySelectorAll("[data-close-modal]").forEach((el) => el.addEventListener("click", closeModal));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("order-modal").hidden) closeModal();
  });

  document.addEventListener("cart:change", () => {
    renderBar();
    if (!$("order-modal").hidden) { renderTable(); refreshQuote(); }
  });
  renderBar();
}
