import test from "node:test";
import assert from "node:assert/strict";
import { branchStock, itemLedger, movementByProduct, movingItems, onHandAt, productMatches, stockMovements, valuation } from "./stockHub.js";

const S = "s1";
const products = [
  { id: "p1", code: "F-100", name: "Oil Filter", brand: "Bosch", category: "Filters", openingStock: 10, unit: "Pcs", unitPrices: [{ unit: "Box", factor: 12 }], rackLocation: "A/2/5" },
  { id: "p2", code: "B-200", name: "Brake Pad", brand: "TRW", category: "Brakes", openingStock: 0, unit: "Pcs" },
  { id: "p3", code: "S-300", name: "Spark Plug", brand: "NGK", category: "Ignition", openingStock: 2, unit: "Pcs" },
];
const line = (productId, qty, extra = {}) => ({ productId, qty, ...extra });
const rows = {
  purchaseInvoices: [
    { id: "pi1", shopId: S, status: "confirmed", invoiceNo: "PI-1", invoiceDate: "2026-10-01", vendorName: "Gulf", items: [line("p1", 2, { unit: "Box" }), line("p2", 5)] },
    { id: "pi2", shopId: S, status: "draft", invoiceNo: "PI-D", invoiceDate: "2026-10-01", items: [line("p1", 99)] },
    { id: "pi3", shopId: S, status: "confirmed", invoiceNo: "BT-1", invoiceDate: "2026-10-02", internalTransfer: true, items: [line("p1", 50)] },
    // billed 8 against a goods receipt of 6: only the extra 2 moves on the bill
    { id: "pi4", shopId: S, status: "confirmed", invoiceNo: "PI-4", invoiceDate: "2026-10-12", goodsReceiptId: "g1", items: [line("p2", 8)] },
  ],
  salesInvoices: [
    { id: "si1", shopId: S, status: "paid", invoiceNo: "SI-1", invoiceDate: "2026-10-05", customerName: "Al Noor", items: [line("p1", 7), line("p3", 3)] },
    { id: "si2", shopId: S, status: "cancelled", invoiceNo: "SI-X", invoiceDate: "2026-10-05", items: [line("p1", 99)] },
    // delivered 4 on a note, billed 4: the bill moves nothing
    { id: "si3", shopId: S, status: "confirmed", invoiceNo: "SI-3", invoiceDate: "2026-10-20", deliveryNoteId: "dn1", items: [line("p2", 4)] },
  ],
  deliveryNotes: [{ id: "dn1", shopId: S, status: "invoiced", invoiceNo: "DN-1", invoiceDate: "2026-10-15", items: [line("p2", 4)] }],
  extras: {
    goodsReceipts: [{ id: "g1", shopId: S, status: "invoiced", docNo: "GRN-1", receiveDate: "2026-10-10", items: [line("p2", 6)] }],
    salesReturns: [{ id: "sr1", shopId: S, status: "confirmed", returnNo: "SR-1", returnDate: "2026-10-06", items: [line("p1", 1)] }],
    purchaseReturns: [{ id: "pr1", shopId: S, status: "confirmed", returnNo: "PR-1", returnDate: "2026-10-07", items: [line("p2", 1)] }],
    stockAdjustments: [{ id: "a1", shopId: S, status: "confirmed", adjustNo: "ADJ-1", adjustDate: "2026-10-08", items: [line("p1", 2, { direction: "out" }), line("p3", 1, { direction: "in" })] }],
    warrantyClaims: [{ id: "w1", shopId: S, status: "replaced", claimNo: "WC-1", claimDate: "2026-09-01", replacedDate: "2026-10-25", productId: "p3", qty: 1 }],
  },
};
const mv = stockMovements(products, rows, S);

test("on hand follows the stock rules: units, notes, transfers, drafts, cancelled", () => {
  const qty = onHandAt(products, mv);
  // p1: 10 + 24 (2 Box) - 7 + 1 - 2 = 26
  assert.equal(qty.get("p1"), 26);
  // p2: 5 + 6 (GRN) + 2 (bill over GRN) - 1 (return) - 4 (DN) = 8
  assert.equal(qty.get("p2"), 8);
  // p3: 2 - 3 + 1 + 1 (warranty replaced) = 1
  assert.equal(qty.get("p3"), 1);
  assert.equal(mv.some((m) => ["pi2", "pi3", "si2", "si3"].includes(m.docId)), false);
  assert.deepEqual(mv.filter((m) => m.docId === "pi4").map((m) => [m.productId, m.qtyIn]), [["p2", 2]]);
});

test("as-at cut and moving-item totals", () => {
  const early = onHandAt(products, mv, "2026-10-05");
  assert.equal(early.get("p1"), 27);
  assert.equal(early.get("p3"), -1);
  const by = movementByProduct(mv, { from: "2026-10-01", to: "2026-10-31" });
  assert.deepEqual([by.get("p1").in, by.get("p1").out, by.get("p1").net, by.get("p1").docs], [25, 9, 16, 4]);
  assert.equal(by.get("p3").last, "2026-10-25");
});

