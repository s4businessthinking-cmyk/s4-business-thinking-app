// Turns the checked rows of the Reorder list into purchase orders: one order per supplier.
// planOrders() is pure (what would be created, and what is wrong); createOrders() saves them one by one and reports each result.
import { docTotals } from "./purchaseDocs.js";
import { approvalOnCreate } from "./poApproval.js";

const n2 = (v) => { const x = parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
const q4 = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
const dayNo = (iso) => { const [y, m, d] = String(iso || "").slice(0, 10).split("-").map(Number); return y ? Date.UTC(y, (m || 1) - 1, d || 1) / 86400000 : NaN; };
const addDays = (iso, n) => { const t = new Date((dayNo(iso) + n) * 86400000); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`; };
const vatOf = (p) => String(p?.purchaseVat ?? p?.salesVat ?? "5");

/** Same supplier, however it was picked: by id, or typed as a name. */
export const vendorKeyOf = (vendorId, vendorName) => (vendorId ? `id:${vendorId}` : `name:${String(vendorName || "").trim().toLowerCase()}`);

/**
 * picks: [{ row, qty, vendorId, vendorName, unitCost }] - the rows the buyer checked, with the quantity, supplier and rate
 * as they stand on screen. products / vendors: the masters (for VAT and supplier details). today: "YYYY-MM-DD".
 * -> { groups, problems }
 *    groups: [{ key, vendorId, vendorName, vendorMobile, items, totals, expectedDate, productIds }]
 *    problems: [{ id, name, reason: "qty" | "supplier" | "cost" }] - a problem row is left out of the groups.
 */
export function planOrders(picks, { products = [], vendors = [], today }) {
  const productById = new Map((products || []).filter((p) => p?.id).map((p) => [p.id, p]));
  const vendorById = new Map((vendors || []).filter((v) => v?.id).map((v) => [v.id, v]));
  const vendorByName = new Map((vendors || []).filter((v) => v?.id && v.vendorName).map((v) => [String(v.vendorName).trim().toLowerCase(), v]));
  const problems = [];
  const groups = new Map();
  (picks || []).forEach((pick) => {
    const row = pick.row;
    const qty = q4(n2(pick.qty));
    if (!(qty > 0)) return problems.push({ id: row.id, name: row.name, reason: "qty" });
    const typed = String(pick.vendorName || "").trim();
    const master = (pick.vendorId && vendorById.get(pick.vendorId)) || (typed ? vendorByName.get(typed.toLowerCase()) : null) || null;
    const vendorName = master?.vendorName || typed;
    if (!vendorName) return problems.push({ id: row.id, name: row.name, reason: "supplier" });
    const unitCost = n2(pick.unitCost);
    if (unitCost < 0) return problems.push({ id: row.id, name: row.name, reason: "cost" });
    const vendorId = master?.id || "";
    const key = vendorKeyOf(vendorId, vendorName);
    const g = groups.get(key) || { key, vendorId, vendorName, vendorMobile: master?.mobile || master?.vendorMobile || "", items: [], lead: 0, productIds: [] };
    const p = productById.get(row.id);
    g.items.push({
      productId: row.id, name: row.name, code: row.code || "", brand: row.brand || "", unit: row.unit || "Pcs", unitFactor: 1,
      qty, unitCost, taxPerc: n2(vatOf(p)), lineTotal: q4(qty * unitCost * (1 + n2(vatOf(p)) / 100)),
    });
    g.productIds.push(row.id);
    g.lead = Math.max(g.lead, Number(row.leadDays) || 0);
    groups.set(key, g);
  });
  return {
    problems,
    groups: [...groups.values()].map(({ lead, ...g }) => ({ ...g, totals: docTotals(g.items, true), expectedDate: today && lead > 0 ? addDays(today, lead) : "" })),
  };
}

/**
 * Saves one purchase order per group. Orders are made one at a time so a failure never loses the ones already saved.
 * deps: { makeNo(field, prefix, existingNos), create(collection, doc) -> { data, documentId }, audit(entry), existingNos, shopId,
 *         user, profile, isOwner, approvalLimit, today, note, nowIso }
 * -> { created: [saved order], failed: [{ group, error }] }
 */
export async function createOrders(groups, deps) {
  const { makeNo, create, audit, shopId, user, profile, isOwner = false, approvalLimit = 0, today, note = "" } = deps;
  const nos = [...(deps.existingNos || [])];
  const created = [];
  const failed = [];
  for (const g of groups) {
    try {
      const nowIso = deps.nowIso || new Date().toISOString();
      const orderNo = await makeNo("lastPOSerial", "PO", nos);
      nos.push(orderNo);
      const doc = {
        shopId, orderNo, orderDate: today, refNo: "", vendorId: g.vendorId || null, vendorName: g.vendorName, vendorMobile: g.vendorMobile || "",
        note, items: g.items, subtotal: g.totals.sub, totalTax: g.totals.tax, grandTotal: g.totals.grand, expectedDate: g.expectedDate || "",
        source: "reorder", status: "open", ...approvalOnCreate(g.totals.grand, approvalLimit, { isOwner }),
        createdAt: nowIso, createdBy: user?.uid || "", createdByName: profile?.personName || "",
      };
      const res = await create("purchaseOrders", doc);
      const saved = { ...(res?.data || doc), id: res?.documentId || res?.data?.id };
      created.push(saved);
      audit?.({ shopId, user, profile, action: "create", collection: "purchaseOrders", docId: saved.id, docNo: orderNo, amount: saved.grandTotal, note: `${g.vendorName} (reorder list)` });
    } catch (error) {
      failed.push({ group: g, error: String(error?.message || error) });
    }
  }
  return { created, failed };
}
