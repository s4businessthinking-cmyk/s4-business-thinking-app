import { isAdvanceRefund, isValueNote } from "./returnApplied.js";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export const RETURN_KINDS = {
  sales: {
    col: "salesReturns", invCol: "salesInvoices", prefix: "SR", serial: "lastSRSerial",
    partyId: "customerId", partyName: "customerName", partyMobile: "customerMobile", priceKey: "unitPrice", vatKey: "vatAmt",
    accent: "#16a34a", printTitle: "CREDIT NOTE",
    title: { bn: "সেলস রিটার্ন (ক্রেডিট নোট)", en: "Sales Return (Credit Note)" },
    party: { bn: "কাস্টমার", en: "Customer" },
    refund: { bn: "কাস্টমারকে টাকা ফেরত", en: "Refund to customer" },
  },
  purchase: {
    col: "purchaseReturns", invCol: "purchaseInvoices", prefix: "PR", serial: "lastPRSerial",
    partyId: "vendorId", partyName: "vendorName", partyMobile: "vendorMobile", priceKey: "unitCost", vatKey: "taxAmt",
    accent: "#ea580c", printTitle: "DEBIT NOTE",
    title: { bn: "পারচেজ রিটার্ন (ডেবিট নোট)", en: "Purchase Return (Debit Note)" },
    party: { bn: "সাপ্লায়ার", en: "Supplier" },
    refund: { bn: "সাপ্লায়ার থেকে টাকা ফেরত", en: "Refund from supplier" },
  },
};

export function returnedQtyByLine(returns, invoiceId, exceptId = null) {
  const map = new Map();
  (returns || []).forEach((r) => {
    if (r.invoiceId !== invoiceId || r.status === "cancelled" || r.id === exceptId) return;
    (r.items || []).forEach((it) => map.set(it.lineIndex, (map.get(it.lineIndex) || 0) + n2(it.qty)));
  });
  return map;
}

/** Refund left on the party as an advance (refundMode "advance"): no cash has moved yet. Records without the field were paid. */
export { isAdvanceRefund, isValueNote };

// Credit/debit notes shown in the party ledger next to receipts/payments.
// Refund-only notes still appear (audit) but settle amount stays appliedToInvoice so AR/AP is not skewed.
// An unpaid advance also counts in the settle amount: no refund voucher exists, so the note itself carries the credit.
export function returnsAsLedgerVouchers(returns, kind) {
  const k = RETURN_KINDS[kind];
  return (returns || [])
    .filter((r) => r.status !== "cancelled" && (n2(r.appliedToInvoice) > 0.009 || n2(r.refundAmount) > 0.009 || n2(r.total) > 0.009))
    .map((r) => {
      const applied = n2(r.appliedToInvoice);
      const refund = n2(r.refundAmount);
      const advance = isAdvanceRefund(r) && refund > 0.009 ? refund : 0;
      const baseLabel = kind === "sales" ? "Credit Note" : "Debit Note";
      const typeLabel = advance > 0 ? `${baseLabel} (Advance)`
        : refund > 0.009 && applied < 0.009 ? `${baseLabel} (Refunded)` : baseLabel;
      return {
        id: `ret-${r.id}`, no: r.returnNo, date: String(r.returnDate || "").slice(0, 10),
        partyId: r.partyId || null, partyName: r.partyName || "", partyMobile: r.partyMobile || "",
        method: typeLabel, typeLabel,
        amount: advance > 0 ? r2(applied + advance) : applied,
        status: r.status,
        // Settle only appliedToInvoice — never refund/total (else party-ledger "direct"paid shrinks).
        allocations: [{ invoiceId: r.invoiceId, invoiceNo: r.invoiceNo, amount: applied }],
        raw: { ...r, __return: true }, ref: k.prefix,
      };
    });
}

/**
 * Party statement amount and label of a refund voucher. One linked to a return (returnId) hands back the part of that
 * return's credit the credit note row above leaves out (it shows only the applied part, or the unpaid advance), so it
 * carries no amount of its own - the row stays for the record with the refunded amount in its label. A refund voucher
 * with no return keeps its amount.
 */
export function refundVoucherStatementFields(v) {
  const label = v?.method ? `${v.method} · Refund` : "Refund";
  const amount = n2(v?.totalAmount);
  if (!v?.returnId) return { method: label, amount: v?.totalAmount };
  return { method: `${label} ${amount.toFixed(2)}${v.returnNo ? ` (${v.returnNo})` : ""}`, amount: 0 };
}

