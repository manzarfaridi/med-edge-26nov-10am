// API client. Base URL comes from REACT_APP_BACKEND_URL (frontend/.env) via index.html.
// The login token (if any) is attached to every request automatically.

const raw = (window.MED_EDGE_CONFIG && window.MED_EDGE_CONFIG.apiBase) || "";
const ROOT = raw.startsWith("%") ? "" : raw.replace(/\/$/, "");
const BASE = ROOT + "/api";
const TOKEN_KEY = "medEdgeToken";

// An admin "View as" tab keeps its read-only token in sessionStorage (private to that tab), so it never touches the
// real login in localStorage.
export const VIEW_AS_KEY = "mededge_view_as";
export const tokenStore = {
  get: () => sessionStorage.getItem(VIEW_AS_KEY) || localStorage.getItem(TOKEN_KEY) || "",
  set: (t) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => {
    if (sessionStorage.getItem(VIEW_AS_KEY)) sessionStorage.removeItem(VIEW_AS_KEY);
    else localStorage.removeItem(TOKEN_KEY);
  },
};

// The pass earned by the "I'm not a robot" check. Kept for this browser tab only.
const SEARCH_PASS_KEY = "mededge_search_pass";
export function setSearchPass(pass, expiresInSeconds) {
  if (pass) sessionStorage.setItem(SEARCH_PASS_KEY, JSON.stringify({ pass, exp: Date.now() + (expiresInSeconds - 30) * 1000 }));
}
function currentSearchPass() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SEARCH_PASS_KEY) || "null");
    if (saved && saved.exp > Date.now()) return saved.pass;
  } catch { /* an unreadable value counts as no pass */ }
  sessionStorage.removeItem(SEARCH_PASS_KEY);
  return "";
}
export const hasSearchPass = () => !!currentSearchPass();

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function errorMessage(data, status) {
  const d = data && data.detail;
  if (Array.isArray(d)) return d.map((e) => `${(e.loc || []).slice(-1)[0]}: ${e.msg}`).join("; ");
  return d || `Request failed (${status})`;
}

function authHeaders() {
  const token = tokenStore.get();
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const pass = currentSearchPass();
  if (pass) headers["X-Search-Pass"] = pass;
  return headers;
}

async function request(method, path, { params, body, form, retried } = {}) {
  const url = new URL(BASE + path, window.location.origin);
  Object.entries(params || {}).forEach(([key, value]) => {
    if (Array.isArray(value)) value.forEach((v) => url.searchParams.append(key, v));
    else if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, value);
  });
  const headers = authHeaders();
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(url, { method, headers, body: payload });
  const data = await res.json().catch(() => ({}));
  if (res.status === 428 && !retried) {  // the server wants the "I'm not a robot" check first: show it, then try again once
    const { ensureSearchCheck } = await import("./search-check.js");
    if (await ensureSearchCheck({ quiet: true })) return request(method, path, { params, body, form, retried: true });
  }
  if (!res.ok) throw new ApiError(errorMessage(data, res.status), res.status);
  return data;
}

const get = (p, params) => request("GET", p, { params });
const post = (p, body) => request("POST", p, { body });

/** Download a private file (KYC docs) with the login token and return a blob URL. */
export async function fileBlobUrl(path) {
  const res = await fetch(ROOT + path, { headers: authHeaders() });
  if (!res.ok) throw new ApiError("Could not open the document", res.status);
  return URL.createObjectURL(await res.blob());
}

/* ---- Public catalog + orders ---- */
export const publicApi = {
  settings: () => get("/settings"),
  filters: () => get("/filters"),
  products: (params) => get("/products", params),
  product: (id) => get(`/products/${encodeURIComponent(id)}`),
  similar: (id) => get(`/products/${encodeURIComponent(id)}/similar`),
  compare: (ids) => get("/compare", { ids }),
  createOrder: (body) => post("/orders", body),
  proQuote: (items) => post("/pro/quote", { items }),
  pinRoute: (pin) => get("/pin-route", { pin }),
  requestSample: (body) => post("/sample-requisitions", body),
  searchCheckConfig: () => get("/search-check/config"),
  searchCheckChallenge: () => post("/search-check/challenge"),
  searchCheckVerify: (body) => post("/search-check/verify", body),
  productContacts: (id, pin) => get(`/products/${id}/contacts`, { pin }),
  contactRep: (id, body) => post(`/products/${id}/contact-rep`, body),
  requestDistributor: (id, body) => post(`/products/${id}/request-distributor`, body),
  plans: () => get("/subscription/plans"),
  brands: () => get("/brands"),
  reviews: () => get("/reviews"),
  submitReview: (body) => post("/reviews", body),
  contact: (body) => post("/contact-inquiries", body),
};

