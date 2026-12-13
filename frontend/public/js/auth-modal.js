// Login / Register modal — passwordless only:
//   A) Continue with Google (Google Identity Services)   B) Continue with Mobile SMS OTP (+91, 10 digits)
// New buyers give basic details only (no KYC here) and land on /account; KYC is completed there.
import { authApi } from "./api.js";
import { session } from "./session.js";
import { esc } from "./utils.js";

const $ = (id) => document.getElementById(id);
const RESEND_SECONDS = 30;

let googleCredential = ""; // Google ID token kept only while a new Google buyer fills in the sign-up form
let otpRegToken = "";       // signed "this mobile is verified" token, kept only while a new OTP buyer signs up
let otpPhone = "";
let resendTimer = null;

function markup() {
  return `
  <div class="modal" id="auth-modal" data-testid="auth-modal" hidden role="dialog" aria-modal="true" aria-labelledby="auth-title">
    <div class="modal-backdrop" data-close-auth></div>
    <div class="modal-panel auth-panel">
      <div class="modal-head">
        <div><p class="eyebrow">Med-Edge buyer account</p><h2 id="auth-title">Log in or create your account</h2></div>
        <button type="button" class="icon-btn" data-close-auth aria-label="Close" data-testid="auth-modal-close-btn">&times;</button>
      </div>
      <div class="modal-body">
        <section id="step-choose" class="auth-step" data-testid="auth-step-choose">
          <div class="auth-google">
            <div id="google-button" class="google-button-slot" data-testid="google-signin-button"></div>
            <p class="form-error" id="google-error" data-testid="google-error" hidden></p>
          </div>
          <div class="auth-divider" id="auth-divider"><span>or</span></div>
          <form id="otp-phone-form" class="auth-form" novalidate data-testid="otp-phone-form">
            <label class="field"><span>Mobile number</span>
              <div class="otp-phone-row"><span class="otp-cc" aria-hidden="true">+91</span>
                <input name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="10" placeholder="10-digit mobile number" aria-label="10-digit mobile number" data-testid="otp-phone-input" /></div>
            </label>
            <p class="form-error" data-form-error data-testid="otp-phone-error" hidden></p>
            <button type="submit" class="btn btn-navy btn-block" data-testid="otp-send-btn">Continue with Mobile OTP</button>
          </form>
          <p class="auth-note">No password needed. New here? We'll ask for your name, clinic / firm and email once — KYC is completed later from My Account.</p>
        </section>

        <form id="step-otp" class="auth-form auth-step" novalidate hidden data-testid="auth-step-otp">
          <p class="auth-note auth-note-left">Enter the 6-digit OTP sent by SMS to <strong id="otp-sent-to"></strong>
            <button type="button" class="link-btn" id="otp-change-number" data-testid="otp-change-number-btn">Change</button></p>
          <p class="otp-dev-badge" id="otp-dev-badge" hidden data-testid="otp-dev-badge"></p>
          <label class="field"><span>OTP</span>
            <input name="otp" class="otp-input" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" data-testid="otp-code-input" /></label>
          <p class="form-error" data-form-error data-testid="otp-verify-error" hidden></p>
          <button type="submit" class="btn btn-teal btn-block" data-testid="otp-verify-btn">Verify &amp; Continue</button>
          <p class="auth-note"><button type="button" class="link-btn" id="otp-resend" disabled data-testid="otp-resend-btn">Resend OTP</button>
            <span id="otp-countdown" data-testid="otp-countdown"></span></p>
        </form>

        <form id="step-register" class="auth-form auth-step" novalidate hidden data-testid="auth-step-register">
          <p class="auth-note auth-note-left" id="register-intro" data-testid="register-intro"></p>
          <div class="form-grid">
            <label class="field"><span>Full Name *</span><input name="full_name" required maxlength="80" autocomplete="name" data-testid="register-name-input" /></label>
            <label class="field"><span>Clinic / Hospital / Firm Name *</span><input name="clinic_or_firm_name" required maxlength="120" autocomplete="organization" data-testid="register-firm-input" /></label>
            <label class="field field-full" data-only="otp"><span>Email *</span><input name="email" type="email" maxlength="200" autocomplete="email" data-testid="register-email-input" /></label>
            <label class="field field-full" data-only="google"><span>Mobile Number *</span><input name="phone" type="tel" inputmode="numeric" maxlength="14" autocomplete="tel" placeholder="10-digit mobile number" data-testid="register-phone-input" /></label>
          </div>
          <p class="form-error" data-form-error data-testid="register-error" hidden></p>
          <button type="submit" class="btn btn-teal btn-block" data-testid="register-submit-btn">Create Account</button>
          <p class="auth-note">You can complete your KYC from <strong>My Account</strong> right after sign-up.</p>
        </form>
      </div>
    </div>
  </div>`;
}

