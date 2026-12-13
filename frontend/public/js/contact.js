// /contact — office details (without call/WhatsApp buttons), "Let's Connect" form, and map with only Get Directions.
import { publicApi } from "./api.js";
import { CONTACT, pageHead } from "./page-kit.js";
import { session } from "./session.js";
import { contactMapHTML } from "./sales-point.js";
import { digitsOnly, esc, toast } from "./utils.js";

function injectContactStyles() {
  if (document.getElementById("med-edge-contact-connect-css")) return;
  const style = document.createElement("style");
  style.id = "med-edge-contact-connect-css";
  style.textContent = `
    .contact-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 24px;
      align-items: stretch;
    }
    .contact-grid > .panel {
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      margin: 0;
    }
    .contact-card .contact-list {
      flex: 1;
      margin-bottom: 0;
    }
    .connect-form {
      display: flex;
      flex-direction: column;
      gap: 16px;
      flex: 1;
    }
    .connect-field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .connect-field > label,
    .connect-radio-label {
      font-size: 0.9rem;
      font-weight: 500;
      color: var(--text-2, #475569);
    }
    .connect-input,
    .connect-select {
      width: 100%;
      height: 44px;
      padding: 0 14px;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
      background-color: #f1f5f9;
      color: var(--text, #0f172a);
      font-size: 0.95rem;
      font-family: inherit;
      outline: none;
      transition: background-color 0.2s, border-color 0.2s, box-shadow 0.2s;
    }
    .connect-input:focus,
    .connect-select:focus {
      background-color: #ffffff;
      border-color: var(--teal, #13938b);
      box-shadow: 0 0 0 3px rgba(19, 147, 139, 0.15);
    }
    .connect-radio-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 18px;
      padding: 4px 0;
    }
    .connect-radio-option {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.95rem;
      color: var(--text, #0f172a);
      cursor: pointer;
    }
    .connect-radio-option input[type="radio"] {
      width: 17px;
      height: 17px;
      accent-color: #0f172a;
      cursor: pointer;
    }
    .connect-submit-wrap {
      margin-top: auto;
      padding-top: 6px;
    }
    .connect-submit-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 160px;
      height: 44px;
      padding: 0 28px;
      border: 0;
      border-radius: 8px;
      background: linear-gradient(90deg, #ff6b35 0%, #f43f5e 100%);
      color: #ffffff;
      font-size: 0.98rem;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(244, 63, 94, 0.28);
      transition: transform 0.15s, box-shadow 0.15s, opacity 0.15s;
    }
    .connect-submit-btn:hover {
      transform: translateY(-1px);
      box-shadow: 0 6px 16px rgba(244, 63, 94, 0.36);
    }
    .connect-submit-btn:disabled {
      opacity: 0.65;
      cursor: not-allowed;
    }
    @media (max-width: 860px) {
      .contact-grid {
        grid-template-columns: 1fr;
      }
      .contact-grid > .panel {
        height: auto;
      }
    }
  `;
  document.head.appendChild(style);
}

function infoCard() {
  return `
    <section class="panel contact-card" data-testid="contact-details">
      <div>
        <h2>Med-Edge Office</h2>
        <dl class="contact-list">
          <dt>Address</dt><dd data-testid="contact-address">${esc(CONTACT.address)}</dd>
          <dt>Phone</dt><dd>${esc(CONTACT.phone)}</dd>
          <dt>Email / Web</dt><dd>${esc(CONTACT.email)}</dd>
          <dt>Working hours</dt><dd>${esc(CONTACT.hours)}</dd>
        </dl>
      </div>
    </section>`;
}

function formHTML() {
  const u = session.user() || {};
  return `
    <section class="panel" data-testid="lets-connect-panel">
      <h2>Let's Connect</h2>
      <form id="inquiry-form" class="connect-form" novalidate>
        <div class="connect-field">
          <label for="connect-name">Name *</label>
          <input id="connect-name" class="connect-input" name="name" required maxlength="80" placeholder="Enter your full name" value="${esc(u.full_name || "")}" data-testid="inquiry-name-input" />
        </div>

        <div class="connect-field">
          <label for="connect-phone">Phone Number *</label>
          <input id="connect-phone" class="connect-input" name="phone" type="tel" required maxlength="16" placeholder="Enter 10-digit mobile number" value="${esc(u.phone || "")}" data-testid="inquiry-phone-input" />
        </div>

        <div class="connect-radio-row">
          <span class="connect-radio-label">Are you a Doctor? <strong>MBBS / MS</strong></span>
          <label class="connect-radio-option">
            <input type="radio" name="is_doctor" value="Yes" data-testid="doctor-yes-radio" />
            <span>Yes</span>
          </label>
          <label class="connect-radio-option">
            <input type="radio" name="is_doctor" value="No" checked data-testid="doctor-no-radio" />
            <span>No</span>
          </label>
        </div>

        <div class="connect-field">
          <label for="connect-reg-type">Registration Type *</label>
          <select id="connect-reg-type" class="connect-select" name="registration_type" required data-testid="registration-type-select">
            <option value="">Select Registration Type</option>
            <option value="Doctor">Doctor</option>
            <option value="Medical Student">Medical Student</option>
            <option value="Pharmacy">Pharmacy</option>
            <option value="Hospital">Hospital</option>
            <option value="Nursing students">Nursing students</option>
          </select>
        </div>

        <p class="form-error" id="inquiry-error" data-testid="inquiry-error" hidden></p>

        <div class="connect-submit-wrap">
          <button type="submit" class="connect-submit-btn" data-testid="inquiry-submit-btn">Submit</button>
        </div>
      </form>
    </section>`;
}

function cleanMapSection(settings) {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = contactMapHTML(settings);
  // Remove any Call button under the map, keeping only Get Directions
  wrapper.querySelectorAll('a[href^="tel:"], button').forEach((el) => {
    if (/call/i.test(el.textContent || "") || (el.getAttribute("href") || "").startsWith("tel:")) {
      el.remove();
    }
  });
  return wrapper.innerHTML;
}

export function init(settings) {
  document.title = "Contact Us | Med-Edge";
  injectContactStyles();
  const root = document.getElementById("page-root");
  root.innerHTML = pageHead("Contact us", "Contact Med-Edge", "Talk to our hospital supply desk or send an inquiry below.")
    + `<div class="contact-grid">${infoCard()}${formHTML()}</div>${cleanMapSection(settings)}`;

  const form = document.getElementById("inquiry-form");
  const submitBtn = form.querySelector('button[type="submit"]');

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(form).entries());
    const errEl = document.getElementById("inquiry-error");

    let error = "";
    if (!String(raw.name || "").trim()) {
      error = "Please enter your Name.";
    } else if (digitsOnly(raw.phone || "").length < 10) {
      error = "Please enter a valid 10-digit Phone Number.";
    } else if (!String(raw.registration_type || "").trim()) {
      error = "Please select a Registration Type.";
    }

    errEl.textContent = error;
    errEl.hidden = !error;
    if (error) return;

    const payload = {
      inquiry_type: "hospital",
      name: raw.name.trim(),
      organization: raw.registration_type,
      phone: raw.phone.trim(),
      email: "",
      city: "",
      message: `Doctor (MBBS / MS): ${raw.is_doctor || "No"} | Registration Type: ${raw.registration_type}`,
    };

    try {
      submitBtn.disabled = true;
      await publicApi.contact(payload);
      form.reset();
      toast("Thank you! Your details have been submitted. We will contact you soon.");
    } catch (err) {
      errEl.textContent = err.message || "Could not submit form. Please try again.";
      errEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });
}
