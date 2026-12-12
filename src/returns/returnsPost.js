// Posting a sales / purchase return (RETURN_KINDS[kind]): the return document, its settlement on the party's
// bills, the cash refund voucher, and the undo of all of it. ReturnsTab and the company guarantee claim both post
// through here so they write the same documents.
//
// ctx: { kind, shopId, user, profile, isOwner, invoices } - invoices is the in-memory bill list, used only when a
// bill is not in the local store.
import { offlineCreate, offlineGetById, offlinePatch, offlineRemove } from "../offline/offlineRepository";
import { RETURN_KINDS, isAdvanceRefund, planPartyReturnSettlement, poGrnFieldsFromInvoice, validateReturnItems, validateValueNote, valueNoteRoom } from "./returnsDomain.js";
import { cancelReturnRefundVoucher, createReturnRefundVoucher } from "./returnsRefundVoucher.js";
import { SETTLE_BY_RETURN, settleStatusPatch } from "../invoices/invoiceSettleKind.js";
import { soldCostFields } from "../reports/saleCost.js";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round((n2(v) + Number.EPSILON) * 100) / 100;

// Bill-level discount, adjustment and round off are spread over the lines in proportion to their totals.
export function billRatio(inv) {
  const sum = (inv?.items || []).reduce((t, it) => t + n2(it.lineTotal), 0);
  return sum > 0 ? n2(inv.grandTotal) / sum : 1;
}

export function lineValue(inv, idx, qty, vatKey) {
  const it = inv.items[idx];
  const soldQty = n2(it.qty);
  if (!soldQty) return { amount: 0, vat: 0, rate: 0 };
  const ratio = billRatio(inv);
  const amount = (n2(it.lineTotal) / soldQty) * qty * ratio;
  const vat = (n2(it[vatKey]) / soldQty) * qty * ratio;
  return { amount: r2(amount), vat: r2(vat), rate: r2((n2(it.lineTotal) / soldQty) * ratio) };
}

/** Return lines from picked bill lines ({ it, idx, qty, rate, amount, vat }); serials: { [lineIndex]: serialNo }. */
export function returnDraftItems(picked, serials = {}) {
  return picked.map((l) => ({
    lineIndex: l.idx, productId: l.it.productId || null, name: l.it.name || "", code: l.it.code || "", brand: l.it.brand || "",
    qty: l.qty, unit: l.it.unit || "Pcs", unitFactor: n2(l.it.unitFactor) || 1, rate: l.rate, amount: l.amount, vatAmt: l.vat,
    ...(l.it.batchNo ? { batchNo: l.it.batchNo } : {}),
    ...soldCostFields(l.it),
    ...((serials[l.idx] || l.it.serialNo) ? { serialNo: String(serials[l.idx] || l.it.serialNo).trim() } : {}),
  }));
}

/**
 * The return document before its bill / voucher effects. valueNote: null for goods, { vatPerc } for a money-only note.
 * locationFields: billLocationFields(...) for a goods return when godowns are on, else {}.
 * refundMode "advance": the refund is not paid now - no method, no voucher; it stays on the party until payReturnAdvance.
 * "paid" (default) writes no refundMode field, so the document is the same as before the field existed.
 * extraFields: links stored on the return, e.g. warrantyClaimId / warrantyClaimNo when a guarantee claim posts it.
 */
export function buildReturnCore({
  kind, shopId, returnNo, returnDate, bill, items, valueNote = null, total, totalVat,
  settlement, refundMethod, refundMode = "paid", reason, locationFields = {}, extraFields = {}, nowIso, uid = "",
}) {
  const K = RETURN_KINDS[kind];
  const refundNow = settlement.refundAmount;
  const advance = isAdvanceRefund({ refundMode }) && refundNow > 0.009;
  return {
    shopId, returnNo, returnDate, kind,
    invoiceId: bill.id, invoiceNo: bill.invoiceNo || "", supplierInvoiceNo: bill.supplierInvoiceNo || "", invoiceDate: bill.invoiceDate || "",
    partyId: bill[K.partyId] || null, partyName: bill[K.partyName] || "", partyMobile: bill[K.partyMobile] || "",
    ...poGrnFieldsFromInvoice(bill),
    items,
    ...(valueNote ? { noteType: "value", vatPerc: valueNote.vatPerc } : {}),
    subtotal: r2(total - totalVat), totalVat, total,
    appliedToInvoice: settlement.appliedToInvoice, appliedAllocations: settlement.appliedAllocations,
    refundAmount: refundNow, refundMethod: refundNow > 0 && !advance ? refundMethod : "",
    ...(advance ? { refundMode: "advance" } : {}),
    reason: String(reason || "").trim(), status: "confirmed",
    refundVoucherId: null, refundVoucherNo: "", refundVoucherCol: "",
    ...locationFields,
    ...extraFields,
    updatedAt: nowIso, updatedBy: uid,
  };
}

