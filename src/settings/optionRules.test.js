import test from "node:test";
import { manualVoucherNo } from "./optionRules.js";
import assert from "node:assert/strict";
import { mrpMasterPatches, keptModeName, ownModeMethod, pickOwnMode, rateBoxBlur, rateBoxChange, rateBoxValue, START_NUMBER_KINDS, billLineNotes, lineMrpOf, nextNumberOf, startNumberPatch, voucherColumns, voucherParticle, exclFromIncl, inclFromExcl, landedShares, lineLandedNet, normalizePaymentModes, ownPayMode, payModeFromValue, payModeOptionValue, payModeValue, roundOffFor } from "./optionRules.js";
import { SHOP_OPTION_DEFAULTS, shopOptionsOf } from "./shopOptions.js";
import { averageCosts } from "../reports/averageCost.js";
import { lastPurchaseCosts, unitCostsAt } from "../reports/stockValuation.js";
import { lineNetCost } from "../inventory/lastPurchaseCost.js";
import { aboveMrpLines } from "../sales-invoice/billWarnings.js";
import { marginPatchKeepingPrice, pricingPatchFromLanding } from "../product-master/pricingFromLanding.js";

test("round-off rule: nearest / up / down to the step; on the step is zero; default is the old whole-number rounding", () => {
  assert.deepEqual([roundOffFor(104.4), roundOffFor(104.5), roundOffFor(104.6), roundOffFor(105)], [-0.4, 0.5, 0.4, 0]);
  assert.deepEqual([roundOffFor(104.4, "1", "up"), roundOffFor(104.6, "1", "down")], [0.6, -0.6]);
  assert.deepEqual([roundOffFor(10.37, "0.25"), roundOffFor(10.38, "0.25"), roundOffFor(10.37, "0.5"), roundOffFor(10.12, "0.1"), roundOffFor(10.12, "0.05")], [-0.12, 0.12, 0.13, -0.02, -0.02]);
  assert.deepEqual([roundOffFor(10.01, "0.05", "up"), roundOffFor(10.04, "0.05", "down"), roundOffFor(10.25, "0.25", "up")], [0.04, -0.04, 0]);
  // an unknown step is the whole-number rule
  assert.equal(roundOffFor(104.4, "7"), -0.4);
});

test("VAT-inclusive rate: the typed price comes back after VAT is added; empty stays empty", () => {
  const excl = exclFromIncl("10", 5);
  assert.equal(excl, "9.52381");
  assert.equal(inclFromExcl(excl, 5), "10");
  // 3 pieces at the typed 10.00 make 30.00 with VAT
  assert.equal(Math.round(3 * Number(excl) * 1.05 * 100) / 100, 30);
  assert.deepEqual([exclFromIncl("", 5), inclFromExcl("", 5), exclFromIncl("10", 0), inclFromExcl("9.5", "")], ["", "", "10", "9.5"]);
});

test("own payment modes: cleaned list; the select value keeps the built-in way the money arrives", () => {
  const modes = normalizePaymentModes([{ name: " Tabby ", as: "card" }, { name: "tabby", as: "cash" }, { name: "Cash" }, { name: "" }, { name: "Careem  Pay", as: "wallet" }]);
  assert.deepEqual(modes, [{ name: "Tabby", as: "card" }, { name: "Careem Pay", as: "bank" }]);
  assert.equal(payModeOptionValue(modes[0]), "custom:Tabby");
  assert.deepEqual(payModeFromValue("custom:Tabby", modes), { paymentMethod: "card", paymentModeName: "Tabby" });
  assert.deepEqual(payModeFromValue("credit", modes), { paymentMethod: "credit", paymentModeName: "" });
  // a mode the owner removed later
  assert.deepEqual(payModeFromValue("custom:Gone", modes), { paymentMethod: "cash", paymentModeName: "" });
  assert.deepEqual([payModeValue({ paymentMethod: "card", paymentModeName: "Tabby" }), payModeValue({ paymentMethod: "bank" }), payModeValue(null)], ["custom:Tabby", "bank", "cash"]);
  // a bill saved in capitals still stands for the shop's mode; a removed mode keeps its own name
  assert.deepEqual([payModeValue({ paymentMethod: "card", paymentModeName: "TABBY" }, modes), ownPayMode("TABBY", modes)?.name, ownPayMode("Gone", modes), payModeValue({ paymentModeName: "Gone" }, modes)], ["custom:Tabby", "Tabby", null, "custom:Gone"]);
  assert.equal(normalizePaymentModes(Array.from({ length: 20 }, (_, i) => ({ name: `M${i}` }))).length, 12);
});

