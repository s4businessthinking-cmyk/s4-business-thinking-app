import test from "node:test";
import assert from "node:assert/strict";
import { defaultSupplier, onOrderByProduct, POLICY_DEFAULTS, reorderPolicyOf, replenishRows, reservedByProduct, salesRates, supplierOptions } from "./replenish.js";

const S = "s1";
const TODAY = "2026-12-10";
const products = [
  { id: "a", code: "A1", name: "Air Filter", unit: "Pcs", reorderMin: 10 },
  { id: "b", code: "B1", name: "Brake Pad", unit: "Pcs", unitPrices: [{ unit: "Box", factor: 12 }], reorderMin: 20 },
  { id: "c", code: "C1", name: "Coolant", unit: "Ltr", reorderMode: "auto" },
  { id: "d", code: "D1", name: "Disc", unit: "Pcs", reorderMode: "auto", reorderMin: 5, preferredVendorId: "v2" },
];
const mv = (productId, date, kind, qty) => ({ productId, date, kind, qtyIn: kind === "salesReturn" || kind === "purchase" ? qty : 0, qtyOut: kind === "sale" || kind === "delivery" ? qty : 0 });

test("policy: defaults, and a bad value falls back instead of breaking the list", () => {
  assert.deepEqual(reorderPolicyOf(null), POLICY_DEFAULTS);
  assert.deepEqual(reorderPolicyOf({ reorderPolicy: { leadDays: "10", safetyDays: -1, cycleDays: 0, lookbackDays: "x" } }), { leadDays: 10, safetyDays: 3, cycleDays: 30, lookbackDays: 90, earlyWarning: false });
  assert.equal(reorderPolicyOf({ reorderPolicy: { leadDays: 0 } }).leadDays, 0, "zero lead days is allowed");
});

test("sales rate: net of returns, inside the window, a young product is not diluted below 14 days", () => {
  const m = [
    mv("c", "2026-09-01", "purchase", 500), // first movement, 100 days ago: outside the 90-day window
    mv("c", "2026-10-15", "sale", 90), mv("c", "2026-11-01", "delivery", 30), mv("c", "2026-11-02", "salesReturn", 20),
    mv("c", "2026-08-01", "sale", 999), // before the window: not counted
    mv("d", "2026-12-08", "purchase", 50), mv("d", "2026-12-09", "sale", 14), // 3 days of history
  ];
  const r = salesRates(products, m, { today: TODAY, lookbackDays: 90 });
  assert.equal(r.get("c").sold, 100);
  assert.ok(Math.abs(r.get("c").perDay - 100 / 90) < 1e-9, "100 net over the 90-day window");
  assert.equal(r.get("d").days, 14, "short history counts as 14 days");
  assert.ok(Math.abs(r.get("d").perDay - 1) < 1e-9);
  assert.equal(r.has("a"), false, "no movement, no rate");
});

test("on order: remaining only, base units, cancelled / closed / rejected left out, received goods taken off", () => {
  const orders = [
    { id: "o1", orderNo: "PO-1", shopId: S, status: "open", items: [{ productId: "a", qty: 30, unit: "Pcs" }, { productId: "b", qty: 2, unit: "Box" }] },
    { id: "o2", orderNo: "PO-2", shopId: S, status: "cancelled", items: [{ productId: "a", qty: 100, unit: "Pcs" }] },
    { id: "o3", orderNo: "PO-3", shopId: S, status: "closed", items: [{ productId: "a", qty: 100, unit: "Pcs" }] },
    { id: "o4", orderNo: "PO-4", shopId: S, status: "open", approval: "rejected", items: [{ productId: "a", qty: 100, unit: "Pcs" }] },
    { id: "o5", orderNo: "PO-5", shopId: S, status: "open", approval: "pending", items: [{ productId: "a", qty: 5, unit: "Pcs" }] },
    { id: "o6", orderNo: "PO-6", shopId: "other", status: "open", items: [{ productId: "a", qty: 7, unit: "Pcs" }] },
  ];
  const grns = [{ id: "g1", shopId: S, status: "confirmed", purchaseOrderId: "o1", items: [{ productId: "a", qty: 10, unit: "Pcs" }] }];
  const { qty, nos } = onOrderByProduct(products, orders, [], grns, S);
  assert.equal(qty.get("a"), 20 + 5, "30 ordered - 10 received, plus the order waiting for approval");
  assert.equal(qty.get("b"), 24, "2 Box = 24 Pcs");
  assert.deepEqual(nos.get("a"), ["PO-1", "PO-5"]);
});