export function billHaystack(inv, partyNameKey, partyMobileKey) {
  return [
    inv.invoiceNo, inv.supplierInvoiceNo, inv[partyNameKey], inv[partyMobileKey],
    ...(inv.items || []).map((it) => `${it.name || ""} ${it.code || ""} ${it.brand || ""}`),
  ].join(" ").toLowerCase();
}

export const RETURNABLE_STATUSES = ["confirmed", "partial", "paid"];

/** Server/client shared: reject over-return and bad invoice links. Returns null if ok, else error code. */
export function validateReturnItems(invoice, items, priorReturns = [], exceptReturnId = null) {
  if (!invoice || invoice.isDeleted || invoice.deleted) return "INVOICE_MISSING";
  if (!RETURNABLE_STATUSES.includes(invoice.status)) return "INVOICE_NOT_RETURNABLE";
  const lines = invoice.items || [];
  if (!Array.isArray(items) || !items.length) return "NO_ITEMS";
  const already = returnedQtyByLine(priorReturns, invoice.id, exceptReturnId);
  for (const it of items) {
    const idx = Number(it.lineIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= lines.length) return "BAD_LINE";
    const qty = n2(it.qty);
    if (!(qty > 0)) return "BAD_QTY";
    const sold = n2(lines[idx].qty);
    const left = Math.max(0, sold - (already.get(idx) || 0));
    if (qty > left + 1e-9) return "OVER_QTY";
  }
  return null;
}

export function poGrnFieldsFromInvoice(inv) {
  if (!inv) return {};
  return {
    ...(inv.purchaseOrderId ? { purchaseOrderId: inv.purchaseOrderId, purchaseOrderNo: inv.purchaseOrderNo || "" } : {}),
    ...(inv.goodsReceiptId ? { goodsReceiptId: inv.goodsReceiptId, goodsReceiptNo: inv.goodsReceiptNo || "" } : {}),
    ...(Array.isArray(inv.goodsReceiptIds) && inv.goodsReceiptIds.length
      ? { goodsReceiptIds: inv.goodsReceiptIds, goodsReceiptNos: inv.goodsReceiptNos || [] }
      : {}),
  };
}

/** Single or multi GRN label — same rule as purchase invoice screens. */
export function grnLabel(doc) {
  const nos = Array.isArray(doc?.goodsReceiptNos) ? doc.goodsReceiptNos.filter(Boolean) : [];
  if (nos.length > 1) return nos.join(", ");
  return doc?.goodsReceiptNo || nos[0] || "";
}

const r2 = (v) => Math.round((n2(v) + Number.EPSILON) * 100) / 100;

function invoiceDue(inv) {
  return Math.max(0, r2(n2(inv?.grandTotal) - n2(inv?.amountPaid)));
}

/**
 * Settle a return against the source bill first, then other open bills of the same party (oldest first).
 * Only the leftover becomes cash/cheque refund — so next vendor cheque / customer collection shrinks.
 */
export function planPartyReturnSettlement({
  sourceInvoice, returnTotal, invoices = [], partyIdKey, partyNameKey, exceptInvoiceIds = null,
}) {
  let left = r2(returnTotal);
  const apps = [];
  const skip = new Set(exceptInvoiceIds || []);
  const add = (inv, amt) => {
    const a = r2(Math.min(left, amt));
    if (!(a > 0.009) || !inv?.id) return;
    apps.push({
      invoiceId: inv.id,
      invoiceNo: inv.invoiceNo || "",
      supplierInvoiceNo: inv.supplierInvoiceNo || "",
      amount: a,
    });
    left = r2(left - a);
  };

  if (sourceInvoice && !skip.has(sourceInvoice.id)) add(sourceInvoice, invoiceDue(sourceInvoice));

  if (left > 0.009) {
    const pid = sourceInvoice?.[partyIdKey] || null;
    const pname = sourceInvoice?.[partyNameKey] || "";
    const others = (invoices || [])
      .filter((inv) => inv && inv.id && inv.id !== sourceInvoice?.id && !skip.has(inv.id))
      .filter((inv) => ["confirmed", "partial"].includes(inv.status) && !inv.isDeleted && !inv.deleted)
      .filter((inv) => (pid ? inv[partyIdKey] === pid : !!pname && inv[partyNameKey] === pname))
      .map((inv) => ({ inv, due: invoiceDue(inv) }))
      .filter((x) => x.due > 0.01)
      .sort((a, b) => String(a.inv.invoiceDate || "").localeCompare(String(b.inv.invoiceDate || "")));
    for (const { inv, due } of others) {
      if (left <= 0.009) break;
      add(inv, due);
    }
  }

  const appliedToInvoice = r2(apps.reduce((s, a) => s + a.amount, 0));
  return {
    appliedToInvoice,
    refundAmount: r2(Math.max(0, n2(returnTotal) - appliedToInvoice)),
    appliedAllocations: apps,
  };
}

