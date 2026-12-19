import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { a4InvoiceBlankRows, a4InvoiceLineUnits, a4InvoiceRowLimits, paginateA4Invoice } from "../print/invoicePaging.js";

// the sales print builder is a browser module (.jsx imports), so it is bundled as-is and the real template is tested
const here = fileURLToPath(new URL(".", import.meta.url));
const outDir = mkdtempSync(join(tmpdir(), "s4-a4-print-"));
const outFile = join(outDir, "bundle.mjs");
await build({
  stdin: { contents: 'export { generateSalesInvoiceHTML } from "./salesInvoiceShared.js"; export { DEFAULT_PRINT_SETTINGS } from "../print/printSettings.js";', resolveDir: here, loader: "js" },
  bundle: true, format: "esm", platform: "node", outfile: outFile, logLevel: "silent", loader: { ".js": "jsx", ".jsx": "jsx", ".png": "dataurl", ".jpg": "dataurl", ".svg": "dataurl", ".css": "empty" }, jsx: "automatic",
  external: ["firebase", "firebase/*"],
});
const { generateSalesInvoiceHTML, DEFAULT_PRINT_SETTINGS } = await import(pathToFileURL(outFile).href);
test.after(() => rmSync(outDir, { recursive: true, force: true }));

// a UAE shop whose sign-up left "Bangladesh" as the country name
const shop = { companyName: "Gulf Parts", companyNameAr: "قطع غيار الخليج", area: "Industrial Area 4, Sharjah", addressAr: "المنطقة الصناعية 4، الشارقة", country: "AE", countryName: "Bangladesh", mobile: "+971 6 543 2100", email: "sales@gulfparts.ae", trnNumber: "100000000000003" };
const TERMS = "1. RETURN POLICY: Within 7 days with the original invoice.\n2. ELECTRICAL ITEMS: No warranty.";
const line = (i) => ({ productId: `p${i}`, code: `SP-${1001 + i}`, brand: "Bosch", name: `Brake Pad ${i + 1}`, qty: 2, unit: "Pcs", unitPrice: 50, discountPerc: 0, discountFlat: 0, vatPerc: 5 });
const bill = (n, x = {}) => ({
  invoiceNo: "SI-0148", invoiceType: "tax", status: "confirmed", invoiceDate: "2026-12-19", customerName: "Al Noor Garage", customerAddress: "Al Jurf, Ajman",
  customerMobile: "+971 55 111 2222", customerTrn: "100000000000011", paymentMethod: "cash", vehicleNo: "SHJ 3 45821", refNo: "LPO-77", salesmanName: "Rahim", createdByName: "Admin",
  note: "Deliver to bay 2.", items: Array.from({ length: n }, (_, i) => line(i)), amountPaid: 1e9, ...x,
});
const settings = (x = {}, doc = {}) => ({ ...DEFAULT_PRINT_SETTINGS, ...x, tax: { ...DEFAULT_PRINT_SETTINGS.tax, ...doc }, retail: { ...DEFAULT_PRINT_SETTINGS.retail, ...doc } });
const html = (inv, { ps = settings(), style = {}, showCode = true, lang = "en", shopX = {} } = {}) =>
  generateSalesInvoiceHTML(inv, { ...shop, ...shopX }, lang, showCode, true, { settings: ps, style: { template: "pro", fontScale: 100, showSignatures: true, footerText: TERMS, ...style }, noLayout: true });
