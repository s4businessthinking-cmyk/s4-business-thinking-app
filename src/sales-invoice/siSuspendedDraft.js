const VERSION = 1;

function storageKey(shopId, kind) {
  return `s4-si-suspended-v${VERSION}:${String(kind || "sales")}:${String(shopId || "").trim()}`;
}

export function siSuspendHasContent(form, lines, current) {
  if (Array.isArray(lines) && lines.length > 0) return true;
  const f = form || {};
  if (String(f.customerName || "").trim()) return true;
  if (String(f.customerId || "").trim()) return true;
  if (String(current?.name || "").trim()) return true;
  return false;
}

export function loadSiSuspended(shopId, kind = "sales") {
  if (!shopId || typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(storageKey(shopId, kind));
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || data.v !== VERSION) return null;
    if (!siSuspendHasContent(data.siForm, data.siLines, data.siCurrent)) return null;
    return data;
  } catch {
    return null;
  }
}

export function saveSiSuspended(shopId, kind, payload) {
  if (!shopId || typeof localStorage === "undefined") return false;
  const { siForm, siLines, siCurrent, siInvoiceNo, editInvId } = payload || {};
  if (!siSuspendHasContent(siForm, siLines, siCurrent)) {
    clearSiSuspended(shopId, kind);
    return false;
  }
  try {
    localStorage.setItem(
      storageKey(shopId, kind),
      JSON.stringify({
        v: VERSION,
        savedAt: new Date().toISOString(),
        kind: kind || "sales",
        siForm,
        siLines: (siLines || []).map(({ id, ...rest }) => rest),
        siCurrent,
        siInvoiceNo: siInvoiceNo || "",
        editInvId: editInvId || null,
      }),
    );
    return true;
  } catch (error) {
    console.warn("[S4 SI] suspend save failed", error);
    return false;
  }
}

export function clearSiSuspended(shopId, kind = "sales") {
  if (!shopId || typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(storageKey(shopId, kind));
  } catch {}
}
