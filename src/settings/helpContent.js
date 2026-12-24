// Help: every keyboard shortcut on one page and a short index of how-to topics (Settings -> Help).
// The menu shortcuts come from the same table the app listens to (app/tradeasyShortcuts.js), so the page cannot
// drift from what the keys really do.
import { TAB_SHORTCUT_KEYS } from "../app/tradeasyShortcuts.js";

const MENU_NAMES = {
  products: ["প্রোডাক্ট মাস্টার", "Product Master"], purchase: ["নতুন পারচেজ বিল", "New purchase bill"], sales: ["নতুন সেলস বিল", "New sales bill"],
  vouchers: ["ভাউচার", "Vouchers"], settings: ["সেটিংস / Options", "Settings / Options"], vendors: ["ভেন্ডর মাস্টার", "Vendor Master"],
  customers: ["কাস্টমার মাস্টার", "Customer Master"], globalLedger: ["গ্লোবাল লেজার", "Global Ledger"], employeeExpense: ["কর্মচারীর খরচ", "Employee Expense"],
  quotation: ["কোটেশন", "Quotation"], priceList: ["মূল্য তালিকা", "Price List"], booksHub: ["ডে বুক", "Day Book"], stockHub: ["স্টক হাব", "Stock Hub"],
  calculator: ["ক্যালকুলেটর", "Calculator"],
};
// keys the listener knows that have no sidebar label of their own
const EXTRA_MENU = [
  ["Ctrl+K", "ক্যাশ বুক", "Cash Book"], ["Ctrl+B", "ব্যাংক বুক", "Bank Book"], ["Ctrl+F2", "স্টক হাব (ইন-আউট)", "Stock Hub (in-out)"],
  ["Shift+F12", "কারেন্সি কনভার্টার", "Currency converter"],
];
const FORM_KEYS = [
  ["Ctrl+S", "বিল / ভাউচার সেভ (Confirm)", "Save the bill / voucher (confirm)"],
  ["Ctrl+Shift+S", "ড্রাফট হিসেবে সেভ", "Save as a draft"],
  ["Ctrl+N", "নতুন বিল", "New bill"],
  ["Ctrl+P", "খোলা বিল প্রিন্ট", "Print the open bill"],
  ["F7", "বিল / ভাউচার খোঁজা", "Search bills / vouchers"],
  ["F8", "পার্টির আগের বিল", "The party's earlier bills"],
  ["F9", "নতুন প্রোডাক্ট (বিল থেকে)", "New product (from a bill)"],
  ["F10", "প্রোডাক্ট খোঁজা", "Search product"],
  ["Home", "কাস্টমার / সাপ্লায়ার বাছাই", "Pick the customer / supplier"],
  ["Ctrl+U", "বিক্রির বিলে নতুন কাস্টমার: সেভ করলে নাম বিলে বসে", "New customer from a sales bill: saved, it goes into the bill"],
  ["Ctrl+O", "কেনার বিলে নতুন সাপ্লায়ার: সেভ করলে নাম বিলে বসে", "New supplier from a purchase bill: saved, it goes into the bill"],
  ["Enter", "পরের ঘর; শেষ ঘরে লাইন যোগ", "Next box; adds the line on the last box"],
  ["Esc", "জানালা বন্ধ", "Close the window"],
];
const GLOBAL_KEYS = [["Ctrl+K", "গ্লোবাল সার্চ (ড্যাশবোর্ডে)", "Global search (on the dashboard)"]];

/** -> [{ group: "menu" | "form" | "global", keys, bn, en }] */
export function shortcutList() {
  const menu = Object.entries(TAB_SHORTCUT_KEYS).map(([tab, keys]) => ({ group: "menu", keys, bn: (MENU_NAMES[tab] || [tab, tab])[0], en: (MENU_NAMES[tab] || [tab, tab])[1] }));
  return [
    ...menu, ...EXTRA_MENU.map(([keys, bn, en]) => ({ group: "menu", keys, bn, en })),
    ...FORM_KEYS.map(([keys, bn, en]) => ({ group: "form", keys, bn, en })),
    ...GLOBAL_KEYS.map(([keys, bn, en]) => ({ group: "global", keys, bn, en })),
  ];
}
export const SHORTCUT_GROUPS = { menu: ["মেনু খোলা", "Open a menu"], form: ["বিল / ভাউচার ফর্মে", "Inside a bill / voucher"], global: ["অন্যান্য", "Other"] };

