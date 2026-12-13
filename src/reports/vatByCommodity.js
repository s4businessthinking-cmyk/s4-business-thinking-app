// VAT by Commodity (HS) code / by Category: the period's VAT figures of the Tax page split by the commodity code or the
// category on each product (Product Master > Commodity Code / Category - the category the analytics screens group by). Built from computeVat's own rows - the same bills, returns, expense and asset
// bills, with the same standard-rated / no-VAT / no-TRN split - so the code rows add up to the VAT201 boxes:
//   sales standard taxable  = boxes 1a-1g + sales not allocated to an Emirate   output VAT = box 8 VAT (bill part)
//   sales without VAT       = box 4 (or box 5, as the shop files them)
//   purchase standard       = box 9 amount, input VAT = box 9 VAT              no-TRN purchases = left out of box 9
// Each row's taxable amount and VAT (bill discount, adjustment and round off included) are shared over its lines:
// taxable by the lines' net, VAT by the lines' own VAT (a 0% line takes none), in whole cents rounded the closest way,
// so every row's share adds up to the row exactly. Expense and asset bills have no goods lines and sit on their own row.

import { n, r2, liveSalesOf, livePurchasesOf, liveReturnsOf } from "./reportFilters.js";

/** Lines whose product has no commodity code (or no category). */
export const NO_CODE_KEY = "-";
/** Expense and fixed-asset bills (input VAT with no goods lines). */
export const EXPENSE_KEY = "expense";

const cents = (v) => Math.round((Number(v) || 0) * 100);

/**
 * Splits `total` over `weights` in whole cents that add up to it exactly: each part rounded down, the cents left over
 * to the parts with the largest remainders (so 3.00 by 3 : 0.45 is 2.61 / 0.39). No weight -> equal parts.
 */
export function share(total, weights) {
  if (!weights.length) return [];
  const t = cents(total), sign = t < 0 ? -1 : 1, abs = Math.abs(t);
  const w = weights.map((x) => Math.max(0, Number(x) || 0));
  const sum = w.reduce((a, b) => a + b, 0);
  const raw = w.map((x) => (sum > 0 ? (abs * x) / sum : abs / w.length));
  const parts = raw.map(Math.floor);
  let left = abs - parts.reduce((a, b) => a + b, 0);
  raw.map((x, i) => ({ i, frac: x - parts[i] })).sort((a, b) => b.frac - a.frac || a.i - b.i)
    .forEach(({ i }) => { if (left > 0) { parts[i] += 1; left -= 1; } });
  return parts.map((c) => (sign * c) / 100);
}

/**
 * vat: computeVat result. data: the same rows computeVat was given ({ salesInvoices, purchaseInvoices, extras }).
 * opts: { shopId, products, by: "commodity" (default) | "category" }.
 * -> { rows: [{ key, code, products, names, salesStd, outputVat, salesNoVat, purchStd, inputVat, purchNoTrn, noTrnVat, purchNoVat }], totals }
 * `code` is the commodity code or the category name. Signed: returns take amounts off their code.
 */