test("item ledger: opening + in - out = closing = on hand", () => {
  const led = itemLedger(products, mv, "p1", { from: "2026-10-05", to: "2026-10-31" });
  assert.equal(led.opening, 34);
  assert.deepEqual(led.lines.map((l) => [l.no, l.qtyIn, l.qtyOut, l.balance]), [["SI-1", 0, 7, 27], ["SR-1", 1, 0, 28], ["ADJ-1", 0, 2, 26]]);
  assert.equal(led.closing, onHandAt(products, mv, "2026-10-31").get("p1"));
  assert.equal(led.opening + led.qtyIn - led.qtyOut, led.closing);
  const all = itemLedger(products, mv, "p2");
  assert.equal(all.closing, 8);
  assert.equal(all.lines[0].kind, "purchase");
});

test("valuation: qty x average cost, negative not valued, unpriced flagged", () => {
  const qty = new Map([["p1", 26], ["p2", 8], ["p3", -1]]);
  const v = valuation(products, qty, new Map([["p1", 4.5], ["p2", 0]]));
  assert.equal(v.total, 117);
  assert.equal(v.unpriced, 1);
  assert.equal(v.negative, 1);
  assert.equal(v.rows.find((r) => r.id === "p3").value, 0);
  assert.deepEqual(v.byCategory[0], { name: "Filters", qty: 26, value: 117 });
});

test("branch stock: received less branch sales; main is the rest", () => {
  const b = branchStock(
    [{ branchId: "b1", productId: "p1", quantity: 10 }, { branchId: "b2", productId: "p1", quantity: 3 }, { branchId: "b1", productId: "p2", quantity: 0 }],
    new Map([["b1|p1", 4]]),
    new Map([["p1", 26], ["p2", 8]]),
    [{ id: "b1", name: "Deira" }],
  );
  assert.deepEqual(b.rows.map((r) => [r.branchName, r.productId, r.current]), [["Deira", "p1", 6], ["b2", "p1", 3]]);
  assert.equal(b.atBranches.get("p1"), 9);
  assert.equal(b.main.get("p1"), 17);
  assert.equal(b.main.get("p2"), 8);
});

test("branch stock with each branch its own company file: the shop total is the main shop's already", () => {
  const b = branchStock([{ branchId: "b1", productId: "p1", quantity: 10 }], new Map(), new Map([["p1", 26]]), [], { filePerBranch: true });
  assert.deepEqual([b.atBranches.get("p1"), b.main.get("p1")], [10, 26]);
});

test("loosening, bundling and branch transfers are named in the ledger and every unit is explained", () => {
  const adj = (id, extra, items) => ({ id, shopId: S, status: "confirmed", adjustDate: "2026-11-0" + id.slice(-1), items, ...extra });
  const it = (productId, direction, qty) => ({ productId, direction, qty });
  const r = {
    purchaseInvoices: [
      { id: "pa", shopId: S, status: "confirmed", invoiceNo: "PI-A", invoiceDate: "2026-11-01", vendorName: "Gulf", items: [line("p1", 20)] },
      { id: "pb", shopId: S, status: "confirmed", invoiceNo: "PI-IC-BT-9-1", invoiceDate: "2026-11-06", vendorName: "HQ", interCompanyIn: true, sourceType: "inter_company_in", items: [line("p2", 2)] },
    ],
    salesInvoices: [],
    extras: { stockAdjustments: [
      adj("a2", { adjustNo: "PL-0001", kind: "loosen" }, [it("p1", "out", 1), it("p2", "in", 12)]),
      adj("a3", { adjustNo: "PB-0001", kind: "bundle" }, [it("p2", "out", 4), it("p3", "in", 1)]),
      adj("a4", { adjustNo: "SA-BT-BT-7", reason: "branch_transfer_out", branchTransferOut: true, branchTransferId: "t7", branchName: "Deira" }, [it("p1", "out", 3)]),
      adj("a5", { adjustNo: "SA-0001", reason: "damaged" }, [it("p1", "out", 1)]),
      adj("a6", { adjustNo: "SA-BT-BT-8", branchTransferOut: true, status: "cancelled" }, [it("p1", "out", 5)]),
    ] },
  };
  const mv = stockMovements(products, r, S);
  assert.deepEqual(mv.map((m) => [m.no, m.kind, m.productId, m.qtyIn, m.qtyOut, m.party]), [
    ["PI-A", "purchase", "p1", 20, 0, "Gulf"],
    ["PL-0001", "loosen", "p1", 0, 1, ""], ["PL-0001", "loosen", "p2", 12, 0, ""],
    ["PB-0001", "bundle", "p2", 0, 4, ""], ["PB-0001", "bundle", "p3", 1, 0, ""],
    ["SA-BT-BT-7", "branchOut", "p1", 0, 3, "Deira"],
    ["SA-0001", "adjustment", "p1", 0, 1, ""],
    ["PI-IC-BT-9-1", "branchIn", "p2", 2, 0, "HQ"],
  ]);
  const p1 = itemLedger(products, mv, "p1");
  assert.deepEqual([p1.opening, p1.qtyIn, p1.qtyOut, p1.closing], [10, 20, 5, 25]);
  assert.deepEqual(onHandAt(products, mv).get("p2"), 10);
});

