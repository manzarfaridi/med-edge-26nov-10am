// Product detail page: /product-detail?id=<product_id>
// Pro users get the full learning page; everyone else sees a locked preview + Pro benefits popup.
import { availabilityBadge } from "./availability.js";
import { briefListHTML } from "./brief.js";
import { publicApi } from "./api.js";
import { cart } from "./cart.js";
import { openOrderModal } from "./order.js";
import { initCardEvents, qtyHTML, registerProducts, syncSelections } from "./product-card.js";
import { openProModal, proCta } from "./pro-modal.js";
import { session } from "./session.js";
import { clampQty, esc, formatINR, imgSrc, safeUrl, toast, waNumber } from "./utils.js";

const root = () => document.getElementById("detail-root");

/* ---------- small renderers ---------- */
function kvLines(text) {
  return String(text || "").split("\n").map((l) => l.trim()).filter((l) => l.includes(":"))
    .map((l) => { const [k, ...r] = l.split(":"); return [k.trim(), r.join(":").trim()]; });
}

function specsHTML(text, testid) {
  const lines = String(text || "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '<p class="muted-text">Not added yet.</p>';
  if (lines.every((l) => l.includes(":"))) {
    return `<ul class="spec-list" data-testid="${testid}">${kvLines(text).map(([k, v]) => `<li><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></li>`).join("")}</ul>`;
  }
  return `<p class="spec-text" data-testid="${testid}">${esc(text)}</p>`;
}

function comparisonJsonHTML(raw) {
  if (!raw) return "";
  let data;
  try { data = JSON.parse(raw); } catch { return `<p class="spec-text">${esc(raw)}</p>`; }
  const rows = Array.isArray(data) ? data : Object.entries(data).map(([parameter, value]) => ({ parameter, value }));
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r || {})))];
  if (!cols.length) return "";
  return `
    <h3 class="sub-title">Manufacturer comparison notes</h3>
    <div class="compare-wrap"><table class="compare-table" data-testid="comparison-table">
      <thead><tr>${cols.map((c) => `<th>${esc(c.replace(/_/g, " "))}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td>${esc(typeof r[c] === "object" ? JSON.stringify(r[c]) : r[c] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody>
    </table></div>`;
}

function youtubeId(url) {
  const m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/);
  return m ? m[1] : "";
}

function slideEmbed(url) {
  const g = url.match(/docs\.google\.com\/presentation\/d\/([\w-]+)/);
  if (g) return `https://docs.google.com/presentation/d/${g[1]}/embed`;
  return /\.pdf(\?|$)/i.test(url) ? url : "";
}

function galleryHTML(images, name) {
  const list = images.length ? images : [imgSrc("")];
  return `
    <div class="gallery-main"><img id="gallery-main-img" src="${esc(list[0])}" alt="${esc(name)}" data-testid="detail-main-image" onerror="this.onerror=null;this.src='/images/placeholder.svg'" /></div>
    ${list.length > 1 ? `<div class="gallery-thumbs">${list.map((src, i) => `
      <button type="button" class="${i === 0 ? "is-active" : ""}" data-src="${esc(src)}" data-testid="detail-thumb-${i + 1}"><img src="${esc(src)}" alt="" /></button>`).join("")}</div>` : ""}`;
}

function headerInfo(p, pro) {
  return `
    <div class="detail-company">
      <strong data-testid="detail-company">${esc(p.company_name)}</strong>
      ${p.is_company_authenticated ? `<span class="badge badge-verified shield" data-testid="detail-authentic-badge">&#128737; ${pro ? "Company Authenticated &amp; Approved" : "Company Authenticated"}</span>` : ""}
      ${availabilityBadge(p.availability, "lg")}
    </div>
    <h1 data-testid="detail-product-name">${esc(p.product_name)}</h1>
    <div class="pb-badges"><span class="badge">${esc(p.main_category)}</span><span class="badge badge-teal">${esc(p.sub_category)}</span></div>
    <div class="detail-brief">${briefListHTML(p.brief_info)}</div>`;
}

function orderBox(p, buttonLabel) {
  return `
    <div class="detail-order" data-product-id="${esc(p.id)}">
      <label class="pb-select"><input type="checkbox" data-role="select" data-testid="detail-select-checkbox" /> Select for Order</label>
      <div class="detail-order-row">
        ${qtyHTML(esc(p.id), "detail-")}
        <button type="button" class="btn btn-teal" id="detail-order-now" data-testid="detail-order-now-btn">${buttonLabel}</button>
      </div>
    </div>`;
}

/* ---------- Company Regional Manager box (admin can add / edit / hide per brand or product) ---------- */
function managerCard(m) {
  if (!m) return "";
  const phone = String(m.phone || "").trim();
  const wa = waNumber(m.whatsapp || "");
  const initial = esc(String(m.name || "?").trim().charAt(0).toUpperCase());
  const photo = safeUrl(m.photo_url);
  return `
    <section class="panel manager-card" data-testid="regional-manager-card">
      <h2>Company Regional Manager at Your Service</h2>
      <div class="mgr-body">
        ${photo ? `<img class="mgr-photo" src="${esc(photo)}" alt="${esc(m.name)}" loading="lazy" data-testid="regional-manager-photo" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'mgr-photo mgr-initial',textContent:'${initial}'}))" />`
          : `<span class="mgr-photo mgr-initial" aria-hidden="true">${initial}</span>`}
        <div class="mgr-info">
          <strong class="mgr-name" data-testid="regional-manager-name">${esc(m.name)}</strong>
          <span class="mgr-role">${esc(m.designation || "Regional Manager")}${m.company_name ? ` &middot; ${esc(m.company_name)}` : ""}</span>
          ${m.region ? `<span class="mgr-line">Region: ${esc(m.region)}</span>` : ""}
          ${phone ? `<a class="mgr-line" href="tel:${esc(phone.replace(/[^0-9+]/g, ""))}" data-testid="regional-manager-phone">Call: ${esc(phone)}</a>` : ""}
          ${m.email ? `<a class="mgr-line" href="mailto:${esc(m.email)}" data-testid="regional-manager-email">${esc(m.email)}</a>` : ""}
        </div>
      </div>
      ${wa ? `<a class="btn btn-whatsapp btn-sm" href="https://wa.me/${wa}" target="_blank" rel="noopener" data-testid="regional-manager-whatsapp">Chat on WhatsApp</a>` : ""}
    </section>`;
}

/* ---------- Pro view ---------- */
function pricingBox(p) {
  return `
    <div class="dual-price" data-testid="dual-pricing-box">
      <div><span>MRP</span><strong data-testid="price-mrp">${formatINR(p.mrp_price)}</strong></div>
      <div><span>Hospital Supply Price</span><strong data-testid="price-supply">${formatINR(p.supply_price)}</strong></div>
      <div><span>GST Tax</span><strong data-testid="price-gst">${Number(p.tax_percentage)}%</strong></div>
      <div class="is-net"><span>Net Landing Price</span><strong data-testid="price-net">${formatINR(p.net_landing_price)}</strong></div>
    </div>`;
}

function mediaTabs(p) {
  const slide = safeUrl(p.presentation_slide_url);
  const video = safeUrl(p.video_presentation_url);
  const audio = safeUrl(p.podcast_audio_url);
  const yt = video && youtubeId(video);
  const embed = slide && slideEmbed(slide);
  const empty = (what) => `<p class="muted-text">${what} not added yet for this product.</p>`;
  const panes = {
    slides: slide ? `${embed ? `<iframe class="media-embed" src="${esc(embed)}" title="Company slides" loading="lazy" allowfullscreen></iframe>` : ""}<a href="${esc(slide)}" target="_blank" rel="noopener" data-testid="presentation-link">Open company slides</a>` : empty("Company slides"),
    video: video ? (yt ? `<iframe class="media-embed" src="https://www.youtube.com/embed/${yt}" title="Product video" allowfullscreen loading="lazy"></iframe>`
      : /\.(mp4|webm|ogg)(\?|$)/i.test(video) ? `<video class="media-embed" src="${esc(video)}" controls preload="metadata"></video>`
        : `<a href="${esc(video)}" target="_blank" rel="noopener">Watch product video</a>`) : empty("Product video"),
    podcast: audio ? `<audio class="media-audio" src="${esc(audio)}" controls preload="none" data-testid="podcast-player"></audio>` : empty("Audio podcast"),
  };
  return `
    <div class="media-tabs" role="tablist">
      <button type="button" class="is-active" data-media-tab="slides" data-testid="media-tab-slides">Company Slides</button>
      <button type="button" data-media-tab="video" data-testid="media-tab-video">Product Video</button>
      <button type="button" data-media-tab="podcast" data-testid="media-tab-podcast">Audio Podcast</button>
    </div>
    ${Object.entries(panes).map(([k, html], i) => `<div class="media-pane" data-media-pane="${k}" ${i ? "hidden" : ""} data-testid="media-pane-${k}">${html}</div>`).join("")}`;
}

function sutureCard(p) {
  if (!p.suture_profile_details) return "";
  const lines = kvLines(p.suture_profile_details);
  const keys = new Set(lines.map(([k]) => k.toLowerCase()));
  kvLines(p.full_specifications).forEach(([k, v]) => {
    if (/^(size|length|material)$/i.test(k) && !keys.has(k.toLowerCase())) lines.push([k === "Size" ? "USP Size" : k === "Length" ? "Thread Length" : k, v]);
  });
  return `<section class="panel suture-card" data-testid="suture-profile-card"><h2>Customised Suture Profile</h2>
    <div class="suture-grid">${lines.map(([k, v]) => `<div><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("")}</div></section>`;
}

function compareSection(p) {
  return `
    <section class="panel" data-testid="compare-section">
      <h2>Product-Wise Comparison Chart</h2>
      <p class="muted-text">Pick up to 2 other products from ${esc(p.sub_category)}.</p>
      <div class="compare-pickers">
        <select id="compare-a" class="compare-select" data-testid="compare-select-1"><option value="">Select product…</option></select>
        <select id="compare-b" class="compare-select" data-testid="compare-select-2"><option value="">Select product…</option></select>
      </div>
      <div id="compare-result"></div>
      ${comparisonJsonHTML(p.comparison_specs_json)}
    </section>`;
}

function sampleForm(p) {
  const u = session.user() || {};
  return `
    <section class="panel" data-testid="sample-requisition-section">
      <h2>Request a Trial Sample</h2>
      <form id="sample-form" class="form-grid" novalidate>
        <label class="field"><span>Hospital Name *</span><input name="hospital_name" required maxlength="120" value="${esc(u.clinic_or_firm_name || "")}" data-testid="sample-hospital-input" /></label>
        <label class="field"><span>Buyer Name *</span><input name="buyer_name" required maxlength="80" value="${esc(u.full_name || "")}" data-testid="sample-buyer-input" /></label>
        <label class="field"><span>Phone *</span><input name="phone" type="tel" required maxlength="16" value="${esc(u.phone || "")}" data-testid="sample-phone-input" /></label>
        <label class="field"><span>Required Qty *</span><input name="required_qty" type="number" min="1" max="1000" value="1" data-testid="sample-qty-input" /></label>
        <label class="field field-full"><span>Remarks</span><textarea name="remarks" rows="2" maxlength="500" data-testid="sample-remarks-input"></textarea></label>
        <p class="form-error field-full" id="sample-error" hidden></p>
        <div class="field-full"><button type="submit" class="btn btn-navy" data-testid="sample-submit-btn">Send Sample Request</button></div>
      </form>
    </section>`;
}

function repCard(r) {
  const photo = safeUrl(r.photo_url);
  const initial = esc((r.name || "?").trim().charAt(0).toUpperCase());
  return `<div style="display:flex;gap:12px;align-items:center;margin:12px 0" data-testid="contact-rep-card">
    ${photo ? `<img src="${esc(photo)}" alt="${esc(r.name)}" width="56" height="56" loading="lazy" style="border-radius:50%;object-fit:cover" onerror="this.style.display='none'" />` : `<span class="mgr-photo mgr-initial">${initial}</span>`}
    <div><strong data-testid="contact-rep-name">${esc(r.name)}</strong><br /><span class="cat-count">${esc(r.designation)}${r.region ? ` · ${esc(r.region)}` : ""}</span></div></div>`;
}

function contactSection(p) {
  return `
    <section class="panel" data-testid="company-contact-section">
      <h2>Talk to ${esc(p.company_name)}</h2>
      <p class="cat-count">Enter your delivery PIN code to find ${esc(p.company_name)}&rsquo;s representative and authorised distributor for your area.</p>
      <form id="contact-form" class="form-grid" novalidate>
        <label class="field"><span>Delivery PIN code *</span><input name="pin" inputmode="numeric" maxlength="6" data-testid="contact-pin-input" /></label>
        <label class="field"><span>City</span><input name="city" maxlength="60" data-testid="contact-city-input" /></label>
        <p class="form-error field-full" id="contact-error" hidden></p>
        <div class="field-full"><button type="submit" class="btn btn-navy" data-testid="contact-find-btn">Find my representative</button></div>
      </form>
      <div id="contact-result" data-testid="contact-result"></div>
    </section>`;
}

function openWhatsApp(number, text, resultEl) {
  const url = `https://wa.me/${waNumber(number)}?text=${encodeURIComponent(text)}`;
  if (!waNumber(number)) return;
  const win = window.open(url, "_blank", "noopener");
  if (!win) resultEl.insertAdjacentHTML("beforeend", `<p><a class="btn btn-whatsapp btn-sm" href="${esc(url)}" target="_blank" rel="noopener">Open WhatsApp</a></p>`);
}

function bindContact(p) {
  const form = document.getElementById("contact-form");
  const result = document.getElementById("contact-result");
  const errEl = document.getElementById("contact-error");
  const u = session.user() || {};
  const showErr = (m) => { errEl.textContent = m; errEl.hidden = !m; };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    const pin = String(data.pin).trim();
    const city = String(data.city || "").trim();
    result.innerHTML = "";
    if (!/^[1-9][0-9]{5}$/.test(pin)) return showErr("Please enter a valid 6-digit PIN code.");
    showErr("");
    let c;
    try { c = await publicApi.productContacts(p.id, pin); } catch (err) { return showErr(err.message); }
    if (!c.company) { result.innerHTML = '<p class="cat-count">This company has not joined the contact service yet.</p>'; return; }
    result.innerHTML = `
      ${c.rep ? `${repCard(c.rep)}<label class="field"><span>Message (optional)</span><input id="contact-msg" maxlength="300" data-testid="contact-message-input" /></label>
        <p><button type="button" class="btn btn-whatsapp" id="contact-rep-btn" data-testid="contact-rep-btn">Contact rep</button></p>`
        : '<p class="cat-count" data-testid="contact-no-rep">No representative covers this PIN code yet.</p>'}
      ${c.distributor ? `<div style="margin-top:12px;padding-top:12px;border-top:1px solid #E1E7EB" data-testid="contact-distributor"><strong>${esc(c.distributor.name)}</strong> is ${esc(c.company)}&rsquo;s authorised distributor for your area.
        <label class="field"><span>Quantity</span><input type="number" id="dist-qty" min="1" max="1000" value="1" data-testid="contact-qty-input" /></label>
        <p><button type="button" class="btn btn-teal" id="request-dist-btn" data-testid="request-distributor-btn">Request via distributor</button></p></div>`
        : '<p class="cat-count" data-testid="contact-no-distributor">No authorised distributor for this PIN code yet.</p>'}`;
    document.getElementById("contact-rep-btn")?.addEventListener("click", async (ev) => {
      ev.target.disabled = true;
      try {
        const r = await publicApi.contactRep(p.id, { pin, city, message: document.getElementById("contact-msg").value.trim() });
        toast(`Your enquiry is saved (ref ${r.reference}).`);
        openWhatsApp(r.rep.whatsapp || r.rep.phone, `Hello ${r.rep.name}, I am ${u.full_name || ""}${u.clinic_or_firm_name ? ` from ${u.clinic_or_firm_name}` : ""}. I want to know about ${r.product_name} (${r.company}). PIN ${pin}. Ref ${r.reference}.`, result);
      } catch (err) { toast(err.message, true); }
      ev.target.disabled = false;
    });
    document.getElementById("request-dist-btn")?.addEventListener("click", async (ev) => {
      ev.target.disabled = true;
      try {
        const quantity = clampQty(document.getElementById("dist-qty").value);
        const r = await publicApi.requestDistributor(p.id, { pin, city, quantity });
        toast(`Your request is saved (ref ${r.order_reference_no}).`);
        openWhatsApp(r.distributor.whatsapp_number, `Hello ${r.distributor.name}, I am ${u.full_name || ""}${u.clinic_or_firm_name ? ` from ${u.clinic_or_firm_name}` : ""}. I need ${p.product_name} (${r.company}) x ${quantity}. PIN ${pin}. Ref ${r.order_reference_no}.`, result);
      } catch (err) { toast(err.message, true); }
      ev.target.disabled = false;
    });
  });
}

function renderPro(p) {
  const images = [p.image_url_1, p.image_url_2, p.image_url_3, p.image_url_4].map(safeUrl).filter(Boolean);
  root().innerHTML = `
    ${breadcrumb(p)}
    <div class="detail-top">
      <div class="gallery">${galleryHTML(images, p.product_name)}</div>
      <div class="detail-info">${headerInfo(p, true)}${pricingBox(p)}${orderBox(p, "Add to WhatsApp Order")}</div>
    </div>
    <div class="detail-sections">
      <div>
        <section class="panel"><h2>Media Learning</h2>${mediaTabs(p)}</section>
        ${compareSection(p)}
        <section class="panel"><h2>Full Specifications</h2>${specsHTML(p.full_specifications, "detail-specs")}</section>
      </div>
      <div>
        ${sutureCard(p)}
        ${contactSection(p)}
        ${sampleForm(p)}
        ${managerCard(p.regional_manager)}
      </div>
    </div>`;
  bindMediaTabs();
  bindCompare(p);
  bindContact(p);
  bindSample(p);
}

function bindMediaTabs() {
  root().querySelectorAll("[data-media-tab]").forEach((btn) => btn.addEventListener("click", () => {
    root().querySelectorAll("[data-media-tab]").forEach((b) => b.classList.toggle("is-active", b === btn));
    root().querySelectorAll("[data-media-pane]").forEach((pane) => (pane.hidden = pane.dataset.mediaPane !== btn.dataset.mediaTab));
  }));
}

function compareTable(rows) {
  const field = (label, fn) => `<tr><th>${label}</th>${rows.map((r) => `<td>${fn(r)}</td>`).join("")}</tr>`;
  return `<div class="compare-wrap"><table class="compare-table compare-side" data-testid="compare-result-table">
    <thead><tr><th></th>${rows.map((r, i) => `<th>${i === 0 ? '<span class="badge badge-teal">This product</span><br/>' : ""}${esc(r.product_name)}</th>`).join("")}</tr></thead>
    <tbody>
      ${field("Availability", (r) => availabilityBadge(r.availability))}
      ${field("Company", (r) => `${esc(r.company_name)} ${r.is_company_authenticated ? '<span class="badge badge-verified">&#10003; Verified</span>' : ""}`)}
      ${field("MRP", (r) => formatINR(r.mrp_price))}
      ${field("Supply Price + Tax", (r) => `${formatINR(r.supply_price)} + ${r.tax_percentage}% = <strong>${formatINR(r.net_landing_price)}</strong>`)}
      ${field("Material", (r) => esc(r.material) || "—")}
    </tbody></table></div>`;
}

async function bindCompare(p) {
  const selects = [document.getElementById("compare-a"), document.getElementById("compare-b")];
  const similar = await publicApi.similar(p.id).catch(() => []);
  const options = similar.map((s) => `<option value="${esc(s.id)}">${esc(s.product_name)} (${esc(s.company_name)})</option>`).join("");
  selects.forEach((s) => s.insertAdjacentHTML("beforeend", options));
  if (!similar.length) document.getElementById("compare-result").innerHTML = '<p class="muted-text">No other products in this sub-category yet.</p>';
  const update = async () => {
    const ids = [...new Set(selects.map((s) => s.value).filter((v) => v && v !== p.id))];
    if (!ids.length) { document.getElementById("compare-result").innerHTML = ""; return; }
    try {
      document.getElementById("compare-result").innerHTML = compareTable(await publicApi.compare([p.id, ...ids]));
    } catch (err) { toast(err.message, true); }
  };
  selects.forEach((s) => s.addEventListener("change", update));
}

function bindSample(p) {
  const form = document.getElementById("sample-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    const errEl = document.getElementById("sample-error");
    let error = ["hospital_name", "buyer_name", "phone"].some((k) => !String(data[k]).trim()) ? "Please fill in all required (*) fields." : "";
    if (!error && String(data.phone).replace(/\D/g, "").length < 10) error = "Please enter a valid phone number.";
    errEl.textContent = error;
    errEl.hidden = !error;
    if (error) return;
    try {
      await publicApi.requestSample({ ...data, product_id: p.id, required_qty: clampQty(data.required_qty) });
      form.reset();
      toast("Sample request sent. Our team will contact you shortly.");
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });
}

/* ---------- Locked view (visitors / free users) ---------- */
function lockedPanel(title, testid) {
  return `
    <section class="panel locked-panel" data-testid="${testid}">
      <h2>${title}</h2>
      <div class="locked-blur" aria-hidden="true"><p>Needle: 1/2 circle round body · USP 2-0 · 90 cm</p><p>Supply ₹ 0,000 + GST 12% = ₹ 0,000</p><p>Absorption profile · Tensile retention · Material</p></div>
      <div class="locked-overlay"><span>&#128274; Pro members only</span><button type="button" class="btn btn-teal btn-sm" data-unlock data-testid="${testid}-unlock-btn">Unlock with Pro</button></div>
    </section>`;
}

function renderLocked(p) {
  const cta = proCta();
  root().innerHTML = `
    ${breadcrumb(p)}
    <div class="detail-top">
      <div class="gallery">${galleryHTML([safeUrl(p.image_url_1)].filter(Boolean), p.product_name)}</div>
      <div class="detail-info">
        ${headerInfo(p, false)}
        <div class="detail-price" data-testid="detail-mrp"><strong>${formatINR(p.mrp_price)}</strong><span>MRP · Supply price for Pro members</span></div>
        ${orderBox(p, "Add &amp; Review Order")}
        <div class="pro-strip" data-testid="pro-upsell-strip"><span>&#128274; Dual pricing, media &amp; comparisons are for Pro members.</span>
          <button type="button" class="btn btn-navy btn-sm" data-unlock data-testid="pro-strip-cta-btn">${cta.action === "none" ? "KYC Under Review" : "See Pro benefits"}</button></div>
      </div>
    </div>
    <div class="detail-sections">
      <div>
        ${lockedPanel("Media Learning — Slides, Video &amp; Podcast", "locked-media")}
        ${lockedPanel("Product-Wise Comparison Chart", "locked-compare")}
        <section class="panel"><h2>Full Specifications</h2>${specsHTML(p.full_specifications, "detail-specs")}</section>
      </div>
      <div>
        ${lockedPanel("Customised Suture Profile", "locked-suture")}
        ${lockedPanel("Request a Trial Sample", "locked-sample")}
      </div>
    </div>`;
  root().querySelectorAll("[data-unlock]").forEach((b) => b.addEventListener("click", openProModal));
  openProModal();
}

function breadcrumb(p) {
  return `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/" data-testid="breadcrumb-home">Home</a><span>/</span><a href="/#catalog">${esc(p.main_category)}</a><span>/</span><span>${esc(p.sub_category)}</span></nav>`;
}

function bindCommon(p) {
  root().querySelectorAll(".gallery-thumbs button").forEach((btn) => btn.addEventListener("click", () => {
    document.getElementById("gallery-main-img").src = btn.dataset.src;
    root().querySelectorAll(".gallery-thumbs button").forEach((b) => b.classList.toggle("is-active", b === btn));
  }));
  document.getElementById("detail-order-now").addEventListener("click", () => {
    const qty = clampQty(root().querySelector('[data-role="qty"]').value);
    if (!cart.get(p.id)) cart.add(p, qty);
    openOrderModal();
  });
}

function renderMessage(title, text) {
  root().innerHTML = `
    <div class="empty-state" style="margin-top:24px" data-testid="detail-not-found">
      <h3>${esc(title)}</h3><p>${esc(text)}</p>
    </div>`;
}

export async function init() {
  const id = new URLSearchParams(window.location.search).get("id");
  if (!id) return renderMessage("Product not found", "No product was selected.");
  root().innerHTML = '<div class="skeleton detail-skeleton"></div>';
  try {
    const p = await publicApi.product(id);
    registerProducts([p]);
    initCardEvents();
    if (p.locked) renderLocked(p);
    else renderPro(p);
    bindCommon(p);
    syncSelections();
    document.title = `${p.product_name} | Med-Edge`;
  } catch (err) {
    if (err.status === 404) renderMessage("Product not found", "This product may have been removed.");
    else renderMessage("Could not load product", err.message);
  }
}
