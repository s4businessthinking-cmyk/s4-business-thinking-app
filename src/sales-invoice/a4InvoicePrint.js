// Built-in A4 sales invoice (tax and retail), laid out as the owner's reference sheet: English shop header on the
// left and Arabic on the right, a title bar, customer and invoice boxes, 20 ruled item rows on every page, amount in
// words, narration, terms beside the totals, three signature lines and "Page X of Y" at the foot.
// buildSalesInvoiceHTML (salesInvoiceShared.js) calls it for a tax or retail bill on A4-height paper; quotations,
// sales orders, delivery notes, thermal rolls, small paper and custom layouts keep their own print.
// Shop and invoice text arrives escaped (siEscDeep); the terms come from Print Design and are escaped here.
import { ARABIC_PRINT_CSS, INVOICE_AR } from "../print/arabicPrint.js";
import { amountInWords, applyDesign, clampFontScale, shopHeaderExtras, statusStamp } from "../print/printDesign.js";
import { A4_PAGE_LOSS_MM, a4InvoiceBlankRows, a4InvoiceLineUnits, a4InvoiceRowLimits, paginateA4Invoice } from "../print/invoicePaging.js";
import { paperCss } from "../print/printSettings.js";
import { shopAddressLine } from "../settings/shopCountry.js";
import { freePrintName } from "../shared/freeLine.js";
import { shopOptionsOf } from "../settings/shopOptions.js";
import { billLineNotes } from "../settings/optionRules.js";
import { code128SvgMarkup } from "../product-master/code128.js";
import { countryKey } from "../reports/taxDomain.js";

const NAVY = "#1b3150";
// Print Settings "Print with Color Header" off: the same layout in near-black, for mono printers.
const INK = "#262626";
const GRID = "#c9d1db";
const TINT = "#eef2f6";
const PALE = "#f8fafc";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/**
 * Arabic on this sheet. The design prints the Arabic title and the Arabic shop block; a shop that chose English
 * only in Shop Info (invoiceArabic "en") gets none, a Bangla print never mixes in Arabic. Without a choice a UAE
 * shop prints it, any other shop does not.
 */
export function a4InvoiceArabicOn(shop, mode, bn) {
  if (bn) return false;
  if (mode && mode !== "en") return true;
  if (String(shop?.invoiceArabic || "").trim()) return false;
  return countryKey(shop?.country || shop?.taxSettings?.country) === "ae";
}

// Column shares of the table width (%), as on the reference sheet.
const COLS = { no: 5, part: 15, desc: 31, brand: 10, unit: 7, qty: 7, price: 9, vat: 7, total: 9 };

