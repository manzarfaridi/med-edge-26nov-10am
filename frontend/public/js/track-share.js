// Order tracking link sharing: /order-tracking?ref=<ORDER_REF>&phone=<PHONE> + "Copy Tracking Link" / "Share on WhatsApp".
import { esc, toast } from "./utils.js";

export function trackingUrl(ref, phone) {
  const digits = String(phone || "").replace(/\D/g, "").slice(-10);
  const url = new URL("/order-tracking", window.location.origin);
  url.searchParams.set("ref", String(ref || "").trim().toUpperCase());
  if (digits) url.searchParams.set("phone", digits);
  return url.toString();
}

export function trackingShareText(ref, url) {
  return `Track Med-Edge order ${ref} live here: ${url}`;
}

/** Two buttons; call bindTrackShare(container) after inserting. */
export function trackShareHTML(ref, phone, testPrefix = "track") {
  const url = trackingUrl(ref, phone);
  const wa = `https://wa.me/?text=${encodeURIComponent(trackingShareText(ref, url))}`;
  return `
    <div class="track-share" data-track-share data-url="${esc(url)}" data-testid="${testPrefix}-share-box">
      <button type="button" class="btn btn-outline btn-sm" data-copy-track data-testid="${testPrefix}-copy-link-btn">Copy Tracking Link</button>
      <a class="btn btn-whatsapp btn-sm" href="${esc(wa)}" target="_blank" rel="noopener" data-testid="${testPrefix}-share-whatsapp-btn">Share on WhatsApp</a>
    </div>`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = Object.assign(document.createElement("textarea"), { value: text });
    ta.style.cssText = "position:fixed;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

export function bindTrackShare(container) {
  container.querySelectorAll("[data-track-share]").forEach((box) => {
    box.querySelector("[data-copy-track]")?.addEventListener("click", async (e) => {
      const ok = await copyText(box.dataset.url);
      toast(ok ? "Tracking link copied." : "Could not copy. Please copy it from the address bar.", !ok);
      if (ok) {
        e.target.textContent = "Link Copied ✓";
        setTimeout(() => { e.target.textContent = "Copy Tracking Link"; }, 1800);
      }
    });
  });
}
