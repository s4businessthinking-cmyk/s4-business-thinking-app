import { unitFactorFor } from "../inventory/unitConversion.js";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const q4 = (v) => parseFloat(n2(v).toFixed(4));

// Loosening opens one product into others (the single side goes out); bundling builds one kit from parts (the single side comes in).
export const CONVERT_KINDS = {
  loosen: { prefix: "PL", serial: "lastPLSerial", singleDirection: "out" },
  bundle: { prefix: "PB", serial: "lastPBSerial", singleDirection: "in" },
};

// costOf (productId -> cost of 1 unit): when given for a loosening, the opened product's cost is spread over the
// pieces it gives, so the conversion moves no value in or out of stock (accountsCalc stockEffects reads unitCost).
export function buildConvertItems(kind, single, singleQty, lines, stockMap, costOf = null) {
  const meta = CONVERT_KINDS[kind];
  if (!meta) return { error: "kind" };
  if (!single?.productId) return { error: "noSingle" };
  const sq = n2(singleQty);
  if (sq <= 0) return { error: "noQty" };
  const picked = (lines || []).filter((l) => l?.productId);
  if (!picked.length) return { error: "noLines" };
  const noQty = picked.find((l) => n2(l.per) <= 0);
  if (noQty) return { error: "lineQty", line: noQty };
  const used = picked;
  if (used.some((l) => l.productId === single.productId)) return { error: "same" };
  const stockOf = (id) => (stockMap?.has?.(id) ? stockMap.get(id) : null);
  const otherDirection = meta.singleDirection === "out" ? "in" : "out";
  const singleCost = kind === "loosen" && costOf ? n2(costOf(single.productId)) : 0;
  const pieces = used.reduce((t, l) => t + n2(l.per) * sq, 0);
  const pieceCost = singleCost > 0 && pieces > 0 ? q4((singleCost * sq) / pieces) : null;
  const item = (l, role, direction, qty, per = null, unitCost = null) => ({
    productId: l.productId, name: l.name || "", code: l.code || "", unit: l.unit || "Pcs", unitFactor: 1,
    direction, qty: q4(qty), role, ...(per != null ? { perUnit: q4(per) } : {}), stockBefore: stockOf(l.productId),
    ...(unitCost != null ? { unitCost } : {}),
  });
  return {
    items: [
      item(single, "single", meta.singleDirection, sq, null, pieceCost != null ? q4(singleCost) : null),
      ...used.map((l) => item(l, "part", otherDirection, n2(l.per) * sq, n2(l.per), pieceCost)),
    ],
  };
}

// A loosening / bundling saved with its cost split: every item carries unitCost. Pieces come into stock (and into the
// average cost) at that cost; older conversions without it are valued at the average like any adjustment.
export const hasConvertCost = (adj) => Boolean(CONVERT_KINDS[adj?.kind]) && (adj.items || []).length > 0
  && adj.items.every((it) => it?.unitCost != null && it.unitCost !== "" && Number.isFinite(Number(it.unitCost)));

// How many of the part's unit one unit of the opened product holds, from a Selling Rates row ("1 Box = 24 Pcs") on
// either product: a part-unit row on the opened product, or an opened-unit row on the part. null when neither has one.
export function conversionPer(singleProduct, partProduct) {
  const norm = (v) => String(v || "").trim().toLowerCase();
  const singleUnit = singleProduct?.unit || "Pcs";
  const partUnit = partProduct?.unit || "Pcs";
  if (!singleProduct || !partProduct || norm(singleUnit) === norm(partUnit)) return null;
  const onSingle = unitFactorFor(singleProduct, partUnit);
  if (onSingle !== 1) return q4(1 / onSingle);
  const onPart = unitFactorFor(partProduct, singleUnit);
  if (onPart !== 1) return q4(onPart);
  return null;
}

// The last saved conversion of the same product gives the per-unit quantities to start from.
export function lastRecipe(rows, kind, productId) {
  const last = (rows || [])
    .filter((r) => r?.kind === kind && r.status !== "cancelled" && r.singleProductId === productId)
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))[0];
  if (!last) return [];
  const sq = n2(last.singleQty) || 1;
  return (last.items || [])
    .filter((it) => it.role === "part" && it.productId)
    .map((it) => ({ productId: it.productId, per: it.perUnit != null ? n2(it.perUnit) : q4(n2(it.qty) / sq) }));
}