function showError(el, msg) {
  const box = el.querySelector("[data-form-error]") || el;
  box.textContent = msg;
  box.hidden = !msg;
}

function showStep(step) {
  ["choose", "otp", "register"].forEach((s) => { $(`step-${s}`).hidden = s !== step; });
  $("auth-title").textContent = { choose: "Log in or create your account", otp: "Verify your mobile", register: "Complete your buyer account" }[step];
  const focus = { choose: "[name=phone]", otp: "[name=otp]", register: "[name=full_name]" }[step];
  setTimeout(() => $(`step-${step}`).querySelector(focus)?.focus(), 30);
}

function finishLogin(res) {
  session.set(res.token, res.user);
  window.location.href = res.redirect || "/account";
}

/* ---------------- Option A: Google ---------------- */
async function onGoogleCredential(response) {
  showError($("google-error"), "");
  try {
    const res = await authApi.google(response.credential);
    if (!res.needs_registration) return finishLogin(res);
    googleCredential = response.credential;
    openRegister("google", { full_name: res.name || "" }, `Signed in with Google as ${res.email}. Add your details to finish.`);
  } catch (err) {
    showError($("google-error"), err.message);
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

let authConfig = null;
let googleReady = false;
async function setupProviders() {
  try {
    authConfig = authConfig || await authApi.config();
  } catch (err) {
    showError($("google-error"), err.message);
    return;
  }
  $("otp-phone-form").hidden = !authConfig.otp_enabled;
  const hasGoogle = !!authConfig.google_client_id;
  $("google-button").hidden = !hasGoogle;
  $("auth-divider").hidden = !(hasGoogle && authConfig.otp_enabled);
  if (!hasGoogle && !authConfig.otp_enabled) showError($("google-error"), "Sign-in is not set up yet. Please contact Med-Edge Solutions.");
  if (!hasGoogle || googleReady) return;
  try {
    await loadGoogleScript();
    window.google.accounts.id.initialize({ client_id: authConfig.google_client_id, callback: onGoogleCredential });
    window.google.accounts.id.renderButton($("google-button"), { theme: "outline", size: "large", text: "continue_with", shape: "pill", width: 280 });
    googleReady = true;
  } catch (err) {
    showError($("google-error"), err.message);
  }
}

/* ---------------- Option B: Mobile SMS OTP ---------------- */
const phone10 = (v) => {
  let d = String(v || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
};

function startCountdown(seconds) {
  clearInterval(resendTimer);
  const btn = $("otp-resend");
  let left = seconds;
  const tick = () => {
    btn.disabled = left > 0;
    $("otp-countdown").textContent = left > 0 ? `in ${left}s` : "";
    if (left-- <= 0) clearInterval(resendTimer);
  };
  tick();
  resendTimer = setInterval(tick, 1000);
}

async function sendOtp(phone, errTarget, btn) {
  if (btn) btn.disabled = true;
  try {
    const res = await authApi.otpSend(phone);
    otpPhone = phone;
    $("otp-sent-to").textContent = res.phone;
    const badge = $("otp-dev-badge");
    badge.hidden = !res.dev_otp;
    badge.innerHTML = res.dev_otp ? `Test mode (no SMS gateway yet) · OTP <strong>${esc(res.dev_otp)}</strong>` : "";
    $("step-otp").reset();
    showError($("step-otp"), "");
    showStep("otp");
    startCountdown(res.resend_in || RESEND_SECONDS);
  } catch (err) {
    showError(errTarget, err.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function submitPhone(e) {
  e.preventDefault();
  const form = e.target;
  const p = phone10(form.elements.phone.value);
  showError(form, p ? "" : "Please enter a valid 10-digit Indian mobile number.");
  if (p) await sendOtp(p, form, form.querySelector("[type=submit]"));
}

let verifying = false;
async function submitOtp(e) {
  e.preventDefault();
  if (verifying) return;
  const form = e.target;
  const otp = form.elements.otp.value.replace(/\D/g, "");
  if (otp.length !== 6) return showError(form, "Please enter the 6-digit OTP.");
  showError(form, "");
  const btn = form.querySelector("[type=submit]");
  btn.disabled = true;
  verifying = true;
  try {
    const res = await authApi.otpVerify(otpPhone, otp);
    if (!res.needs_registration) return finishLogin(res);
    otpRegToken = res.registration_token;
    clearInterval(resendTimer);
    openRegister("otp", {}, `Mobile ${res.phone} verified. Add your details to create your account.`);
  } catch (err) {
    showError(form, err.message);
    form.elements.otp.select();
  } finally {
    btn.disabled = false;
    verifying = false;
  }
}

/* ---------------- New buyer details (both options) ---------------- */
let registerMode = "otp";
function openRegister(mode, values, intro) {
  registerMode = mode;
  const form = $("step-register");
  form.reset();
  form.querySelectorAll("[data-only]").forEach((label) => {
    const on = label.dataset.only === mode;
    label.hidden = !on;
    label.querySelector("input").disabled = !on; // disabled fields are not sent
  });
  Object.entries(values).forEach(([k, v]) => { if (form.elements[k]) form.elements[k].value = v; });
  $("register-intro").textContent = intro;
  showError(form, "");
  showStep("register");
}

async function submitRegister(e) {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries([...new FormData(form).entries()].map(([k, v]) => [k, String(v).trim()]));
  let error = data.full_name.length < 2 || data.clinic_or_firm_name.length < 2 ? "Please fill in all required (*) fields." : "";
  if (!error && registerMode === "otp" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email)) error = "Please enter a valid email address.";
  if (!error && registerMode === "google" && !phone10(data.phone)) error = "Please enter a valid 10-digit Indian mobile number.";
  showError(form, error);
  if (error) return;
  const btn = form.querySelector("[type=submit]");
  btn.disabled = true;
  btn.textContent = "Creating account…";
  try {
    let res;
    if (registerMode === "otp") {
      res = await authApi.otpRegister({ registration_token: otpRegToken, full_name: data.full_name, clinic_or_firm_name: data.clinic_or_firm_name, email: data.email });
    } else {
      const fd = new FormData();
      Object.entries({ credential: googleCredential, full_name: data.full_name, clinic_or_firm_name: data.clinic_or_firm_name, phone: phone10(data.phone) })
        .forEach(([k, v]) => fd.append(k, v));
      res = await authApi.googleRegister(fd);
    }
    finishLogin(res);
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
  $("otp-phone-form").addEventListener("submit", submitPhone);
  $("step-otp").addEventListener("submit", submitOtp);
  $("step-register").addEventListener("submit", submitRegister);
  $("otp-change-number").addEventListener("click", () => { clearInterval(resendTimer); showStep("choose"); });
  $("otp-resend").addEventListener("click", () => sendOtp(otpPhone, $("step-otp"), $("otp-resend")));
  // auto-submit once 6 digits are typed or pasted
  $("step-otp").elements.otp.addEventListener("input", (e) => {
    e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6);
    if (e.target.value.length === 6) $("step-otp").requestSubmit();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("auth-modal").hidden) closeAuthModal(); });
}

/** Any old `tab` argument ("login" / "register") is accepted: both start at the same passwordless step. */
export function openAuthModal() {
  mount();
  showStep("choose");
  showError($("google-error"), "");
  showError($("otp-phone-form"), "");
  $("auth-modal").hidden = false;
  document.body.classList.add("modal-open");
  setupProviders();
}

export function closeAuthModal() {
  $("auth-modal").hidden = true;
  document.body.classList.remove("modal-open");
  clearInterval(resendTimer);
  googleCredential = "";
  otpRegToken = "";
  $("step-register").reset();
}
