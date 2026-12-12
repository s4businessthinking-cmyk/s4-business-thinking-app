// Product loosening / bundling list report. Per entry: the single side (the product opened, or the kit made) and its
// quantity, the other side (pieces got, or parts used) and its quantity, and the cost moved - the single side's saved
// unit cost x its quantity: the opened product's cost spread over its pieces, or the kit's cost summed from its parts
// (stockConvert.js buildConvertItems), so a conversion moves no value in or out of stock. Entries saved before costs were kept carry no value (null).
// The same by single product, with totals and the CSV rows. Cancelled entries count in `count` only.
import { hasConvertCost } from "./stockConvert.js";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round((n2(v) + Number.EPSILON) * 100) / 100;
const q4 = (v) => parseFloat(n2(v).toFixed(4));

/** -> { state, single: { productId, name, unit, qty }, parts: [{ productId, name, unit, qty }], partsQty, value | null } */
export function convertRow(doc) {
  const items = doc.items || [];
  const s = items.find((it) => it.role === "single") || {};
  const parts = items.filter((it) => it.role !== "single").map((it) => ({ productId: it.productId, name: it.name || "", unit: it.unit || "", qty: q4(it.qty) }));
  const live = doc.status !== "cancelled";
  return {
    state: live ? "live" : "cancelled",
    single: { productId: s.productId || doc.singleProductId || "", name: s.name || "", unit: s.unit || "", qty: q4(s.qty ?? doc.singleQty) },
    parts, partsQty: q4(parts.reduce((t, p) => t + p.qty, 0)),
    value: live && hasConvertCost(doc) ? r2(n2(s.qty) * n2(s.unitCost)) : null,
  };
}

/** Totals of the listed entries (live ones); value adds the costed ones, `uncosted` counts the rest. */
export function convertTotals(rows) {
  const live = (rows || []).filter((r) => r.state !== "cancelled");
  return {
    count: (rows || []).length, liveCount: live.length,
    singleQty: q4(live.reduce((t, r) => t + r.single.qty, 0)), partsQty: q4(live.reduce((t, r) => t + r.partsQty, 0)),
    value: r2(live.reduce((t, r) => t + (r.value || 0), 0)), uncosted: live.filter((r) => r.value == null).length,
  };
}

/** By single product (live entries), most used first: [{ productId, name, unit, times, singleQty, partsQty, value, parts: [{ name, unit, qty }] }]. */
export function convertByProduct(rows) {
  const m = new Map();
  (rows || []).filter((r) => r.state !== "cancelled").forEach((r) => {
    const k = r.single.productId || r.single.name;
    const g = m.get(k) || { productId: r.single.productId, name: r.single.name, unit: r.single.unit, times: 0, singleQty: 0, partsQty: 0, value: 0, partMap: new Map() };
    g.times += 1;
    g.singleQty = q4(g.singleQty + r.single.qty);
    g.partsQty = q4(g.partsQty + r.partsQty);
    g.value = r2(g.value + (r.value || 0));
    r.parts.forEach((p) => {
      const pk = p.productId || p.name, cur = g.partMap.get(pk) || { name: p.name, unit: p.unit, qty: 0 };
      g.partMap.set(pk, { ...cur, qty: q4(cur.qty + p.qty) });
    });
    m.set(k, g);
  });
  return [...m.values()].map(({ partMap, ...g }) => ({ ...g, parts: [...partMap.values()] }))
    .sort((a, b) => b.times - a.times || String(a.name).localeCompare(String(b.name)));
}

const HEAD = {
  loosen: { single: "Opened Product", singleQty: "Opened Qty", parts: "Pieces Got", partsQty: "Pieces Qty", noun: "loosening(s)" },
  bundle: { single: "Kit Made", singleQty: "Kit Qty", parts: "Parts Used", partsQty: "Parts Qty", noun: "bundle(s)" },
};

/** CSV rows (fixed English headers): the list, then the by-product block. withValue: false leaves the cost columns out. */
export function convertCsvRows(rows, { kind = "loosen", withValue = true } = {}) {
  const h = HEAD[kind] || HEAD.loosen;
  const t = convertTotals(rows);
  const v = (x) => (withValue ? [x == null ? "" : x.toFixed(2)] : []);
  const partsText = (parts) => parts.map((p) => `${p.name} ${p.qty}${p.unit ? ` ${p.unit}` : ""}`).join(" + ");
  return [
    ["Date", "No", h.single, h.singleQty, "Unit", h.parts, h.partsQty, ...(withValue ? ["Cost Moved"] : []), "Employee", "Godown", "Note", "Status"],
    ...rows.map((r) => [String(r.doc.adjustDate || r.doc.createdAt || "").slice(0, 10), r.doc.adjustNo || "", r.single.name, String(r.single.qty), r.single.unit,
      partsText(r.parts), String(r.partsQty), ...v(r.value), r.doc.employeeName || "", r.doc.locationName || "", r.doc.note || "", r.state === "cancelled" ? "Cancelled" : "Active"]),
    ["Total", `${t.liveCount} ${h.noun}`, "", String(t.singleQty), "", "", String(t.partsQty), ...v(t.value), "", "", t.uncosted ? `${t.uncosted} without cost` : "", ""],
    [],
    ["By product", "Times", h.singleQty, h.partsQty, ...(withValue ? ["Cost Moved"] : []), h.parts],
    ...convertByProduct(rows).map((g) => [g.name, String(g.times), `${g.singleQty}${g.unit ? ` ${g.unit}` : ""}`, String(g.partsQty), ...v(g.value), partsText(g.parts)]),
  ];
}

export const convertFileName = (kind, from, to) => `product-${kind === "bundle" ? "bundling" : "loosening"}-${from || "start"}_${to || "today"}.csv`;