/**
 * When return-credit apply falls short after the bill was already saved, strip the unapplied slice
 * from amountPaid / advanceApplied so ledger cash matches allocations.
 */
export function invoiceAfterAdvanceShortfall(inv, shortfall) {
  const short = r2(Math.max(0, n2(shortfall)));
  if (!(short > 0.009) || !inv) return null;
  const amountPaid = r2(Math.max(0, n2(inv.amountPaid) - short));
  const advanceApplied = r2(Math.max(0, n2(inv.advanceApplied) - short));
  const balanceDue = r2(Math.max(0, n2(inv.grandTotal) - amountPaid));
  let status = inv.status;
  if (!["draft", "cancelled"].includes(String(status || ""))) {
    status = balanceDue < 0.01 ? "paid" : amountPaid > 0.009 ? "partial" : "confirmed";
  }
  const settleKind = advanceApplied > 0.009 && balanceDue < 0.01 ? "return"
    : (inv.settleKind === "warranty" ? "warranty" : "");
  return { amountPaid, balanceDue, status, settleKind, advanceApplied };
}

/**
 * Return credit the party can still use on a bill: only a refund kept as an advance (refundMode "advance"). Any other
 * refund was paid in cash - the ledger posts it through its voucher or the return itself - so using it again would
 * count the same money twice. An old return that was really never paid becomes usable through "Convert to advance".
 */
export const isUsableReturnCredit = (r) => !!r && r.status !== "cancelled" && isAdvanceRefund(r) && n2(r.refundAmount) > 0.009;

/** Usable return credit still on the party (not yet applied to a bill). Vendor or customer. */
export function partyReturnCredit(returns, partyId, partyName) {
  return r2((returns || []).reduce((t, r) => {
    if (!isUsableReturnCredit(r)) return t;
    const match = partyId ? r.partyId === partyId : !!partyName && r.partyName === partyName;
    return match ? t + n2(r.refundAmount) : t;
  }, 0));
}

/** @deprecated use partyReturnCredit — same logic for vendors. */
export function vendorReturnCredit(returns, vendorId, vendorName) {
  return partyReturnCredit(returns, vendorId, vendorName);
}

/** Oldest-first slices of usable return credit (vendor or customer, see isUsableReturnCredit). */
export function takePartyReturnCredits(returns, partyId, partyName, amount) {
  let left = r2(amount);
  const out = [];
  if (!(left > 0.009)) return out;
  const list = (returns || [])
    .filter(isUsableReturnCredit)
    .filter((r) => (partyId ? r.partyId === partyId : !!partyName && r.partyName === partyName))
    .sort((a, b) => String(a.returnDate || a.createdAt || "").localeCompare(String(b.returnDate || b.createdAt || "")));
  for (const r of list) {
    if (left <= 0.009) break;
    const take = r2(Math.min(n2(r.refundAmount), left));
    if (!(take > 0.009)) continue;
    out.push({ ret: r, amount: take });
    left = r2(left - take);
  }
  return out;
}

/** @deprecated use takePartyReturnCredits */
export function takeVendorReturnCredits(returns, vendorId, vendorName, amount) {
  return takePartyReturnCredits(returns, vendorId, vendorName, amount);
}

/**
 * Apply leftover return refund credit onto a new/open bill (SI or PI) without cash movement.
 * Caller sets amountPaid on the invoice; this only patches returns so ledger sumApplied matches.
 */