test("freight in cost: the adjustment is shared by line value to the cent; a deduction and free lines take nothing", () => {
  const lines = [{ lineTotal: 105, taxAmt: 5 }, { lineTotal: 210, taxAmt: 10 }, { lineTotal: 0, taxAmt: 0, free: true }];
  assert.deepEqual(landedShares(lines, 30), [10, 20, 0]);
  const odd = landedShares([{ lineTotal: 10 }, { lineTotal: 10 }, { lineTotal: 10 }], 1);
  assert.deepEqual([odd, Math.round(odd.reduce((a, b) => a + b, 0) * 100)], [[0.34, 0.33, 0.33], 100]);
  assert.deepEqual([landedShares(lines, -30), landedShares(lines, 0), landedShares([], 5)], [[0, 0, 0], [0, 0, 0], []]);
  assert.deepEqual([lineLandedNet({ lineTotal: 105, taxAmt: 5, landedExtra: 10 }), lineLandedNet({ lineTotal: 105, taxAmt: 5 })], [110, 100]);
});

test("a bill saved with freight in cost raises the average, FIFO and last purchase cost; a bill without it is as before", () => {
  const products = [{ id: "p1", name: "Oil Filter", unit: "Pcs" }];
  const bill = (extra) => [{ id: "pi1", shopId: "s1", status: "paid", invoiceDate: "2026-12-01", items: [{ productId: "p1", qty: 10, unit: "Pcs", unitFactor: 1, lineTotal: 105, taxAmt: 5, ...extra }] }];
  assert.equal(averageCosts(products, bill({})).get("p1"), 10);
  assert.equal(averageCosts(products, bill({ landedExtra: 20 })).get("p1"), 12);
  assert.equal(unitCostsAt("fifo", products, { purchaseInvoices: bill({ landedExtra: 20 }) }, { shopId: "s1" }).get("p1"), 12);
  assert.equal(unitCostsAt("fifo", products, { purchaseInvoices: bill({}) }, { shopId: "s1" }).get("p1"), 10);
  assert.deepEqual([lineNetCost(bill({ landedExtra: 20 })[0].items[0]), lineNetCost(bill({})[0].items[0])], [12, 10]);
});

test("options: the new switches default to today's behaviour and bad saved values fall back", () => {
  assert.deepEqual([SHOP_OPTION_DEFAULTS.salePriceVatInclusive, SHOP_OPTION_DEFAULTS.purchaseUpdatesSalePrice, SHOP_OPTION_DEFAULTS.roundOffStep, SHOP_OPTION_DEFAULTS.roundOffMode, SHOP_OPTION_DEFAULTS.freightToCost, SHOP_OPTION_DEFAULTS.paymentModes],
    [false, true, "1", "nearest", false, []]);
  const o = shopOptionsOf({ shopOptions: { roundOffStep: "0.25", roundOffMode: "sideways", paymentModes: [{ name: "Tabby", as: "card" }, { name: "cash" }], freightToCost: true } });
  assert.deepEqual([o.roundOffStep, o.roundOffMode, o.paymentModes, o.freightToCost], ["0.25", "nearest", [{ name: "Tabby", as: "card" }], true]);
  assert.deepEqual(shopOptionsOf({ shopOptions: { roundOffStep: 3, paymentModes: "x" } }).paymentModes, []);
});

test("purchase price update off: a new landing cost keeps the price and restates the margin; on reprices as before", () => {
  const prod = { landingCost: "4", marginPerc: "150", marginAmount: "6", vatExclusive: "10", vatInclusive: "10.5", mrp: "10.5", salesVat: "5" };
  assert.equal(pricingPatchFromLanding(prod, 5).vatExclusive, "12.5");
  assert.deepEqual(marginPatchKeepingPrice(prod, 5), { marginAmount: "5", marginPerc: "100" });
  // cost above the price: no margin left; a product priced without a margin is not touched
  assert.deepEqual(marginPatchKeepingPrice(prod, 12), { marginAmount: "", marginPerc: "" });
  assert.deepEqual(marginPatchKeepingPrice({ vatExclusive: "10" }, 5), {});
});

test("last purchase price view: the newest bill up to the day; never bought falls back to the opening rate, then landing cost", () => {
  const products = [{ id: "p1" }, { id: "p2", openingRate: "3", landingCost: "9" }, { id: "p3", landingCost: "7" }, { id: "p4" }];
  const line = (lineTotal, extra = {}) => ({ productId: "p1", qty: 10, unit: "Pcs", unitFactor: 1, lineTotal, taxAmt: 0, ...extra });
  const purchaseInvoices = [
    { id: "a", shopId: "s1", status: "paid", invoiceDate: "2026-12-01", items: [line(40)] },
    { id: "b", shopId: "s1", status: "paid", invoiceDate: "2026-12-10", items: [line(60, { landedExtra: 10 })] },
    { id: "c", shopId: "s1", status: "cancelled", invoiceDate: "2026-12-12", items: [line(990)] },
    { id: "d", shopId: "s2", status: "paid", invoiceDate: "2026-12-12", items: [line(880)] },
  ];
  const at = (upTo) => [...lastPurchaseCosts(products, { purchaseInvoices }, { shopId: "s1", upTo }).entries()];
  assert.deepEqual(at(""), [["p1", 7], ["p2", 3], ["p3", 7], ["p4", 0]]);
  assert.deepEqual(at("2026-12-05")[0], ["p1", 4]);
  // the books' own cost is not touched: the average of the two bills
  assert.equal(unitCostsAt("average", products, { purchaseInvoices }, { shopId: "s1" }).get("p1"), 5.5);
});