const sheets = (h) => (h.match(/<div class="invoice tx/g) || []).length;
const rowsOf = (h) => [...h.matchAll(/<table class="items">[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/g)].map((m) => (m[1].match(/<tr/g) || []).length);
const emptyRows = (h) => (h.match(/class="tx-empty"/g) || []).length;

test("1 item: one A4 sheet with 20 numbered rows, the reference columns, totals, words and signatures", () => {
  const h = html(bill(1));
  assert.equal(sheets(h), 1);
  assert.deepEqual(rowsOf(h), [20]);
  assert.equal(emptyRows(h), 19);
  assert.match(h, /<td class="c n">20<\/td>/);
  for (const head of ["#", "Part No.", "Item Description", "Brand", "Unit", "Qty", "Unit Price", "VAT", "Total"]) assert.ok(h.includes(`>${head}</th>`), head);
  for (const label of ["Subtotal (Excl. VAT)", "Discount", "Taxable Amount", "VAT (5%)", "Grand Total (AED)"]) assert.ok(h.includes(`>${label}</th>`), label);
  assert.ok(h.includes("TAX INVOICE") && h.includes("فاتورة ضريبية"));
  assert.ok(h.includes("BILL TO / CUSTOMER DETAILS") && h.includes("INVOICE DETAILS"));
  assert.match(h, /In words:<\/b> UAE Dirhams One Hundred Five Only/);
  assert.ok(h.includes("Received By (Name &amp; Sign)") && h.includes("Customer Stamp") && h.includes("Authorized Signature"));
  assert.ok(h.includes("Spare Parts Tax Invoice") && h.includes("Page 1 of 1"));
  assert.ok(h.includes(">105.00<"), "grand total 100 + 5% VAT");
});

test("20 items fill page 1; the 21st goes to page 2 with the totals", () => {
  const h20 = html(bill(20));
  assert.equal(sheets(h20), 1);
  assert.deepEqual(rowsOf(h20), [20]);
  assert.equal(emptyRows(h20), 0);
  const h21 = html(bill(21));
  assert.equal(sheets(h21), 2);
  assert.deepEqual(rowsOf(h21).map((n, i) => (i === 0 ? n : n > 0)), [20, true]);
  assert.match(h21, /<td class="c n">21<\/td><td class="l">SP-1021/, "numbering runs on");
  assert.equal((h21.match(/Grand Total \(AED\)/g) || []).length, 1, "totals once, on the last page");
  assert.ok(h21.includes("Continued on next page") && h21.includes("Page 1 of 2") && h21.includes("Page 2 of 2"));
});

test("Print Settings: salesman, user, narration, VAT summary, credit period and time follow their ticks", () => {
  const on = html(bill(3, { creditDays: 30, createdAt: "2026-12-19T09:30:00" }), { ps: settings({ printVatSummary: true, printCreditPeriod: true, printTime: true }) });
  assert.ok(on.includes("Salesman / User") && on.includes("Rahim / Admin"));
  assert.ok(on.includes("Narration / Remarks:") && on.includes("Deliver to bay 2."));
  assert.ok(on.includes("VAT Summary") && on.includes("30 days"));
  assert.match(on, /2026-12-19 \d\d:\d\d/);
  const off = html(bill(3, { creditDays: 30 }), { ps: settings({ printSalesman: false, printUserName: false, printNarration: false, printVatSummary: false, printCreditPeriod: false }) });
  for (const gone of ["Salesman", "Rahim", "Admin", "Narration", "Deliver to bay 2.", "VAT Summary", "30 days"]) assert.ok(!off.includes(gone), gone);
  assert.ok(html(bill(3), { ps: settings({ printSalesman: false }) }).includes(">User:</div><div class=\"tx-v\">Admin<"), "user alone keeps its own label");
});

test("hide code / brand, hide VAT column, discount and round off switches", () => {
  const noCode = html(bill(2), { showCode: false });
  assert.ok(!noCode.includes(">Part No.</th>") && !noCode.includes(">Brand</th>") && !noCode.includes("SP-1001"));
  const noVat = html(bill(2), { ps: settings({}, { hideVatDiscCols: true }) });
  assert.ok(!noVat.includes(">VAT</th>") && noVat.includes(">Total</th>"));
  const disc = bill(2, { roundOff: 0.25, items: [{ ...line(0), discountPerc: 10 }, line(1)] });
  const shown = html(disc);
  assert.ok(shown.includes(">Discount</th>") && shown.includes(">Round Off</th>") && shown.includes(">Disc: 10%</div>"));
  const hidden = html(disc, { ps: settings({}, { printDiscount: false, printRoundOff: false }) });
  assert.ok(!hidden.includes(">Discount</th>") && !hidden.includes(">Round Off</th>"));
});

test("a credit bill keeps paid and balance due; a bill paid in full prints as the reference", () => {
  assert.ok(!html(bill(1)).includes("Balance Due"));
  const credit = html(bill(1, { amountPaid: 40, paymentMethod: "credit" }));
  assert.ok(credit.includes(">Paid</th><td>40.00<") && credit.includes(">Balance Due</th><td>65.00<"));
});

test("shop header: area and the current country (no sign-up leftover), Tel | Email, TRN; Arabic block", () => {
  const h = html(bill(1));
  assert.ok(h.includes("Industrial Area 4, Sharjah, UAE") && !/bangladesh/i.test(h));
  assert.ok(h.includes("Tel: +971 6 543 2100 | Email: sales@gulfparts.ae") && h.includes("TRN: 100000000000003"));
  assert.ok(h.includes("قطع غيار الخليج") && h.includes("المنطقة الصناعية 4، الشارقة") && h.includes("هاتف"));
});

test("terms come from Print Design; none set, none printed", () => {
  const h = html(bill(1));
  assert.ok(h.includes("TERMS &amp; CONDITIONS") && h.includes("<b>RETURN POLICY:</b>") && h.includes("No warranty."));
  assert.ok(!/BATTERY/i.test(h));
  const none = html(bill(1), { style: { footerText: "" } });
  assert.ok(!none.includes("TERMS &amp; CONDITIONS") && none.includes("THANK YOU FOR YOUR BUSINESS!"));
});

test("Arabic only where the shop has it: English-only shops and Bangla prints carry none", () => {
  const en = html(bill(1), { shopX: { invoiceArabic: "en" } });
  assert.ok(!en.includes("فاتورة ضريبية") && !en.includes("قطع غيار الخليج"));
  const noArName = html(bill(1, { items: [{ ...line(0), nameAr: "" }] }), { shopX: { companyNameAr: "", addressAr: "" } });
  assert.ok(noArName.includes("فاتورة ضريبية"), "a UAE shop still prints the Arabic title");
  assert.ok(!noArName.includes('class="tx-ar-name"'), "no Arabic company name is made up");
  const bn = html(bill(1), { lang: "bn" });
  assert.ok(!/[\u0600-\u06ff]/.test(bn.replace(/<style>[\s\S]*?<\/style>/, "")) && bn.includes("কর ইনভয়েস") && bn.includes("পৃষ্ঠা 1 / 1"));
});

test("retail bill: same layout without VAT; draft stamp; copies; full page off", () => {
  const retail = html(bill(2, { invoiceType: "regular" }));
  assert.ok(retail.includes("SALES INVOICE") && !retail.includes(">VAT</th>") && !retail.includes("Taxable Amount") && retail.includes(">Subtotal</th>"));
  assert.ok(html(bill(2, { status: "draft" })).includes('<div class="s4-stamp">DRAFT</div>'));
  assert.equal(sheets(html(bill(2), { ps: settings({}, { copies: 2 }) })), 2);
  assert.equal(emptyRows(html(bill(2), { ps: settings({}, { fullPage: false }) })), 0);
});

test("thermal rolls, small paper, quotations and delivery notes keep their own print", () => {
  assert.equal(sheets(html(bill(2), { ps: settings({}, { paper: "80mm" }) })), 0);
  assert.equal(sheets(html(bill(2), { ps: settings({}, { paper: "A5" }) })), 0);
  assert.equal(sheets(html(bill(2, { docKind: "quotation", invoiceType: "regular" }))), 0);
  assert.equal(sheets(html(bill(2, { invoiceType: "delivery" }))), 0);
  assert.equal(sheets(html(bill(2), { ps: settings({}, { paper: "letter" }) })), 1);
});

test("rows per sheet: 20 on A4 at normal text, fewer at larger text or with more under the rows", () => {
  const std = { everyMm: 86, lastMm: 61, contMm: 8.6 };
  assert.equal(a4InvoiceRowLimits(std).lastMax, 20);
  assert.equal(a4InvoiceRowLimits(std).contMax, 20);
  assert.equal(a4InvoiceRowLimits({ ...std, fontScale: 90 }).lastMax, 20, "never more than the reference's 20");
  assert.ok(a4InvoiceRowLimits({ ...std, fontScale: 120 }).lastMax < 20);
  assert.ok(a4InvoiceRowLimits({ ...std, lastMm: 90 }).lastMax < 20);
  assert.ok(a4InvoiceRowLimits({ ...std, pageHeightMm: 279.4 }).lastMax < 20, "Letter is shorter");
  assert.equal(a4InvoiceRowLimits({ everyMm: 400 }).lastMax, 1, "at least one line");
});

test("page split counts the paper, not only the lines", () => {
  const lim = { lastMax: 20, contMax: 20, lastRoom: 21.5, contRoom: 26 };
  assert.deepEqual(paginateA4Invoice(Array(20).fill(1), lim), [[0, 20]]);
  assert.deepEqual(paginateA4Invoice(Array(21).fill(1), lim), [[0, 20], [20, 21]]);
  assert.deepEqual(paginateA4Invoice(Array(41).fill(1), lim), [[0, 20], [20, 40], [40, 41]]);
  assert.deepEqual(paginateA4Invoice([], lim), [[0, 0]]);
  // twenty lines, ten of them two rows high: they need more paper than one sheet has
  assert.equal(paginateA4Invoice([...Array(10).fill(1), ...Array(10).fill(1.65)], lim).length, 2);
  assert.equal(a4InvoiceBlankRows(1, 1, 20, 21.5), 19);
  assert.equal(a4InvoiceBlankRows(18.6, 12, 20, 21.5), 2, "blank rows stop where the paper ends");
  assert.equal(a4InvoiceLineUnits({ name: "Brake Pad" }), 1);
  assert.ok(a4InvoiceLineUnits({ name: "x".repeat(80) }) > 1.5);
  assert.ok(a4InvoiceLineUnits({ name: "x".repeat(80) }, { descShare: 56 }) < a4InvoiceLineUnits({ name: "x".repeat(80) }), "wider column without part no. and brand");
  assert.ok(a4InvoiceLineUnits({ name: "Pad" }, { notes: 2 }) > 2);
});