export function applicationLinesOf(r) {
  if (Array.isArray(r?.appliedAllocations) && r.appliedAllocations.length) return r.appliedAllocations;
  if (n2(r?.appliedToInvoice) > 0.009) return [{ invoiceId: r.invoiceId, amount: n2(r.appliedToInvoice) }];
  return [];
}

export async function reverseReturnEffects(ctx, r, nowIso) {
  const K = RETURN_KINDS[ctx.kind];
  const invoices = ctx.invoices || [];
  for (const a of applicationLinesOf(r)) {
    const id = a.invoiceId;
    const amt = n2(a.amount);
    if (!id || !(amt > 0.009)) continue;
    const stored = await offlineGetById(K.invCol, id).catch(() => null);
    const fresh = stored?.data ? { ...stored.data, id } : invoices.find((i) => i.id === id);
    if (!fresh || fresh.status === "cancelled") continue;
    const newPaid = Math.max(0, r2(n2(fresh.amountPaid) - amt));
    const balance = Math.max(0, r2(n2(fresh.grandTotal) - newPaid));
    const settle = settleStatusPatch(balance, newPaid, { byReturn: false });
    // Undo return: if bill opens again, clear return-settle mark; if still closed, keep prior settleKind.
    const patch = { amountPaid: newPaid, balanceDue: balance, status: settle.status, updatedAt: nowIso, updatedBy: ctx.user?.uid || "" };
    if (settle.status !== "paid") patch.settleKind = "";
    else if (fresh.settleKind === SETTLE_BY_RETURN) patch.settleKind = "";
    await offlinePatch(K.invCol, fresh.id, patch, fresh);
  }
  await cancelReturnRefundVoucher(r, ctx.user);
}

export async function applyReturnEffects(ctx, { ret, bill, appliedAmt, refundAmt, method, returnDate, nowIso, progress = null, allocations = null }) {
  const K = RETURN_KINDS[ctx.kind];
  const invoices = ctx.invoices || [];
  const lines = (allocations && allocations.length)
    ? allocations
    : (appliedAmt > 0.009 ? [{ invoiceId: bill.id, invoiceNo: bill.invoiceNo || "", amount: appliedAmt }] : []);
  const advance = isAdvanceRefund(ret);
  let nextBill = bill;
  let nextRet = {
    ...ret,
    appliedToInvoice: appliedAmt,
    appliedAllocations: lines,
    refundAmount: refundAmt,
    refundMethod: refundAmt > 0.009 && !advance ? method : "",
    refundVoucherId: null,
    refundVoucherNo: "",
    refundVoucherCol: "",
  };
  for (const a of lines) {
    const id = a.invoiceId;
    const amt = n2(a.amount);
    if (!id || !(amt > 0.009)) continue;
    const stored = await offlineGetById(K.invCol, id).catch(() => null);
    const fresh = stored?.data ? { ...stored.data, id } : (id === bill.id ? nextBill : invoices.find((i) => i.id === id));
    if (!fresh || fresh.status === "cancelled") continue;
    const newPaid = r2(n2(fresh.amountPaid) + amt);
    const balance = Math.max(0, r2(n2(fresh.grandTotal) - newPaid));
    const settle = settleStatusPatch(balance, newPaid, { byReturn: true });
    await offlinePatch(K.invCol, fresh.id, { amountPaid: newPaid, balanceDue: balance, status: settle.status, settleKind: settle.settleKind, updatedAt: nowIso, updatedBy: ctx.user?.uid || "" }, fresh);
    if (id === bill.id) nextBill = { ...fresh, amountPaid: newPaid, balanceDue: balance, status: settle.status, settleKind: settle.settleKind };
    if (progress) progress.ret = nextRet;
  }
  if (refundAmt > 0.009 && !advance) {
    const voucher = await createReturnRefundVoucher({
      kind: ctx.kind, shopId: ctx.shopId, user: ctx.user, profile: ctx.profile, isOwner: ctx.isOwner, ret: nextRet, invoice: nextBill,
      refundAmount: refundAmt, refundMethod: method, returnDate,
    });
    if (voucher) {
      const link = { refundVoucherId: voucher.id, refundVoucherNo: voucher.no, refundVoucherCol: voucher.col };
      try {
        await offlinePatch(K.col, nextRet.id, link, nextRet);
        nextRet = { ...nextRet, ...link };
        if (progress) progress.ret = nextRet;
      } catch (err) {
        await cancelReturnRefundVoucher({ ...nextRet, ...link }, ctx.user);
        throw err;
      }
    }
  }
  return { bill: nextBill, ret: nextRet };
}

