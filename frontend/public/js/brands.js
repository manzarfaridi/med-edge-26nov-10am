// /brands — authorised / partner manufacturers (managed in /admin).
import { publicApi } from "./api.js";
import { pageHead } from "./page-kit.js";
import { esc, safeUrl } from "./utils.js";

function initials(name) {
  return name.split(/[\s.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

function brandCard(b) {
  const logo = safeUrl(b.logo_url);
  const authorized = b.authorization_status === "authorized";
  return `
    <article class="brand-card" data-testid="brand-card-${esc(b.id)}">
      <div class="brand-logo">${logo ? `<img src="${esc(logo)}" alt="${esc(b.name)} logo" loading="lazy" />` : `<span>${esc(initials(b.name))}</span>`}</div>
      <div class="brand-body">
        <h2>${esc(b.name)}</h2>
        <span class="auth-badge ${authorized ? "is-authorized" : ""}" data-testid="brand-status-${esc(b.id)}">${authorized ? "&#10003; Authorized Distributor" : "Partner Brand"}</span>
        ${b.description ? `<p>${esc(b.description)}</p>` : ""}
        <div class="pb-badges">${b.categories.map((c) => `<span class="badge badge-teal">${esc(c)}</span>`).join("")}</div>
      </div>
      <a class="btn btn-navy btn-sm" href="/?company=${encodeURIComponent(b.name)}#catalog" data-testid="brand-products-${esc(b.id)}">View Brand Products</a>
    </article>`;
}

export async function init() {
  document.title = "Brands Associated With Us | Med-Edge";
  const root = document.getElementById("page-root");
  root.innerHTML = pageHead("Our partners", "Brands Associated With Us", "Authorised and partner surgical &amp; suture manufacturers available through Med-Edge.")
    + '<div class="brand-grid" id="brand-grid"><div class="skeleton detail-skeleton"></div></div>';
  const brands = await publicApi.brands().catch(() => []);
  document.getElementById("brand-grid").innerHTML = brands.length ? brands.map(brandCard).join("") : '<p class="muted-text">Brands will appear here soon.</p>';
}
