// The purchase order as a plain e-mail: subject and body listing every line (mailto: cannot attach the PDF, so the lines go in the text).
const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const q = (v) => String(Math.round(n2(v) * 10000) / 10000);
const money = (v) => n2(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");

/** -> { subject, body } */
export function poEmailParts(order, { shopName = "", cur = "AED", bn = false } = {}) {
  const no = order?.orderNo || "";
  const items = order?.items || [];
  const lines = items.map((it, i) => `${i + 1}. ${it.name}${it.code ? ` [${it.code}]` : ""} - ${q(it.qty)} ${it.unit || ""}${n2(it.unitCost) > 0 ? ` x ${money(it.unitCost)}` : ""}`);
  const head = bn
    ? [order?.vendorName ? `প্রিয় ${order.vendorName},` : "", `পারচেজ অর্ডার ${no}${order?.orderDate ? `, তারিখ ${day(order.orderDate)}` : ""}`, order?.expectedDate ? `প্রয়োজনীয় তারিখ: ${day(order.expectedDate)}` : ""]
    : [order?.vendorName ? `Dear ${order.vendorName},` : "", `Purchase order ${no}${order?.orderDate ? ` dated ${day(order.orderDate)}` : ""}`, order?.expectedDate ? `Needed by: ${day(order.expectedDate)}` : ""];
  const tail = [n2(order?.grandTotal) > 0 ? (bn ? `মোট (VAT সহ): ${cur} ${money(order.grandTotal)}` : `Total (incl. VAT): ${cur} ${money(order.grandTotal)}`) : "",
    bn ? "অনুগ্রহ করে অর্ডার নিশ্চিত করুন।" : "Please confirm the order.", shopName ? `- ${shopName}` : ""];
  return {
    subject: `${bn ? "পারচেজ অর্ডার" : "Purchase order"} ${no}${shopName ? ` - ${shopName}` : ""}`,
    body: [...head.filter(Boolean), "", ...lines, "", ...tail.filter(Boolean)].join("\n"),
  };
}
