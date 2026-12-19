import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { INVOICE_AR, arabicLabels, invoiceArabicMode, shopArabicNameHtml } from "./arabicPrint.js";
import { capsSavedText } from "../utils/capsSavedText.js";
import { valuationMethodOf } from "../reports/stockValuation.js";
import { normalizeGroups } from "../ledger/coaGroups.js";
import { budgetLinesOf } from "../accounts/budgets.js";
import { postedInterest } from "../accounts/overdueInterest.js";

// the sales print builder is a browser module (.jsx imports), so it is bundled as-is and the real template is tested
const here = fileURLToPath(new URL(".", import.meta.url));
const outDir = mkdtempSync(join(tmpdir(), "s4-ar-print-"));
const outFile = join(outDir, "bundle.mjs");
await build({
  stdin: { contents: 'export { generateSalesInvoiceHTML } from "../sales-invoice/salesInvoiceShared.js";', resolveDir: here, loader: "js" },
  bundle: true, format: "esm", platform: "node", outfile: outFile, logLevel: "silent", loader: { ".js": "jsx", ".jsx": "jsx", ".png": "dataurl", ".jpg": "dataurl", ".svg": "dataurl", ".css": "empty" }, jsx: "automatic",
  external: ["firebase", "firebase/*"],
});
const { generateSalesInvoiceHTML } = await import(pathToFileURL(outFile).href);
test.after(() => rmSync(outDir, { recursive: true, force: true }));

const shop = { companyName: "Gulf Parts", companyNameAr: "قطع غيار الخليج", addressAr: "مصفح، أبوظبي", country: "AE", trnNumber: "100000000000003", area: "Mussafah", mobile: "+971 2 555 0101" };
const bill = {
  invoiceNo: "SI-0001", invoiceType: "tax", invoiceDate: "2026-11-20", customerName: "Al Noor", customerNameAr: "النور", customerTrn: "100000000000011", paymentMethod: "cash",
  items: [{ productId: "p1", name: "Brake Pad", nameAr: "فحمات فرامل", qty: 2, unit: "Pcs", unitPrice: 50, discountPerc: 0, discountFlat: 0, vatPerc: 5 }],
  amountPaid: 105,
};
const html = (shopIn, inv = bill) => generateSalesInvoiceHTML(inv, shopIn, "en", false, false, { noLayout: true });

test("mode: a UAE shop with an Arabic name prints both unless the owner chose otherwise", () => {
  assert.equal(invoiceArabicMode(shop), "both", "country saved as 'AE' at sign-up");
  assert.equal(invoiceArabicMode({ ...shop, companyNameAr: "" }), "en");
  assert.equal(invoiceArabicMode({ ...shop, country: "BD" }), "en");
  assert.equal(invoiceArabicMode({ ...shop, invoiceArabic: "en" }), "en");
  assert.equal(invoiceArabicMode({ ...shop, invoiceArabic: "BOTH" }), "both", "read in any case");
  assert.equal(arabicLabels("both", true).on, false, "a Bangla print never mixes in Arabic");
  assert.equal(arabicLabels("both").label("Qty", "qty"), `Qty<span class="ar-sub" dir="rtl" lang="ar">${INVOICE_AR.qty}</span>`);
  assert.equal(arabicLabels("ar").name("Brake Pad", ""), "Brake Pad", "no Arabic name: the English one stays");
  assert.equal(shopArabicNameHtml(shop), "قطع غيار الخليج");
  assert.equal(shopArabicNameHtml({ ...shop, invoiceArabic: "en" }), "");
  assert.equal(shopArabicNameHtml({ ...shop, invoiceArabic: "both", companyNameAr: "Gulf Parts", companyName: "Gulf Parts" }), "جولف بارتس", "English in Arabic Company Name prints in Arabic");
  assert.equal(shopArabicNameHtml(shop, true), "");
});

test("English shop name and address print in Arabic on the A4 header", () => {
  const h = html({
    companyName: "GOLDEN LINK AUTO SPARE PARTS LLC",
    companyNameAr: "GOLDEN LINK AUTO SPARE PARTS LLC",
    addressAr: "MUSAFFAH M33 ABU DHABI UAE",
    area: "MUSAFFAH M33 ABU DHABI UAE",
    country: "AE", invoiceArabic: "both", trnNumber: "100490058300003", mobile: "0506438545",
  });
  assert.ok(h.includes("جولدن لينك لقطع غيار السيارات ذ.م.م"), "English company name becomes Arabic");
  assert.ok(h.includes("مصفح M٣٣ أبوظبي الإمارات"), "English address becomes Arabic and the plot number uses Arabic digits");
  assert.ok(h.includes("٠٥٠٦٤٣٨٥٤٥") && h.includes("١٠٠٤٩٠٠٥٨٣٠٠٠٠٣"), "Arabic header phone and TRN use Arabic digits");
  assert.ok(h.includes("GOLDEN LINK AUTO SPARE PARTS LLC") && h.includes("0506438545") && h.includes("100490058300003"), "the English header keeps western digits");
  assert.ok(h.includes(INVOICE_AR.phone) && h.includes(INVOICE_AR.trn));
  assert.ok(h.includes("TAX INVOICE") && h.includes("Brake Pad") && h.includes("Al Noor"));
  assert.ok(!h.includes(INVOICE_AR.taxInvoice) && !h.includes("فحمات فرامل") && !h.includes("النور"));
});

