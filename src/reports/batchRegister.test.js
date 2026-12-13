import test from "node:test";
import assert from "node:assert/strict";
import { batchRegister } from "./batchRegister.js";
import { batchStockByProduct } from "../inventory/batchStock.js";

const S = "s1";
const products = [
  { id: "p1", code: "OF-1", name: "Oil Filter", unit: "Pcs", openingStock: 5 },
  { id: "p2", code: "AF-1", name: "Air Filter", unit: "Pcs" },
  { id: "p3", code: "NB", name: "No batches", unit: "Pcs" },
];
const data = {
  purchaseInvoices: [
    { id: "pi1", shopId: S, status: "paid", invoiceNo: "PI-0001", invoiceDate: "2026-11-01", vendorName: "Gulf",
      items: [{ productId: "p1", batchNo: "B-OLD", qty: 10, lineTotal: 42, taxAmt: 2, salePrice: 9, expiryDate: "2026-12-01" }, { productId: "p2", batchNo: "A-1", qty: 4, lineTotal: 28, taxAmt: 0 }] },
    { id: "pi2", shopId: S, status: "paid", invoiceNo: "PI-0002", invoiceDate: "2026-12-05", vendorName: "Star",
      items: [{ productId: "p1", batchNo: "B-NEW", qty: 20, lineTotal: 100, taxAmt: 0 }, { productId: "p3", qty: 5, lineTotal: 10, taxAmt: 0 }] },
  ],
  salesInvoices: [
    { id: "si1", shopId: S, status: "paid", invoiceNo: "SI-0001", invoiceDate: "2026-12-06", items: [{ productId: "p1", batchNo: "B-OLD", qty: 4 }, { productId: "p2", batchNo: "A-1", qty: 4 }, { productId: "p1", qty: 2 }] },
  ],
};
// stock on hand: p1 = 5 opening + 30 bought - 6 sold = 29; p2 = 0; p3 = 5
const stock = new Map([["p1", 29], ["p2", 0], ["p3", 5]]);
const map = batchStockByProduct(products, data, S, stock);
const TODAY = "2026-12-13";

test("every batch by product, oldest first, with its purchase; the main stock beside them; a product adds up to its stock", () => {
  const reg = batchRegister(map, products, { today: TODAY });
  assert.deepEqual(reg.rows.map((r) => [r.name, r.kind, r.batchNo, r.date, r.invoiceNo, r.vendor, r.expiry, r.expired, r.qtyIn, r.qtyOut, r.stock, r.cost, r.value]), [
    ["Air Filter", "batch", "A-1", "2026-11-01", "PI-0001", "Gulf", "", false, 4, 4, 0, 7, 0],
    ["Oil Filter", "batch", "B-OLD", "2026-11-01", "PI-0001", "Gulf", "2026-12-01", true, 10, 4, 6, 4, 24],
    ["Oil Filter", "batch", "B-NEW", "2026-12-05", "PI-0002", "Star", "", false, 20, 0, 20, 5, 100],
    ["Oil Filter", "main", "", "", "", "", "", false, 0, 0, 3, 0, 0],
  ]);
  // Oil Filter: 6 + 20 + 3 = the 29 on hand; a product with no batch is not listed
  assert.equal(reg.rows.filter((r) => r.productId === "p1").reduce((t, r) => t + r.stock, 0), 29);
  assert.equal(reg.rows.some((r) => r.productId === "p3"), false);
  assert.deepEqual(reg.totals, { products: 2, batches: 3, inStock: 2, qtyIn: 34, qtyOut: 8, stock: 29, value: 124, expired: 1, negative: 0 });
});

test("in stock only leaves out finished batches; the screen's product filter applies; nothing is an empty register", () => {
  const reg = batchRegister(map, products, { inStockOnly: true, today: TODAY });
  assert.deepEqual(reg.rows.map((r) => r.batchNo), ["B-OLD", "B-NEW", ""]);
  assert.deepEqual([reg.totals.products, reg.totals.batches, reg.totals.stock], [1, 2, 29]);
  assert.deepEqual(batchRegister(map, [products[1]], {}).rows.map((r) => r.batchNo), ["A-1"]);
  assert.deepEqual(batchRegister(null, products), { rows: [], totals: { products: 0, batches: 0, inStock: 0, qtyIn: 0, qtyOut: 0, stock: 0, value: 0, expired: 0, negative: 0 } });
});