test("reserved: only open sales orders, in base units", () => {
  const so = [
    { id: "s1", shopId: S, status: "open", items: [{ productId: "a", qty: 4 }, { productId: "b", qty: 1, unit: "Box", unitFactor: 12 }] },
    { id: "s2", shopId: S, status: "invoiced", items: [{ productId: "a", qty: 50 }] },
    { id: "s3", shopId: S, status: "cancelled", items: [{ productId: "a", qty: 50 }] },
  ];
  const r = reservedByProduct(products, so, S);
  assert.equal(r.get("a"), 4);
  assert.equal(r.get("b"), 12);
});

test("suppliers: newest first, one entry per supplier, drafts skipped, cheapest marked", () => {
  const bill = (id, vendorId, vendorName, date, cost, extra = {}) => ({ id, shopId: S, status: "confirmed", invoiceNo: `PI-${id}`, vendorId, vendorName, invoiceDate: date, items: [{ productId: "a", qty: 10, unitCost: cost, lineTotal: cost * 10, taxAmt: 0 }], ...extra });
  const list = [
    bill("1", "v1", "Gulf", "2026-06-01", 5),
    bill("2", "v1", "Gulf", "2026-11-01", 6), // Gulf's latest price is 6
    bill("3", "v2", "Noor", "2026-10-01", 4.5),
    bill("4", "v3", "Cheap Draft", "2026-12-01", 1, { status: "draft" }),
    bill("5", "v4", "Old", "2024-01-01", 2), // older than a year while others are recent: not compared
  ];
  const opts = supplierOptions(list, null, S, TODAY).get("a");
  assert.deepEqual(opts.map((o) => [o.vendorName, o.cost]), [["Gulf", 6], ["Noor", 4.5], ["Old", 2]]);
  assert.deepEqual(opts.filter((o) => o.cheapest).map((o) => o.vendorName), ["Noor"]);
  assert.equal(supplierOptions([list[0]], null, S, TODAY).get("a")[0].cheapest, false, "one supplier: nothing to compare");
});

test("default supplier: the product's preferred one, else the newest from the bills", () => {
  const vendors = new Map([["v2", { id: "v2", vendorName: "Noor" }]]);
  assert.deepEqual(defaultSupplier({ preferredVendorId: "v2" }, [{ vendorId: "v1", vendorName: "Gulf" }], vendors), { vendorId: "v2", vendorName: "Noor", source: "preferred" });
  assert.deepEqual(defaultSupplier({ preferredVendorId: "gone" }, [{ vendorId: "v1", vendorName: "Gulf" }], vendors), { vendorId: "v1", vendorName: "Gulf", source: "last" });
  assert.equal(defaultSupplier({}, [], vendors).source, "");
});

test("rows: manual level counts what is on order; a covered product moves to the covered list", () => {
  const stockMap = new Map([["a", 4], ["b", 30]]);
  // a: min 10, 4 in stock, nothing coming -> to buy 6
  let r = replenishRows(products, { stockMap });
  const a = r.rows.find((x) => x.id === "a");
  assert.deepEqual([a.stock, a.onOrder, a.available, a.min, a.short, a.suggest, a.urgency], [4, 0, 4, 10, 6, 6, "low"]);
  // 20 on order -> available 24 is above the point: not "to buy" any more, but still visible as covered
  const onOrder = { qty: new Map([["a", 20]]), nos: new Map([["a", ["PO-1"]]]) };
  r = replenishRows(products, { stockMap, onOrder });
  assert.equal(r.rows.some((x) => x.id === "a"), false);
  const cov = r.covered.find((x) => x.id === "a");
  assert.deepEqual([cov.available, cov.onOrderNos], [24, ["PO-1"]]);
  // 5 on order is not enough (9 < 10 is still at/below): still to buy, buying only the rest
  r = replenishRows(products, { stockMap, onOrder: { qty: new Map([["a", 5]]), nos: new Map() } });
  assert.deepEqual([r.rows.find((x) => x.id === "a").available, r.rows.find((x) => x.id === "a").suggest], [9, 1]);
  // ordering exactly what was suggested brings it to the level: it is covered, not suggested again
  r = replenishRows(products, { stockMap, onOrder: { qty: new Map([["a", 6]]), nos: new Map([["a", ["PO-2"]]]) } });
  assert.equal(r.rows.some((x) => x.id === "a"), false);
  assert.equal(r.covered.some((x) => x.id === "a"), true);
  // at the level with nothing on order is still listed, as before
  r = replenishRows(products, { stockMap: new Map([["a", 10]]) });
  assert.equal(r.rows.some((x) => x.id === "a"), true);
});

test("rows: reserved stock for open sales orders lowers what is free", () => {
  const r = replenishRows(products, { stockMap: new Map([["a", 12]]), reserved: new Map([["a", 5]]) });
  const a = r.rows.find((x) => x.id === "a");
  assert.deepEqual([a.stock, a.reserved, a.available, a.short, a.suggest], [12, 5, 7, 3, 3]);
});

