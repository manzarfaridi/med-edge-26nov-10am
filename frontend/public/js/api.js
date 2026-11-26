// API client. Base URL comes from REACT_APP_BACKEND_URL (frontend/.env) via index.html.
// The login token (if any) is attached to every request automatically.

const raw = (window.MED_EDGE_CONFIG && window.MED_EDGE_CONFIG.apiBase) || "";
const ROOT = raw.startsWith("%") ? "" : raw.replace(/\/$/, "");
const BASE = ROOT + "/api";
const TOKEN_KEY = "medEdgeToken";

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY) || "",
  set: (t) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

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
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function request(method, path, { params, body, form } = {}) {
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
  login: (email, password) => post("/auth/login", { email, password }), // admin / distributor staff only
  config: () => get("/auth/config"),
  google: (credential) => post("/auth/google", { credential }),
  googleRegister: (form) => request("POST", "/auth/google/register", { form }),
  me: () => get("/auth/me"),
  reuploadKyc: (form) => request("POST", "/auth/kyc-documents", { form }),
  myLedger: () => get("/my-ledger"),
  notifications: () => get("/my-notifications"),
  dismissNotification: (id) => post(`/my-notifications/${id}/dismiss`),
};

/* ---- Razorpay subscription ---- */
export const payApi = {
  createOrder: (plan) => post("/subscription/create-order", { plan }),
  verify: (body) => post("/subscription/verify", body),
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
  weeklyReport: (weeksAgo) => get("/admin/reports/weekly", { weeks_ago: weeksAgo }),
  assignDistributor: (orderId, distributor_id) => post(`/admin/orders/${orderId}/assign-distributor`, { distributor_id }),
};