test("journal format: Dr / Cr by default, By (debit) / To (credit) in the To / By format", () => {
  assert.deepEqual([voucherParticle({ debit: "10" }), voucherParticle({ credit: 5 }), voucherParticle({})], ["Dr", "Cr", ""]);
  assert.deepEqual([voucherParticle({ debit: "10" }, "toby"), voucherParticle({ credit: 5 }, "toby"), voucherParticle({ debit: "" }, "toby")], ["By", "To", ""]);
  assert.deepEqual([voucherColumns(), voucherColumns("toby")], [{ debit: "Debit", credit: "Credit" }, { debit: "By (Debit)", credit: "To (Credit)" }]);
  assert.equal(shopOptionsOf({ shopOptions: { voucherEntryFormat: "TOBY" } }).voucherEntryFormat, "toby");
  assert.equal(shopOptionsOf({ shopOptions: { voucherEntryFormat: "x" } }).voucherEntryFormat, "drcr");
});

test("starting numbers: saved as last serial = start - 1, only for a kind with no document; bad and unchanged input", () => {
  const shop = { lastPISerial: 7 };
  const si = START_NUMBER_KINDS.find((k) => k.key === "si"), pi = START_NUMBER_KINDS.find((k) => k.key === "pi");
  assert.deepEqual([nextNumberOf(shop, si), nextNumberOf(shop, pi)], [1, 8]);
  assert.deepEqual(startNumberPatch({ si: "1001", rct: " 500 ", qt: "" }, { si: 0, rct: 0 }, shop), { patch: { lastSISerial: 1000, lastReceiptSerial: 499 }, refused: [] });
  // a kind that already has a document is refused; its own next number typed back is no change
  assert.deepEqual(startNumberPatch({ pi: "100" }, { pi: 3 }, shop), { patch: {}, refused: [{ key: "pi", why: "used" }] });
  assert.deepEqual(startNumberPatch({ pi: "8" }, { pi: 3 }, shop), { patch: {}, refused: [] });
  assert.deepEqual(startNumberPatch({ si: "0", so: "12a", dn: "99999999" }, {}, shop).refused.map((r) => r.why), ["bad", "bad", "bad"]);
  assert.equal(new Set(START_NUMBER_KINDS.map((k) => k.field)).size, 11);
  // returns and job cards take a starting number too, each from its own counter
  assert.deepEqual(startNumberPatch({ sr: "201", pr: "301", jo: "5001" }, { sr: 0, pr: 0, jo: 0 }, shop), { patch: { lastSRSerial: 200, lastPRSerial: 300, lastJOSerial: 5000 }, refused: [] });
  assert.deepEqual(startNumberPatch({ sr: "201" }, { sr: 2 }, shop).refused, [{ key: "sr", why: "used" }]);
});

test("bill line notes: specification, delivery note number and MRP print only with their switch", () => {
  const it = { name: "Oil Filter", spec: "Thread: M20", mrp: 12.5 };
  const inv = { deliveryNoteNo: "DN-0004" };
  const all = { printSpecOnBill: true, printDnNoOnLines: true, printMrpOnBill: true };
  assert.deepEqual(billLineNotes(it, inv, shopOptionsOf({})), []);
  assert.deepEqual(billLineNotes(it, inv, all), ["Thread: M20", "DN: DN-0004", "MRP: 12.50"]);
  assert.deepEqual(billLineNotes(it, inv, { printDnNoOnLines: true }, { delivery: true }), []);
  assert.deepEqual(billLineNotes({ name: "x" }, {}, all), []);
  // MRP kept on the line: the typed one, else the product's; the above-MRP warning follows the typed one
  assert.deepEqual([lineMrpOf({ mrp: "15" }, { mrp: "12.5" }), lineMrpOf(null, { mrp: "12.5" }), lineMrpOf({}, {})], [15, 12.5, 0]);
  const product = { id: "p1", mrp: "10", vatOnMrp: false };
  const line = { productId: "p1", qty: 1, unit: "Pcs", unitFactor: 1, lineTotal: 12, vatAmt: 0 };
  assert.equal(aboveMrpLines([line], () => product).length, 1);
  assert.equal(aboveMrpLines([{ ...line, mrp: 15 }], () => product).length, 0);
  const d = shopOptionsOf({});
  assert.deepEqual([d.hideCostInSales, d.showMrpInSales, d.allowMrpEdit, d.printMrpOnBill, d.printSpecOnBill, d.printDnNoOnLines, d.printBillBarcode, d.voucherEntryFormat], [false, true, false, false, false, false, false, "drcr"]);
});