test("within a day lines follow the order the documents were saved", () => {
  const r = { purchaseInvoices: [{ id: "x1", shopId: S, status: "confirmed", invoiceNo: "PI-9", invoiceDate: "2026-11-02", createdAt: "2026-11-02T08:00:00Z", items: [line("p2", 3)] }],
    salesInvoices: [], extras: { stockAdjustments: [{ id: "x2", shopId: S, status: "confirmed", adjustNo: "PB-1", kind: "bundle", adjustDate: "2026-11-02", createdAt: { toDate: () => new Date("2026-11-02T09:00:00Z") }, items: [{ productId: "p2", direction: "out", qty: 2 }] }] } };
  assert.deepEqual(itemLedger(products, stockMovements(products, r, S), "p2").lines.map((l) => [l.no, l.balance]), [["PI-9", 3], ["PB-1", 1]]);
});

test("product search covers code, name, brand, category and rack", () => {
  assert.equal(productMatches(products[0], "bosch"), true);
  assert.equal(productMatches(products[0], "a/2"), true);
  assert.equal(productMatches(products[0], "f-1"), true);
  assert.equal(productMatches(products[1], "filter"), false);
});

test("valuation without cost rights (empty cost map) holds no cost: every value 0 and flagged unpriced", () => {
  const prods = [{ id: "a", name: "A", category: "Oil" }, { id: "b", name: "B" }];
  const v = valuation(prods, new Map([["a", 4], ["b", 2]]), new Map());
  assert.deepEqual(v.rows.map((r) => [r.cost, r.value]), [[0, 0], [0, 0]]);
  assert.deepEqual([v.total, v.unpriced], [0, 2]);
});

test("BW07: replaced warranty movement carries claim locationId for godown stock", () => {
  const claim = {
    id: "w-g", shopId: S, status: "replaced", claimNo: "WC-G",
    claimDate: "2026-11-01", replacedDate: "2026-11-10",
    productId: "p3", qty: 1, locationId: "gA", locationName: "Godown A",
  };
  const m = stockMovements(products, { extras: { warrantyClaims: [claim] } }, S);
  const hit = m.find((x) => x.docId === "w-g");
  assert.ok(hit);
  assert.equal(hit.locationId, "gA");
  assert.equal(hit.qtyIn, 1);
  assert.equal(hit.kind, "warranty");
});

test("moving item: fast, medium, slow by days of cover; dead = stock but nothing sold; idle days from the last sale", () => {
  const all = [...products, { id: "p4", code: "D-400", name: "Old Gasket", openingStock: 5, unit: "Pcs" }, { id: "p5", name: "Empty", openingStock: 0 }];
  const qty = onHandAt(all, mv, "2026-10-31");
  const r = movingItems(all, mv, qty, { from: "2026-10-01", to: "2026-10-31", cost: new Map([["p4", 2], ["p1", 4]]) });
  const by = new Map(r.rows.map((x) => [x.id, x]));
  // p3: sold 3, 1 left, 31 days -> about 10 days of cover
  assert.equal(by.get("p3").status, "fast");
  // p2: sold 4 on the delivery note (the bill over it moves nothing), 8 left -> 62 days
  assert.deepEqual([by.get("p2").sold, by.get("p2").status], [4, "medium"]);
  // p1: sold 7, 1 returned = 6, 26 left -> 134 days
  assert.deepEqual([by.get("p1").sold, by.get("p1").status, by.get("p1").lastSold, by.get("p1").idleDays], [6, "slow", "2026-10-05", 26]);
  // p4 has stock and no sale; p5 has neither and is not listed
  assert.deepEqual([by.get("p4").status, by.get("p4").value, by.get("p4").lastSold], ["dead", 10, ""]);
  assert.equal(by.has("p5"), false);
  assert.deepEqual(r.counts, { fast: 1, medium: 1, slow: 1, dead: 1 });
  assert.equal(r.deadValue, 10);
  assert.equal(r.period.days, 31);
});

test("moving item: a sale before the period still sets the last sale date; selling out is fast", () => {
  const prods = [{ id: "a", name: "A", openingStock: 0 }, { id: "b", name: "B", openingStock: 3 }];
  const m = [
    { date: "2026-01-10", kind: "sale", productId: "b", qtyIn: 0, qtyOut: 1 },
    { date: "2026-10-02", kind: "sale", productId: "a", qtyIn: 0, qtyOut: 2 },
  ];
  const r = movingItems(prods, m, new Map([["a", 0], ["b", 2]]), { from: "2026-10-01", to: "2026-10-31" });
  const by = new Map(r.rows.map((x) => [x.id, x]));
  assert.deepEqual([by.get("a").status, by.get("a").cover], ["fast", 0]);
  assert.deepEqual([by.get("b").status, by.get("b").lastSold, by.get("b").idleDays], ["dead", "2026-01-10", 294]);
});