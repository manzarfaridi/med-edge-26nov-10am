// /reviews — approved client reviews + submission form for KYC-verified buyers.
import { publicApi } from "./api.js";
import { openAuthModal } from "./auth-modal.js";
import { pageHead } from "./page-kit.js";
import { formatDate, session } from "./session.js";
import { esc, toast } from "./utils.js";

const stars = (n) => `<span class="stars" aria-label="${n} out of 5">${"&#9733;".repeat(Math.round(n))}${"&#9734;".repeat(5 - Math.round(n))}</span>`;

function summaryHTML(d) {
  return `
    <section class="panel review-summary" data-testid="review-summary">
      <div><strong class="review-avg" data-testid="review-average">${d.average || "—"}</strong>${stars(d.average)}<span class="muted-text">${d.count} review${d.count === 1 ? "" : "s"}</span></div>
      <ul class="review-dist">${Object.entries(d.distribution).map(([s, c]) => `
        <li><span>${s} &#9733;</span><div class="progress-track"><div class="progress-fill" style="width:${d.count ? (c / d.count) * 100 : 0}%"></div></div><span>${c}</span></li>`).join("")}</ul>
    </section>`;
}

function cardHTML(r) {
  return `
    <article class="review-card" data-testid="review-card-${esc(r.id)}">
      <div class="review-top">${stars(r.rating)}<span class="kyc-verified-badge">&#10003; KYC Verified Hospital / Buyer</span>${r.is_sample ? '<span class="sample-tag">Sample review</span>' : ""}</div>
      <p>“${esc(r.review_text)}”</p>
      <footer><strong>${esc(r.reviewer_name)}</strong><span>${esc(r.hospital_name)} · ${esc(r.city)} · ${formatDate(r.created_at)}</span></footer>
    </article>`;
}

function formHTML() {
  const u = session.user();
  if (!u) return '<section class="panel"><h2>Share your experience</h2><p class="muted-text">Only KYC-verified buyers can post reviews.</p><button type="button" class="btn btn-navy btn-sm" id="review-login" data-testid="review-login-btn">Login / Register</button></section>';
  if (u.kyc_status !== "verified") return '<section class="panel" data-testid="review-kyc-required"><h2>Share your experience</h2><p class="muted-text">You can post a review once your KYC documents are verified.</p></section>';
  return `
    <section class="panel"><h2>Share your experience</h2>
      <form id="review-form" class="form-grid" novalidate>
        <label class="field"><span>Your Name *</span><input name="reviewer_name" required maxlength="80" value="${esc(u.full_name)}" data-testid="review-name-input" /></label>
        <label class="field"><span>Hospital / Clinic *</span><input name="hospital_name" required maxlength="120" value="${esc(u.clinic_or_firm_name)}" data-testid="review-hospital-input" /></label>
        <label class="field"><span>City *</span><input name="city" required maxlength="60" autocomplete="off" data-testid="review-city-input" /></label>
        <label class="field"><span>Rating *</span><select name="rating" data-testid="review-rating-select">${[5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n} star${n > 1 ? "s" : ""}</option>`).join("")}</select></label>
        <label class="field field-full"><span>Your review * (min 10 characters)</span><textarea name="review_text" rows="4" required maxlength="1500" data-testid="review-text-input"></textarea></label>
        <p class="form-error field-full" id="review-error" hidden></p>
        <div class="field-full"><button type="submit" class="btn btn-teal" data-testid="review-submit-btn">Submit Review</button></div>
      </form>
    </section>`;
}

export async function init() {
  document.title = "Client Reviews | Med-Edge";
  const root = document.getElementById("page-root");
  root.innerHTML = pageHead("Testimonials", "Hospital &amp; Client Reviews", "What KYC-verified hospitals and buyers say about Med-Edge.") + '<div class="skeleton detail-skeleton"></div>';
  const data = await publicApi.reviews().catch(() => ({ average: 0, count: 0, distribution: {}, items: [] }));
  root.innerHTML = pageHead("Testimonials", "Hospital &amp; Client Reviews", "What KYC-verified hospitals and buyers say about Med-Edge.")
    + summaryHTML(data) + `<div class="review-grid">${data.items.map(cardHTML).join("") || '<p class="muted-text">No reviews yet.</p>'}</div>` + formHTML();
  document.getElementById("review-login")?.addEventListener("click", () => openAuthModal("login"));
  const form = document.getElementById("review-form");
  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(form).entries());
    body.rating = Number(body.rating);
    const errEl = document.getElementById("review-error");
    let error = ["reviewer_name", "hospital_name", "city"].some((k) => body[k].trim().length < 2) ? "Please fill in all required (*) fields." : "";
    if (!error && body.review_text.trim().length < 10) error = "Your review must be at least 10 characters.";
    errEl.textContent = error;
    errEl.hidden = !error;
    if (error) return;
    try {
      await publicApi.submitReview(body);
      form.reset();
      toast("Thank you! Your review will appear after approval.");
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });
}
