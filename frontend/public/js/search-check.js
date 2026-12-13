// "I'm not a robot" check before searching. Visitors who are logged in are never asked.
// The server decides the kind of check (see SEARCH_CHECK in backend/.env):
//   builtin   = a checkbox; the browser solves a small puzzle in the background (works on http and https, no outside service)
//   turnstile / recaptcha = the provider's own checkbox
// A passed check gives a pass that lasts a few minutes (kept in this browser tab only).
import { hasSearchPass, publicApi, setSearchPass } from "./api.js";
import { session } from "./session.js";
import { leadingZeroBits, sha256Words } from "./sha256.js";

let configPromise = null;
let openCheck = null; // the check window that is open right now (shared, so two callers never open two windows)
let dismissedAt = 0;  // when the visitor last closed the window without passing

const loadConfig = () => (configPromise ||= publicApi.searchCheckConfig().catch(() => ({ mode: "off" })));

/** Resolves true when the visitor may search, false when they closed the check.
 *  `quiet` is for searches that start by themselves (typing, a link): right after the visitor closed the window they do not open it again. */
export async function ensureSearchCheck({ quiet = false } = {}) {
  if (session.user() || hasSearchPass()) return true;
  const cfg = await loadConfig();
  if (cfg.mode === "off") return true;
  if (quiet && Date.now() - dismissedAt < 30000) return false;
  openCheck ||= showCheck(cfg).finally(() => { openCheck = null; });
  return openCheck;
}

/** Finds a number n so that SHA-256("nonce:n") starts with `bits` zero bits. Works in small slices so the page stays smooth. */
async function solve(challenge) {
  const { nonce, bits } = challenge;
  for (let start = 0; ; start += 4000) {
    for (let n = start; n < start + 4000; n++) {
      if (leadingZeroBits(sha256Words(`${nonce}:${n}`)) >= bits) return String(n);
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = src; s.async = true; s.onload = resolve; s.onerror = () => reject(new Error("The check could not load. Please check your internet and try again."));
    document.head.appendChild(s);
  });
}

function showCheck(cfg) {
  return new Promise((resolve) => {
    document.getElementById("search-check-modal")?.remove();
    const provider = cfg.mode === "turnstile" || cfg.mode === "recaptcha";
    document.body.insertAdjacentHTML("beforeend", `
      <div class="modal" id="search-check-modal" role="dialog" aria-modal="true" aria-labelledby="sc-title" data-testid="search-check-modal">
        <div class="modal-backdrop" data-sc-close></div>
        <div class="modal-panel sc-panel">
          <div class="modal-head sales-head"><div><p class="eyebrow">Quick check</p><h2 id="sc-title">Please confirm you are not a robot</h2></div>
            <button type="button" class="icon-btn" data-sc-close aria-label="Close" data-testid="search-check-close-btn">&times;</button></div>
          <div class="modal-body sales-body">
            <p class="cat-count" style="margin:0">This keeps the catalogue safe from automatic copying. It takes a moment, and you will not be asked again for a while.</p>
            ${provider ? '<div id="sc-widget" data-testid="search-check-widget"></div>' : `
              <label class="sc-box" data-testid="search-check-box-label"><input type="checkbox" id="sc-check" data-testid="search-check-box" />
                <span id="sc-label">I&rsquo;m not a robot</span>
                <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="#13938B" d="M12 2l8 3v6c0 5-3.4 9.4-8 11-4.6-1.6-8-6-8-11V5l8-3zm-1 13l6-6-1.4-1.4L11 12.2 8.4 9.6 7 11l4 4z"/></svg></label>`}
            <p class="form-error" id="sc-error" hidden role="alert" data-testid="search-check-error"></p>
          </div>
        </div>
      </div>`);
    document.body.classList.add("modal-open");
    const modal = document.getElementById("search-check-modal");
    const errEl = modal.querySelector("#sc-error");
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      modal.remove();
      document.body.classList.remove("modal-open");
      document.removeEventListener("keydown", onKey);
      if (!ok) dismissedAt = Date.now();
      resolve(ok);
    };
    const onKey = (e) => { if (e.key === "Escape") finish(false); };
    document.addEventListener("keydown", onKey);
    modal.querySelectorAll("[data-sc-close]").forEach((el) => el.addEventListener("click", () => finish(false)));
    const fail = (message) => { errEl.textContent = message; errEl.hidden = false; };
    const accept = async (result) => {
      setSearchPass(result.pass, result.expires_in);
      const label = modal.querySelector("#sc-label");
      if (label) label.textContent = "Verified";
      setTimeout(() => finish(true), 450);
    };

    if (provider) {
      const src = cfg.mode === "turnstile" ? "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" : "https://www.google.com/recaptcha/api.js?render=explicit";
      loadScript(src).then(() => {
        const callback = async (token) => {
          try { await accept(await publicApi.searchCheckVerify({ token })); } catch (err) { fail(err.message); }
        };
        const api = cfg.mode === "turnstile" ? window.turnstile : window.grecaptcha;
        const render = () => api.render("#sc-widget", { sitekey: cfg.site_key, callback });
        if (cfg.mode === "recaptcha" && api.ready) api.ready(render); else render();
      }).catch((err) => fail(err.message));
      return;
    }

    const box = modal.querySelector("#sc-check");
    box.focus();
    box.addEventListener("change", async () => {
      if (!box.checked) return;
      box.disabled = true;
      errEl.hidden = true;
      modal.querySelector("#sc-label").textContent = "Checking…";
      try {
        const challenge = await publicApi.searchCheckChallenge();
        const answer = await solve(challenge);
        await accept(await publicApi.searchCheckVerify({ challenge, answer }));
      } catch (err) {
        box.checked = false;
        box.disabled = false;
        modal.querySelector("#sc-label").textContent = "I’m not a robot";
        fail(err.message || "The check did not pass. Please try again.");
      }
    });
  });
}
