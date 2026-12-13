// "Find Sales Point": a drafted route map (or the admin's own picture) showing how to reach the sales point, with a close button.
// The same figure is used on the Contact page. The admin sets the name, address, picture and map links in Site Settings.
import { digitsOnly, esc, safeUrl } from "./utils.js";

const DEFAULT_ADDRESS = "Khairat Ahmed Road, Near Mazar, Murarpur, Gaya, Bihar";

/** The drawn map of the sales point's neighbourhood (Khairat Ahmed Road, Murarpur, Gaya). Drawn by hand-made shapes, so it stays sharp on every screen.
 *  The dashed line is the way in: along Goutam Budha Road or Khairat Ahmed Road from North Dwa Mandi. The pin is the sales point.
 *  Place names are part of the drawing. The admin can replace the whole drawing with a picture in Site Settings. */
function drawnMap(name) {
  const NAVY = "#0F2A3D";
  return `
    <svg viewBox="0 0 520 360" class="sp-svg" role="img" font-family="Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
         aria-label="Drawn map showing the way to ${esc(name)} on Khairat Ahmed Road, near the Mazar and Mandir, between Goutam Budha Road and North Dwa Mandi" data-testid="sales-point-drawn-map">
      <defs><clipPath id="spm-clip"><rect width="520" height="360" rx="16"/></clipPath></defs>
      <g clip-path="url(#spm-clip)">
        <rect width="520" height="360" fill="#E6EEF4"/>
        <!-- city blocks -->
        <g fill="#D2E0EA">
          <rect x="24" y="22" width="136" height="88" rx="9"/><rect x="184" y="22" width="108" height="88" rx="9"/><rect x="328" y="22" width="68" height="88" rx="9"/><rect x="446" y="22" width="52" height="88" rx="9"/>
          <rect x="24" y="146" width="136" height="81" rx="9"/><rect x="184" y="146" width="108" height="81" rx="9"/><rect x="328" y="146" width="68" height="81" rx="9"/><rect x="446" y="146" width="52" height="81" rx="9"/>
          <rect x="24" y="262" width="136" height="76" rx="9"/><rect x="184" y="262" width="108" height="76" rx="9"/><rect x="328" y="262" width="68" height="76" rx="9"/><rect x="446" y="262" width="52" height="76" rx="9"/>
        </g>
        <!-- roads -->
        <g fill="#fff">
          <rect x="0" y="116" width="520" height="24"/><rect x="0" y="231" width="520" height="24"/>
          <rect x="165" y="0" width="14" height="360"/><rect x="301" y="0" width="14" height="360"/><rect x="402" y="0" width="34" height="360"/>
        </g>
        <!-- the way in -->
        <g fill="none" stroke="${NAVY}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="11 8">
          <path d="M172 128 H406"/><path d="M172 128 V246"/><path d="M308 128 V246"/><path d="M112 250 H406"/><path d="M112 226 V250"/>
        </g>
        <!-- road names -->
        <g font-weight="700" font-size="13.5" fill="${NAVY}" text-anchor="middle" letter-spacing=".3">
          <rect x="183" y="118" width="158" height="20" rx="10" fill="#fff"/><text x="262" y="132.5">GOUTAM BUDHA ROAD</text>
          <rect x="157" y="227" width="166" height="20" rx="10" fill="#fff"/><text x="240" y="241.5">KHAIRAT AHMED ROAD</text>
          <text transform="translate(428 180) rotate(-90)" font-size="25" letter-spacing="1.4" font-weight="800">NORTH DWA MANDI</text>
        </g>
        <!-- places -->
        <g font-size="13" font-weight="600" fill="${NAVY}">
          <text x="92" y="66" text-anchor="middle">Vivek Janch Ghar</text>
          <g data-icon="microscope" transform="translate(92 92)" fill="${NAVY}">
            <rect x="-14" y="13" width="28" height="4" rx="2"/><path d="M-4 13 C-14 11 -14 -3 -6 -8" fill="none" stroke="${NAVY}" stroke-width="3.6" stroke-linecap="round"/>
            <g transform="rotate(24 -2 -6)"><rect x="-6" y="-21" width="9" height="21" rx="3"/><rect x="-5" y="-25" width="7" height="5" rx="2"/></g><rect x="3" y="5" width="12" height="3" rx="1.5"/>
          </g>
          <text x="88" y="170" text-anchor="middle">Gouri Bhawan</text>
          <g data-icon="atm" transform="translate(194 172)">
            <rect x="-9" y="-13" width="18" height="26" rx="3" fill="#1E5AA8"/><rect x="-6" y="-10" width="12" height="8" rx="1.5" fill="#fff"/>
            <g fill="#fff"><circle cx="-4" cy="3" r="1.1"/><circle cx="0" cy="3" r="1.1"/><circle cx="4" cy="3" r="1.1"/><circle cx="-4" cy="7" r="1.1"/><circle cx="0" cy="7" r="1.1"/><circle cx="4" cy="7" r="1.1"/></g>
          </g>
          <text x="208" y="177" font-size="14" font-weight="800">SBI ATM</text>
          <!-- Mazar: a small dome next to its name -->
          <g data-icon="mazar" transform="translate(147 204)">
            <path d="M-8 6 A8 8 0 0 1 8 6 Z" fill="#2E8B6E"/><rect x="-10" y="6" width="20" height="3.4" rx="1.2" fill="#2E8B6E"/><rect x="-0.8" y="-5.5" width="1.6" height="5" fill="#2E8B6E"/><circle cx="0" cy="-6.6" r="1.7" fill="#2E8B6E"/>
          </g>
          <text x="147" y="221" text-anchor="middle">Mazar</text>
          <!-- Mandir: a small temple next to its name -->
          <g data-icon="mandir" transform="translate(270 202)">
            <path d="M0 -9 L4.2 -3.6 L2.9 -3.6 L6 1.4 L-6 1.4 L-2.9 -3.6 L-4.2 -3.6 Z" fill="#E07B1A"/><rect x="-8" y="1.4" width="16" height="5.6" rx="1.2" fill="#E07B1A"/>
            <rect x="-2" y="3" width="4" height="4" rx=".8" fill="#fff"/><path d="M0 -9 V-13.5" stroke="#E07B1A" stroke-width="1.2"/><path d="M0 -13.5 L4.6 -12 L0 -10.6 Z" fill="#E4572E"/>
          </g>
          <text x="270" y="221" text-anchor="middle">Mandir</text>
        </g>
        <!-- the sales point -->
        <g data-icon="pin" transform="translate(112 226)">
          <path d="M0 0 C-13 -13 -15 -21 -15 -26 A15 15 0 0 1 15 -26 C15 -21 13 -13 0 0 Z" fill="#E4572E" stroke="#fff" stroke-width="2.2"/><circle cx="0" cy="-26" r="6" fill="#fff"/>
          <rect x="-1.6" y="-30.6" width="3.2" height="9.2" rx=".8" fill="#E4572E"/><rect x="-4.6" y="-27.6" width="9.2" height="3.2" rx=".8" fill="#E4572E"/>
        </g>
      </g>
    </svg>`;
}

