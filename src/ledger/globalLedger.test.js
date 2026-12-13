import test from "node:test";
import assert from "node:assert/strict";
import { buildGlobalLedger, balances, accountStatement, combinedStatement } from "./globalLedger.js";

const S = "s1";
const data = {
  salesInvoices: [
    { id: "si1", shopId: S, status: "partial", invoiceNo: "SI-1", invoiceDate: "2026-10-01", customerId: "c1", customerName: "Al Noor", grandTotal: 105, totalVat: 5, amountPaid: 90, paymentMethod: "cash" },
    { id: "si2", shopId: S, status: "confirmed", invoiceNo: "OB-1", invoiceDate: "2026-09-30", customerId: "c1", grandTotal: 50, totalVat: 0, amountPaid: 0, source: "openingBalance" },
    { id: "q1", shopId: S, status: "confirmed", invoiceNo: "Q-1", invoiceDate: "2026-10-01", customerId: "c1", grandTotal: 999, docKind: "quotation" },
    { id: "x1", shopId: S, status: "cancelled", invoiceNo: "SI-X", invoiceDate: "2026-10-01", customerId: "c1", grandTotal: 999 },
  ],
  receipts: [{ id: "r1", shopId: S, status: "confirmed", receiptNo: "RV-1", receiptDate: "2026-10-05", customerId: "c1", method: "cheque", totalAmount: 20, allocations: [{ invoiceId: "si1", amount: 20 }] }],
  purchaseInvoices: [
    { id: "pi1", shopId: S, status: "confirmed", invoiceNo: "PI-1", invoiceDate: "2026-10-02", vendorId: "v1", vendorName: "Gulf", grandTotal: 210, totalTax: 10, amountPaid: 0, paymentMethod: "credit" },
    { id: "bt", shopId: S, status: "confirmed", invoiceNo: "BT-1", invoiceDate: "2026-10-02", vendorId: "v1", grandTotal: 500, internalTransfer: true },
  ],
  payments: [{ id: "p1", shopId: S, status: "confirmed", paymentNo: "PV-1", paymentDate: "2026-10-06", vendorId: "v1", method: "cheque", totalAmount: 210, chequeAmount: 200, allocations: [{ invoiceId: "pi1", amount: 210 }] }],
  salesReturns: [{ id: "sr1", shopId: S, status: "confirmed", returnNo: "SR-1", returnDate: "2026-10-07", partyId: "c1", total: 21, totalVat: 1, refundAmount: 21, refundMethod: "cash" }],
  expenses: [
    { id: "e1", shopId: S, status: "active", expenseNo: "EX-1", expenseDate: "2026-10-03", category: "rent", amount: 105, vatAmount: 5, method: "bank_transfer" },
    { id: "e2", shopId: S, status: "active", expenseNo: "EX-2", expenseDate: "2026-10-03", category: "fuel", amount: 30, method: "partner", paidByPartner: true, partnerId: "pt1", partnerName: "Karim" },
  ],
  accountVouchers: [
    { id: "j1", shopId: S, status: "active", voucherType: "journal", voucherNo: "JV-1", voucherDate: "2026-10-08", lines: [{ account: "al noor", debit: 10 }, { account: "Discount Allowed", credit: 10 }] },
    { id: "cv1", shopId: S, status: "active", voucherType: "contra", voucherNo: "CV-1", voucherDate: "2026-10-09", lines: [{ account: "Bank - ADCB", debit: 40 }, { account: "Cash in Hand", credit: 40 }] },
  ],
  partnerEntries: [{ id: "pe1", shopId: S, kind: "capitalIn", partnerId: "pt1", partnerName: "Karim", amount: 1000, method: "cash", date: "2026-09-01" }],
};
const opts = { shopId: S, customers: [{ id: "c1", customerName: "Al Noor" }], vendors: [{ id: "v1", vendorName: "Gulf" }], expenseLabel: (e) => ({ rent: "Rent", fuel: "Fuel" })[e.category] };

test("invoice paymentBank posts to named bank ledger not generic Bank", () => {
  const inv = {
    id: "si-bank",
    shopId: S,
    status: "paid",
    invoiceNo: "SI-B",
    invoiceDate: "2026-10-04",
    customerId: "c1",
    grandTotal: 200,
    totalVat: 0,
    amountPaid: 200,
    paymentMethod: "bank_transfer",
    paymentBank: "Bank - Branch 1",
  };
  const { accounts, postings } = buildGlobalLedger({ salesInvoices: [inv] }, { ...opts, defaultBankAccount: "Bank" });
  const branch = [...accounts.values()].find((a) => a.name === "Bank - Branch 1");
  assert.ok(branch);
  const bal = balances(postings);
  assert.equal(bal.get(branch.key), 200);
});

