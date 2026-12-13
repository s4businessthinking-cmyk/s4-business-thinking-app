// Names of the ledger posting types (globalLedger.js / stockLedger.js `type`), [Bangla, English], shared by the
// Global Ledger, the Books hub (Day / Cash / Bank Book) and their prints so no screen shows the raw type key.
export const TYPE_LABEL = {
  sale: ["বিক্রয়", "Sales"], saleReceipt: ["বিক্রয় বিলে জমা", "Received on sales bill"], purchase: ["ক্রয়", "Purchase"], purchasePayment: ["ক্রয় বিলে পেমেন্ট", "Paid on purchase bill"],
  opening: ["ওপেনিং", "Opening"], receipt: ["রসিদ", "Receipt"], payment: ["পেমেন্ট", "Payment"], salesReturn: ["সেলস রিটার্ন", "Sales return"],
  purchaseReturn: ["পারচেজ রিটার্ন", "Purchase return"], refundPaid: ["রিফান্ড দেওয়া", "Refund paid"], refundReceived: ["রিফান্ড পাওয়া", "Refund received"],
  expense: ["খরচ", "Expense"], journal: ["জার্নাল", "Journal"], contra: ["কন্ট্রা", "Contra"], capitalIn: ["মূলধন জমা", "Capital in"],
  capitalOut: ["মূলধন ফেরত", "Capital out"], drawing: ["ড্রয়িং", "Drawing"], payout: ["পার্টনারকে দেওয়া", "Paid to partner"],
  distribution: ["লাভ বণ্টন", "Profit share"], bank: ["ব্যাংক এন্ট্রি", "Bank entry"],
  stockAdjust: ["স্টক অ্যাডজাস্টমেন্ট", "Stock adjustment"], warrantyStock: ["ওয়ারেন্টি বদলি স্টক", "Warranty replacement"],
};
// types the first list did not name
Object.entries({
  interCompanyIn: ["ব্রাঞ্চ থেকে প্রাপ্তি", "Inter-company in"], interCompanyOut: ["ব্রাঞ্চে পাঠানো", "Inter-company out"],
  memo: ["মেমো", "Memo"], depreciation: ["অবচয়", "Depreciation"], interest: ["সুদ", "Interest"], forex: ["বিনিময় হারের পার্থক্য", "Exchange difference"],
  creditNote: ["ক্রেডিট নোট", "Credit Note"], debitNote: ["ডেবিট নোট", "Debit Note"],
}).forEach(([key, label]) => { if (!TYPE_LABEL[key]) TYPE_LABEL[key] = label; });

/** The name to show for a posting type; a type nobody named is spelled out ("someNewType" -> "Some new type"). */
export function ledgerTypeLabel(type, bn = false) {
  const key = String(type || "");
  if (!key) return "";
  const hit = TYPE_LABEL[key];
  if (hit) return bn ? hit[0] : hit[1];
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
