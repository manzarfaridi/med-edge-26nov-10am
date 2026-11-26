// Login / Register modal (registration includes mandatory KYC document uploads).
import { authApi } from "./api.js";
import { session } from "./session.js";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = /\.(pdf|jpe?g|png)$/i;
const DOCS = [
  { name: "drug_license", label: "Drug License Copy" },
  { name: "gst_doc", label: "GST Certificate Document" },
  { name: "ima_reg", label: "IMA Registration Document" },
];

const $ = (id) => document.getElementById(id);

function markup() {
  return `
  <div class="modal" id="auth-modal" data-testid="auth-modal" hidden role="dialog" aria-modal="true">
    <div class="modal-backdrop" data-close-auth></div>
    <div class="modal-panel auth-panel">
      <div class="modal-head">
        <div><p class="eyebrow">Med-Edge buyer account</p><h2 id="auth-title">Sign in with Google</h2></div>
        <button type="button" class="icon-btn" data-close-auth aria-label="Close" data-testid="auth-modal-close-btn">&times;</button>
      </div>
      <div class="modal-body">
        <div id="google-step" class="auth-google" data-testid="google-step">
          <p class="auth-note">No password needed. Use your Google account to log in or to create your buyer account.</p>
          <div id="google-button" class="google-button-slot" data-testid="google-signin-button"></div>
          <p class="form-error" id="google-error" data-testid="google-error" hidden></p>
          <p class="auth-note">New buyer? After signing in with Google you will be asked for your hospital / firm details and KYC documents (one time).</p>
        </div>
        <form id="google-register-form" class="auth-form" novalidate hidden>
          <p class="auth-note" id="google-signed-as" data-testid="google-signed-as"></p>
          <div class="form-grid">
            <label class="field"><span>Full Name *</span><input name="full_name" required maxlength="80" data-testid="register-name-input" /></label>
            <label class="field"><span>Clinic / Hospital / Firm Name *</span><input name="clinic_or_firm_name" required maxlength="120" data-testid="register-firm-input" /></label>
            <label class="field field-full"><span>Phone *</span><input type="tel" name="phone" required maxlength="16" data-testid="register-phone-input" /></label>
          </div>
          <h3 class="form-title">KYC documents (PDF, JPG or PNG, max 5 MB each)</h3>
          <div class="kyc-uploads">
            ${DOCS.map((d) => `<label class="file-field"><span>${d.label} *</span><input type="file" name="${d.name}" accept=".pdf,.jpg,.jpeg,.png" required data-testid="register-${d.name}-input" /></label>`).join("")}
          </div>
          <p class="form-error" data-form-error data-testid="register-error" hidden></p>
          <button type="submit" class="btn btn-teal btn-block" data-testid="register-submit-btn">Create account &amp; Upload KYC</button>
          <p class="auth-note">Your documents are private and only reviewed by the Bihar Drugs Agency / Med-Edge team.</p>
        </form>
      </div>
    </div>
  </div>`;
}

/** Validate the three KYC files in a form. Returns an error message or "". */
export function validateKycFiles(form, required = true) {
  for (const d of DOCS) {
    const file = form.elements[d.name]?.files[0];
    if (!file) {
      if (required) return `Please attach the ${d.label}.`;
      continue;
    }
    if (!ALLOWED.test(file.name)) return `${d.label}: only PDF, JPG or PNG files are allowed.`;
    if (file.size > MAX_BYTES) return `${d.label}: file must be 5 MB or smaller.`;
  }
  return "";
}

function showError(form, msg) {
  const el = form.querySelector("[data-form-error]");
  el.textContent = msg;
  el.hidden = !msg;
}

function showGoogleError(msg) {
  const el = $("google-error");
  el.textContent = msg;
  el.hidden = !msg;
}

let pendingCredential = ""; // Google ID token kept only while a new buyer fills in the sign-up form

function showStep(step) {
  $("google-step").hidden = step !== "google";
  $("google-register-form").hidden = step !== "register";
  $("auth-title").textContent = step === "google" ? "Sign in with Google" : "Complete your buyer account";
}

/** Google gives us a signed token; the server checks it. Known email -> logged in. New email -> sign-up details. */
async function onGoogleCredential(response) {
  showGoogleError("");
  try {
    const res = await authApi.google(response.credential);
    if (res.needs_registration) {
      pendingCredential = response.credential;
      const form = $("google-register-form");
      form.elements.full_name.value = res.name || "";
      $("google-signed-as").textContent = `Signed in with Google as ${res.email}. Please add your details to finish.`;
      showStep("register");
      return;
    }
    session.set(res.token, res.user);
    window.location.reload();
  } catch (err) {
    showGoogleError(err.message);
  }
}

function loadGoogleScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = resolve;
    s.onerror = () => reject(new Error("Could not load Google sign-in. Check your internet connection."));
    document.head.appendChild(s);
  });
}

let googleReady = false;
async function setupGoogleButton() {
  if (googleReady) return;
  const slot = $("google-button");
  try {
    const cfg = await authApi.config();
    if (!cfg.google_client_id) {
      showGoogleError("Google sign-in is not set up yet. Please contact Bihar Drugs Agency.");
      return;
    }
    await loadGoogleScript();
    window.google.accounts.id.initialize({ client_id: cfg.google_client_id, callback: onGoogleCredential });
    window.google.accounts.id.renderButton(slot, { theme: "outline", size: "large", text: "continue_with", shape: "pill", width: 280 });
    googleReady = true;
  } catch (err) {
    showGoogleError(err.message);
  }
}

async function submitRegister(e) {
  e.preventDefault();
  const form = e.target;
  const data = new FormData(form);
  const missing = ["full_name", "clinic_or_firm_name", "phone"].some((k) => !String(data.get(k)).trim());
  let error = missing ? "Please fill in all required (*) fields." : "";
  if (!error && String(data.get("phone")).replace(/\D/g, "").length < 10) error = "Please enter a valid phone number.";
  error = error || validateKycFiles(form);
  showError(form, error);
  if (error) return;
  data.append("credential", pendingCredential);
  const btn = form.querySelector("[type=submit]");
  btn.disabled = true;
  btn.textContent = "Uploading documents…";
  try {
    const res = await authApi.googleRegister(data);
    session.set(res.token, res.user);
    window.location.href = "/account";
  } catch (err) {
    showError(form, err.message);
    btn.disabled = false;
    btn.textContent = "Create account & Upload KYC";
  }
}

let mounted = false;

function mount() {
  if (mounted) return;
  mounted = true;
  document.body.insertAdjacentHTML("beforeend", markup());
  document.querySelectorAll("[data-close-auth]").forEach((b) => b.addEventListener("click", closeAuthModal));
  $("google-register-form").addEventListener("submit", submitRegister);
}

/** `tab` is accepted for old callers: login and sign-up are now the same Google step. */
export function openAuthModal() {
  mount();
  showStep("google");
  showGoogleError("");
  $("auth-modal").hidden = false;
  document.body.classList.add("modal-open");
  setupGoogleButton();
}

export function closeAuthModal() {
  $("auth-modal").hidden = true;
  document.body.classList.remove("modal-open");
  pendingCredential = "";
}