test("bare UAE bank paymentBank (ADCB) is money group, not Other", () => {
  const inv = {
    id: "si-adcb",
    shopId: S,
    status: "paid",
    invoiceNo: "SI-A",
    invoiceDate: "2026-10-04",
    customerId: "c1",
    grandTotal: 50,
    totalVat: 0,
    amountPaid: 50,
    paymentMethod: "card",
    paymentBank: "ADCB",
  };
  const { accounts, postings } = buildGlobalLedger({ salesInvoices: [inv] }, opts);
  const bank = [...accounts.values()].find((a) => a.name === "ADCB");
  assert.ok(bank);
  assert.equal(bank.group, "money");
  assert.equal(balances(postings).get(bank.key), 50);
});

test("every entry balances: total debit equals total credit", () => {
  const { postings } = buildGlobalLedger(data, opts);
  const dr = postings.reduce((t, p) => t + p.dr, 0), cr = postings.reduce((t, p) => t + p.cr, 0);
  assert.equal(Math.round(dr * 100), Math.round(cr * 100));
  const byDoc = new Map();
  postings.forEach((p) => byDoc.set(`${p.col}:${p.docId}:${p.type}`, (byDoc.get(`${p.col}:${p.docId}:${p.type}`) || 0) + p.dr - p.cr));
  byDoc.forEach((v, k) => assert.ok(Math.abs(v) < 0.001, k));
});

test("balances of the main accounts", () => {
  const { accounts, postings } = buildGlobalLedger(data, opts);
  const b = balances(postings);
  const key = (name) => [...accounts.values()].find((a) => a.name === name).key;
  // customer: 105 + 50 opening - 70 at counter - 20 receipt - 21 return + 21 refund + 10 journal = 75
  assert.equal(b.get("c:c1"), 75);
  assert.equal(accounts.get("c:c1").group, "customer");
  assert.equal(b.get("v:v1"), 0); // 210 bill, paid 200 + 10 discount; branch transfer left out
  assert.equal(b.get(key("Discount Received")), -10);
  assert.equal(b.get(key("Cash in Hand")), 1000 + 70 - 21 - 40);
  assert.equal(b.get(key("Bank")), 20 - 200 - 105);
  assert.equal(b.get(key("Bank - ADCB")), 40);
  assert.equal(accounts.get(key("Bank - ADCB")).group, "money");
  assert.equal(b.get(key("Sales")), -100);
  assert.equal(b.get(key("VAT Output")), -5 + 1);
  assert.equal(b.get(key("VAT Input")), 10 + 5);
  assert.equal(b.get(key("Rent")), 100);
  assert.equal(b.get("p:pt1"), -1000 - 30); // partner: capital in + expense paid from own pocket
  assert.equal(b.get(key("Opening Balance")), -50);
  assert.ok(![...accounts.values()].some((a) => /quotation/i.test(a.name)));
});

test("statement: opening before From, running balance, totals, other side named", () => {
  const { postings } = buildGlobalLedger(data, opts);
  const st = accountStatement(postings, "c:c1", { from: "2026-10-01", to: "2026-10-05" });
  assert.equal(st.opening, 50);
  assert.deepEqual(st.lines.map((l) => [l.no, l.dr, l.cr, l.balance]), [["SI-1", 105, 0, 155], ["SI-1", 0, 70, 85], ["RV-1", 0, 20, 65]]);
  assert.equal(st.lines[0].against, "Sales, VAT Output");
  assert.deepEqual([st.dr, st.cr, st.closing], [105, 90, 65]);
});

test("OPENING BALANCE journal line groups as equity (case-insensitive FIXED)", () => {
  const d = {
    accountVouchers: [{
      id: "j-ob", shopId: S, status: "active", voucherType: "journal", voucherNo: "JV-OB", voucherDate: "2026-10-01",
      lines: [{ account: "OPENING BALANCE", credit: 526000 }, { account: "Cash in Hand", debit: 526000 }],
    }],
  };
  const { accounts, postings } = buildGlobalLedger(d, opts);
  const ob = [...accounts.values()].find((a) => a.key === "a:opening balance");
  assert.equal(ob.group, "equity");
  assert.equal(ob.name, "Opening Balance");
  assert.equal(balances(postings).get(ob.key), -526000);
});

