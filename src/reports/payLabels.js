// Payment method names for the analytics filters and tables. The bill screens' own tables (SI_PAY on sales,
// PI_PAY_METHODS on purchase) come first, so a report names a method the way the bill shows it; older bills may carry
// voucher-style keys (bank_transfer), and anything unknown is shown readable ("mobile_wallet" -> "Mobile wallet"),
// never as the raw stored word.

const LEGACY = {
  bank_transfer: { bn: "ব্যাংক ট্রান্সফার", en: "Bank Transfer" },
  bank: { bn: "ব্যাংক ট্রান্সফার", en: "Bank Transfer" },
  card: { bn: "কার্ড", en: "Card" },
  cheque: { bn: "চেক", en: "Cheque" },
  cash: { bn: "নগদ", en: "Cash" },
  credit: { bn: "বাকি (ক্রেডিট)", en: "Credit" },
};

const readable = (key) => {
  const words = String(key || "").trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ").toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : "";
};

/** Name of a stored payment method. table: { key: { bn, en } } of the bill kind; bn: Bangla label. "-" when empty. */
export function payMethodLabel(key, { table = {}, bn = false } = {}) {
  const k = String(key || "").trim();
  if (!k) return "-";
  const row = table?.[k] || LEGACY[k] || LEGACY[k.toLowerCase()];
  if (row) return (bn ? row.bn : row.en) || row.en || readable(k);
  return readable(k);
}
