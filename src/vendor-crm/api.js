import { API_BASE } from "../backend/config.js";

const TOKEN_KEY = "s4-vendor-crm-admin-token";

export function readAdminToken() {
  try {
    return String(sessionStorage.getItem(TOKEN_KEY) || "").trim();
  } catch {
    return "";
  }
}

export function writeAdminToken(token) {
  const value = String(token || "").trim();
  try {
    if (value) sessionStorage.setItem(TOKEN_KEY, value);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage failures
  }
}

async function request(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = json?.error?.message || `Request failed (${res.status})`;
    const err = new Error(message);
    err.status = res.status;
    err.code = json?.error?.code;
    throw err;
  }
  return json;
}

export function listLeads(token, { stage, q } = {}) {
  const params = new URLSearchParams();
  if (stage) params.set("stage", stage);
  if (q) params.set("q", q);
  params.set("limit", "300");
  const qs = params.toString();
  return request(`/v1/admin/vendor-leads?${qs}`, { token });
}

export function createLead(token, body) {
  return request("/v1/admin/vendor-leads", { method: "POST", token, body });
}

export function updateLead(token, body) {
  return request("/v1/admin/vendor-leads/update", { method: "POST", token, body });
}

export function deleteLead(token, id) {
  return request("/v1/admin/vendor-leads/delete", { method: "POST", token, body: { id } });
}

export function fetchLicenseDryRun(token) {
  return request("/v1/admin/license-dry-run", { token });
}

export function issueLeadLicense(token, body) {
  return request("/v1/admin/vendor-leads/issue-license", { method: "POST", token, body });
}

export function fetchShopDevices(token, shopId) {
  const qs = new URLSearchParams({ shopId: String(shopId || "") }).toString();
  return request(`/v1/admin/vendor-shop-devices?${qs}`, { token });
}

/** action: "suspend" | "reactivate" | "revoke"; reason is stored in the license audit trail. */
export function setLicenseStatus(token, { licenseId, action, reason }) {
  return request("/v1/admin/license-status", { method: "POST", token, body: { licenseId, action, reason } });
}

export function fetchLicenseEvents(token, licenseId) {
  const qs = new URLSearchParams({ licenseId: String(licenseId || ""), limit: "50" }).toString();
  return request(`/v1/admin/license-events?${qs}`, { token });
}
