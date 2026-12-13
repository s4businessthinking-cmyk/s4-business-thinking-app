import test from "node:test";
import assert from "node:assert/strict";
import { negativeLedgers, normalSideOf } from "./negativeLedgers.js";
import { buildGlobalLedger, balances } from "./globalLedger.js";

test("normal side: by group, contra accounts the other way, either-way accounts none", () => {
  const side = (name, group) => normalSideOf({ name, group });
  assert.deepEqual([side("Al Noor", "customer"), side("Gulf", "vendor"), side("Cash in Hand", "money"), side("Sales", "income"), side("Rent", "expense")], ["dr", "cr", "dr", "cr", "dr"]);
  assert.deepEqual([side("Capital", "equity"), side("Furniture", "asset"), side("Bank Loan", "liability")], ["cr", "dr", "cr"]);
  // contra accounts inside their group
  assert.deepEqual([side("Sales Return", "income"), side("Purchase Return", "expense"), side("Drawings", "equity"), side("VAT Output", "tax"), side("VAT Input", "tax")], ["dr", "cr", "dr", "cr", "dr"]);
  // no normal side
  assert.deepEqual([side("Opening Balance", "equity"), side("Stock Adjustment", "expense"), side("Goods in Transit", "asset"), side("Suspense", "other")], [null, null, null, null]);
});

test("only accounts on the wrong side, in group order, largest first", () => {
  const accounts = [
    { key: "c1", name: "Al Noor", group: "customer" }, { key: "c2", name: "Beta", group: "customer" }, { key: "c3", name: "Gamma", group: "customer" },
    { key: "v1", name: "Gulf", group: "vendor" }, { key: "m1", name: "Cash in Hand", group: "money" }, { key: "m2", name: "Bank", group: "money" },
    { key: "i1", name: "Sales", group: "income" }, { key: "i2", name: "Sales Return", group: "income" }, { key: "e1", name: "Stock Adjustment", group: "expense" },
    { key: "t1", name: "VAT Input", group: "tax" },
  ];
  // debit positive: Beta and Gamma are in credit (advance), Gulf in debit (overpaid), cash below zero
  const bal = new Map([["c1", 100], ["c2", -40], ["c3", -250], ["v1", 75], ["m1", -12.5], ["m2", 900], ["i1", -5000], ["i2", 300], ["e1", -60], ["t1", -3], ["x", 1]]);
  const n = negativeLedgers(accounts, bal);
  assert.deepEqual(n.rows.map((r) => [r.name, r.normal, r.balance, r.amount]), [["Gamma", "dr", -250, 250], ["Beta", "dr", -40, 40], ["Gulf", "cr", 75, 75], ["Cash in Hand", "dr", -12.5, 12.5], ["VAT Input", "dr", -3, 3]]);
  assert.equal(n.count, 5);
  assert.deepEqual(n.byGroup, [{ group: "customer", count: 2, amount: 290 }, { group: "vendor", count: 1, amount: 75 }, { group: "money", count: 1, amount: 12.5 }, { group: "tax", count: 1, amount: 3 }]);
  // a zero or a rounding crumb is not negative
  assert.deepEqual(negativeLedgers(accounts, new Map([["c1", 0], ["c2", -0.004]])).rows, []);
  assert.deepEqual(negativeLedgers(null, null), { rows: [], count: 0, byGroup: [] });
});

test("from the ledger: a customer who paid more than the bill and cash paid out before any came in", () => {
  const S = "s1";
  const data = {
    salesInvoices: [{ id: "si1", shopId: S, status: "paid", invoiceNo: "SI-1", invoiceDate: "2026-10-01", customerId: "c1", customerName: "Al Noor", grandTotal: 100, totalVat: 0, amountPaid: 100, paymentMethod: "cash" }],
    // an advance receipt with nothing to set it against
    receipts: [{ id: "r1", shopId: S, status: "confirmed", receiptNo: "RV-1", receiptDate: "2026-10-05", customerId: "c1", method: "cash", totalAmount: 30, allocations: [] }],
    purchaseInvoices: [{ id: "pi1", shopId: S, status: "paid", invoiceNo: "PI-1", invoiceDate: "2026-10-02", vendorId: "v1", vendorName: "Gulf", grandTotal: 500, totalTax: 0, amountPaid: 500, paymentMethod: "cash" }],
  };
  const { accounts, postings } = buildGlobalLedger(data, { shopId: S, customers: [{ id: "c1", customerName: "Al Noor" }], vendors: [{ id: "v1", vendorName: "Gulf" }] });
  const n = negativeLedgers(accounts, balances(postings, "2026-10-31"));
  assert.deepEqual(n.rows.map((r) => [r.name, r.balance]), [["Al Noor", -30], ["Cash in Hand", -370]]);
  // before the advance and the purchase nothing is on the wrong side
  assert.equal(negativeLedgers(accounts, balances(postings, "2026-10-01")).count, 0);
});