test("tax invoice prints the Arabic shop header; title, customer and items stay English", () => {
  const h = html(shop);
  assert.ok(h.includes("قطع غيار الخليج"), "shop Arabic name");
  assert.ok(h.includes("مصفح، أبوظبي") && h.includes(INVOICE_AR.trn) && h.includes(INVOICE_AR.phone), "Arabic address, phone and TRN");
  assert.ok(h.includes("TAX INVOICE") && h.includes("Brake Pad") && h.includes("Al Noor"));
  [INVOICE_AR.taxInvoice, INVOICE_AR.billTo, INVOICE_AR.qty, "فحمات فرامل", "النور"].forEach((a) => assert.ok(!h.includes(a), a));
  assert.ok(h.includes("105.00"), "amounts as before");
});

test("Arabic mode still prints the Arabic shop header and English body", () => {
  const h = html({ ...shop, invoiceArabic: "ar" });
  assert.ok(h.includes("قطع غيار الخليج") && h.includes(INVOICE_AR.trn) && h.includes("TAX INVOICE") && h.includes("Qty"));
  assert.ok(!h.includes(INVOICE_AR.taxInvoice) && !h.includes("فحمات فرامل"));
});

test("English only: no Arabic blocks, no right-to-left style", () => {
  const h = html({ ...shop, invoiceArabic: "en" });
  assert.ok(!h.includes(INVOICE_AR.taxInvoice) && !h.includes("فحمات فرامل") && !h.includes("قطع غيار الخليج") && !h.includes(".ar-sub"));
  assert.ok(h.includes("TAX INVOICE") && h.includes("Brake Pad") && h.includes("105.00"));
  const delivery = html({ ...shop, invoiceArabic: "en" }, { ...bill, invoiceType: "delivery" });
  assert.ok(!delivery.includes("قطع غيار الخليج") && !delivery.includes('class="ar'), "delivery note too");
});

test("quotation and delivery note keep English titles and the shop Arabic name", () => {
  const quote = html(shop, { ...bill, docKind: "quotation", invoiceType: "regular" });
  const delivery = html(shop, { ...bill, invoiceType: "delivery" });
  assert.ok(quote.includes("قطع غيار الخليج") && !quote.includes(INVOICE_AR.quotation));
  assert.ok(delivery.includes("قطع غيار الخليج") && !delivery.includes(INVOICE_AR.deliveryNote));
});

test("system words are no longer capitalised on save, and old capitalised values still read", () => {
  const saved = capsSavedText({ invoiceArabic: "both", stockValuationMethod: "fifo", budgets: [{ key: "exp:rent", label: "Rent" }], coaGroups: [{ nameEn: "Office", nature: "expense" }], interestSide: "customer", fxKind: "reval" });
  assert.deepEqual([saved.invoiceArabic, saved.stockValuationMethod, saved.budgets[0].key, saved.coaGroups[0].nature, saved.interestSide, saved.fxKind], ["both", "fifo", "exp:rent", "expense", "customer", "reval"]);
  assert.equal(saved.budgets[0].label, "RENT", "user text is still capitalised");
  assert.equal(valuationMethodOf({ stockValuationMethod: "FIFO" }), "fifo");
  assert.equal(normalizeGroups([{ id: "g", nameEn: "OFFICE", nature: "EXPENSE" }])[0]?.nature, "expense");
  assert.deepEqual(budgetLinesOf({ budgets: [{ id: "b", fyStart: "2026-04-01", key: "EXP:RENT", kind: "EXPENSE", amounts: [10] }] }, "2026-04-01").map((l) => [l.key, l.kind]), [["exp:rent", "expense"]]);
  assert.equal(postedInterest([{ id: "v", source: "overdueInterest", interestSide: "CUSTOMER", voucherDate: "2026-10-31", lines: [{ billId: "SI-1", interestTo: "2026-10-31" }] }], { side: "customer" }).get("SI-1"), "2026-10-31");
});

test("the shop's own payment mode prints by its name and is saved as typed; without one the built-in label prints", () => {
  const en = { ...shop, invoiceArabic: "en" };
  assert.match(html(en, { ...bill, paymentMethod: "card", paymentModeName: "Tabby" }), />Tabby</);
  assert.doesNotMatch(html(en, { ...bill, paymentMethod: "card" }), /Tabby/);
  assert.match(html(en, { ...bill, paymentMethod: "card" }), />Card</);
  assert.equal(capsSavedText({ paymentModeName: "Tabby", customerName: "Al Noor" }).paymentModeName, "Tabby");
});

test("print options: barcode of the bill number, specification / DN number / MRP under the item - each only with its switch", () => {
  const en = { ...shop, invoiceArabic: "en" };
  const inv = { ...bill, deliveryNoteNo: "DN-0004", items: [{ ...bill.items[0], spec: "Thread: M20", mrp: 60 }] };
  const plain = html(en, inv);
  assert.doesNotMatch(plain, /bill-barcode|line-note/);
  const on = html({ ...en, shopOptions: { printBillBarcode: true, printSpecOnBill: true, printDnNoOnLines: true, printMrpOnBill: true } }, inv);
  assert.match(on, /class="bill-barcode"[^>]*><svg/);
  assert.match(on, />Thread: M20<\/div>/);
  assert.match(on, />DN: DN-0004<\/div>/);
  assert.match(on, />MRP: 60\.00<\/div>/);
  assert.doesNotMatch(html({ ...en, shopOptions: { printMrpOnBill: true } }, inv), /Thread|DN: DN|bill-barcode/);
});

test("an Arabic company name with & prints once escaped, not as &amp;amp;", () => {
  const h = html({ ...shop, companyNameAr: "قطع & غيار" }, { ...bill, docKind: "quotation", invoiceType: "regular" });
  assert.ok(h.includes("قطع &amp; غيار") && !h.includes("&amp;amp;"));
});