export async function restoreReturnAfterFailedEdit(ctx, snap, partialNew, nowIso) {
  const K = RETURN_KINDS[ctx.kind];
  const invoices = ctx.invoices || [];
  if (partialNew) {
    try { await reverseReturnEffects(ctx, partialNew, nowIso); } catch (err) {
      console.warn("[S4 Return] undo partial edit effects failed", err);
    }
  }
  const cur = await offlineGetById(K.col, snap.id).catch(() => null);
  const base = cur?.data ? { ...cur.data, id: snap.id } : snap;
  const restorePatch = {
    returnDate: snap.returnDate,
    items: snap.items,
    subtotal: snap.subtotal,
    totalVat: snap.totalVat,
    total: snap.total,
    appliedToInvoice: snap.appliedToInvoice,
    appliedAllocations: snap.appliedAllocations || applicationLinesOf(snap),
    refundAmount: snap.refundAmount,
    refundMethod: snap.refundMethod || "",
    ...(snap.refundMode || base.refundMode ? { refundMode: snap.refundMode || "paid" } : {}),
    reason: snap.reason || "",
    status: "confirmed",
    cancelledAt: null,
    cancelledBy: null,
    replacedByEdit: null,
    refundVoucherId: null,
    refundVoucherNo: "",
    refundVoucherCol: "",
    purchaseOrderId: snap.purchaseOrderId || null,
    purchaseOrderNo: snap.purchaseOrderNo || "",
    goodsReceiptId: snap.goodsReceiptId || null,
    goodsReceiptNo: snap.goodsReceiptNo || "",
    goodsReceiptIds: snap.goodsReceiptIds || null,
    goodsReceiptNos: snap.goodsReceiptNos || null,
    updatedAt: nowIso,
    updatedBy: ctx.user?.uid || "",
  };
  await offlinePatch(K.col, snap.id, restorePatch, base);
  const stored = await offlineGetById(K.invCol, snap.invoiceId).catch(() => null);
  const bill = stored?.data ? { ...stored.data, id: snap.invoiceId } : invoices.find((i) => i.id === snap.invoiceId);
  if (!bill) return { ...snap, ...restorePatch, id: snap.id };
  const applied = await applyReturnEffects(ctx, {
    ret: { ...snap, ...restorePatch, id: snap.id },
    bill,
    appliedAmt: n2(snap.appliedToInvoice),
    refundAmt: n2(snap.refundAmount),
    method: snap.refundMethod || "cash",
    returnDate: snap.returnDate,
    nowIso,
    progress: null,
    allocations: restorePatch.appliedAllocations,
  });
  return applied.ret;
}