/** The picture the admin set, else the drawn map. */
export function salesPointFigureHTML(s) {
  const img = safeUrl(s.sales_point_image_url);
  const name = s.sales_point_name || "Med-Edge Sales Point";
  const figure = img ? `<img class="sp-image" src="${esc(img)}" alt="Map showing the way to ${esc(name)}" loading="lazy" />` : drawnMap(name);
  return `<figure class="sp-figure">${figure}</figure>`;
}

export function salesPointActionsHTML(s) {
  const directions = safeUrl(s.sales_point_directions_url);
  const phone = digitsOnly(s.shop_phone_number);
  return `<div class="sp-actions">
    ${directions ? `<a class="btn btn-teal" href="${esc(directions)}" target="_blank" rel="noopener" data-testid="sales-point-directions-btn">Get directions</a>` : ""}
    ${phone ? `<a class="btn btn-outline" href="tel:${esc(phone)}" data-testid="sales-point-call-btn">Call</a>` : ""}
  </div>`;
}

export function openSalesPoint(settings, returnFocusTo) {
  document.getElementById("sales-modal")?.remove();
  const name = settings.sales_point_name || "Med-Edge Sales Point";
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal" id="sales-modal" role="dialog" aria-modal="true" aria-labelledby="sales-title" data-testid="sales-point-modal">
      <div class="modal-backdrop" data-close-sales></div>
      <div class="modal-panel sales-panel">
        <div class="modal-head sales-head">
          <div><p class="eyebrow">Find us</p><h2 id="sales-title">${esc(name)}</h2></div>
          <button type="button" class="icon-btn" data-close-sales aria-label="Close" data-testid="sales-modal-close-btn">&times;</button>
        </div>
        <div class="modal-body sales-body">
          ${salesPointFigureHTML(settings)}
          <p class="sp-address" data-testid="sales-point-address">${esc(settings.sales_point_address || DEFAULT_ADDRESS)}</p>
          ${salesPointActionsHTML(settings)}
        </div>
      </div>
    </div>`);
  document.body.classList.add("modal-open");
  const modal = document.getElementById("sales-modal");
  const close = () => {
    modal.remove();
    document.body.classList.remove("modal-open");
    document.removeEventListener("keydown", onKey);
    returnFocusTo?.focus();
  };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  modal.querySelectorAll("[data-close-sales]").forEach((el) => el.addEventListener("click", close));
  modal.querySelector(".icon-btn").focus();
}

/** The map block of the Contact page: the live Google map if the admin set one, else the drawn map. */
export function contactMapHTML(s) {
  const name = s.sales_point_name || "Med-Edge Sales Point";
  const embed = s.map_embed_url;
  const live = embed && /^https:\/\/(www\.google\.com\/maps|maps\.google\.com\/maps)/.test(embed)
    ? `<div class="sp-embed"><iframe src="${esc(embed)}" title="Map of ${esc(name)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen data-testid="contact-map-frame"></iframe></div>` : "";
  return `
    <section class="panel contact-map" data-testid="contact-map">
      <h2>Find us on the map</h2>
      <p class="sp-address">${esc(s.sales_point_address || DEFAULT_ADDRESS)}</p>
      ${live || salesPointFigureHTML(s)}
      ${salesPointActionsHTML(s)}
    </section>`;
}
