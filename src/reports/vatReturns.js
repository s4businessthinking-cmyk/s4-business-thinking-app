// Output VAT on sales returns and input VAT on purchase returns, as return-only views of the Tax page. Built from
// computeVat's own return rows (the same returns the VAT201 takes off), shown as positive amounts taken off, each with
// the VAT201 box it comes off: a sales return of a standard-rated bill comes off its Emirate box (1a-1g, or the sales
// not yet allocated to an Emirate), one of a bill without VAT off box 4 / 5; a purchase return off box 9, unless the
// supplier has no TRN (then its VAT was never claimed and it is listed apart).
// The check: VAT on the bills less VAT on these returns = the output / recoverable VAT of the return.

const r2 = (v) => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
const sum = (rows, key) => r2(rows.reduce((t, r) => t + (Number(r[key]) || 0), 0));

/** The box a sales row sits in on the VAT201 (ret: buildVat201 / vat201ForPeriod), "" without a VAT201. */
function salesBoxOf(row, ret, noVatBox) {
  if (!ret) return "";
  const hit = ret.boxes.find((b) => b.emirate && b.rows.includes(row));
  if (hit) return hit.id;
  if ((ret.unmapped?.rows || []).includes(row)) return "1";
  return row.std ? "" : noVatBox;
}

/**
 * vat: computeVat result. opts: { ret (VAT201, UAE only), noVatBox: "4" | "5" }.
 * -> { sales: { rows, totals }, purchase: { rows, totals, noTrn: { rows, totals } }, check }
 * rows: { id, date, no, ref, party, partyId, trn, taxable, vat, total, box, emirate, std } - amounts positive (taken off);
 * std: counted in the VAT201 (a standard-rated sale / a recoverable purchase).
 * check: { salesBillsVat, salesReturnsVat, outputVat, salesOk, purchBillsVat, purchReturnsVat, inputVat, purchOk }.
 */
export function vatReturnViews(vat, { ret = null, noVatBox = "4" } = {}) {
  const empty = { taxable: 0, vat: 0, total: 0, count: 0 };
  if (!vat) return { sales: { rows: [], totals: empty }, purchase: { rows: [], totals: empty, noTrn: { rows: [], totals: empty } }, check: null };
  const flip = (r, box) => ({
    id: r.id, date: r.date, no: r.no, ref: r.ref || "", party: r.party || "", partyId: r.partyId || null, trn: r.trn || "",
    taxable: r2(-r.taxable), vat: r2(-r.vat), total: r2(-r.total), box, std: !!r.std,
    emirate: ret?.boxes.find((b) => b.emirate && b.id === box)?.emirate || "",
  });
  const totals = (rows) => ({ taxable: sum(rows, "taxable"), vat: sum(rows, "vat"), total: sum(rows, "total"), count: rows.length });

  const salesRows = (vat.salesRows || []).filter((r) => r.isReturn).map((r) => flip(r, salesBoxOf(r, ret, noVatBox)));
  const purchAll = (vat.purchaseRows || []).filter((r) => r.isReturn);
  // a supplier without a TRN: the bill's VAT was never recoverable, so its return takes nothing off box 9
  const purchRows = purchAll.filter((r) => r.std || !r.noTrn).map((r) => flip(r, r.std ? (ret ? "9" : "") : ""));
  const noTrnRows = purchAll.filter((r) => !r.std && r.noTrn).map((r) => flip(r, ""));

  const salesBillsVat = sum((vat.salesRows || []).filter((r) => !r.isReturn), "vat");
  const purchBillsVat = sum((vat.purchaseRows || []).filter((r) => !r.isReturn && r.std), "vat");
  const salesReturnsVat = sum(salesRows, "vat");
  // a return of a purchase without VAT is listed but takes nothing off box 9
  const purchReturnsVat = sum(purchRows.filter((r) => r.std), "vat");
  return {
    sales: { rows: salesRows, totals: totals(salesRows) },
    purchase: { rows: purchRows, totals: totals(purchRows), noTrn: { rows: noTrnRows, totals: totals(noTrnRows) } },
    check: {
      salesBillsVat, salesReturnsVat, outputVat: r2(vat.outputVat), salesOk: Math.abs(salesBillsVat - salesReturnsVat - vat.outputVat) < 0.005,
      purchBillsVat, purchReturnsVat, inputVat: r2(vat.inputVat), purchOk: Math.abs(purchBillsVat - purchReturnsVat - vat.inputVat) < 0.005,
    },
  };
}