export function planApplyReturnCreditToInvoice({
  returns = [],
  partyId = null,
  partyName = "",
  invoiceId = "",
  invoiceNo = "",
  supplierInvoiceNo = "",
  amount = 0,
}) {
  const takes = takePartyReturnCredits(returns, partyId, partyName, amount);
  const returnPatches = [];
  let applied = 0;
  for (const { ret, amount: take } of takes) {
    applied = r2(applied + take);
    const prevAllocs = (ret.appliedAllocations || []).length
      ? ret.appliedAllocations
      : (n2(ret.appliedToInvoice) > 0.009
        ? [{ invoiceId: ret.invoiceId, invoiceNo: ret.invoiceNo || "", amount: n2(ret.appliedToInvoice) }]
        : []);
    const newRefund = r2(n2(ret.refundAmount) - take);
    returnPatches.push({
      id: ret.id,
      prev: ret,
      appliedToInvoice: r2(n2(ret.appliedToInvoice) + take),
      appliedAllocations: mergeAllocations(prevAllocs, [{
        invoiceId,
        invoiceNo,
        supplierInvoiceNo: supplierInvoiceNo || "",
        amount: take,
      }]),
      refundAmount: newRefund,
      clearRefundVoucher: newRefund <= 0.009,
    });
  }
  return { applied, returnPatches };
}

function mergeAllocations(prev, add) {
  const map = new Map();
  for (const a of [...(prev || []), ...(add || [])]) {
    if (!a?.invoiceId || !(n2(a.amount) > 0.009)) continue;
    const cur = map.get(a.invoiceId) || {
      invoiceId: a.invoiceId,
      invoiceNo: a.invoiceNo || "",
      supplierInvoiceNo: a.supplierInvoiceNo || "",
      amount: 0,
    };
    cur.amount = r2(cur.amount + n2(a.amount));
    if (a.invoiceNo) cur.invoiceNo = a.invoiceNo;
    if (a.supplierInvoiceNo) cur.supplierInvoiceNo = a.supplierInvoiceNo;
    map.set(a.invoiceId, cur);
  }
  return [...map.values()];
}

/**
 * Move usable purchase-return credit (advance) onto the same vendor's other open bills (oldest first).
 * Used when opening the cheque/payment wizard so last-balance / month cheque already shows the net.
 */
export function planSettleLeftoverReturnCredits({
  returns = [],
  invoices = [],
  vendorId = null,
  vendorName = "",
  partyIdKey = "vendorId",
  partyNameKey = "vendorName",
}) {
  const originals = new Map((invoices || []).filter((i) => i?.id).map((i) => [i.id, i]));
  const invById = new Map([...originals.entries()].map(([id, i]) => [id, { ...i }]));
  const returnPatches = [];

  const list = (returns || [])
    .filter(isUsableReturnCredit)
    .filter((r) => (vendorId ? r.partyId === vendorId : !!vendorName && r.partyName === vendorName))
    .sort((a, b) => String(a.returnDate || a.createdAt || "").localeCompare(String(b.returnDate || b.createdAt || "")));

  for (const r of list) {
    const credit = n2(r.refundAmount);
    if (!(credit > 0.009)) continue;
    let source = invById.get(r.invoiceId);
    if (!source) {
      source = {
        id: r.invoiceId,
        invoiceNo: r.invoiceNo || "",
        supplierInvoiceNo: r.supplierInvoiceNo || "",
        grandTotal: 0,
        amountPaid: 0,
        balanceDue: 0,
        status: "paid",
        [partyIdKey]: vendorId || r.partyId || null,
        [partyNameKey]: vendorName || r.partyName || "",
      };
    }
    const plan = planPartyReturnSettlement({
      sourceInvoice: source,
      returnTotal: credit,
      invoices: [...invById.values()],
      partyIdKey,
      partyNameKey,
    });
    if (!(plan.appliedToInvoice > 0.009)) continue;

    for (const a of plan.appliedAllocations) {
      const inv = invById.get(a.invoiceId);
      if (!inv) continue;
      const newPaid = r2(n2(inv.amountPaid) + n2(a.amount));
      const balance = Math.max(0, r2(n2(inv.grandTotal) - newPaid));
      inv.amountPaid = newPaid;
      inv.balanceDue = balance;
      inv.status = balance < 0.01 ? "paid" : newPaid > 0.009 ? "partial" : (inv.status || "confirmed");
      inv.settleKind = balance < 0.01 ? "return" : "";
    }

    const prevAllocs = (r.appliedAllocations || []).length
      ? r.appliedAllocations
      : (n2(r.appliedToInvoice) > 0.009 ? [{ invoiceId: r.invoiceId, invoiceNo: r.invoiceNo || "", amount: n2(r.appliedToInvoice) }] : []);
    const newRefund = r2(credit - plan.appliedToInvoice);
    returnPatches.push({
      id: r.id,
      prev: r,
      appliedToInvoice: r2(n2(r.appliedToInvoice) + plan.appliedToInvoice),
      appliedAllocations: mergeAllocations(prevAllocs, plan.appliedAllocations),
      refundAmount: newRefund,
      clearRefundVoucher: newRefund <= 0.009,
      addedAllocations: plan.appliedAllocations,
    });
  }

  const invoicePatches = [];
  for (const [id, next] of invById.entries()) {
    const prev = originals.get(id);
    if (!prev) continue;
    if (r2(n2(prev.amountPaid)) === r2(n2(next.amountPaid))) continue;
    invoicePatches.push({
      id,
      prev,
      amountPaid: next.amountPaid,
      balanceDue: next.balanceDue,
      status: next.status,
      settleKind: next.settleKind || "",
    });
  }
  return { invoicePatches, returnPatches };
}

