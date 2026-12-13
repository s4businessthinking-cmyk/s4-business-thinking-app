// Stock Register Batch wise: every batch of every product as at a date - not only the ones with an expiry - with
// the purchase it came from, what came in, what went out and what is left, and the product's main stock (opening
// stock and purchases kept without a batch) beside its batches so a product's rows add up to its stock on hand.
// The batches come from inventory/batchStock.js batchStockByProduct, worked out with the stock on hand of the date.

const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const r2 = (v) => Math.round((n(v) + Number.EPSILON) * 100) / 100;
const q4 = (v) => parseFloat(n(v).toFixed(4));

/**
 * batchMap: Map(productId -> { main, total, batches: [{ batchNo, date, invoiceNo, vendorName, cost, mrp, qtyIn, qtyOut, stock, expiry }] }).
 * products: the product master rows to list (already filtered by the screen). opts: { inStockOnly, today }.
 * -> { rows, totals: { products, batches, inStock, qtyIn, qtyOut, stock, value, expired, negative } }
 * row: { key, productId, code, name, unit, kind: "batch" | "main", batchNo, date, invoiceNo, vendor, expiry, expired,
 *        qtyIn, qtyOut, stock, cost, mrp, value }
 * rows: by product name, a product's batches oldest first, then its main stock (listed when it is not zero).
 * value = stock x the batch's own purchase cost, for a batch in stock; the main stock carries no cost here.
 * inStockOnly: batches with nothing left (and a zero main stock) are left out; the totals follow the rows.
 */
export function batchRegister(batchMap, products, { inStockOnly = false, today = "" } = {}) {
  const rows = [];
  const listed = (products || []).filter((p) => p?.id && batchMap?.has(p.id))
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")) || String(a.id).localeCompare(String(b.id)));
  let withRows = 0;
  listed.forEach((p) => {
    const info = batchMap.get(p.id);
    const base = { productId: p.id, code: p.code || p.barcode || "", name: p.name || "", unit: p.unit || "" };
    const before = rows.length;
    info.batches.forEach((b) => {
      const stock = q4(b.stock);
      if (inStockOnly && Math.abs(stock) < 1e-9) return;
      rows.push({ ...base, key: `${p.id}:${b.batchNo}`, kind: "batch", batchNo: b.batchNo, date: String(b.date || "").slice(0, 10), invoiceNo: b.invoiceNo || "", vendor: b.vendorName || "",
        expiry: b.expiry || "", expired: !!b.expiry && !!today && b.expiry < today && stock > 0,
        qtyIn: q4(b.qtyIn), qtyOut: q4(b.qtyOut), stock, cost: n(b.cost), mrp: n(b.mrp), value: stock > 0 ? r2(stock * n(b.cost)) : 0 });
    });
    const main = q4(info.main);
    if (Math.abs(main) > 1e-9) {
      rows.push({ ...base, key: `${p.id}:`, kind: "main", batchNo: "", date: "", invoiceNo: "", vendor: "", expiry: "", expired: false, qtyIn: 0, qtyOut: 0, stock: main, cost: 0, mrp: 0, value: 0 });
    }
    if (rows.length > before) withRows += 1;
  });
  const batches = rows.filter((r) => r.kind === "batch");
  const sum = (list, k) => list.reduce((t, r) => t + r[k], 0);
  return {
    rows,
    totals: {
      products: withRows, batches: batches.length, inStock: batches.filter((r) => r.stock > 0).length,
      qtyIn: q4(sum(batches, "qtyIn")), qtyOut: q4(sum(batches, "qtyOut")), stock: q4(sum(rows, "stock")), value: r2(sum(batches, "value")),
      expired: batches.filter((r) => r.expired).length, negative: batches.filter((r) => r.stock < 0).length,
    },
  };
}
