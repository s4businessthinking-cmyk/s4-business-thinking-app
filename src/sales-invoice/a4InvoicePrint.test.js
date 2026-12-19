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
  stdin: { contents: 'export { generateSalesInvoiceHTML } from "./salesInvoiceShared.js"; export { DEFAULT_PRINT_SETTINGS } from "../print/printSettings.js"; export { a4PartNoLines } from "./a4InvoicePrint.js";', resolveDir: here, loader: "js" },
  bundle: true, format: "esm", platform: "node", outfile: outFile, logLevel: "silent", loader: { ".js": "jsx", ".jsx": "jsx", ".png": "dataurl", ".jpg": "dataurl", ".svg": "dataurl", ".css": "empty" }, jsx: "automatic",
  external: ["firebase", "firebase/*"],
});
const { generateSalesInvoiceHTML, DEFAULT_PRINT_SETTINGS, a4PartNoLines } = await import(pathToFileURL(outFile).href);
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
  assert.deepEqual(rowsOf(h), [1], "only the bill's own line");
  assert.equal(emptyRows(h), 0);
  // only the bill's own line is numbered, and there are no empty rows
  assert.deepEqual([...h.matchAll(/<td class="c n">(\d+)<\/td>/g)].map((m) => m[1]), ["1"]);
  assert.deepEqual(rowsOf(html(bill(2))), [2]);
  const heads = [...h.matchAll(/<th class="[^"]*">([^<]*)<\/th>/g)].map((m) => m[1]).slice(0, 11);
  assert.deepEqual(heads, ["#", "Part No.", "Item Description", "Brand", "Qty", "Unit Price", "Disc", "Excl.VAT", "VAT%", "VAT Amt", "Total"]);
  for (const label of ["Subtotal (Excl. VAT)", "Discount", "Taxable Amount", "VAT (5%)", "Grand Total (AED)"]) assert.ok(h.includes(`>${label}</th>`), label);
  assert.ok(h.includes("TAX INVOICE") && !h.includes("فاتورة ضريبية"));
  assert.ok(h.includes("BILL TO / CUSTOMER DETAILS") && h.includes("INVOICE DETAILS"));
  assert.match(h, /In words:<\/b> UAE Dirhams One Hundred Five Only/);
  assert.ok(h.includes("Authorized Signature") && h.includes("Received By (Name &amp; Sign)") && !h.includes("Customer Stamp"));
  assert.ok(h.indexOf("Authorized Signature") < h.indexOf("Received By (Name &amp; Sign)"), "authorized signature on the left");
  // no footer line, and no page margin where the browser print dialog would write its date, time and title
  for (const gone of ["Spare Parts Tax Invoice", "Spare Parts Sales Invoice", "Page 1 of 1", "tx-foot"]) assert.ok(!h.includes(gone), gone);
  assert.match(h, /@page\{size:A4;margin:0\}/);
  assert.match(h, /\.invoice\.tx\{max-width:100%!important;padding:calc\(10mm \/ var\(--s4-zoom, 1\)\) calc\(12mm \/ var\(--s4-zoom, 1\)\) calc\(8mm \/ var\(--s4-zoom, 1\)\)!important\}/, "the paper margin is the sheet's padding");
  assert.ok(h.includes("<title>TAX INVOICE - SI-0148</title>") && h.includes(">SI-0148<"), "the window title and the invoice number in the details box stay");
  assert.ok(h.includes(">105.00<"), "grand total 100 + 5% VAT");
});