test("Rate box of a sales entry row: exclusive mode is the plain rate; inclusive mode shows / takes the price with VAT and keeps the typed text", () => {
  const row = { unitPrice: "9.52381", vatPerc: "5" };
  assert.deepEqual([rateBoxValue(row, false), rateBoxValue(row, true), rateBoxValue({ ...row, free: true }, true)], ["9.52381", "10", "0"]);
  assert.deepEqual(rateBoxChange({ ...row, rateInclText: "x" }, "8", false), { unitPrice: "8", vatPerc: "5" });
  const typed = rateBoxChange(row, "10.", true);
  assert.deepEqual([typed.unitPrice, typed.rateInclText, rateBoxValue(typed, true)], ["9.52381", "10.", "10."]);
  const more = rateBoxChange(typed, "10.5", true);
  assert.deepEqual([more.unitPrice, rateBoxValue(more, true)], ["10", "10.5"]);
  assert.deepEqual(rateBoxBlur(more), { unitPrice: "10", vatPerc: "5" });
  assert.equal(rateBoxValue(rateBoxBlur(more), true), "10.5");
});

test("own payment modes on purchase bills, expenses and vouchers: mapped to each screen's method; the name is dropped when the method no longer fits", () => {
  const modes = [{ name: "Tabby", as: "card" }, { name: "bKash", as: "bank" }, { name: "Petty box", as: "cash" }];
  assert.deepEqual([ownModeMethod(modes[0], "sales"), ownModeMethod(modes[0], "purchase"), ownModeMethod(modes[0], "voucher")], ["card", "bank", "card"]);
  assert.deepEqual([ownModeMethod(modes[1], "purchase"), ownModeMethod(modes[1], "voucher"), ownModeMethod(modes[2], "voucher")], ["bank", "bank_transfer", "cash"]);
  assert.deepEqual(pickOwnMode("bkash", modes, "voucher"), { method: "bank_transfer", paymentModeName: "bKash" });
  assert.deepEqual(pickOwnMode("", modes, "voucher", "cheque"), { method: "cheque", paymentModeName: "" });
  assert.deepEqual(pickOwnMode("Gone", modes, "purchase", "credit"), { method: "credit", paymentModeName: "" });
  assert.deepEqual([keptModeName("bKash", "bank_transfer", modes, "voucher"), keptModeName("bKash", "cheque", modes, "voucher"), keptModeName("Tabby", "bank", modes, "purchase"), keptModeName("Gone", "cash", modes, "voucher")],
    ["bKash", "", "Tabby", ""]);
});

test("MRP typed on a bill -> Product Master: base-unit lines with a different MRP, last line wins, free / combo / other-unit lines ignored", () => {
  const products = { p1: { id: "p1", mrp: "10" }, p2: { id: "p2", mrp: "20" }, p3: { id: "p3" } };
  const of = (id) => products[id] || null;
  assert.deepEqual(mrpMasterPatches([
    { productId: "p1", mrp: 12, unitFactor: 1 }, { productId: "p1", mrp: 15, unitFactor: 1 },
    { productId: "p2", mrp: 20 }, { productId: "p3", mrp: 7.5 },
    { productId: "p2", mrp: 99, free: true }, { productId: "p2", mrp: 99, comboOf: "c" }, { productId: "p2", mrp: 240, unitFactor: 12 },
    { productId: "gone", mrp: 5 }, { productId: "p3", mrp: 0 },
  ], of), [{ productId: "p1", mrp: 15 }, { productId: "p3", mrp: 7.5 }]);
  // typed back to the master's own MRP: nothing to change
  assert.deepEqual(mrpMasterPatches([{ productId: "p1", mrp: 12 }, { productId: "p1", mrp: 10 }], of), []);
});

test("voucher number typed by hand: empty is automatic, a used or malformed number is refused", () => {
  assert.deepEqual(manualVoucherNo("", ["RCT-0001"]), { no: "" });
  assert.deepEqual(manualVoucherNo(" rv-15 ", ["RCT-0001"]), { no: "RV-15" });
  assert.deepEqual(manualVoucherNo("rct-0001", ["RCT-0001"]), { error: "used" });
  assert.deepEqual(manualVoucherNo("A B", []), { error: "bad" });
  assert.deepEqual(manualVoucherNo("X".repeat(21), []), { error: "bad" });
});