// Help topics: where a thing is and the steps, in the app's own menu words. tab: the screen "Open" goes to.
export const HELP_TOPICS = [
  { id: "sale", tab: "sales", bn: "সেলস বিল বানানো", en: "Make a sales bill",
    stepsBn: ["F4 চাপুন।", "কাস্টমার বাছুন (Home) বা নাম লিখুন; খালি রাখলে Walk-in।", "Code / Barcode ঘরে কোড লিখে Enter, Qty আর Rate ঠিক করে Add।", "Pay Mode বাছুন, Ctrl+S দিয়ে সেভ; চাইলে প্রিন্ট।"],
    stepsEn: ["Press F4.", "Pick the customer (Home) or type a name; empty is a walk-in.", "Type the code in Code / Barcode and press Enter, set Qty and Rate, Add.", "Pick the Pay Mode, save with Ctrl+S; print if wanted."] },
  { id: "purchase", tab: "purchase", bn: "পারচেজ বিল এন্ট্রি", en: "Enter a purchase bill",
    stepsBn: ["F3 চাপুন।", "Supplier Inv. No আর সাপ্লায়ার দিন।", "প্রোডাক্ট, Qty, Unit Cost দিয়ে Add।", "ভাড়া থাকলে Adj. ঘরে লিখুন; Ctrl+S।"],
    stepsEn: ["Press F3.", "Enter the supplier's bill no and the supplier.", "Add each product with Qty and Unit Cost.", "Type freight in Adj. if any; Ctrl+S."] },
  { id: "receipt", tab: "vouchers", bn: "কাস্টমারের টাকা নেওয়া / সাপ্লায়ারকে দেওয়া", en: "Receive from a customer / pay a supplier",
    stepsBn: ["F5 > Receipts বা Payments।", "পার্টি বাছুন; বাকি বিলগুলো দেখাবে।", "বিল বেছে অঙ্ক লিখুন, Mode বাছুন, Ctrl+S।"],
    stepsEn: ["F5 > Receipts or Payments.", "Pick the party; its open bills are listed.", "Pick the bill, type the amount, pick the mode, Ctrl+S."] },
  { id: "return", tab: "salesReturn", bn: "মাল ফেরত (রিটার্ন)", en: "Goods returned",
    stepsBn: ["Transaction > Sales Return বা Purchase Return।", "মূল বিল খুঁজে বাছুন।", "ফেরতের পরিমাণ লিখে সেভ; টাকা ফেরত বা অগ্রিম হিসেবে রাখা যায়।"],
    stepsEn: ["Transaction > Sales Return or Purchase Return.", "Find and pick the original bill.", "Type the returned quantity and save; refund the money or keep it as an advance."] },
  { id: "stock", tab: "stockHub", bn: "স্টক দেখা ও গোনা", en: "See and count stock",
    stepsBn: ["Ctrl+F1 > Stock on hand।", "একটা প্রোডাক্টের ইতিহাস: Item stock ledger।", "হাতে গুনে মেলাতে: Stock Adjustment > Physical stock count।"],
    stepsEn: ["Ctrl+F1 > Stock on hand.", "One product's history: Item stock ledger.", "To match a hand count: Stock Adjustment > Physical stock count."] },
  { id: "due", tab: "partyAging", bn: "কার কাছে কত বাকি", en: "Who owes how much",
    stepsBn: ["Reports > Debtors / Creditors Ageing।", "Customers বা Suppliers বাছুন।", "নাম ধরে ক্লিক করলে বিলগুলো; Print / Excel।"],
    stepsEn: ["Reports > Debtors / Creditors Ageing.", "Pick Customers or Suppliers.", "Click a name for its bills; Print / Excel."] },
  { id: "books", tab: "booksHub", bn: "দিনের হিসাব মেলানো", en: "Check the day's books",
    stepsBn: ["Ctrl+D ডে বুক, Ctrl+K ক্যাশ বুক, Ctrl+B ব্যাংক বুক।", "লাভ-ক্ষতি: Reports > Accounts।", "Balance Sheet-এ 'Agrees with P&L' দেখুন।"],
    stepsEn: ["Ctrl+D Day Book, Ctrl+K Cash Book, Ctrl+B Bank Book.", "Profit and loss: Reports > Accounts.", "On the Balance Sheet look at 'Agrees with P&L'."] },
  { id: "vat", tab: "tax", bn: "VAT রিটার্ন", en: "VAT return",
    stepsBn: ["Reports > Tax / VAT।", "ত্রৈমাসিক বাছুন।", "VAT return (VAT201) ট্যাব; Period pack (CSV) দিয়ে ফাইল।"],
    stepsEn: ["Reports > Tax / VAT.", "Pick the quarter.", "VAT return (VAT201) tab; Period pack (CSV) for the files."] },
  { id: "staff", tab: "settings", bn: "স্টাফ যোগ ও অনুমতি", en: "Add staff and set what they may do",
    stepsBn: ["F6 > Team Members।", "নাম, username, password দিয়ে Add staff member।", "নিচের তালিকায় View / Add / Edit টিক দিন।"],
    stepsEn: ["F6 > Team Members.", "Name, username, password, Add staff member.", "Tick View / Add / Edit in the list below."] },
  { id: "backup", tab: "settings", bn: "ব্যাকআপ নেওয়া", en: "Take a backup",
    stepsBn: ["F6 > Backup & restore।", "Backup now চাপুন; ফাইলটা নিরাপদ জায়গায় রাখুন।"],
    stepsEn: ["F6 > Backup & restore.", "Press Backup now; keep the file somewhere safe."] },
  { id: "options", tab: "settings", bn: "সতর্কতা ও নিয়ম বদলানো (Options)", en: "Change warnings and rules (Options)",
    stepsBn: ["F6 > Options / warnings।", "যে সুইচ দরকার চালু / বন্ধ করে নিচে Save।", "প্রতিটা সুইচের নিচে লেখা আছে চালু করলে কী বদলায়।"],
    stepsEn: ["F6 > Options / warnings.", "Switch what you need on / off, then Save at the bottom.", "Under each switch it says what changes when it is on."] },
];

/** Topics and shortcuts matching every word typed (either language). */
export function searchHelp(query) {
  const words = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (text) => words.every((w) => text.includes(w));
  return {
    topics: HELP_TOPICS.filter((t) => hit([t.bn, t.en, ...t.stepsBn, ...t.stepsEn].join(" ").toLowerCase())),
    shortcuts: shortcutList().filter((s) => hit(`${s.keys} ${s.bn} ${s.en}`.toLowerCase())),
  };
}