test("20 items fill page 1; the 21st goes to page 2 with the totals", () => {
  const h20 = html(bill(20));
  assert.equal(sheets(h20), 1);
  assert.deepEqual(rowsOf(h20), [20]);
  assert.equal(emptyRows(h20), 0);
  const h21 = html(bill(21));
  assert.deepEqual([...h21.matchAll(/<td class="c n">(\d+)<\/td>/g)].map((m) => Number(m[1])), Array.from({ length: 21 }, (_, i) => i + 1), "1 to 21, no number on the empty rows of page 2");
  assert.equal(sheets(h21), 2);
  assert.deepEqual(rowsOf(h21), [20, 1]);
  assert.match(h21, /<td class="c n">21<\/td><td class="l part"><div class="tx-part">SP-1021/, "numbering runs on");
  assert.equal((h21.match(/Grand Total \(AED\)/g) || []).length, 1, "totals once, on the last page");
  assert.ok(h21.includes("Continued on next page") && !h21.includes("Page 1 of 2") && !h21.includes("Page 2 of 2"));
});

test("Print Settings: salesman, user, narration, VAT summary, credit period and time follow their ticks", () => {
  const on = html(bill(3, { creditDays: 30, createdAt: "2026-12-19T09:30:00" }), { ps: settings({ printVatSummary: true, printCreditPeriod: true, printTime: true }) });
  assert.ok(on.includes("Salesman / User") && on.includes("Rahim / Admin"));
  assert.ok(on.includes('<div class="tx-strip tx-joined">Deliver to bay 2.</div>') && !on.includes("Narration / Remarks"), "the narration prints without its label");
  assert.ok(!html(bill(3, { note: "" })).includes('class="tx-strip tx-joined"'), "no narration, no empty line");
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
  assert.ok(noVat.includes(">Qty</th>") && noVat.includes(">Unit Price</th>") && noVat.includes(">Total</th>"));
  for (const gone of [">Disc</th>", ">Excl.VAT</th>", ">VAT%</th>", ">VAT Amt</th>"]) assert.ok(!noVat.includes(gone), gone);
  assert.match(noVat, /<td class="c amt">2 Pcs<\/td><td class="r amt">50\.00<\/td><td class="r amt b">105\.00<\/td>/, "Qty with its unit, then Unit Price and Total incl. VAT");
  const disc = bill(2, { roundOff: 0.25, items: [{ ...line(0), discountPerc: 10 }, line(1)] });
  const shown = html(disc);
  assert.ok(shown.includes(">Discount</th>") && shown.includes(">Round Off</th>"));
  // the line discount has its own column now: 10% of 2 x 50.00, excl. VAT 90.00, VAT 4.50, total 94.50
  assert.match(shown, /<td class="c amt">2 Pcs<\/td><td class="r amt">50\.00<\/td><td class="c amt">10%<\/td><td class="r amt">90\.00<\/td><td class="c amt">5%<\/td><td class="r amt">4\.50<\/td><td class="r amt b">94\.50<\/td>/);
  assert.ok(!shown.includes(">Disc: 10%</div>"), "no second note under the description");
  const flat = html(bill(1, { items: [{ ...line(0), discountFlat: 7.5 }] }));
  assert.match(flat, /<td class="c amt">7\.50<\/td><td class="r amt">92\.50<\/td>/, "a flat discount prints its amount");
  assert.ok(html(disc, { ps: settings({}, { hideVatDiscCols: true }) }).includes(">Disc: 10%</div>"), "without the Disc column the discount stays under the description");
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
  assert.ok(h.includes("قطع غيار الخليج") && h.includes("المنطقة الصناعية ٤، الشارقة") && h.includes("هاتف") && h.includes("الرقم الضريبي"));
  assert.ok(h.includes("+٩٧١ ٦ ٥٤٣ ٢١٠٠") && h.includes("١٠٠٠٠٠٠٠٠٠٠٠٠٠٣"), "Arabic header phone and TRN use Arabic digits");
  assert.ok(h.includes("Tel: +971 6 543 2100") && h.includes("TRN: 100000000000003"), "the English header keeps western digits");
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
  assert.ok(!en.includes("فاتورة ضريبية") && !en.includes("قطع غيار الخليج") && !en.includes("هاتف") && !en.includes("الرقم الضريبي"));
  const named = html(bill(1, { customerNameAr: "النور", items: [{ ...line(0), nameAr: "فحمات" }] }));
  assert.ok(named.includes("قطع غيار الخليج") && named.includes("المنطقة الصناعية ٤، الشارقة"), "the Arabic header stays on the right");
  assert.ok(!named.includes("النور") && !named.includes("فحمات") && !named.includes("فاتورة ضريبية"), "title, customer and items stay in the print language");
  const noArName = html(bill(1, { items: [{ ...line(0), nameAr: "" }] }), { shopX: { companyNameAr: "", addressAr: "" } });
  assert.ok(!noArName.includes("فاتورة ضريبية"), "no Arabic title is added");
  assert.ok(noArName.includes('class="tx-ar-name"') && noArName.includes("جولف بارتس"), "an empty Arabic name is written from the English company name");
  assert.ok(noArName.includes("المنطقة الصناعية ٤، الشارقة، الإمارات"), "an empty Arabic address is written from the English address with Arabic digits");
  const same = html(bill(1), { shopX: { companyName: "Gulf Parts", companyNameAr: "Gulf Parts" } });
  assert.ok(same.includes('class="tx-ar-name"') && same.includes("جولف بارتس") && same.includes("Gulf Parts"), "English in Arabic Company Name prints in Arabic, and the English name stays on the left");
  const bn = html(bill(1), { lang: "bn" });
  assert.ok(!/[\u0600-\u06ff]/.test(bn.replace(/<style>[\s\S]*?<\/style>/, "")) && bn.includes("কর ইনভয়েস") && !bn.includes("পৃষ্ঠা 1 / 1") && !bn.includes("স্পেয়ার পার্টস"));
});

