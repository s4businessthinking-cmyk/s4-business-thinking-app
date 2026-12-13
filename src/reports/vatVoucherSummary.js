// VAT Voucher Summary: the period's VAT by voucher type - sales invoices, sales returns, purchase invoices, purchase
// returns, expense bills, fixed-asset bills and (UAE) the entries made by hand on the VAT201 (boxes 2, 3, 6, 7, 10).
// Built from computeVat's own rows and the VAT201's hand entries, so the two sides add up to the return:
//   output side: amount = box 8 amount, VAT = box 8 VAT        input side: amount = box 11 amount, VAT = box 11 VAT
//   output VAT - input VAT = box 14 (payable / refundable)
// Per type: vouchers, standard-rated taxable value, VAT counted in the return, value without VAT (output side: boxes
// 4 / 5; input side: not in the return) and, on the input side, the VAT that is not recoverable (supplier has no TRN).

const r2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
const n = (v) => Number(v) || 0;

/** Hand-entry boxes of the output side; box 10 is the input side. */
const MANUAL_OUTPUT = ["2", "3", "6", "7"];
const blank = (key, side, extra = {}) => ({ key, side, count: 0, taxable: 0, vat: 0, noVat: 0, noTrnTaxable: 0, noTrnVat: 0, ...extra });

/**
 * vat: computeVat result. ret: VAT201 (buildVat201 / vat201ForPeriod) or null outside the UAE.
 * -> { rows, output, input, payable }
 * rows: [{ key, side: "output" | "input", box?, count, taxable, vat, noVat, noTrnTaxable, noTrnVat }] - keys
 *   salesInvoice, salesReturn, purchaseInvoice, purchaseReturn, expense, fixedAsset, manual:<box>; only types with vouchers.
 * Returns are negative. output / input: the side totals, with amount = what the VAT201 total box shows.
 */
export function vatVoucherSummary(vat, ret = null) {
  const side = (s) => ({ ...blank(s, s), amount: 0 });
  if (!vat) return { rows: [], output: side("output"), input: side("input"), payable: 0 };
  const types = new Map();
  const row = (key, s, extra) => { if (!types.has(key)) types.set(key, blank(key, s, extra)); return types.get(key); };
  // fixed order: every bill type first, hand entries after
  ["salesInvoice", "salesReturn"].forEach((k) => row(k, "output"));
  ["purchaseInvoice", "purchaseReturn", "expense", "fixedAsset"].forEach((k) => row(k, "input"));

  (vat.salesRows || []).forEach((r) => {
    const t = row(r.isReturn ? "salesReturn" : "salesInvoice", "output");
    t.count += 1;
    if (r.std) t.taxable += n(r.taxable); else t.noVat += n(r.taxable);
    t.vat += n(r.vat);
  });
  (vat.purchaseRows || []).forEach((r) => {
    const t = row(r.isAsset ? "fixedAsset" : r.isExpense ? "expense" : r.isReturn ? "purchaseReturn" : "purchaseInvoice", "input");
    t.count += 1;
    if (r.std) { t.taxable += n(r.taxable); t.vat += n(r.vat); } else if (r.noTrn) { t.noTrnTaxable += n(r.taxable); t.noTrnVat += n(r.vat); } else t.noVat += n(r.taxable);
  });
  (ret?.manual?.rows || []).forEach((e) => {
    const out = MANUAL_OUTPUT.includes(String(e.box));
    if (!out && String(e.box) !== "10") return;
    const t = row(`manual:${e.box}`, out ? "output" : "input", { box: String(e.box) });
    t.count += 1; t.taxable += n(e.amount); t.vat += n(e.vat);
  });

  const MONEY = ["taxable", "vat", "noVat", "noTrnTaxable", "noTrnVat"];
  const rows = [...types.values()].filter((t) => t.count > 0).map((t) => ({ ...t, ...Object.fromEntries(MONEY.map((k) => [k, r2(t[k])])) }));
  const total = (s) => {
    const list = rows.filter((t) => t.side === s);
    const out = { ...blank(s, s), count: list.reduce((a, t) => a + t.count, 0), ...Object.fromEntries(MONEY.map((k) => [k, r2(list.reduce((a, t) => a + t[k], 0))])) };
    // box 8 counts the sales without VAT (boxes 4 / 5); box 11 has only what is recoverable
    out.amount = r2(s === "output" ? out.taxable + out.noVat : out.taxable);
    return out;
  };
  const output = total("output"), input = total("input");
  return { rows, output, input, payable: r2(output.vat - input.vat) };
}

/**
 * The summary against the return: [{ key, label, summary, box, ok }]. With a VAT201: boxes 8, 11 and 14; without one
 * (outside the UAE): the page's output / input VAT and payable.
 */
export function voucherVat201Check(sum, vat, ret = null) {
  if (!sum || !vat) return [];
  const box = (id) => ret?.boxes.find((b) => b.id === id) || { amount: 0, vat: 0 };
  const pairs = ret ? [
    ["outputAmount", "Output amount (box 8)", sum.output.amount, box("8").amount],
    ["outputVat", "Output VAT (box 8)", sum.output.vat, box("8").vat],
    ["inputAmount", "Input amount (box 11)", sum.input.amount, box("11").amount],
    ["inputVat", "Recoverable VAT (box 11)", sum.input.vat, box("11").vat],
    ["payable", "Payable / refundable (box 14)", sum.payable, box("14").vat],
    ["noTrnVat", "VAT without supplier TRN (not in box 9)", sum.input.noTrnVat, n(ret.excluded?.vat)],
  ] : [
    ["outputVat", "Output VAT", sum.output.vat, vat.outputVat],
    ["inputVat", "Recoverable VAT", sum.input.vat, vat.inputVat],
    ["payable", "Payable / refundable", sum.payable, vat.payable],
    ["noTrnVat", "VAT without supplier TRN", sum.input.noTrnVat, vat.noTrnPurchVat],
  ];
  return pairs.map(([key, label, a, b]) => ({ key, label, summary: r2(a), box: r2(b), ok: Math.abs(r2(a) - r2(b)) < 0.005 }));
}