/* ---- Account ---- */
/* ---- Distributor panel ---- */
export const distributorApi = {
  me: () => get("/distributor/me"),
  leads: (params) => get("/distributor/leads", params),
  setStatus: (id, body) => post(`/distributor/leads/${id}/status`, body),
};

export const authApi = {
  login: (email, password) => post("/auth/login", { email, password }), // staff panels only (admin / company / distributor / rep)
  config: () => get("/auth/config"),
  google: (credential) => post("/auth/google", { credential }),
  googleRegister: (form) => request("POST", "/auth/google/register", { form }),
  otpSend: (phone) => post("/auth/otp/send", { phone }),
  otpVerify: (phone, otp) => post("/auth/otp/verify", { phone, otp }),
  otpRegister: (body) => post("/auth/otp/register", body),
  me: () => get("/auth/me"),
  myLedger: () => get("/my-ledger"),
  notifications: () => get("/my-notifications"),
  dismissNotification: (id) => post(`/my-notifications/${id}/dismiss`),
  profile: () => get("/me/profile"),
  updateAddress: (body) => request("PUT", "/me/address", { body }),
  submitKyc: (form) => request("POST", "/me/kyc-single", { form }),
  deleteAccount: () => request("DELETE", "/me/account", { body: { confirm_delete_data: true } }),
};

/* ---- Razorpay subscription ---- */
export const payApi = {
  createOrder: (plan) => post("/subscription/create-order", { plan }),
  verify: (body) => post("/subscription/verify", body),
  simulatePay: (order_id, method) => post("/subscription/simulate-pay", { order_id, method }), // Simulated Test Checkout only
};