test("receipt discount posts Discount Allowed; cash is net received", () => {
  const d = {
    salesInvoices: [
      { id: "si", shopId: S, status: "partial", invoiceNo: "SI-D", invoiceDate: "2026-10-01", customerId: "c1", customerName: "Al Noor", grandTotal: 100, totalVat: 0, amountPaid: 100, paymentMethod: "credit" },
    ],
    receipts: [
      { id: "rd", shopId: S, status: "confirmed", receiptNo: "RV-D", receiptDate: "2026-10-05", customerId: "c1", method: "cash", totalAmount: 100, discountAmount: 15, allocations: [{ invoiceId: "si", amount: 100 }] },
    ],
  };
  const { accounts, postings } = buildGlobalLedger(d, opts);
  const b = balances(postings);
  const key = (name) => [...accounts.values()].find((a) => a.name === name).key;
  assert.equal(b.get("c:c1"), 0); // 100 bill - 100 settled (incl. 15 discount)
  assert.equal(b.get(key("Cash in Hand")), 85);
  assert.equal(b.get(key("Discount Allowed")), 15);
  assert.equal(accounts.get(key("Discount Allowed")).group, "expense");
  const receiptLines = postings.filter((p) => p.docId === "rd");
  assert.deepEqual(receiptLines.map((p) => [accounts.get(p.key).name, p.dr, p.cr]).sort(), [
    ["Al Noor", 0, 100], ["Cash in Hand", 85, 0], ["Discount Allowed", 15, 0],
  ]);
});

test("like the party ledger: bills by name only join the customer, any live status counts, every customer listed", () => {
  const d = {
    salesInvoices: [
      { id: "a", shopId: S, status: "open", invoiceNo: "SI-9", invoiceDate: "2026-10-01", customerName: "AL NOOR ", grandTotal: 40, amountPaid: 0, paymentMethod: "credit" },
      { id: "b", shopId: S, status: "draft", invoiceNo: "SI-D", invoiceDate: "2026-10-01", customerId: "c1", grandTotal: 999 },
      { id: "c", shopId: S, status: "confirmed", invoiceNo: "SI-C", invoiceDate: "2026-10-01", customerId: "c1", grandTotal: 10, amountPaid: 10, paymentMethod: "credit" },
    ],
    receipts: [{ id: "r", shopId: S, status: "confirmed", receiptNo: "RV-9", receiptDate: "2026-10-02", customerName: "Al Noor", method: "cash", totalAmount: 15 }],
  };
  const { accounts, postings } = buildGlobalLedger(d, { ...opts, customers: [...opts.customers, { id: "c2", customerName: "No Bills Yet" }] });
  const b = balances(postings);
  assert.equal(b.get("c:c1"), 40 + 10 - 10 - 15);
  assert.ok(![...accounts.keys()].some((k) => k.startsWith("cn:")));
  assert.equal(accounts.get("c:c2")?.name, "No Bills Yet");
  assert.equal(accounts.get("v:v1")?.group, "vendor");
  const cash = [...accounts.values()].find((a) => a.name === "Cash in Hand").key;
  assert.equal(b.get(cash), 10 + 15); // paid on a "credit" bill still lands in cash, the entry stays balanced
});

