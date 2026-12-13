// /contact — office details, call/WhatsApp buttons and the Hospital / Supplier Inquiry Form.
import { publicApi } from "./api.js";
import { CONTACT, pageHead } from "./page-kit.js";
import { session } from "./session.js";
import { contactMapHTML } from "./sales-point.js";
import { digitsOnly, esc, toast, waNumber } from "./utils.js";

function infoCard(settings) {
  return `
    <section class="panel contact-card" data-testid="contact-details">
      <h2>Med-Edge Office</h2>
      <dl class="contact-list">
        <dt>Address</dt><dd data-testid="contact-address">${esc(CONTACT.address)}</dd>
        <dt>Phone</dt><dd><a href="tel:${CONTACT.phone}">${CONTACT.phone}</a></dd>
        <dt>Email / Web</dt><dd>${esc(CONTACT.email)}</dd>
        <dt>Working hours</dt><dd>${esc(CONTACT.hours)}</dd>
      </dl>
      <div class="contact-actions">
        <a class="btn btn-teal" href="tel:${CONTACT.phone}" data-testid="contact-call-btn">Call ${CONTACT.phone}</a>
        <a class="btn btn-whatsapp" href="https://wa.me/${waNumber(settings.whatsapp_order_number)}" target="_blank" rel="noopener" data-testid="contact-whatsapp-btn">Chat on WhatsApp</a>
      </div>
    </section>`;
}

function formHTML() {
  const u = session.user() || {};
  return `
    <section class="panel">
      <h2>Hospital / Supplier Inquiry Form</h2>
      <form id="inquiry-form" class="form-grid" novalidate>
        <label class="field"><span>I am a *</span><select name="inquiry_type" data-testid="inquiry-type-select"><option value="hospital">Hospital / Clinic buyer</option><option value="supplier">Supplier / Manufacturer</option></select></label>
        <label class="field"><span>Your Name *</span><input name="name" required maxlength="80" value="${esc(u.full_name || "")}" data-testid="inquiry-name-input" /></label>
        <label class="field"><span>Hospital / Company *</span><input name="organization" required maxlength="120" value="${esc(u.clinic_or_firm_name || "")}" data-testid="inquiry-org-input" /></label>
        <label class="field"><span>Phone *</span><input name="phone" type="tel" required maxlength="16" value="${esc(u.phone || "")}" data-testid="inquiry-phone-input" /></label>
        <label class="field"><span>Email</span><input name="email" type="email" maxlength="200" value="${esc(u.email || "")}" data-testid="inquiry-email-input" /></label>
        <label class="field"><span>City</span><input name="city" maxlength="60" autocomplete="off" data-testid="inquiry-city-input" /></label>
        <label class="field field-full"><span>Message *</span><textarea name="message" rows="4" required maxlength="2000" data-testid="inquiry-message-input"></textarea></label>
        <p class="form-error field-full" id="inquiry-error" data-testid="inquiry-error" hidden></p>
        <div class="field-full"><button type="submit" class="btn btn-navy" data-testid="inquiry-submit-btn">Send Inquiry</button></div>
      </form>
    </section>`;
}

export function init(settings) {
  document.title = "Contact Us | Med-Edge";
  const root = document.getElementById("page-root");
  root.innerHTML = pageHead("Contact us", "Contact Med-Edge", "Talk to our hospital supply desk or send an inquiry below.")
    + `<div class="contact-grid">${infoCard(settings)}${formHTML()}</div>${contactMapHTML(settings)}`;
  const form = document.getElementById("inquiry-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    const errEl = document.getElementById("inquiry-error");
    let error = ["name", "organization", "phone", "message"].some((k) => !String(data[k]).trim()) ? "Please fill in all required (*) fields." : "";
    if (!error && digitsOnly(data.phone).length < 10) error = "Please enter a valid phone number.";
    errEl.textContent = error;
    errEl.hidden = !error;
    if (error) return;
    try {
      await publicApi.contact(data);
      form.reset();
      toast("Thank you! Your inquiry has been sent. We will contact you soon.");
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });
}