/* ---- Admin (admin role required) ---- */
export const adminApi = {
  list: (params) => get("/admin/products", params),
  get: (id) => get(`/admin/products/${id}`),
  create: (body) => post("/admin/products", body),
  update: (id, body) => request("PUT", `/admin/products/${id}`, { body }),
  remove: (id) => request("DELETE", `/admin/products/${id}`),
  saveSettings: (body) => request("PUT", "/admin/settings", { body }),
  uploadCsv: (file) => {
    const form = new FormData();
    form.append("file", file);
    return request("POST", "/admin/products/csv-upload", { form });
  },
  orders: (params) => get("/admin/orders", params),
  approveOrder: (id, admin_note) => post(`/admin/orders/${id}/approve`, { admin_note }),
  rejectOrder: (id, admin_note) => post(`/admin/orders/${id}/reject`, { admin_note }),
  users: (params) => get("/admin/users", params),
  decideKyc: (id, kyc_status, admin_remarks) => post(`/admin/users/${id}/kyc`, { kyc_status, admin_remarks }),
  ledger: (id) => get(`/admin/users/${id}/ledger`),
  samples: (params) => get("/admin/samples", params),
  sampleStatus: (id, status) => post(`/admin/samples/${id}/status`, { status }),
  createBrand: (body) => post("/admin/brands", body),
  updateBrand: (id, body) => request("PUT", `/admin/brands/${id}`, { body }),
  deleteBrand: (id) => request("DELETE", `/admin/brands/${id}`),
  inquiries: () => get("/admin/inquiries"),
  inquiryStatus: (id, status) => post(`/admin/inquiries/${id}/status`, { status }),
  reviews: (params) => get("/admin/reviews", params),
  reviewStatus: (id, status) => post(`/admin/reviews/${id}/status`, { status }),
  deleteReview: (id) => request("DELETE", `/admin/reviews/${id}`),
  managers: () => get("/admin/managers"),
  createManager: (body) => post("/admin/managers", body),
  updateManager: (id, body) => request("PUT", `/admin/managers/${id}`, { body }),
  setManagerVisible: (id, visible) => post(`/admin/managers/${id}/visible`, { visible }),
  deleteManager: (id) => request("DELETE", `/admin/managers/${id}`),
  distributors: () => get("/admin/distributors"),
  createDistributor: (body) => post("/admin/distributors", body),
  updateDistributor: (id, body) => request("PUT", `/admin/distributors/${id}`, { body }),
  deleteDistributor: (id) => request("DELETE", `/admin/distributors/${id}`),
  setDistributorLogin: (id, body) => request("PUT", `/admin/distributors/${id}/login`, { body }),
  overdueLeads: () => get("/admin/reports/overdue"),
  sendReminder: (orderId) => post(`/admin/orders/${orderId}/reminder`),
  sendRepReminder: (leadId) => post(`/admin/rep-leads/${leadId}/reminder`),
  weeklyReport: (weeksAgo) => get("/admin/reports/weekly", { weeks_ago: weeksAgo }),
  assignDistributor: (orderId, distributor_id) => post(`/admin/orders/${orderId}/assign-distributor`, { distributor_id }),
  // Accounts hub: companies, representatives, audit log
  companies: (params) => get("/admin/companies", params),
  unlinkedProducts: () => get("/admin/companies/unlinked"),
  relinkProducts: () => post("/admin/companies/relink"),
  createCompany: (body) => post("/admin/companies", body),
  updateCompany: (id, body) => request("PUT", `/admin/companies/${id}`, { body }),
  setCompanyStatus: (id, status) => post(`/admin/companies/${id}/status`, { status }),
  setCompanyFeatures: (id, features) => request("PUT", `/admin/companies/${id}/features`, { body: { features } }),
  setCompanyLogin: (id, body) => request("PUT", `/admin/companies/${id}/login`, { body }),
  deleteCompany: (id) => request("DELETE", `/admin/companies/${id}`),
  uploadCompaniesCsv: (file) => { const form = new FormData(); form.append("file", file); return request("POST", "/admin/companies/csv-upload", { form }); },
  reps: (params) => get("/admin/reps", params),
  createRep: (body) => post("/admin/reps", body),
  updateRep: (id, body) => request("PUT", `/admin/reps/${id}`, { body }),
  setRepStatus: (id, status) => post(`/admin/reps/${id}/status`, { status }),
  setRepFeatures: (id, features) => request("PUT", `/admin/reps/${id}/features`, { body: { features } }),
  setRepLogin: (id, body) => request("PUT", `/admin/reps/${id}/login`, { body }),
  deleteRep: (id) => request("DELETE", `/admin/reps/${id}`),
  uploadRepsCsv: (file) => { const form = new FormData(); form.append("file", file); return request("POST", "/admin/reps/csv-upload", { form }); },
  auditLog: (params) => get("/admin/audit-log", params),
  reviewProducts: (params) => get("/admin/review/products", params),
  reviewProduct: (id, body) => post(`/admin/review/products/${id}`, body),
  viewAs: (body) => post("/admin/view-as", body),
  authorisations: (params) => get("/admin/authorisations", params),
  createAuthorisation: (body) => post("/admin/authorisations", body),
  updateAuthorisation: (id, body) => request("PUT", `/admin/authorisations/${id}`, { body }),
  deleteAuthorisation: (id) => request("DELETE", `/admin/authorisations/${id}`),
  repLeads: (params) => get("/admin/rep-leads", params),
};

export const repApi = {
  me: () => get("/rep/me"),
  leads: (params) => get("/rep/leads", params),
  updateLead: (id, body) => post(`/rep/leads/${id}/status`, body),
};

export const companyApi = {
  me: () => get("/company/me"),
  dashboard: () => get("/company/dashboard"),
  accessLog: () => get("/company/access-log"),
  enquiries: (params) => get("/company/enquiries", params),
  authorisations: () => get("/company/authorisations"),
  products: (params) => get("/company/products", params),
  createProduct: (body) => post("/company/products", body),
  updateProduct: (id, body) => request("PUT", `/company/products/${id}`, { body }),
  deleteProduct: (id) => request("DELETE", `/company/products/${id}`),
  media: () => get("/company/media"),
  uploadMedia: (file) => { const form = new FormData(); form.append("file", file); return request("POST", "/company/media", { form }); },
  deleteMedia: (id) => request("DELETE", `/company/media/${id}`),
  reps: () => get("/company/reps"),
  createRep: (body) => post("/company/reps", body),
  updateRep: (id, body) => request("PUT", `/company/reps/${id}`, { body }),
  setRepStatus: (id, status) => post(`/company/reps/${id}/status`, { status }),
  setRepLogin: (id, body) => request("PUT", `/company/reps/${id}/login`, { body }),
  deleteRep: (id) => request("DELETE", `/company/reps/${id}`),
};
