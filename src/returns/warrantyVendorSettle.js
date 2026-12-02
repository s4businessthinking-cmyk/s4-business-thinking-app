/**
 * BW06 — Company money recorded on a guarantee claim by older versions (receive voucher or a debit on a purchase bill,
 * vendorSettle* fields). Read-only now: new company money goes through a Purchase Return (warrantyMoney.js).
 */

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

const VENDOR_SETTLE_KINDS = {
  receive: { key: "receive", bn: "কোম্পানি থেকে টাকা পাওয়া", en: "Receive from company" },
  debit: { key: "debit", bn: "কোম্পানির বিল থেকে কেটে নিন", en: "Debit against vendor bill" },
};

export function vendorSettleLabel(kind, bn = false) {
  const row = VENDOR_SETTLE_KINDS[kind];
  if (!row) return bn ? "কোনো টাকা নয়" : "No money";
  return row[bn ? "bn" : "en"];
}

export function hasVendorSettle(claim) {
  const kind = String(claim?.vendorSettleKind || "");
  return (kind === "receive" || kind === "debit") && n2(claim?.vendorSettleAmount) > 0.009;
}