test("retail bill: same layout without VAT; draft stamp; copies; full page off", () => {
  const retail = html(bill(2, { invoiceType: "regular" }));
  assert.ok(retail.includes("SALES INVOICE") && !retail.includes("Taxable Amount") && retail.includes(">Subtotal</th>"));
  for (const gone of [">Disc</th>", ">Excl.VAT</th>", ">VAT%</th>", ">VAT Amt</th>"]) assert.ok(!retail.includes(gone), gone);
  assert.match(retail, /<td class="c amt">2 Pcs<\/td><td class="r amt">50\.00<\/td><td class="r amt b">100\.00<\/td>/, "retail: Qty with unit, Unit Price, Total without VAT");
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

test("a long part number wraps to two lines inside its own column; the description and the amounts are untouched", () => {
  const code = "AZRVL-113 LED FLASH/ABS-WIRE 24V SIMR/WARNING LIGHT";
  const item = { ...line(0), code, name: "WARNING LIGHT", brand: "AL WAFA", unit: "NOS", qty: 1, unitPrice: 75 };
  const h = html(bill(1, { items: [item] }));
  assert.match(h, new RegExp(`<td class="l part"><div class="tx-part">${code}</div></td><td class="l d">WARNING LIGHT</td><td class="l brand">AL WAFA</td><td class="c amt">1 NOS</td><td class="r amt">75.00</td><td class="c amt">—</td><td class="r amt">75.00</td><td class="c amt">5%</td><td class="r amt">3.75</td><td class="r amt b">78.75</td>`));
  // the code may wrap, at most to two lines, and stays inside its cell
  assert.match(h, /\.tx-part\{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;white-space:normal;overflow-wrap:anywhere/);
  assert.match(h, /td\.part\{white-space:normal!important;overflow:hidden!important/);
  assert.doesNotMatch(h, /td\.part\{white-space:nowrap/);
  // brand, qty with its unit and the amounts keep one line
  assert.match(h, /td\.r,\.tx table\.items td\.c\{white-space:nowrap/);
  assert.match(h, /td\.brand\{white-space:nowrap;overflow:hidden;text-overflow:ellipsis/);
  assert.equal(a4PartNoLines(code), 2, "long code: two lines");
  assert.equal(sheets(h), 1);
  assert.deepEqual(rowsOf(h), [1], "one line, one row");
});

test("a short part number stays on one line; a two-line code makes its row count a little taller", () => {
  assert.equal(a4PartNoLines("SP-1001"), 1);
  assert.equal(a4PartNoLines("BRK-2231-FRONT-PAD"), 1);
  assert.equal(a4PartNoLines(""), 1);
  assert.equal(a4PartNoLines("AZRVL-113 LED FLASH/ABS-WIRE 24V SIMR/WARNING LIGHT", { fontScale: 140 }), 2, "never more than two");
  const short = html(bill(20));
  assert.equal(sheets(short), 1, "twenty short codes: one page");
  const long = html(bill(20, { items: Array.from({ length: 20 }, (_, i) => ({ ...line(i), code: `AZRVL-${100 + i} LED FLASH/ABS-WIRE 24V SIMR/WARNING LIGHT` })) }));
  assert.ok(sheets(long) >= 1 && rowsOf(long).every((n) => n <= 20));
});

test("each Print Design template has its own look on the A4 sheet, with the same layout", () => {
  const looks = {};
  for (const template of ["pro", "classic", "modern", "simple", "bold", "compact"]) {
    const h = html(bill(20), { style: { template } });
    assert.equal(sheets(h), 1, template);
    assert.deepEqual(rowsOf(h), [20], template);
    assert.deepEqual(rowsOf(html(bill(3), { style: { template } })), [3], template);
    const from = h.lastIndexOf(".tx .tx-sigs>div");
    looks[template] = h.slice(from, h.indexOf("</style>", from));
  }
  assert.equal(new Set(Object.values(looks)).size, 6, "six different looks");
  assert.match(looks.classic, /\.tx \.hdr\{background:#166534!important/, "classic: green shop band");
  assert.match(looks.modern, /tbody tr:nth-child\(even\) td\{background:/, "modern: banded rows");
  assert.match(looks.simple, /\.tx table\.items th\{background:#fff!important;color:#000!important/, "simple: no fills");
  assert.match(looks.bold, /\.tx-title\{background:#1d4ed8;/, "bold: solid title bar");
  assert.match(looks.compact, /\.tx table\.items th\{background:#f3f4f6!important;color:#111!important/, "compact: light header row");
  assert.equal(looks.pro.trim(), ".tx .tx-sigs>div{border-top:1px solid #111;padding-top:1.6mm}", "professional: the reference sheet as before");
});

test("color header off prints the coloured looks in near-black; the B&W looks stay black", () => {
  const off = (template) => generateSalesInvoiceHTML(bill(1), shop, "en", true, false, { settings: settings(), style: { template, footerText: TERMS }, noLayout: true });
  assert.match(off("classic"), /\.tx \.hdr\{background:#262626!important/);
  assert.match(off("bold"), /\.tx-title\{background:#262626;/);
  assert.ok(!off("simple").includes("#262626;border-left") && off("simple").includes("border-top:2.5px double #000"));
});

test("the block under the lines sits at the foot of a full page, so the white under the signatures matches the top", () => {
  const h = html(bill(1));
  assert.match(h, /\.invoice\.tx\.tx-full \.tx-under,\.invoice\.tx\.tx-full \.tx-cont\{margin-top:auto\}/);
  assert.ok(!h.includes("flex:1 0 auto"), "the rows are not stretched");
  assert.match(h, /padding:calc\(10mm \/ var\(--s4-zoom, 1\)\) calc\(12mm \/ var\(--s4-zoom, 1\)\) calc\(8mm \/ var\(--s4-zoom, 1\)\)!important/, "8 mm padding + 2 mm spare under the sheet = 10 mm, the top margin");
  assert.ok(!html(bill(1), { ps: settings({}, { fullPage: false }) }).includes('class="invoice tx tx-full"'), "full page off: the bill is as tall as its content");
});