// ── Value notes: a credit note (sales) or debit note (purchase) for money only - a rate difference, a discount
// given after the bill, short supply - with VAT and no goods. Saved as a return of that bill with noteType "value"
// and no items, so the ledger (Sales Return / Purchase Return + VAT), the VAT return and the bill balance treat it
// exactly like a return, and stock never moves.

/** VAT % the bill was charged at (0 when it had no VAT). */
/** What a planSettleLeftoverReturnCredits plan would apply, one line per return and bill, for the confirm before it is written. */
export function returnCreditPlanSummary(plan) {
  const lines = (plan?.returnPatches || []).flatMap((p) => (p.addedAllocations || []).map((a) => ({
    returnNo: p.prev?.returnNo || "",
    invoiceNo: a.supplierInvoiceNo ? `${a.invoiceNo || ""} (${a.supplierInvoiceNo})` : (a.invoiceNo || ""),
    amount: r2(a.amount),
  })));
  return { total: r2(lines.reduce((t, l) => t + l.amount, 0)), lines };
}

export function billVatPerc(invoice, kind = "sales") {
  const vat = Number(kind === "purchase" ? invoice?.totalTax ?? invoice?.totalVat : invoice?.totalVat) || 0;
  const net = (Number(invoice?.grandTotal) || 0) - vat;
  return net > 0 && vat > 0 ? Math.round((vat / net) * 10000) / 100 : 0;
}

/** amount: the note's value before VAT; vatPerc: VAT % (the bill's rate by default). -> { subtotal, totalVat, total, vatPerc } */
export function valueNoteTotals({ amount, vatPerc }) {
  const subtotal = r2(Math.max(0, Number(String(amount ?? "").replace(/,/g, "")) || 0));
  const perc = Math.min(100, Math.max(0, Number(String(vatPerc ?? "").replace(/,/g, "")) || 0));
  const totalVat = r2((subtotal * perc) / 100);
  return { subtotal, totalVat, total: r2(subtotal + totalVat), vatPerc: perc };
}

/**
 * A value note against a bill: "" when fine, else INVOICE_MISSING | INVOICE_NOT_RETURNABLE | AMOUNT | OVER
 * (more than the bill less the returns and notes already made on it).
 */
export function validateValueNote(invoice, total, priorReturns = [], exceptReturnId = null) {
  if (!invoice || invoice.isDeleted || invoice.deleted) return "INVOICE_MISSING";
  if (!RETURNABLE_STATUSES.includes(invoice.status)) return "INVOICE_NOT_RETURNABLE";
  if (!(Number(total) > 0)) return "AMOUNT";
  return Number(total) > valueNoteRoom(invoice, priorReturns, exceptReturnId) + 0.01 ? "OVER" : "";
}

/** How much a new value note on this bill may be: the bill total less its live returns and notes. */
export function valueNoteRoom(invoice, priorReturns = [], exceptReturnId = null) {
  const taken = (priorReturns || []).filter((r) => r && r.status !== "cancelled" && r.invoiceId === invoice?.id && r.id !== exceptReturnId)
    .reduce((t, r) => t + (Number(r.total) || 0), 0);
  return r2(Math.max(0, (Number(invoice?.grandTotal) || 0) - taken));
}