test("stock adjustments and warranty replacements: loss out of Purchase, surplus and warranty back in; only live ones, valued at the day's average cost", () => {
  const products = [{ id: "p1", name: "Pad", openingStock: 0 }];
  const buy = (id, day, qty, cost) => ({ id, shopId: S, status: "confirmed", invoiceNo: id, invoiceDate: day, vendorName: "Gulf", grandTotal: qty * cost, totalTax: 0, amountPaid: 0, paymentMethod: "credit", items: [{ productId: "p1", qty, lineTotal: qty * cost }] });
  const adj = (id, day, qty, direction, extra = {}) => ({ id, shopId: S, status: "confirmed", adjustNo: id, adjustDate: day, reason: "damage", items: [{ productId: "p1", qty, direction }], ...extra });
  const d = {
    purchaseInvoices: [buy("PI-1", "2026-10-01", 10, 10), buy("PI-2", "2026-10-20", 10, 20)],
    stockAdjustments: [
      adj("SA-1", "2026-10-10", 2, "out"),
      adj("SA-2", "2026-10-25", 1, "in", { reason: "count" }),
      adj("SA-D", "2026-10-11", 5, "out", { status: "draft" }),
      adj("SA-C", "2026-10-11", 5, "out", { status: "cancelled" }),
      adj("SA-X", "2026-10-11", 5, "out", { isDeleted: true }),
      adj("SA-O", "2026-10-11", 5, "out", { shopId: "other" }),
    ],
    warrantyClaims: [
      { id: "w1", shopId: S, status: "replaced", claimNo: "WC-1", claimDate: "2026-10-05", replacedDate: "2026-10-26", productId: "p1", qty: 1 },
      { id: "w2", shopId: S, status: "sent", claimNo: "WC-2", claimDate: "2026-10-05", productId: "p1", qty: 1 },
    ],
  };
  const led = buildGlobalLedger(d, { shopId: S, products });
  const stock = led.postings.filter((p) => p.col === "stockAdjustments" || p.col === "warrantyClaims");
  const line = (no, name) => stock.find((p) => p.no === no && led.accounts.get(p.key)?.name === name);
  assert.deepEqual([...new Set(stock.map((p) => p.no))], ["SA-1", "SA-2", "WC-1"], "draft / cancelled / deleted / other shop / not replaced are left out");
  assert.deepEqual([line("SA-1", "Stock Adjustment").dr, line("SA-1", "Purchase").cr, line("SA-1", "Stock Adjustment").date], [20, 20, "2026-10-10"], "2 at the average of 10 on that day");
  assert.deepEqual([line("SA-2", "Purchase").dr, line("SA-2", "Stock Adjustment").cr], [15, 15], "1 found at the average of 15 after PI-2");
  assert.deepEqual([line("WC-1", "Purchase").dr, line("WC-1", "Warranty Replacement Stock").cr, line("WC-1", "Purchase").date], [15, 15, "2026-10-26"], "warranty on its replaced day");
  assert.equal(line("SA-1", "Stock Adjustment").type, "stockAdjust");
  assert.equal(line("WC-1", "Warranty Replacement Stock").type, "warrantyStock");
  assert.equal(led.accounts.get(line("SA-1", "Stock Adjustment").key).group, "expense");
  assert.equal(led.accounts.get(line("WC-1", "Warranty Replacement Stock").key).group, "income");
  // without the product master nothing is valued, so nothing is posted (screens that do not pass products are unchanged)
  assert.equal(buildGlobalLedger(d, { shopId: S }).postings.filter((p) => p.col === "stockAdjustments").length, 0);
  // the same documents in extras / rows.extras are read too
  assert.equal(buildGlobalLedger({ purchaseInvoices: d.purchaseInvoices, rows: { extras: { stockAdjustments: d.stockAdjustments } } }, { shopId: S, products }).postings.filter((p) => p.col === "stockAdjustments").length, 4);
});

test("H1 multiple ledgers: lines of the chosen accounts together, combined running balance, per-account totals", () => {
  const { postings, accounts } = buildGlobalLedger(data, opts);
  const key = (name) => [...accounts.values()].find((a) => a.name === name).key;
  const cash = key("Cash in Hand"), bank = key("Bank - ADCB");
  const range = { from: "2026-10-01", to: "2026-10-31" };
  const c = combinedStatement(postings, [cash, bank], range);
  const one = (k) => accountStatement(postings, k, range);
  // each account's part is its own statement
  c.accounts.forEach((a) => { const st = one(a.key); assert.deepEqual([a.opening, a.dr, a.cr, a.closing, a.lines], [st.opening, st.dr, st.cr, st.closing, st.lines.length]); });
  assert.deepEqual(c.accounts.map((a) => a.key), [cash, bank]);
  // and the whole is their sum
  assert.equal(c.opening, one(cash).opening + one(bank).opening);
  assert.equal(c.closing, Math.round((one(cash).closing + one(bank).closing) * 100) / 100);
  assert.equal(c.lines.length, one(cash).lines.length + one(bank).lines.length);
  assert.equal(c.lines[c.lines.length - 1].balance, c.closing);
  // the contra voucher shows on both accounts and leaves the combined balance where it was
  const cv = c.lines.filter((l) => l.no === "CV-1");
  assert.deepEqual(cv.map((l) => [l.key === bank ? "bank" : "cash", l.dr, l.cr]).sort(), [["bank", 40, 0], ["cash", 0, 40]]);
  const before = c.lines[c.lines.indexOf(cv[0]) - 1].balance;
  assert.equal(cv[1].balance, before);
  // lines stay in date order; a repeated key counts once; nothing chosen is an empty statement
  assert.deepEqual(c.lines.map((l) => l.date), [...c.lines.map((l) => l.date)].sort());
  assert.equal(combinedStatement(postings, [cash, cash], range).lines.length, one(cash).lines.length);
  assert.deepEqual(combinedStatement(postings, [], range), { accounts: [], opening: 0, lines: [], dr: 0, cr: 0, closing: 0 });
});