export function vatByCommodity(vat, data, { shopId, products = [], by = "commodity" } = {}) {
  const empty = { salesStd: 0, outputVat: 0, salesNoVat: 0, purchStd: 0, inputVat: 0, purchNoTrn: 0, noTrnVat: 0, purchNoVat: 0 };
  if (!vat) return { rows: [], totals: { ...empty } };
  const productById = new Map((products || []).map((p) => [p.id, p]));
  const codeOf = by === "category"
    ? (it) => String(productById.get(it?.productId)?.category || "").trim() || NO_CODE_KEY
    : (it) => String(it?.commodityCode || productById.get(it?.productId)?.commodityCode || "").trim() || NO_CODE_KEY;
  const byId = (list) => new Map(list.map((d) => [d.id, d]));
  const salesDoc = byId(liveSalesOf(data?.salesInvoices, shopId));
  const salesRetDoc = byId(liveReturnsOf(data?.extras?.salesReturns, shopId));
  const purchDoc = byId(livePurchasesOf(data?.purchaseInvoices, shopId));
  const purchRetDoc = byId(liveReturnsOf(data?.extras?.purchaseReturns, shopId));

  const groups = new Map();
  const groupOf = (key) => {
    if (!groups.has(key)) groups.set(key, { key, code: key === NO_CODE_KEY || key === EXPENSE_KEY ? "" : key, productSet: new Set(), nameList: [], ...empty });
    return groups.get(key);
  };
  const noteProduct = (g, it) => {
    const id = it.productId || `${it.code || ""}|${it.name || ""}`;
    if (g.productSet.has(id)) return;
    g.productSet.add(id);
    if (g.nameList.length < 3 && it.name) g.nameList.push(String(it.name));
  };

  // spread one row over its document's lines and add each line's part to its code
  const spread = (row, doc, { net, tax }, add) => {
    const items = (doc?.items || []).filter(Boolean);
    if (!items.length) { add(groupOf(NO_CODE_KEY), row.taxable, row.vat); return; }
    const taxable = share(row.taxable, items.map(net));
    const vatParts = items.some((it) => n(tax(it)) !== 0) ? share(row.vat, items.map(tax)) : share(row.vat, items.map(net));
    items.forEach((it, i) => {
      const g = groupOf(codeOf(it));
      noteProduct(g, it);
      add(g, taxable[i], vatParts[i]);
    });
  };

  const salesLine = { net: (it) => n(it.lineTotal) - n(it.vatAmt), tax: (it) => n(it.vatAmt) };
  const returnLine = { net: (it) => n(it.amount) - n(it.vatAmt), tax: (it) => n(it.vatAmt) };
  const purchLine = { net: (it) => n(it.lineTotal) - n(it.taxAmt), tax: (it) => n(it.taxAmt) };

  (vat.salesRows || []).forEach((row) => {
    const doc = row.isReturn ? salesRetDoc.get(row.id) : salesDoc.get(row.id);
    spread(row, doc, row.isReturn ? returnLine : salesLine, (g, t, v) => {
      if (row.std) g.salesStd += t; else g.salesNoVat += t;
      g.outputVat += v;
    });
  });
  (vat.purchaseRows || []).forEach((row) => {
    const add = (g, t, v) => {
      if (row.std) { g.purchStd += t; g.inputVat += v; } else if (row.noTrn) { g.purchNoTrn += t; g.noTrnVat += v; } else g.purchNoVat += t;
    };
    if (row.isExpense) { add(groupOf(EXPENSE_KEY), row.taxable, row.vat); return; }
    const doc = row.isReturn ? purchRetDoc.get(row.id) : purchDoc.get(row.id);
    spread(row, doc, row.isReturn ? returnLine : purchLine, add);
  });

  const MONEY = Object.keys(empty);
  const rows = [...groups.values()].map((g) => {
    const out = { key: g.key, code: g.code, products: g.productSet.size, names: g.nameList };
    MONEY.forEach((k) => { out[k] = r2(g[k]); });
    return out;
  }).sort((a, b) => (a.key === EXPENSE_KEY) - (b.key === EXPENSE_KEY) || (a.key === NO_CODE_KEY) - (b.key === NO_CODE_KEY)
    || b.outputVat + b.inputVat - (a.outputVat + a.inputVat) || a.code.localeCompare(b.code));
  const totals = Object.fromEntries(MONEY.map((k) => [k, r2(rows.reduce((t, r) => t + r[k], 0))]));
  return { rows, totals };
}

/** The same split by the product's category (G2: category wise tax). */
export const vatByCategory = (vat, data, opts = {}) => vatByCommodity(vat, data, { ...opts, by: "category" });

/**
 * The commodity (or category) totals against the VAT201 return (buildVat201 / vat201ForPeriod): each pair must be equal.
 * ret: VAT201 result; noVatBox: "4" or "5". -> [{ key, label, commodity, box, ok }], all ok when the split is complete.
 */
export function commodityVat201Check(split, ret, noVatBox = "4") {
  if (!split || !ret) return [];
  const box = (id) => ret.boxes.find((b) => b.id === id) || { amount: 0, vat: 0 };
  // hand entries (boxes 2, 3, 6, 7, 10) have no goods lines: box 8 is compared without them, box 9 has none
  const manualDue = n(ret.manual?.due);
  const stdBoxes = ret.boxes.filter((b) => b.emirate).reduce((t, b) => t + b.amount, 0) + n(ret.unmapped?.amount);
  const pairs = [
    ["salesStd", "Standard rated sales (boxes 1a-1g + not allocated)", split.totals.salesStd, stdBoxes],
    ["outputVat", "Output VAT (box 8, bills only)", split.totals.outputVat, n(box("8").vat) - manualDue],
    ["salesNoVat", `Sales without VAT (box ${noVatBox})`, split.totals.salesNoVat, n(box(noVatBox).amount)],
    ["purchStd", "Standard rated purchases and expenses (box 9)", split.totals.purchStd, n(box("9").amount)],
    ["inputVat", "Recoverable input VAT (box 9)", split.totals.inputVat, n(box("9").vat)],
    ["noTrnVat", "VAT from suppliers without TRN (not recoverable)", split.totals.noTrnVat, n(ret.excluded?.vat)],
  ];
  return pairs.map(([key, label, commodity, b]) => ({ key, label, commodity: r2(commodity), box: r2(b), ok: Math.abs(r2(commodity) - r2(b)) < 0.005 }));
}
