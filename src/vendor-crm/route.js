export function isVendorCrmRoute() {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search || "");
    if (params.get("vendor-crm") === "1" || params.has("vendor-crm")) return true;
    return window.location.hash === "#vendor-crm";
  } catch {
    return false;
  }
}
