// Banner shown on every panel opened through the admin "View as" button (read-only, 30 minutes).
import { VIEW_AS_KEY } from "./api.js";
import { esc } from "./utils.js";

export const isViewAs = () => !!sessionStorage.getItem(VIEW_AS_KEY);

export function mountViewAsBanner(root, name) {
  if (!isViewAs() || !root) return;
  root.insertAdjacentHTML("afterbegin", `
    <div role="status" data-testid="view-as-banner" style="background:#FFF4CE;color:#3B2F00;border-bottom:2px solid #E0B400;padding:10px 16px;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap">
      <span><strong>Admin view, read-only.</strong> You are looking at ${esc(name)}. Nothing you click here can change their data.</span>
      <button type="button" class="btn btn-outline btn-sm" id="view-as-exit" data-testid="view-as-exit">Close this view</button>
    </div>`);
  root.querySelector("#view-as-exit").addEventListener("click", () => {
    sessionStorage.removeItem(VIEW_AS_KEY);
    window.close();
    if (!window.closed) window.location.href = "/admin";
  });
}
