/**
 * BW05 — Customer money recorded on a guarantee claim by older versions (refund voucher or a credit on the sales
 * bill, customerSettle* fields). Read-only now: new customer money goes through a Sales Return (warrantyMoney.js).
 */

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

const CUSTOMER_SETTLE_KINDS = {
  refund: { key: "refund", bn: "কাস্টমারকে টাকা ফেরত", en: "Refund to customer" },
  credit: { key: "credit", bn: "মূল বিল থেকে কেটে নিন", en: "Credit against bill" },
};

export function customerSettleLabel(kind, bn = false) {
  const row = CUSTOMER_SETTLE_KINDS[kind];
  if (!row) return bn ? "কোনো টাকা নয়" : "No money";
  return row[bn ? "bn" : "en"];
}

export function hasCustomerSettle(claim) {
  const kind = String(claim?.customerSettleKind || "");
  return (kind === "refund" || kind === "credit") && n2(claim?.customerSettleAmount) > 0.009;
}