/** Terms text from Print Design as numbered lines; an all-capitals lead-in before a colon ("RETURN POLICY:") is bold. */
function termsLines(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const title = lines.length && /^terms?\s*(&|and)?\s*conditions?:?$/i.test(lines[0].replace(/\*/g, "")) ? lines.shift() : "";
  const thanks = lines.length && /^thank you\b/i.test(lines[lines.length - 1]) ? lines.pop() : "";
  const body = lines.map((raw) => {
    const m = raw.match(/^(\d+[.)])\s*(.*)$/);
    const textOf = m ? m[2] : raw;
    const lead = textOf.match(/^([A-Z0-9 ,&/'()-]{3,40}:)(.*)$/);
    const html = lead ? `<b>${esc(lead[1])}</b>${esc(lead[2])}` : esc(textOf);
    return { no: m ? m[1] : "", html, length: textOf.length };
  });
  return { title, thanks, body };
}

/**
 * c: everything buildSalesInvoiceHTML already worked out for this bill -
 * { invoice, shop, ps, ds, bn, tax, arabic, arMode, showCode, colorPrint, style, cur, totals, payLabel, timeText,
 *   userName, showNote, customerBalance, fxNote, pageHeightMm, calcLine, fmt }
 */
export function a4InvoiceHTML(c) {
  const { invoice, shop, ps, ds, bn, tax, arabic, arMode, style = {}, cur, totals: t, fmt, calcLine } = c;
  const ink = c.colorPrint ? (style.accent && !/^#0{3}(0{3})?$/i.test(style.accent) ? style.accent : NAVY) : INK;
  const L = (en, bnText, key) => {
    if (bn) return bnText;
    if (arMode === "ar" && INVOICE_AR[key]) return `<span class="ar" dir="rtl" lang="ar">${INVOICE_AR[key]}</span>`;
    return en;
  };
  // An Arabic name follows the English one on the same line, as the reference keeps every row one line high.
  const withAr = (en, ar) => (arabic && String(ar || "").trim() ? `${en}<span class="tx-ar-in" dir="rtl" lang="ar">${ar}</span>` : en);
  const items = invoice.items || [];
  const printOpts = shopOptionsOf(shop);

  // ── columns ──
  const showPart = !!c.showCode && !invoice.hideCodeInPrint;
  const showVat = tax && !ds.hideVatDiscCols;
  const cols = [
    ["no", "#", "c"],
    ...(showPart ? [["part", L("Part No.", "পার্ট নং", "partNo"), "l"]] : []),
    ["desc", L("Item Description", "পণ্যের বিবরণ", "itemDescription"), "l"],
    ...(showPart ? [["brand", L("Brand", "ব্র্যান্ড", "brand"), "l"]] : []),
    ["unit", L("Unit", "একক", "unit"), "c"],
    ["qty", L("Qty", "পরিমাণ", "qty"), "c"],
    ["price", L("Unit Price", "একক মূল্য", "unitPrice"), "r"],
    ...(showVat ? [["vat", "VAT", "r"]] : []),
    ["total", L("Total", "মোট", "total"), "r"],
  ];
  // Larger text: amounts keep one line, so their columns widen and the description gives up the room.
  const grow = Math.max(0, clampFontScale(style.fontScale) / 100 - 1);
  const share = (k) => COLS[k] + (k === "price" || k === "total" ? 10 : k === "vat" || k === "qty" || k === "unit" ? 5 : 0) * grow;
  const descShare = 100 - cols.filter(([k]) => k !== "desc").reduce((s, [k]) => s + share(k), 0);
  const colgroup = `<colgroup>${cols.map(([k]) => `<col style="width:${Math.round((k === "desc" ? descShare : share(k)) * 10) / 10}%">`).join("")}</colgroup>`;
  const thead = `<thead><tr>${cols.map(([k, label]) => `<th class="${k === "desc" || k === "part" || k === "brand" ? "l" : k === "no" ? "c" : "c"}">${label}</th>`).join("")}</tr></thead>`;

  const lineOf = (raw) => {
    const it = freePrintName(raw);
    const { gross, disc, vat, total } = calcLine(it, tax);
    const notes = billLineNotes(it, invoice, printOpts, { delivery: false, bn });
    // Unit Price x Qty and Total differ by the line discount: it is printed under the description so the line adds up.
    if (disc > 0.004) notes.push(`${bn ? "ছাড়" : "Disc"}: ${Number(it.discountPerc) > 0 ? `${it.discountPerc}%` : fmt(disc)}`);
    return { it, gross, vat, total, notes };
  };
  const lines = items.map(lineOf);
  const units = items.map((raw, i) => a4InvoiceLineUnits(raw, { descShare, notes: lines[i].notes.length, arabic, fontScale: style.fontScale }));
  const rowHtml = (ln, n) => {
    const { it, vat, total, notes } = ln;
    const cell = {
      no: `<td class="c n">${n}</td>`,
      part: `<td class="l">${it.code || ""}</td>`,
      desc: `<td class="l d">${withAr(it.name || "", it.nameAr)}${notes.map((x) => `<div class="tx-note">${x}</div>`).join("")}</td>`,
      brand: `<td class="l">${it.brand || ""}</td>`,
      unit: `<td class="c">${it.unit || ""}</td>`,
      qty: `<td class="c">${it.qty ?? ""}</td>`,
      price: `<td class="r">${fmt(it.unitPrice)}</td>`,
      vat: `<td class="r">${fmt(vat)}</td>`,
      total: `<td class="r b">${fmt(total)}</td>`,
    };
    return `<tr>${cols.map(([k]) => cell[k]).join("")}</tr>`;
  };
  const emptyRow = (n) => `<tr class="tx-empty"><td class="c n">${n}</td>${"<td></td>".repeat(cols.length - 1)}</tr>`;

  // ── header ──
  const trn = shop?.trnNumber || "";
  const telMail = [shop?.mobile ? `Tel: ${shop.mobile}` : "", shop?.email ? `Email: ${shop.email}` : ""].filter(Boolean).join(" | ");
  const extras = shopHeaderExtras(shop, { bn });
  const address = shopAddressLine(shop);
  const enLines = [
    `<div class="shop-name">${shop?.companyName || "Shop"}</div>`,
    extras.entityGroup,
    address ? `<div class="shop-sub">${address}</div>` : "",
    telMail ? `<div class="shop-sub">${telMail}</div>` : "",
    shop?.fax ? `<div class="shop-sub">Fax: ${shop.fax}</div>` : "",
    tax && trn ? `<div class="shop-sub">TRN: ${trn}</div>` : "",
    tax && shop?.vatNumber && shop.vatNumber !== trn ? `<div class="shop-sub">VAT: ${shop.vatNumber}</div>` : "",
  ].filter(Boolean);
  const arLines = arabic ? [
    shop?.companyNameAr ? `<div class="tx-ar-name">${shop.companyNameAr}</div>` : "",
    shop?.addressAr ? `<div class="shop-sub">${shop.addressAr}</div>` : "",
    shop?.mobile ? `<div class="shop-sub">${INVOICE_AR.phone}: <bdi class="tx-ltr" dir="ltr">${shop.mobile}</bdi></div>` : "",
    tax && trn ? `<div class="shop-sub">${INVOICE_AR.trn}: <bdi class="tx-ltr" dir="ltr">${trn}</bdi></div>` : "",
  ].filter(Boolean) : [];
  const header = `<div class="hdr"><div class="shop-block">${enLines.join("")}</div>${arLines.length ? `<div class="tx-ar" dir="rtl" lang="ar">${arLines.join("")}</div>` : ""}</div>`;

  const titleEn = tax ? (bn ? "কর ইনভয়েস" : "TAX INVOICE") : (bn ? "বিক্রয় ইনভয়েস" : "SALES INVOICE");
  const titleAr = arabic ? INVOICE_AR[tax ? "taxInvoice" : "salesInvoice"] : "";
  const barcode = printOpts.printBillBarcode && invoice.invoiceNo
    ? `<div class="bill-barcode" style="line-height:0">${code128SvgMarkup(String(invoice.invoiceNo), { moduleWidth: 1, height: 22, fontSize: 0 })}</div>` : "";
  const titleBar = `<div class="tx-title"><div class="tx-title-en">${titleEn}</div>${barcode}<div class="tx-title-ar" dir="rtl" lang="ar">${titleAr}</div></div>`;

  // ── boxes ──
  const kv = (k, v) => [k, v];
  const kvHtml = (rows) => rows.map(([k, v]) => `<div class="tx-k">${k}:</div><div class="tx-v">${v || "—"}</div>`).join("");
  const custRows = [
    kv(L("Customer Name", "কাস্টমারের নাম", "customerName"), withAr(invoice.customerName || "—", invoice.customerNameAr)),
    kv(L("Address", "ঠিকানা", "address"), withAr(invoice.customerAddress || "", invoice.customerAddressAr)),
    kv(L("Phone", "ফোন", "phone"), invoice.customerMobile),
    tax ? kv(L("Customer TRN", "কাস্টমারের TRN", "trn"), invoice.customerTrn) : "",
  ].filter(Boolean);
  const creditDays = Number(invoice.creditDays) || 0;
  const payTerms = [c.payLabel, ps.printCreditPeriod && creditDays > 0 ? `${creditDays} ${bn ? "দিন" : "days"}` : ""].filter(Boolean).join(" · ");
  const detailRows = [
    kv(L("Invoice No.", "ইনভয়েস নং", "invoiceNo"), invoice.invoiceNo),
    kv(L("Invoice Date", "তারিখ", "invoiceDate"), `${invoice.invoiceDate || ""}${c.timeText ? ` ${c.timeText}` : ""}`),
    kv(L("Payment Terms", "পেমেন্ট", "paymentTerms"), payTerms),
    kv(L("Vehicle / LPO", "গাড়ি / LPO", "vehicleLpo"), [invoice.vehicleNo, invoice.refNo].filter(Boolean).join(" / ")),
    ps.printCreditPeriod && invoice.dueDate ? kv(bn ? "শেষ তারিখ" : "Due Date", invoice.dueDate) : "",
    // Salesman and user share one line, so the box stays close to the reference's four.
    (() => {
      const who = [ps.printSalesman && invoice.salesmanName ? [bn ? "বিক্রেতা" : "Salesman", invoice.salesmanName] : null, c.userName ? [L("User", "ইউজার", "user"), c.userName] : null].filter(Boolean);
      return who.length ? kv(who.map((x) => x[0]).join(" / "), who.map((x) => x[1]).join(" / ")) : "";
    })(),
    invoice.deliveryNoteNo ? kv(bn ? "ডেলিভারি নোট নং" : "Delivery Note No.", invoice.deliveryNoteNo) : "",
    invoice.quotationNo ? kv(bn ? "কোটেশন" : "Quotation", invoice.quotationNo) : "",
    invoice.salesOrderNo ? kv(bn ? "সেলস অর্ডার" : "Sales Order", invoice.salesOrderNo) : "",
    invoice.jobOrderNo ? kv(bn ? "জব কার্ড" : "Job Card", invoice.jobOrderNo) : "",
  ].filter(Boolean);
  const boxes = `<div class="tx-boxes"><div class="tx-box"><div class="tx-box-h">${L("BILL TO / CUSTOMER DETAILS", "বিল টু / কাস্টমারের তথ্য", "billTo")}</div><div class="tx-kv">${kvHtml(custRows)}</div></div><div class="tx-box"><div class="tx-box-h">${L("INVOICE DETAILS", "ইনভয়েসের তথ্য", "invoiceDetails")}</div><div class="tx-kv">${kvHtml(detailRows)}</div></div></div>`;

  // ── under the rows (last page) ──
  const money = (n, sign = "") => (sign === "-" ? `- ${fmt(Math.abs(n))}` : sign === "+" ? `${n < 0 ? "-" : "+"} ${fmt(Math.abs(n))}` : fmt(n));
  const rates = [...new Set(items.map((it) => Number(it.vatPerc) || 0).filter((r) => r > 0))];
  const discount = t.lineDisc + t.billDisc;
  const balance = t.grand - (Number(invoice.amountPaid) || 0);
  const totalRows = [
    [tax ? L("Subtotal (Excl. VAT)", "সাব-টোটাল (VAT বাদে)", "subtotalExcl") : L("Subtotal", "সাব-টোটাল", "subtotal"), money(t.sub)],
    ds.printDiscount !== false ? [L("Discount", "ছাড়", "discount"), money(discount, "-")] : null,
    tax ? [L("Taxable Amount", "করযোগ্য মূল্য", "taxable"), money(t.sub - discount)] : null,
    tax ? [`VAT${rates.length === 1 ? ` (${rates[0]}%)` : ""}`, money(t.vat)] : null,
    Math.abs(t.adjustment) > 0.004 ? [bn ? "সমন্বয়" : "Adjustment", money(t.adjustment, "+")] : null,
    ds.printRoundOff !== false && Math.abs(t.roundOff) > 0.004 ? [bn ? "রাউন্ড অফ" : "Round Off", money(t.roundOff, "+")] : null,
    t.loyaltyRedeem > 0.009 ? [bn ? "লয়্যালটি রিডিম" : "Loyalty redeem", money(t.loyaltyRedeem, "-")] : null,
  ].filter(Boolean);
  // A bill paid in full prints as the reference; a credit bill keeps what is paid and what is still due.
  const dueRows = balance > 0.009
    ? [[L("Paid", "পরিশোধিত", "paid"), money(Number(invoice.amountPaid) || 0)], [L("Balance Due", "বাকি", "balanceDue"), money(balance)]]
    : [];
  const totalsHtml = `<table class="tx-totals">${totalRows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join("")}<tr class="tx-grand"><th>${L(`Grand Total (${cur})`, `সর্বমোট (${cur})`, "grandTotal")}</th><td>${fmt(t.grand)}</td></tr>${dueRows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join("")}</table>`;

  const terms = termsLines(style.footerText);
  const thankYou = terms.thanks ? esc(terms.thanks) : (bn ? "ব্যবসার জন্য ধন্যবাদ।" : "THANK YOU FOR YOUR BUSINESS!");
  const termsHtml = `<div class="tx-terms">${terms.body.length ? `<div class="tx-terms-h">${terms.title ? esc(terms.title) : L("TERMS &amp; CONDITIONS", "শর্তাবলী", "terms")}</div><ol>${terms.body.map((x, i) => `<li><span class="tx-tno">${x.no || `${i + 1}.`}</span><span>${x.html}</span></li>`).join("")}</ol>` : ""}<div class="tx-thanks">${thankYou}</div></div>`;

  const vatSummary = ps.printVatSummary && tax ? (() => {
    const base = t.sub - t.lineDisc;
    const ratio = base > 0 ? (base - t.billDisc) / base : 1;
    const byRate = new Map();
    items.forEach((it) => {
      const r = calcLine(it, true);
      const rate = Number(it.vatPerc) || 0;
      const g = byRate.get(rate) || { base: 0, vat: 0 };
      g.base += (r.gross - r.disc) * ratio;
      g.vat += r.vat * ratio;
      byRate.set(rate, g);
    });
    if (!byRate.size) return { html: "", rows: 0 };
    const rows = [...byRate.entries()].sort((a, b) => a[0] - b[0]);
    return {
      rows: rows.length,
      html: `<table class="tx-vatsum"><thead><tr><th>${bn ? "VAT সারাংশ" : "VAT Summary"}</th><th>${bn ? "করযোগ্য" : "Taxable"}</th><th>VAT</th><th>${bn ? "মোট" : "Total"}</th></tr></thead><tbody>${rows.map(([r, g]) => `<tr><td>${r}%</td><td>${fmt(g.base)}</td><td>${fmt(g.vat)}</td><td>${fmt(g.base + g.vat)}</td></tr>`).join("")}</tbody></table>`,
    };
  })() : { html: "", rows: 0 };
  const custBalance = Number(c.customerBalance) || 0;
  const balanceHtml = ps.printCustomerBalance && invoice.customerName && custBalance > 0.01
    ? `<div class="tx-strip tx-split"><b>${bn ? "কাস্টমারের মোট বাকি (সব বিল)" : "Customer's total balance (all bills)"}</b><b>${fmt(custBalance)}</b></div>` : "";
  const fxHtml = c.fxNote ? `<div class="tx-strip">${bn ? "বিনিময় হার" : "Exchange rate"}: ${c.fxNote.rate} &middot; ${bn ? "মোট" : "Total"} ${c.fxNote.total}${tax ? ` &middot; VAT ${c.fxNote.vat}` : ""}</div>` : "";
  const note = c.showNote && invoice.note ? String(invoice.note) : "";
  const lastBlock = `<div class="tx-under"><div class="tx-strip"><b>${L("In words", "কথায়", "amountInWords")}:</b> ${amountInWords(t.grand, cur)}</div>${note ? `<div class="tx-strip tx-joined"><b>${L("Narration / Remarks", "নোট / মন্তব্য", "narration")}:</b> ${note.replace(/\n/g, "<br>")}</div>` : ""}${balanceHtml}${fxHtml}${vatSummary.html}<div class="tx-bottom">${termsHtml}${totalsHtml}</div><div class="sigs tx-sigs"><div>${L("Received By (Name &amp; Sign)", "গ্রহণকারী (নাম ও স্বাক্ষর)", "receivedBy")}</div><div>${L("Customer Stamp", "কাস্টমারের সিল", "customerStamp")}</div><div>${L("Authorized Signature", "অনুমোদনকারী স্বাক্ষর", "authorizedSignature")}</div></div></div>`;

  // ── paging ── heights in mm at 100% text, from this file's CSS (measured on printed sheets). Larger text keeps the
  // page width, so every block is narrower in its own terms (w / z) and its lines wrap sooner.
  const z = clampFontScale(style.fontScale) / 100;
  const W = 186 / z;
  const plain = (html) => String(html ?? "").replace(/<[^>]+>/g, "").replace(/&[a-z#0-9]+;/gi, "x");
  // lines a text takes at mmPerChar (about 1.55 mm a character of 11 px type) in a block widthMm wide
  const wraps = (html, mmPerChar, widthMm) => Math.max(1, Math.ceil(plain(html).length * mmPerChar / Math.max(10, widthMm)));
  const headerNoteLines = String(style.headerNote || "").split(/\r?\n/).filter((x) => x.trim()).length;
  const logoMm = style.logo ? ((Number(style.logoSize) || 56) + 16) * 0.2646 : 0;
  // a logo beside the English block takes its width from it
  const sideLogoMm = style.logo && style.logoAlign !== "center" ? ((Number(style.logoSize) || 56) * 2.8 + 14) * 0.2646 : 0;
  const enWidth = Math.max(30, (arLines.length ? W * 0.56 - 4.5 : W) - sideLogoMm);
  const arWidth = W * 0.44 - 3.5;
  const enMm = 5.6 * wraps(enLines[0], 2.8, enWidth) + 3.8 * (enLines.slice(1).reduce((n, x) => n + wraps(x, 1.55, enWidth), 0) + headerNoteLines);
  const arMm = arLines.reduce((n, x, i) => n + (i === 0 && shop?.companyNameAr ? 5.9 * wraps(x, 2.6, arWidth) : 3.8 * wraps(x, 1.45, arWidth)), 0);
  const hdrMm = 3.2 + (style.logo && style.logoAlign === "center" ? logoMm + enMm : Math.max(enMm, arMm, logoMm));
  const valueWidth = W / 2 - 37.2;
  const boxLines = (rows) => rows.reduce((n, [k, v]) => n + Math.max(wraps(k, 1.62, 30), wraps(v || "-", 1.8, valueWidth)), 0);
  const boxMm = 10.6 + 4.1 * Math.max(boxLines(custRows), boxLines(detailRows));
  const everyMm = hdrMm + 12.6 + boxMm + 12 + 9.4;
  const termsWidth = W * 0.6 - 7.2;
  const termsLineCount = terms.body.reduce((n, x) => n + wraps("x".repeat(x.length + 4), 1.31, termsWidth), 0);
  const termsMm = 3.8 + (terms.body.length ? 4.2 + termsLineCount * 3.4 : 0) + 4.2 * wraps(thankYou, 1.4, termsWidth);
  const labelWidth = W * 0.4 * 0.62 - 4.8;
  const totalRowMm = ([k]) => Math.max(5.6, 4.3 * wraps(k, 1.75, labelWidth) + 0.8);
  const totalsMm = 2 + [...totalRows, ...dueRows].reduce((n, r) => n + totalRowMm(r), 0) + Math.max(7.2, 5 * wraps(`Grand Total (${cur})`, 2.05, labelWidth) + 1);
  const noteLines = note ? note.split("\n").reduce((n, x) => n + wraps(`Narration / Remarks: ${x}`, 1.62, W - 5.2), 0) : 0;
  const sigLines = Math.max(...["Received By (Name & Sign)", "Customer Stamp", "Authorized Signature"].map((x) => wraps(x, 1.75, (W - 18) / 3)));
  const lastMm = 4.4 + 3.7 * wraps(`In words: ${amountInWords(t.grand, cur)}`, 1.62, W - 5.2) + (note ? 2.4 + 3.7 * noteLines : 0)
    + (balanceHtml ? 8.2 : 0) + (fxHtml ? 4.4 + 3.7 * wraps(fxHtml, 1.62, W - 5.2) : 0)
    + (vatSummary.html ? 2 + (vatSummary.rows + 1) * 4.6 : 0) + 2 + Math.max(termsMm, totalsMm) + 9.6 + 3.9 * sigLines;
  const limits = a4InvoiceRowLimits({ fontScale: style.fontScale, pageHeightMm: c.pageHeightMm, everyMm, lastMm, contMm: 8.6 });
  const { lastMax, contMax } = limits;
  const pages = paginateA4Invoice(units, limits);
  const full = ds.fullPage !== false;
  const stamp = statusStamp(invoice.status, bn);
  const multi = pages.length > 1;
  const footLeft = tax ? (bn ? "স্পেয়ার পার্টস কর ইনভয়েস" : "Spare Parts Tax Invoice") : (bn ? "স্পেয়ার পার্টস বিক্রয় ইনভয়েস" : "Spare Parts Sales Invoice");

  let n = 0;
  const sheets = pages.map(([from, to], idx) => {
    const last = idx === pages.length - 1;
    const rows = lines.slice(from, to).map((ln) => rowHtml(ln, ++n)).join("");
    // Empty ruled rows up to the sheet's rows, numbered on, as on the reference sheet.
    const used = units.slice(from, to).reduce((s, x) => s + x, 0);
    const blanks = full ? a4InvoiceBlankRows(used, to - from, last ? lastMax : contMax, last ? limits.lastRoom : limits.contRoom) : 0;
    const empty = Array.from({ length: blanks }, () => emptyRow(++n)).join("");
    const cls = ["invoice", "tx", multi ? "paged" : "", full ? "tx-full" : ""].filter(Boolean).join(" ");
    return `<div class="${cls}">${stamp.html}${header}${titleBar}${boxes}<table class="items">${colgroup}${thead}<tbody>${rows}${empty}</tbody></table>${last ? lastBlock : `<div class="tx-cont">${bn ? `পরের পৃষ্ঠায় চলবে — মোট পৃষ্ঠা ${pages.length}-এ` : `Continued on next page — totals on page ${pages.length}`}</div>`}<div class="tx-foot"><span>${footLeft}</span><span>${bn ? `পৃষ্ঠা ${idx + 1} / ${pages.length}` : `Page ${idx + 1} of ${pages.length}`}</span></div></div>`;
  }).join("");

  const pageH = Number(c.pageHeightMm) || 297;
  // A centred logo needs the header's top padding the design gives it; otherwise the header starts at the top.
  const hdrTop = style.logo && style.logoAlign === "center" ? "" : ".tx .hdr{padding-top:0!important}";
  const css = `@page{size:${paperCss(ds.paper)};margin:10mm 12mm 8mm}
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:Arial,'Helvetica Neue',Helvetica,'Segoe UI','Nirmala UI',sans-serif;font-size:11px;color:#1f2937;background:#fff;padding:16px}
${arabic ? ARABIC_PRINT_CSS : ""}
.invoice.tx{position:relative;display:flex;flex-direction:column;margin:0 auto;background:#fff;color:#1f2937}
${stamp.css}
.tx .hdr{display:flex;justify-content:space-between;align-items:flex-start;gap:8mm;min-height:0}
.tx .shop-block{flex:1 1 56%;min-width:0}
.tx .tx-ar{flex:1 1 44%;min-width:0;text-align:right;font-family:'Segoe UI',Tahoma,Arial,'Noto Naskh Arabic',sans-serif}
.tx-title{display:flex;justify-content:space-between;align-items:center;gap:4mm;height:8mm;margin:2.6mm 0 2mm;padding:0 3mm;background:${TINT};border-left:1.6mm solid ${ink}}
.tx-title-en,.tx-title-ar{font-size:15px;font-weight:800;color:${ink};letter-spacing:.3px;white-space:nowrap}
.tx-title-ar{font-family:'Segoe UI',Tahoma,Arial,'Noto Naskh Arabic',sans-serif;letter-spacing:0}
.tx-boxes{display:grid;grid-template-columns:1fr 1fr;gap:0;border:1px solid ${GRID}}
.tx-box{padding:1.8mm 2.6mm 2mm;min-width:0}
.tx-box+.tx-box{border-left:1px solid ${GRID}}
.tx-box-h{font-size:11px;font-weight:800;color:#1f2937;letter-spacing:.4px;padding-bottom:1.2mm;margin-bottom:1.3mm;border-bottom:1px solid ${GRID}}
.tx-kv{display:grid;grid-template-columns:30mm 1fr;column-gap:2mm;font-size:11.5px;line-height:1.35}
.tx-ltr{direction:ltr;unicode-bidi:isolate}
.tx-ar-in{margin-left:1.6mm;font-family:'Segoe UI',Tahoma,Arial,'Noto Naskh Arabic',sans-serif;unicode-bidi:isolate}
.tx-k{color:#4b5563}.tx-v{font-weight:700;color:#111;min-width:0;overflow-wrap:anywhere}
.tx table.items{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:2.5mm}
.tx table.items th.l,.tx table.items td.l{text-align:left}.tx table.items th.c,.tx table.items td.c{text-align:center}.tx table.items td.r{text-align:right}
.tx table.items td.r,.tx table.items td.c{white-space:nowrap;overflow-wrap:normal}
.tx table.items td{height:${6}mm;font-size:11px;color:#111;vertical-align:middle;overflow-wrap:anywhere}
.tx table.items td.n{color:#374151}.tx table.items td.b{font-weight:700}
.tx-note{font-size:9px;color:#4b5563;line-height:1.25}
.tx-strip{border:1px solid ${GRID};background:${PALE};padding:1.2mm 2.6mm;font-size:11.5px;color:#1f2937;margin-top:2mm}
.tx-strip.tx-joined{margin-top:0;border-top:none}
.tx-split{display:flex;justify-content:space-between}
.tx-vatsum{width:110mm;border-collapse:collapse;margin-top:2mm;font-size:10.5px}
.tx-vatsum th,.tx-vatsum td{border:1px solid ${GRID};padding:.8mm 2mm;text-align:right}
.tx-vatsum th:first-child,.tx-vatsum td:first-child{text-align:left}
.tx-vatsum th{background:${TINT};font-weight:700}
.tx-bottom{display:flex;align-items:flex-start;gap:2mm;margin-top:2mm}
.tx-terms{flex:1 1 59%;min-width:0;border:1px solid ${GRID};background:${PALE};padding:1.8mm 2.6mm;font-size:9.5px;line-height:1.35;color:#1f2937}
.tx-terms-h{font-size:10px;font-weight:800;margin-bottom:.8mm}
.tx-terms ol{list-style:none}.tx-terms li{display:flex;gap:1.2mm}.tx-tno{flex:0 0 auto}
.tx-thanks{font-weight:800;margin-top:.8mm;text-transform:uppercase}
.tx-totals{flex:0 0 40%;width:40%;border-collapse:collapse;margin-top:2mm}
.tx-totals th,.tx-totals td{border:1px solid ${GRID};height:5.6mm;padding:0 2.4mm;font-size:12px}
.tx-totals th{background:${TINT};color:#374151;font-weight:700;text-align:left;width:62%}
.tx-totals td{text-align:right;font-weight:700;color:#111}
.tx-totals tr.tx-grand th,.tx-totals tr.tx-grand td{background:${ink};color:#fff;border-color:${ink};height:7mm;font-size:14px;font-weight:800}
.tx-cont{margin-top:2mm;padding:1.4mm 2.6mm;border:1px dashed ${GRID};font-size:11.5px;font-weight:700;text-align:right;color:#374151}
.tx-foot{display:flex;justify-content:space-between;padding-top:6mm;margin-top:auto;font-size:11px;color:#6b7280}
@media screen{.invoice.tx{max-width:210mm;padding:10mm 12mm 8mm;outline:1px solid #d1d5db}.invoice.tx.tx-full{min-height:calc(${pageH}mm / var(--s4-zoom, 1))}.invoice.tx+.invoice.tx{margin-top:6mm}}
@media print{html,body{height:auto!important;padding:0!important}.no-print{display:none!important}.invoice.tx{max-width:100%!important;padding:0!important}.invoice.tx.tx-full{min-height:calc(${Math.round((pageH - A4_PAGE_LOSS_MM) * 10) / 10}mm / var(--s4-zoom, 1))!important}.tx-under,.tx-bottom,.tx-sigs{break-inside:avoid;page-break-inside:avoid}.tx table.items tr{break-inside:avoid;page-break-inside:avoid}th,td,.tx-title,.tx-strip,.tx-terms{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
${ds.preprinted ? ".tx .hdr{visibility:hidden}" : ""}`;
  // The Print Design templates restyle .hdr, table cells, .sigs and the sheet border with !important; this sheet keeps
  // its own look under every template (logo, header note, text size and the signature switch still apply).
  const keep = `${hdrTop}
.invoice.tx{border:none!important;overflow:visible!important}
.tx .hdr{background:#fff!important;border:none!important;border-bottom:.9mm solid ${ink}!important;padding-left:0!important;padding-right:0!important;padding-bottom:2.2mm!important}
.tx .hdr,.tx .hdr *{color:#374151!important}
.tx .hdr .shop-name,.tx .hdr .tx-ar-name{color:${ink}!important;font-size:18px!important;font-weight:800!important;letter-spacing:.2px!important;line-height:1.2!important}
.tx .hdr .shop-sub{font-size:11px!important;line-height:1.3!important;margin-top:.2mm!important;opacity:1!important}
.tx table.items th{background:${ink}!important;color:#fff!important;border:1px solid ${ink}!important;font-size:12px!important;font-weight:700!important;padding:1mm 1.6mm!important;height:9.5mm;vertical-align:middle;letter-spacing:0!important;text-transform:none!important}
.tx table.items td{border:1px solid ${GRID}!important;padding:.6mm 1.6mm!important}
.tx tbody tr:nth-child(even){background:#fff!important}
.tx table.tx-totals th,.tx table.tx-totals td,.tx table.tx-vatsum th,.tx table.tx-vatsum td{border:1px solid ${GRID}!important;font-size:inherit}
.tx table.tx-totals th,.tx table.tx-totals td{font-size:12px!important;padding:0 2.4mm!important}
.tx table.tx-totals tr.tx-grand th,.tx table.tx-totals tr.tx-grand td{border-color:${ink}!important;font-size:14px!important}
.tx table.tx-vatsum th,.tx table.tx-vatsum td{font-size:10.5px!important;padding:.8mm 2mm!important}
.tx .sigs.tx-sigs{display:grid;grid-template-columns:repeat(3,1fr);gap:7mm!important;margin-top:8mm!important;padding:0 2mm!important;border:none!important;font-size:11.5px;font-weight:700;color:#1f2937;text-align:center}
.tx .tx-sigs>div{border-top:1px solid #111;padding-top:1.6mm}`;
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${titleEn} - ${invoice.invoiceNo || ""}</title>
<style>
${css}
</style></head><body>
<div class="no-print" style="text-align:center;margin-bottom:14px">
  <button onclick="window.print()" style="padding:10px 28px;background:#111;color:#fff;border:none;font-size:14px;font-weight:700;cursor:pointer;margin-right:8px">${bn ? "প্রিন্ট / PDF" : "Print / PDF"}</button>
  <button onclick="window.close()" style="padding:10px 20px;background:#e5e7eb;color:#374151;border:none;font-size:14px;font-weight:700;cursor:pointer">${bn ? "বন্ধ করুন" : "Close"}</button>
</div>
${sheets}
</body></html>`;
  const doc = applyDesign(html, "invoice", style);
  // after the template CSS, so it wins where both use !important
  const out = doc.replace(/<\/style>(?![\s\S]*<\/style>)/, `${keep}</style>`);
  return { html: out, pages: pages.length };
}