function saveError(code, extra = {}) {
  const err = new Error(code);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

/**
 * Create a return, or update `editing` in place (its effects are reversed first, never cancel-then-create).
 * picked: bill lines with qty > 0 (empty for a value note); valueNote: null or { vatPerc }.
 * nextReturnNo(): the new return number. Throws Error with code OVER (err.room) | NOT_RETURNABLE | INVALID before
 * anything is written; on a later failure every write is undone and the error is rethrown.
 * -> { saved, core }
 */
export async function saveReturn(ctx, {
  inv, editing = null, returnDate, picked = [], serials = {}, valueNote = null, total, totalVat,
  refundMethod, refundMode = "paid", reason, locationFields = {}, extraFields = {}, returns = [], nextReturnNo,
}) {
  const K = RETURN_KINDS[ctx.kind];
  const invoices = ctx.invoices || [];
  let reversedForEdit = false;
  let createdId = null;
  const progress = { ret: null };
  try {
    const stored = await offlineGetById(K.invCol, inv.id).catch(() => null);
    const fresh = stored?.data ? { ...stored.data, id: inv.id } : inv;
    const draftItems = returnDraftItems(picked, serials);
    const priorForCap = editing ? returns.filter((x) => x.id !== editing.id) : returns;
    const bad = valueNote ? validateValueNote(fresh, total, priorForCap, editing?.id || null) : validateReturnItems(fresh, draftItems, priorForCap, editing?.id || null);
    if (bad === "OVER") throw saveError("OVER", { room: valueNoteRoom(fresh, priorForCap, editing?.id || null) });
    if (bad === "INVOICE_NOT_RETURNABLE" || bad === "INVOICE_MISSING") throw saveError("NOT_RETURNABLE");
    if (bad) throw saveError("INVALID");

    if (editing) {
      await reverseReturnEffects(ctx, editing, new Date().toISOString());
      reversedForEdit = true;
    }

    const stored2 = await offlineGetById(K.invCol, inv.id).catch(() => null);
    const bill = stored2?.data ? { ...stored2.data, id: inv.id } : fresh;
    // Reload party bills from SQLite so settlement sees post-reverse dues (and other open bills).
    const partyId = bill[K.partyId] || null;
    const partyName = bill[K.partyName] || "";
    const partyBills = invoices.filter((i) => i && i.id && (partyId ? i[K.partyId] === partyId : !!partyName && i[K.partyName] === partyName));
    const freshParty = [];
    for (const p of partyBills) {
      const s = await offlineGetById(K.invCol, p.id).catch(() => null);
      freshParty.push(s?.data ? { ...s.data, id: p.id } : p);
    }
    if (!freshParty.some((p) => p.id === bill.id)) freshParty.push(bill);
    const settlement = planPartyReturnSettlement({
      sourceInvoice: bill,
      returnTotal: total,
      invoices: freshParty,
      partyIdKey: K.partyId,
      partyNameKey: K.partyName,
    });
    const nowIso = new Date().toISOString();
    const returnNo = editing ? editing.returnNo : await nextReturnNo();
    const core = buildReturnCore({
      kind: ctx.kind, shopId: ctx.shopId, returnNo, returnDate, bill, items: draftItems, valueNote, total, totalVat,
      settlement, refundMethod, refundMode, reason, locationFields, extraFields, nowIso, uid: ctx.user?.uid || "",
    });

    let saved;
    if (editing) {
      const patch = {
        ...core,
        editedAt: nowIso,
        editedBy: ctx.user?.uid || "",
        // Explicit "paid" (not undefined) so the cloud merge also drops an "advance" mark; untouched when neither has one.
        ...(core.refundMode || editing.refundMode ? { refundMode: core.refundMode || "paid" } : {}),
        cancelledAt: undefined,
        cancelledBy: undefined,
        replacedByEdit: undefined,
      };
      await offlinePatch(K.col, editing.id, patch, editing);
      saved = { ...editing, ...patch, id: editing.id };
    } else {
      const payload = {
        ...core,
        createdAt: nowIso, createdBy: ctx.user?.uid || "", createdByName: ctx.profile?.personName || "",
      };
      const res = await offlineCreate(K.col, payload);
      saved = { ...res.data, id: res.documentId };
      createdId = saved.id;
    }

    const applied = await applyReturnEffects(ctx, {
      ret: saved, bill, appliedAmt: settlement.appliedToInvoice, refundAmt: settlement.refundAmount, method: refundMethod,
      returnDate, nowIso, progress, allocations: settlement.appliedAllocations,
    });
    return { saved: applied.ret, core };
  } catch (e) {
    if (reversedForEdit && editing) {
      try {
        const restored = await restoreReturnAfterFailedEdit(ctx, editing, progress.ret, new Date().toISOString());
        e.restored = restored;
      } catch (restoreErr) {
        console.warn("[S4 Return] edit rollback failed", restoreErr);
      }
    } else if (createdId) {
      // New return created but bill/voucher apply failed — undo effects and drop the orphan doc.
      try {
        const nowIso = new Date().toISOString();
        if (progress.ret) await reverseReturnEffects(ctx, progress.ret, nowIso);
        await offlineRemove(K.col, createdId);
      } catch (restoreErr) {
        console.warn("[S4 Return] create rollback failed", restoreErr);
      }
    }
    throw e;
  }
}

/**
 * Why an old cash refund cannot be turned into an advance, or "" when it can:
 * CANCELLED | ALREADY_ADVANCE | NO_REFUND (no refund part left). A part already applied to bills does not block it.
 */
export function refundConvertBlock(ret) {
  if (!ret || ret.status === "cancelled") return "CANCELLED";
  if (isAdvanceRefund(ret)) return "ALREADY_ADVANCE";
  if (!(r2(ret.refundAmount) > 0.009)) return "NO_REFUND";
  return "";
}

/**
 * "Convert refund to advance": for an old return whose refund was recorded as paid but never really handed over.
 * Cancels its refund voucher, then marks the refund refundMode "advance" - the ledger cash comes off and the credit
 * stays on the customer / supplier, usable on the next bill or payable later with payReturnAdvance. Only the refund
 * part (refundAmount) changes; the part already applied to bills (appliedToInvoice / appliedAllocations) is not touched. The voucher is
 * cancelled first so a failure part-way leaves the old paid state, never an advance next to a live voucher.
 * Throws Error with code from refundConvertBlock before anything is written. -> the updated return
 */
export async function convertRefundToAdvance(ctx, ret) {
  const K = RETURN_KINDS[ctx.kind];
  const block = refundConvertBlock(ret);
  if (block) throw saveError(block);
  const nowIso = new Date().toISOString();
  const uid = ctx.user?.uid || "";
  if (ret.refundVoucherId && ret.refundVoucherCol) {
    const stored = await offlineGetById(ret.refundVoucherCol, ret.refundVoucherId).catch(() => null);
    if (stored?.data && stored.data.status !== "cancelled") {
      await offlinePatch(ret.refundVoucherCol, ret.refundVoucherId, {
        status: "cancelled", cancelledAt: nowIso, cancelledBy: uid, updatedAt: nowIso, updatedBy: uid,
      }, { ...stored.data, id: ret.refundVoucherId });
    }
  }
  const patch = {
    refundMode: "advance", refundMethod: "",
    refundVoucherId: null, refundVoucherNo: "", refundVoucherCol: "",
    refundConvertedAt: nowIso, refundConvertedBy: uid, refundConvertedVoucherNo: ret.refundVoucherNo || "",
    updatedAt: nowIso, updatedBy: uid,
  };
  await offlinePatch(K.col, ret.id, patch, ret);
  return { ...ret, ...patch };
}

/**
 * Pay out (sales) / receive (purchase) a refund that was kept as an advance: creates the refund voucher for what is
 * still left of it and marks the return paid. Throws Error with code NOT_ADVANCE | METHOD before anything is written.
 * -> the updated return
 */
export async function payReturnAdvance(ctx, ret, { method, payDate }) {
  const K = RETURN_KINDS[ctx.kind];
  const amount = r2(ret?.refundAmount);
  if (!ret || ret.status === "cancelled" || !isAdvanceRefund(ret) || !(amount > 0.009)) throw saveError("NOT_ADVANCE");
  if (!method) throw saveError("METHOD");
  const stored = await offlineGetById(K.invCol, ret.invoiceId).catch(() => null);
  const bill = stored?.data ? { ...stored.data, id: ret.invoiceId } : (ctx.invoices || []).find((i) => i.id === ret.invoiceId) || null;
  const voucher = await createReturnRefundVoucher({
    kind: ctx.kind, shopId: ctx.shopId, user: ctx.user, profile: ctx.profile, isOwner: ctx.isOwner, ret, invoice: bill,
    refundAmount: amount, refundMethod: method, returnDate: payDate,
  });
  const nowIso = new Date().toISOString();
  const patch = {
    refundMode: "paid", refundMethod: method, refundPaidDate: payDate,
    refundVoucherId: voucher.id, refundVoucherNo: voucher.no, refundVoucherCol: voucher.col,
    updatedAt: nowIso, updatedBy: ctx.user?.uid || "",
  };
  try {
    await offlinePatch(K.col, ret.id, patch, ret);
  } catch (err) {
    await cancelReturnRefundVoucher({ ...ret, refundVoucherId: voucher.id, refundVoucherCol: voucher.col }, ctx.user);
    throw err;
  }
  return { ...ret, ...patch };
}
