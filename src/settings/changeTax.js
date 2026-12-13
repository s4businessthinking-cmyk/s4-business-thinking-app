// Change Tax (Settings -> Change tax): the default VAT % of every active product in one step.
// The price without VAT stays; the VAT-inclusive price is worked out again from it. MRP is a printed price and is
// not touched. Deleted and deactivated products are left alone.

const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const pct = (v) => { const t = String(v ?? "").trim(); return t !== "" && Number.isFinite(Number(t)) && Number(t) >= 0 && Number(t) <= 100 ? Number(t) : null; };
const same = (a, b) => Math.abs(n(a) - n(b)) < 0.0001;

export const TAX_SIDES = ["both", "sales", "purchase"];

/**
 * products: the master list. to: the new %. from: "" = every product, else only products now at that %.
 * side: "sales" (salesVat), "purchase" (purchaseVat) or "both".
 * -> { error: "to" | "from" } or { changes: [{ id, name, patch }], skipped } - skipped = active products already at `to`.
 */
export function vatChangePlan(products, { to, from = "", side = "both" } = {}) {
  const next = pct(to);
  if (next == null) return { error: "to" };
  const only = String(from ?? "").trim() === "" ? null : pct(from);
  if (String(from ?? "").trim() !== "" && only == null) return { error: "from" };
  const keys = side === "sales" ? ["salesVat"] : side === "purchase" ? ["purchaseVat"] : ["salesVat", "purchaseVat"];
  const changes = [];
  let skipped = 0;
  (products || []).forEach((p) => {
    if (!p?.id || p.isDeleted || String(p.status || "").toLowerCase() === "inactive") return;
    const patch = {};
    keys.forEach((k) => {
      if (only != null && !same(p[k], only)) return;
      if (!same(p[k], next) || String(p[k] ?? "").trim() === "") patch[k] = String(next);
    });
    if (patch.salesVat !== undefined && n(p.vatExclusive) > 0) {
      patch.vatInclusive = String(parseFloat((n(p.vatExclusive) * (1 + next / 100)).toFixed(4)));
    }
    if (Object.keys(patch).length) changes.push({ id: p.id, name: p.name || p.id, patch });
    else skipped += 1;
  });
  return { changes, skipped };
}
