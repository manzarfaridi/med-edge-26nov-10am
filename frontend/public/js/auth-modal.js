// Login / Register modal (registration includes mandatory KYC document uploads).
import { authApi } from "./api.js";
import { initKycUploader, kycUploaderHTML } from "./kyc-uploader.js";
import { session } from "./session.js";

let kycUploader = null;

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
          <div id="dev-login" hidden data-testid="dev-login" style="margin-top:16px;padding-top:16px;border-top:1px dashed #C9D3D9">
            <p class="auth-note"><strong>Test login.</strong> Shown only because this is a trial server. It never appears on the real site.</p>
            <form id="dev-login-form" class="auth-form" style="text-align:left" novalidate>
              <label class="field"><span>Email</span><input name="email" type="email" autocomplete="username" data-testid="dev-login-email" /></label>
              <label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" data-testid="dev-login-password" /></label>
              <p class="form-error" data-form-error data-testid="dev-login-error" hidden></p>
              <button type="submit" class="btn btn-navy btn-block" data-testid="dev-login-btn">Log in</button>
            </form>
            <p class="auth-note"><button type="button" class="btn btn-outline btn-sm" id="dev-register-btn" data-testid="dev-register-btn">Create a test buyer account</button></p>
          </div>
          <p class="auth-note">New buyer? After signing in with Google you will be asked for your hospital / firm details and KYC documents (one time).</p>
        </div>
        <form id="google-register-form" class="auth-form" novalidate hidden>
          <p class="auth-note" id="google-signed-as" data-testid="google-signed-as"></p>
          <div class="form-grid">
            <label class="field field-full" data-dev-only hidden><span>Email *</span><input type="email" name="email" maxlength="200" disabled data-testid="register-email-input" /></label>
            <label class="field field-full" data-dev-only hidden><span>Password * (at least 8 characters)</span><input type="password" name="password" minlength="8" maxlength="128" autocomplete="new-password" disabled data-testid="register-password-input" /></label>
            <label class="field"><span>Full Name *</span><input name="full_name" required maxlength="80" data-testid="register-name-input" /></label>
            <label class="field"><span>Clinic / Hospital / Firm Name *</span><input name="clinic_or_firm_name" required maxlength="120" data-testid="register-firm-input" /></label>
            <label class="field field-full"><span>Phone *</span><input type="tel" name="phone" required maxlength="16" data-testid="register-phone-input" /></label>
          </div>
          <h3 class="form-title">KYC documents (PDF, JPG or PNG, max 5 MB each)</h3>
          ${kycUploaderHTML("register")}
          <p class="form-error" data-form-error data-testid="register-error" hidden></p>
          <button type="submit" class="btn btn-teal btn-block" data-testid="register-submit-btn">Create account &amp; Upload KYC</button>
          <p class="auth-note">Your documents are private and only reviewed by the Med-Edge Solutions team.</p>
        </form>
      </div>
    </div>
  </div>`;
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

let passwordMode = false; // trial servers only: a test buyer signs up with email + password instead of Google

function setPasswordMode(on) {
  passwordMode = on;
  document.querySelectorAll("#google-register-form [data-dev-only]").forEach((label) => {
    label.hidden = !on;
    label.querySelector("input").disabled = !on; // a disabled field is not sent with the form
  });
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
    window.location.href = '/account';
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
    $("dev-login").hidden = !cfg.password_login;
    if (!cfg.google_client_id) {
      if (!cfg.password_login) showGoogleError("Google sign-in is not set up yet. Please contact Med-Edge Solutions.");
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
  if (!error && passwordMode) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(data.get("email")).trim())) error = "Please enter a valid email address.";
    else if (String(data.get("password")).length < 8) error = "The password must be at least 8 characters.";
  }
  error = error || kycUploader.validate(true);
  showError(form, error);
  if (error) return;
  if (!passwordMode) data.append("credential", pendingCredential);
  kycUploader.appendTo(data);
  const btn = form.querySelector("[type=submit]");
  btn.disabled = true;
  btn.textContent = "Uploading documents…";
  try {
    const res = await (passwordMode ? authApi.register(data) : authApi.googleRegister(data));
    session.set(res.token, res.user);
    window.location.href = "/account";
  } catch (err) {
    showError(form, err.message);
    btn.disabled = false;
    btn.textContent = "Create Account";
  }
}

let mounted = false;

function mount() {
  if (mounted) return;
  mounted = true;
  document.body.insertAdjacentHTML("beforeend", markup());
  document.querySelectorAll("[data-close-auth]").forEach((b) => b.addEventListener("click", closeAuthModal));
  $("google-register-form").addEventListener("submit", submitRegister);
  kycUploader = initKycUploader($("google-register-form"));
  $("dev-login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    showError(form, email && password ? "" : "Enter the email and password.");
    if (!email || !password) return;
    try {
      const res = await authApi.login(email, password);
      session.set(res.token, res.user);
      window.location.href = '/account';
    } catch (err) { showError(form, err.message); }
  });
  $("dev-register-btn").addEventListener("click", () => {
    setPasswordMode(true);
    $("google-signed-as").textContent = "Trial server: this creates a test buyer with a password. Use made-up details and sample documents only.";
    showStep("register");
  });
}

/** `tab` is accepted for old callers: login and sign-up are now the same Google step. */
export function openAuthModal() {
  mount();
  setPasswordMode(false);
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
  kycUploader?.clear();
  setPasswordMode(false);
}

document.querySelectorAll('#google-reg-form .kyc-box, #trial-register-form .kyc-box').forEach(el => el.hidden = true); ['reg-submit','trial-reg-submit'].forEach(id => { const b = document.getElementById(id); if(b) b.textContent = 'Create Account'; });
