// Tiny client-side router: picks the page from the URL path, loads its
// HTML view from /views and runs that page's init(settings).
import { initHeader } from "./header.js";
import { initOrder } from "./order.js";
import { publicApi } from "./api.js";
import { session } from "./session.js";
import { goBack, toast } from "./utils.js";

const ROUTES = {
  "/": { view: "home", load: () => import("./home.js") },
  "/product-detail": { view: "detail", load: () => import("./detail.js") },
  "/account": { view: "account", load: () => import("./account.js") },
  "/pricing": { view: "pricing", load: () => import("./pricing.js") },
  "/admin": { view: "admin", load: () => import("./admin.js") },
  "/distributor": { view: "distributor", load: () => import("./distributor.js") },
  "/about": { view: "about", load: () => import("./about.js") },
  "/company": { view: "company", load: () => import("./company.js") },
  "/rep": { view: "rep", load: () => import("./rep.js") },
  "/blogs": { view: "page", load: () => import("./pages.js") },
  "/faq": { view: "page", load: () => import("./pages.js") },
  "/privacy-policy": { view: "page", load: () => import("./pages.js") },
  "/terms": { view: "page", load: () => import("./pages.js") },
  "/refund-policy": { view: "page", load: () => import("./pages.js") },
  "/order-tracking": { view: "page", load: () => import("./pages.js") },
  "/disclaimer": { view: "page", load: () => import("./pages.js") },
  "/cookies-policy": { view: "page", load: () => import("./pages.js") },
  "/brands": { view: "page", load: () => import("./brands.js") },
  "/contact": { view: "page", load: () => import("./contact.js") },
  "/reviews": { view: "page", load: () => import("./reviews.js") },
};

// One handler for every Back button and every banner's close (X), including ones rendered later.
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-back]")) {
    e.preventDefault();
    goBack();
    return;
  }
  const x = e.target.closest("[data-dismiss-banner]");
  if (x) x.closest(".notice, .milestone-banner, .notify-panel")?.remove();
});

const FALLBACK_SETTINGS = { whatsapp_order_number: "", shop_phone_number: "", hero_bg_image_url: "" };

// Clicks on "Login / Register" before the page finishes booting still open the modal
document.getElementById("login-register-btn")?.addEventListener("click", () => {
  import("./auth-modal.js").then((m) => m.openAuthModal("login"));
}, { once: true });

async function boot() {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const route = ROUTES[path] || ROUTES["/"];
  document.body.dataset.page = route.view;

  const [html, settings, mod] = await Promise.all([
    fetch(`/views/${route.view}.html`).then((r) => r.text()),
    publicApi.settings().catch(() => {
      toast("Could not reach the server. Please refresh.", true);
      return FALLBACK_SETTINGS;
    }),
    route.load(),
    session.load(),
  ]);

  document.getElementById("view").innerHTML = html;
  if (!["admin", "distributor", "company", "rep"].includes(route.view)) {
    initHeader(settings, route.view);
    initOrder(settings);
    import("./support-widget.js").then((m) => m.initSupportWidget(settings));
  }
  await mod.init(settings);
}

boot();