test("rows: auto mode - the point follows the sales rate; a typed minimum is the floor", () => {
  const rates = new Map([["c", { perDay: 4 }], ["d", { perDay: 0.2 }]]);
  const stockMap = new Map([["c", 35], ["d", 3]]);
  const r = replenishRows(products, { stockMap, rates, policy: { leadDays: 7, safetyDays: 3, cycleDays: 30, lookbackDays: 90 } });
  const c = r.rows.find((x) => x.id === "c");
  // point = 4 x (7 + 3) = 40; 35 in stock is below it. Order up to 4 x (7 + 3 + 30) = 160 -> buy 125
  assert.deepEqual([c.min, c.suggest, c.mode, c.leadDays], [40, 125, "auto", 7]);
  assert.equal(c.daysLeft, 8.75);
  assert.equal(c.urgency, "soon", "8.75 days of stock against a 7 + 3 day horizon");
  // d: auto point = ceil(0.2 x 10) = 2, but the typed minimum 5 is the floor
  const d = r.rows.find((x) => x.id === "d");
  assert.equal(d.min, 5);
  assert.equal(d.urgency, "low", "15 days left is beyond the 10-day horizon");
});

test("rows: urgent when the stock will not last until a new order can arrive; out when empty", () => {
  const rates = new Map([["c", { perDay: 4 }]]);
  const urgent = replenishRows(products, { stockMap: new Map([["c", 20]]), rates, policy: { leadDays: 7, safetyDays: 3, cycleDays: 30, lookbackDays: 90 } }).rows.find((x) => x.id === "c");
  assert.deepEqual([urgent.daysLeft, urgent.urgency], [5, "urgent"]);
  const out = replenishRows(products, { stockMap: new Map([["c", 0]]), rates }).rows.find((x) => x.id === "c");
  assert.deepEqual([out.urgency, out.daysLeft], ["out", 0]);
  // an out-of-stock product is listed before a low one even when the low one is further under its level
  const order = replenishRows(products, { stockMap: new Map([["a", 1], ["b", 0], ["d", 9]]) }).rows.map((x) => x.id);
  assert.deepEqual(order, ["b", "a"]);
});

test("rows: the supplier and cost start from the preferred supplier or the last bill", () => {
  const suppliers = new Map([["a", [{ vendorId: "v1", vendorName: "Gulf", cost: 6, date: "2026-11-01", invoiceNo: "PI-2", cheapest: false }, { vendorId: "v2", vendorName: "Noor", cost: 4.5, date: "2026-10-01", invoiceNo: "PI-3", cheapest: true }]]]);
  const stockMap = new Map([["a", 1]]);
  let a = replenishRows(products, { stockMap, suppliers }).rows.find((x) => x.id === "a");
  assert.deepEqual([a.vendorName, a.vendorSource, a.cost, a.costSource], ["Gulf", "last", 6, "bill"]);
  const preferred = [{ ...products[0], preferredVendorId: "v2", preferredVendorName: "Noor" }];
  a = replenishRows(preferred, { stockMap, suppliers, vendors: [{ id: "v2", vendorName: "Noor" }] }).rows[0];
  assert.deepEqual([a.vendorName, a.vendorSource, a.cost], ["Noor", "preferred", 4.5], "the preferred supplier's own price");
  a = replenishRows([{ ...products[0], landingCost: "7.25" }], { stockMap }).rows[0];
  assert.deepEqual([a.vendorName, a.cost, a.costSource], ["", 7.25, "master"], "no history: the product's own cost, no supplier");
});

test("early warning (shop setting): a product above its level but running out before a new order arrives is listed", () => {
  const rates = new Map([["a", { perDay: 2 }]]);
  const stockMap = new Map([["a", 15]]); // min 10, so normally fine; 15 / 2 = 7.5 days left, horizon 7 + 3 = 10
  const off = replenishRows(products, { stockMap, rates });
  assert.equal(off.rows.some((x) => x.id === "a"), false, "off by default: only the typed level counts");
  const policy = { ...POLICY_DEFAULTS, earlyWarning: true };
  const on = replenishRows(products, { stockMap, rates, policy });
  const a = on.rows.find((x) => x.id === "a");
  assert.deepEqual([a.daysLeft, a.urgency, a.suggest], [7.5, "soon", 2 * (10 + 30) - 15]);
  // an order that covers the whole horizon takes it off the to-buy list again
  const ordered = replenishRows(products, { stockMap, rates, policy, onOrder: { qty: new Map([["a", 40]]), nos: new Map([["a", ["PO-9"]]]) } });
  assert.equal(ordered.rows.some((x) => x.id === "a"), false);
  assert.equal(ordered.covered.some((x) => x.id === "a"), true);
  assert.equal(reorderPolicyOf({ reorderPolicy: { earlyWarning: true } }).earlyWarning, true);
});