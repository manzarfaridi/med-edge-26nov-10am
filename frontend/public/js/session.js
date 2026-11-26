// Logged-in user session (token in localStorage, user re-read from the server on load).
import { authApi, tokenStore } from "./api.js";

let current = null;

export const session = {
  user: () => current,
  async load() {
    if (!tokenStore.get()) return null;
    try {
      current = await authApi.me();
    } catch {
      tokenStore.clear();
      current = null;
    }
    return current;
  },
  set(token, user) {
    tokenStore.set(token);
    current = user;
  },
  update(user) {
    current = user;
  },
  logout() {
    tokenStore.clear();
    current = null;
  },
};

export const KYC_LABELS = { pending: "KYC Pending", verified: "KYC Verified", rejected: "KYC Rejected" };

export function kycBadge(status, testid = "kyc-status-badge") {
  return `<span class="kyc-badge kyc-${status}" data-testid="${testid}">${KYC_LABELS[status] || status}</span>`;
}

export function formatDate(iso) {
  return iso ? new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";
}
