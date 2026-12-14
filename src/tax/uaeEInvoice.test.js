import test from "node:test";
import assert from "node:assert/strict";
import { computeVat } from "../reports/taxDomain.js";
import { buildVat201 } from "../reports/vat201.js";
import { ENDPOINT_EXPORT, ENDPOINT_NOT_PARTICIPANT, countryCode, documentUuid, eInvoiceNotes, eInvoiceScope } from "./uaeEInvoice.js";
import { buildEDocument, eInvoiceDocs, eInvoiceProblems, eInvoiceRecord, eInvoiceState, eInvoiceXml, emirateCode, payloadDigest, reasonText, registerRows, vatCategory } from "./uaeEInvoice.js";

const S = "s1";
const shop = { companyName: "S4 Auto Parts LLC", trnNumber: "100123456700003", address: "Industrial Area 4", emirate: "Sharjah", country: "ae", tradeLicenseNumber: "TL-778", tradeLicenseAuthority: "Sharjah Economic Development Department" };
const customers = [
  { id: "c1", customerName: "Al Noor Garage", trnNumber: "100987654300003", address: "Al Quoz 3", emirate: "Dubai" },
  { id: "c2", customerName: "Walk-in Ahmed", address: "", emirate: "" },
  { id: "c3", customerName: "Ahmed (car owner)", address: "Al Nahda", emirate: "Sharjah", eInvoiceConsumer: true },
  { id: "c4", customerName: "Small Garage (no VAT)", address: "Musaffah M-10", emirate: "Abu Dhabi", tinNumber: "1044556677" },
  { id: "c5", customerName: "Licence Only Workshop", address: "Al Jurf", emirate: "Ajman", tradeLicenseNumber: "AJ-9911" },
  { id: "c6", customerName: "Muscat Auto LLC", address: "Ruwi Street 4", city: "Muscat", country: "OM", tradeLicenseNumber: "CR-1200456" },
];
const line = (name, qty, price, extra = {}) => { const net = qty * price - (extra.discountAmt || 0); const vat = Math.round(net * 5) / 100; return { productId: name, name, code: `C-${name}`, qty, unit: "Pcs", unitPrice: price, discountAmt: 0, vatPerc: 5, vatAmt: vat, lineTotal: net + vat, ...extra }; };
const si = (id, customerId, items, extra = {}) => {
  const vat = items.reduce((t, l) => t + l.vatAmt, 0), total = items.reduce((t, l) => t + l.lineTotal, 0);
  return { id, shopId: S, invoiceNo: id, invoiceType: "tax", invoiceDate: "2026-11-10", status: "paid", customerId, customerName: customers.find((c) => c.id === customerId)?.customerName || "", currency: "AED", items, totalVat: vat, grandTotal: total, amountPaid: total, ...extra };
};
const inv1 = si("SI-101", "c1", [line("Oil Filter", 4, 25), line("Brake Pad", 2, 150, { discountAmt: 20, vatAmt: 14, lineTotal: 294 })]);
const inv2 = si("SI-102", "c2", [line("Spark Plug", 1, 40)]);
const goodsReturn = { id: "SR-1", shopId: S, returnNo: "SR-1", returnDate: "2026-11-12", status: "confirmed", invoiceId: "SI-101", partyId: "c1", items: [{ lineIndex: 0, qty: 2 }], total: 52.5, totalVat: 2.5, subtotal: 50 };
const valueNote = { id: "SR-2", shopId: S, returnNo: "SR-2", returnDate: "2026-11-13", status: "confirmed", invoiceId: "SI-101", partyId: "c1", noteType: "value", reason: "Rate difference", items: [], total: 21, totalVat: 1, subtotal: 20 };
const today = "2026-11-25";

test("tax invoice -> PINT AE document: parties, lines, VAT breakdown, totals; Ready", () => {
  const e = buildEDocument({ kind: "invoice", doc: inv1, shop, customer: customers[0] });
  assert.deepEqual([e.typeCode, e.id, e.currency, e.flags], ["380", "SI-101", "AED", "00000000"]);
  assert.deepEqual([e.seller.trn, e.seller.tin, e.seller.emirate, e.buyer.trn, e.buyer.emirate], ["100123456700003", "1001234567", "SHJ", "100987654300003", "DXB"]);
  assert.deepEqual(e.lines.map((l) => [l.name, l.qty, l.net, l.discount, l.price, l.vat, l.category]), [["Oil Filter", 4, 100, 0, 25, 5, "S"], ["Brake Pad", 2, 280, 20, 150, 14, "S"]]);
  assert.deepEqual(e.breakdown, [{ category: "S", vatPerc: 5, taxable: 380, tax: 19 }]);
  assert.deepEqual([e.totals.taxExclusive, e.totals.tax, e.totals.taxInclusive, e.totals.payable, e.dueDate, e.paymentMeans.code], [380, 19, 399, 399, "2026-11-10", "1"]);
  assert.equal(e.allowance, null);
  assert.deepEqual(eInvoiceProblems(e, { doc: inv1, customer: customers[0], today }), []);
  assert.equal(eInvoiceState({ kind: "invoice", doc: inv1, shop, customer: customers[0], today }).live, "ready");
  assert.deepEqual([emirateCode("Ras Al Khaimah"), emirateCode("dxb"), emirateCode("Mars"), vatCategory(5), vatCategory(0), vatCategory(12)], ["RAK", "DXB", "", "S", "Z", ""]);
});

test("UBL XML: PINT AE ids, both parties, tax total, monetary total, lines; tags balance", () => {
  const xml = eInvoiceXml(buildEDocument({ kind: "invoice", doc: inv1, shop, customer: customers[0] }));
  ["<cbc:CustomizationID>urn:peppol:pint:billing-1@ae-1</cbc:CustomizationID>", "<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>", "<cbc:ProfileExecutionID>00000000</cbc:ProfileExecutionID>",
    '<cbc:EndpointID schemeID="0235">1001234567</cbc:EndpointID>', "<cbc:CompanyID>100987654300003</cbc:CompanyID>", "<cbc:CountrySubentity>SHJ</cbc:CountrySubentity>",
    '<cbc:TaxAmount currencyID="AED">19.00</cbc:TaxAmount>', '<cbc:TaxExclusiveAmount currencyID="AED">380.00</cbc:TaxExclusiveAmount>', '<cbc:PayableAmount currencyID="AED">399.00</cbc:PayableAmount>',
    "<cbc:DueDate>2026-11-10</cbc:DueDate>", '<cbc:CompanyID schemeAgencyID="TL" schemeAgencyName="Sharjah Economic Development Department">TL-778</cbc:CompanyID>',
    '<cbc:PaymentMeansCode name="Instrument not defined">1</cbc:PaymentMeansCode>', "<cbc:Description>Oil Filter</cbc:Description>", '<cbc:BaseQuantity unitCode="H87">1</cbc:BaseQuantity>',
    '<cbc:BaseAmount currencyID="AED">150</cbc:BaseAmount>', '<cbc:PriceAmount currencyID="AED">140</cbc:PriceAmount>', '<cac:TaxTotal><cbc:TaxAmount currencyID="AED">14.00</cbc:TaxAmount></cac:TaxTotal>',
    '<cbc:Amount currencyID="AED">294.00</cbc:Amount>', '<cbc:InvoicedQuantity unitCode="H87">4</cbc:InvoicedQuantity>', "<cbc:Name>Brake Pad</cbc:Name>"].forEach((s) => assert.ok(xml.includes(s), s));
  const open = (xml.match(/<(cac|cbc):[A-Za-z]+[\s>]/g) || []).length;
  const close = (xml.match(/<\/(cac|cbc):[A-Za-z]+>/g) || []).length;
  const selfClosed = (xml.match(/<(cac|cbc):[A-Za-z]+[^>]*\/>/g) || []).length;
  assert.equal(open - selfClosed, close, "every element is closed");
  assert.ok(eInvoiceXml(buildEDocument({ kind: "invoice", doc: { ...inv1, note: "A & B <x>" }, shop, customer: customers[0] })).includes("<cbc:Note>A &amp; B &lt;x&gt;</cbc:Note>"));
});

test("blocked with reasons the shop can fix: buyer TRN / address, shop TRN, foreign currency, odd VAT rate", () => {
  const st = eInvoiceState({ kind: "invoice", doc: inv2, shop, customer: customers[1], today });
  assert.equal(st.live, "blocked");
  assert.deepEqual(st.problems, ["buyerKind", "buyerAddress", "buyerEmirate"]);
  assert.match(reasonText("buyerKind", false), /B2C/);
  assert.match(reasonText("buyerKind", true), /TRN/);
  assert.deepEqual(eInvoiceState({ kind: "invoice", doc: inv1, shop: { ...shop, tradeLicenseAuthority: "" }, customer: customers[0], today }).problems, ["sellerLicenceAuthority"]);
  assert.deepEqual(eInvoiceState({ kind: "invoice", doc: inv1, shop: { ...shop, tradeLicenseNumber: "" }, customer: customers[0], today }).problems, ["sellerLicence"]);
  assert.ok(eInvoiceState({ kind: "invoice", doc: inv1, shop, customer: { ...customers[0], trnNumber: "12345" }, today }).problems.includes("buyerTrn"));
  assert.ok(eInvoiceState({ kind: "invoice", doc: inv1, shop, customer: { ...customers[0], country: "Oman" }, today }).problems.includes("buyerCountry"));
  assert.ok(eInvoiceState({ kind: "invoice", doc: { ...si("SI-Z", "c1", [line("Z", 1, 100, { vatPerc: 0, vatAmt: 0, lineTotal: 100 })]) }, shop: { ...shop, taxSettings: { vat201NoVatBox: "5" } }, customer: customers[0], today }).problems.includes("exemptChoice"));
  assert.ok(eInvoiceState({ kind: "invoice", doc: inv1, shop: { ...shop, trnNumber: "" }, customer: customers[0], today }).problems.includes("sellerTrn"));
  assert.ok(eInvoiceState({ kind: "invoice", doc: { ...inv1, currency: "USD" }, shop, customer: customers[0], today }).problems.includes("currency"));
  const odd = si("SI-9", "c1", [line("X", 1, 100, { vatPerc: 12, vatAmt: 12, lineTotal: 112 })]);
  assert.ok(eInvoiceState({ kind: "invoice", doc: odd, shop, customer: customers[0], today }).problems.includes("vatRate"));
  assert.ok(eInvoiceState({ kind: "invoice", doc: { ...inv1, invoiceType: "regular" }, shop, customer: customers[0], today }).problems.includes("notTax"));
  // typed on the bill with a TRN but not in the master: still a business
  assert.equal(eInvoiceState({ kind: "invoice", doc: { ...inv1, customerId: null, customerTrn: "100987654300003", customerAddress: "Al Quoz" }, shop, customer: null, today }).scope, "in");
  assert.ok(eInvoiceState({ kind: "invoice", doc: { ...inv1, totalVat: 30 }, shop, customer: customers[0], today }).problems.includes("vatTotal"));
  // a blocked bill cannot be queued; nothing is ever marked sent
  assert.equal(eInvoiceRecord(st, { action: "queue" }).error, "blocked");
  assert.equal(eInvoiceRecord(st).status, "blocked");
  assert.deepEqual(eInvoiceRecord(st).errors, ["buyerKind", "buyerAddress", "buyerEmirate"]);
});

test("bill-level discount becomes a document allowance; mixed VAT rates with one is blocked", () => {
  const disc = { ...inv1, grandTotal: 399 - 10.5, totalVat: 19 - 0.5 };
  const e = buildEDocument({ kind: "invoice", doc: disc, shop, customer: customers[0] });
  assert.deepEqual(e.allowance && [e.allowance.amount, e.allowance.charge], [10, false]);
  assert.deepEqual(e.breakdown, [{ category: "S", vatPerc: 5, taxable: 370, tax: 18.5 }], "VAT on the discounted total");
  assert.deepEqual(eInvoiceProblems(e, { doc: disc, customer: customers[0], today }), []);
  // VAT that does not match the taxable amount at 5% is caught
  assert.ok(eInvoiceProblems(buildEDocument({ kind: "invoice", doc: { ...disc, totalVat: 25, grandTotal: 395 }, shop, customer: customers[0] }), { doc: disc, customer: customers[0], today }).includes("vatTotal"));
  assert.ok(eInvoiceXml(e).includes('<cbc:AllowanceTotalAmount currencyID="AED">10.00</cbc:AllowanceTotalAmount>'));
  const mixed = si("SI-M", "c1", [line("A", 1, 100), { ...line("B", 1, 100), vatPerc: 0, vatAmt: 0, lineTotal: 100 }], { grandTotal: 195, totalVat: 5 });
  assert.ok(eInvoiceState({ kind: "invoice", doc: mixed, shop, customer: customers[0], today }).problems.includes("mixedAdjustment"));
});

test("credit notes: goods return from the bill's lines, value note as one money line; type 381 with the bill reference", () => {
  const gr = buildEDocument({ kind: "credit", doc: goodsReturn, original: inv1, shop, customer: customers[0] });
  assert.deepEqual([gr.typeCode, gr.billingRef], ["381", { id: "SI-101", issueDate: "2026-11-10" }]);
  assert.deepEqual(gr.lines.map((l) => [l.name, l.qty, l.net, l.vat]), [["Oil Filter", 2, 50, 2.5]]);
  assert.deepEqual(eInvoiceProblems(gr, { doc: goodsReturn, original: inv1, customer: customers[0], today }), []);
  const vn = buildEDocument({ kind: "credit", doc: valueNote, original: inv1, shop, customer: customers[0] });
  assert.deepEqual(vn.lines.map((l) => [l.name, l.qty, l.net, l.vat, l.vatPerc, l.category]), [["Rate difference", 1, 20, 1, 5, "S"]]);
  const xml = eInvoiceXml(vn);
  ["<CreditNote ", "<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>", "<cac:DiscrepancyResponse><cbc:ResponseCode>DL8.61.1.C</cbc:ResponseCode></cac:DiscrepancyResponse>", "<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>SI-101</cbc:ID>", "<cac:CreditNoteLine>", '<cbc:CreditedQuantity unitCode="H87">1</cbc:CreditedQuantity>'].forEach((s) => assert.ok(xml.includes(s), s));
  assert.ok(eInvoiceXml(gr).includes("<cbc:ResponseCode>DL8.61.1.D</cbc:ResponseCode>") && !eInvoiceXml(gr).includes("<cbc:DueDate>") && !eInvoiceXml(gr).includes("PaymentMeans"));
  assert.ok(eInvoiceProblems(buildEDocument({ kind: "credit", doc: valueNote, original: null, shop, customer: customers[0] }), { doc: valueNote, original: null, customer: customers[0], today }).includes("noOriginal"));
});

test("status: never checked -> draft; checked -> ready; queued; a changed bill goes back to draft", () => {
  const base = { kind: "invoice", doc: inv1, shop, customer: customers[0], today };
  assert.equal(eInvoiceState(base).status, "draft");
  const rec = eInvoiceRecord(eInvoiceState(base), { uid: "u", by: "Owner", now: new Date("2026-11-20T10:00:00Z") });
  assert.deepEqual([rec.status, rec.errors, rec.validatedAt, rec.queuedAt], ["ready", [], "2026-11-20T10:00:00.000Z", null]);
  const checked = { ...base, doc: { ...inv1, eInvoice: rec } };
  assert.equal(eInvoiceState(checked).status, "ready");
  const q = eInvoiceRecord(eInvoiceState(checked), { action: "queue" });
  assert.equal(q.status, "queued");
  assert.equal(eInvoiceState({ ...base, doc: { ...inv1, eInvoice: q } }).status, "queued");
  const edited = { ...base, doc: { ...inv1, eInvoice: q, items: [inv1.items[0]], grandTotal: 105, totalVat: 5 } };
  assert.deepEqual([eInvoiceState(edited).status, eInvoiceState(edited).stale], ["draft", true]);
  assert.equal(payloadDigest("abc"), payloadDigest("abc"));
  assert.notEqual(payloadDigest("abc"), payloadDigest("abd"));
});

test("register: tax invoices and credit notes of the period; VAT201 unchanged by e-invoice fields", () => {
  const regular = { ...inv2, id: "SI-R", invoiceNo: "SI-R", invoiceType: "regular" };
  const list = eInvoiceDocs({ salesInvoices: [inv1, inv2, regular, { ...inv1, id: "SI-D", status: "draft" }], salesReturns: [goodsReturn, valueNote], customers, shopId: S, from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(list.map((x) => [x.kind, x.doc.id]), [["invoice", "SI-101"], ["invoice", "SI-102"], ["credit", "SR-1"], ["credit", "SR-2"]]);
  const rows = registerRows(list.map((x) => ({ ...x, state: eInvoiceState({ ...x, shop, today }) })));
  assert.deepEqual(rows[0].slice(0, 9), ["Tax invoice (380)", "SI-101", "2026-11-10", "Al Noor Garage", "100987654300003", "380.00", "19.00", "399.00", "Not checked (ready)"]);
  assert.match(rows[1][9], /TRN/);
  // the VAT return reads the same figures whether or not bills carry an e-invoice status
  const data = { salesInvoices: [inv1, inv2], purchaseInvoices: [], extras: { salesReturns: [goodsReturn, valueNote], purchaseReturns: [] } };
  const tagged = { ...data, salesInvoices: data.salesInvoices.map((i) => ({ ...i, eInvoice: { status: "queued", digest: "x" } })), extras: { ...data.extras, salesReturns: data.extras.salesReturns.map((r) => ({ ...r, eInvoice: { status: "ready" } })) } };
  const a = computeVat(data, { shopId: S, from: "2026-11-01", to: "2026-11-30", customers }), b = computeVat(tagged, { shopId: S, from: "2026-11-01", to: "2026-11-30", customers });
  assert.deepEqual([a.outputVat, a.inputVat, a.payable], [b.outputVat, b.inputVat, b.payable]);
  assert.deepEqual(buildVat201(a, { customers, shopEmirate: "Sharjah" }), buildVat201(b, { customers, shopEmirate: "Sharjah" }));
});

test("scope: a consumer sale (B2C) is outside this phase; a business without VAT registration is in scope", () => {
  // walk-in, not in the master, no TRN -> B2C: no problems, nothing to check, queue or send
  const walkIn = eInvoiceState({ kind: "invoice", doc: { ...inv1, customerId: null, customerName: "Cash customer" }, shop, customer: null, today });
  assert.deepEqual([walkIn.scope, walkIn.live, walkIn.status, walkIn.problems], ["b2c", "outOfScope", "outOfScope", []]);
  assert.equal(eInvoiceRecord(walkIn).error, "outOfScope");
  assert.equal(eInvoiceRecord(walkIn, { action: "queue" }).error, "outOfScope");
  // a master customer ticked "Individual consumer"
  assert.equal(eInvoiceScope(buildEDocument({ kind: "invoice", doc: si("SI-C", "c3", [line("A", 1, 100)]), shop, customer: customers[2] })), "b2c");
  // a business with a TIN but no VAT TRN: in scope, endpoint = its TIN, TIN as buyer identifier, no VAT scheme
  const tinOnly = eInvoiceState({ kind: "invoice", doc: si("SI-T", "c4", [line("A", 1, 100)]), shop, customer: customers[3], today });
  assert.deepEqual([tinOnly.scope, tinOnly.live, tinOnly.problems, tinOnly.notes], ["in", "ready", [], []]);
  assert.ok(tinOnly.xml.includes('<cbc:EndpointID schemeID="0235">1044556677</cbc:EndpointID>') && tinOnly.xml.includes('<cac:PartyIdentification><cbc:ID schemeID="0235">1044556677</cbc:ID></cac:PartyIdentification>'));
  assert.equal(tinOnly.xml.split("<cac:PartyTaxScheme>").length - 1, 1, "only the seller has a VAT scheme");
  // a business known only by its trade licence: the predefined 'not a participant' address, with a note for the shop
  const licOnly = eInvoiceState({ kind: "invoice", doc: si("SI-L", "c5", [line("A", 1, 100)]), shop, customer: customers[4], today });
  assert.deepEqual([licOnly.live, licOnly.edoc.buyer.endpoint.id, licOnly.notes], ["ready", ENDPOINT_NOT_PARTICIPANT, ["noParticipant"]]);
  assert.match(reasonText("noParticipant"), /9900000098/);
});

test("export: buyer outside the UAE and a zero-rated bill -> export flag, predefined export address, delivery address", () => {
  const exp = si("SI-X", "c6", [line("Gear Box", 1, 2000, { vatPerc: 0, vatAmt: 0, lineTotal: 2000 })]);
  const st = eInvoiceState({ kind: "invoice", doc: exp, shop, customer: customers[5], today });
  assert.deepEqual([st.live, st.problems, st.edoc.flags, st.edoc.buyer.endpoint.id, st.notes], ["ready", [], "00000001", ENDPOINT_EXPORT, ["exportEndpoint"]]);
  ["<cbc:ProfileExecutionID>00000001</cbc:ProfileExecutionID>", "<cac:Delivery>", "<cbc:IdentificationCode>OM</cbc:IdentificationCode>", "<cac:PartyIdentification><cbc:ID>CR-1200456</cbc:ID></cac:PartyIdentification>", "<cbc:CountrySubentity>Muscat</cbc:CountrySubentity>"].forEach((x) => assert.ok(st.xml.includes(x), x));
  // the buyer's own Peppol address is used when the master has one
  const peppol = eInvoiceState({ kind: "invoice", doc: exp, shop, customer: { ...customers[5], eInvoiceEndpoint: "0088:1234567890123" }, today });
  assert.ok(peppol.xml.includes('<cbc:EndpointID schemeID="0088">1234567890123</cbc:EndpointID>'));
  assert.deepEqual(peppol.notes, []);
  assert.ok(eInvoiceState({ kind: "invoice", doc: exp, shop, customer: { ...customers[5], eInvoiceEndpoint: "abc" }, today }).problems.includes("buyerEndpoint"));
  // 5% VAT to a buyer abroad is not an export: no flag, the 'not a participant' address
  const taxed = eInvoiceState({ kind: "invoice", doc: si("SI-Y", "c6", [line("A", 1, 100)]), shop, customer: customers[5], today });
  assert.deepEqual([taxed.edoc.flags, taxed.edoc.buyer.endpoint.id, taxed.notes], ["00000000", ENDPOINT_NOT_PARTICIPANT, ["foreignNotExport"]]);
  assert.deepEqual(eInvoiceNotes(taxed.edoc), ["foreignNotExport"]);
  assert.deepEqual([countryCode(""), countryCode("U.A.E."), countryCode("om"), countryCode("Oman")], ["AE", "AE", "OM", ""]);
});

test("identifier, due date and payment means; elements come in the order of the PINT AE syntax", () => {
  assert.equal(documentUuid("salesInvoices", "1C2E7570-ED6D-4504-94BB-5F1D6E3310F9"), "1c2e7570-ed6d-4504-94bb-5f1d6e3310f9");
  const made = documentUuid("salesInvoices", "SI-101", S);
  assert.match(made, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(made, documentUuid("salesInvoices", "SI-101", S));
  assert.notEqual(made, documentUuid("salesReturns", "SI-101", S));
  const credit = buildEDocument({ kind: "invoice", doc: { ...inv1, paymentMethod: "credit", dueDate: "2026-12-10", amountPaid: 0 }, shop, customer: customers[0] });
  assert.deepEqual([credit.dueDate, credit.paymentMeans.code, credit.totals.payable], ["2026-12-10", "1", 399]);
  assert.equal(buildEDocument({ kind: "invoice", doc: { ...inv1, paymentMethod: "cash" }, shop, customer: customers[0] }).paymentMeans.code, "10");
  assert.equal(buildEDocument({ kind: "invoice", doc: { ...inv1, paymentMethod: "card" }, shop, customer: customers[0] }).paymentMeans.code, "54");
  const xml = eInvoiceXml(buildEDocument({ kind: "invoice", doc: { ...inv1, note: "n", grandTotal: 388.5, totalVat: 18.5 }, shop, customer: customers[0] }));
  const order = ["<cbc:CustomizationID>", "<cbc:ProfileID>", "<cbc:ProfileExecutionID>", "<cbc:ID>", "<cbc:UUID>", "<cbc:IssueDate>", "<cbc:DueDate>", "<cbc:InvoiceTypeCode>", "<cbc:Note>", "<cbc:DocumentCurrencyCode>",
    "<cac:AccountingSupplierParty>", "<cac:AccountingCustomerParty>", "<cac:PaymentMeans>", "<cac:AllowanceCharge>", "<cac:TaxTotal>", "<cac:LegalMonetaryTotal>", "<cac:InvoiceLine>"].map((t) => xml.indexOf(t));
  assert.ok(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])), order.join(","));
  const lineXml = xml.slice(xml.indexOf("<cac:InvoiceLine>"));
  const lineOrder = ["<cbc:ID>", "<cbc:InvoicedQuantity", "<cbc:LineExtensionAmount", "<cac:Item>", "<cbc:Description>", "<cbc:Name>", "<cac:ClassifiedTaxCategory>", "<cac:Price>", "<cbc:PriceAmount", "<cbc:BaseQuantity", "<cac:ItemPriceExtension>"].map((t) => lineXml.indexOf(t));
  assert.ok(lineOrder.every((at, i) => at >= 0 && (i === 0 || at > lineOrder[i - 1])), lineOrder.join(","));
  assert.equal(xml.includes("PrepaidAmount"), false);
});

test("a bill cancelled or changed after it went to the ASP stays listed as sent, with 'issue a credit note'", () => {
  const sent = { status: "submitted", digest: "old", aspRef: "A-1", submittedAt: "2026-11-11T08:00:00.000Z" };
  const cancelled = { ...inv1, status: "cancelled", eInvoice: sent };
  const list = eInvoiceDocs({ salesInvoices: [cancelled, { ...inv2, status: "cancelled" }], salesReturns: [], customers, shopId: S, from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(list.map((x) => x.doc.id), ["SI-101"], "a cancelled bill that was never sent is not listed");
  const st = eInvoiceState({ ...list[0], shop, today });
  assert.deepEqual([st.status, st.cancelled, st.notes], ["submitted", true, ["cancelledAfterSend"]]);
  assert.match(reasonText("cancelledAfterSend"), /credit note/);
  assert.equal(eInvoiceRecord(st).error, "sent");
  const changed = eInvoiceState({ kind: "invoice", doc: { ...inv1, eInvoice: sent }, shop, customer: customers[0], today });
  assert.deepEqual([changed.status, changed.stale, changed.notes], ["submitted", true, ["changedAfterSend"]]);
  // rejected by the ASP: shown as rejected until the bill is corrected, then it is checked again
  const rej = { status: "rejected", digest: eInvoiceState({ kind: "invoice", doc: inv1, shop, customer: customers[0], today }).digest, lastError: "Buyer TRN invalid" };
  assert.equal(eInvoiceState({ kind: "invoice", doc: { ...inv1, eInvoice: rej }, shop, customer: customers[0], today }).status, "rejected");
  assert.equal(eInvoiceState({ kind: "invoice", doc: { ...inv1, eInvoice: rej, note: "fixed" }, shop, customer: customers[0], today }).status, "draft");
  assert.equal(eInvoiceRecord(eInvoiceState({ kind: "invoice", doc: { ...inv1, eInvoice: rej }, shop, customer: customers[0], today })).status, "ready");
});

test("the e-invoice record survives a save: capsSavedText leaves digest, reason ids and XML alone", async () => {
  const { capsSavedText } = await import("../utils/capsSavedText.js");
  const rec = { status: "blocked", digest: "5837617f", errors: ["sellerLicenceAuthority"], sentXml: "<Invoice><cbc:ID>si-1</cbc:ID></Invoice>", by: "Owner" };
  const saved = capsSavedText({ invoiceNo: "si-1", customerName: "al noor", eInvoice: rec, receivedEInvoice: { xml: "<Invoice/>", digest: "ab12" } });
  assert.deepEqual(saved.eInvoice, rec);
  assert.deepEqual(saved.receivedEInvoice, { xml: "<Invoice/>", digest: "ab12" });
  assert.equal(saved.customerName, "AL NOOR");
  // a digest an earlier build saved in capitals still matches
  const st = eInvoiceState({ kind: "invoice", doc: inv1, shop, customer: customers[0], today });
  assert.equal(eInvoiceState({ kind: "invoice", doc: { ...inv1, eInvoice: { status: "ready", digest: st.digest.toUpperCase() } }, shop, customer: customers[0], today }).status, "ready");
});

test("a buyer whose country is not readable: blocked on the country, no note about the address yet", () => {
  const st = eInvoiceState({ kind: "invoice", doc: si("SI-K", "c6", [line("A", 1, 100, { vatPerc: 0, vatAmt: 0, lineTotal: 100 })]), shop, customer: { ...customers[5], country: "Saudi" }, today });
  assert.deepEqual([st.problems, st.notes], [["buyerCountry"], []]);
});

test("buyer identifier: one is always written with a predefined address; a foreign registration number is not a legal entity id", () => {
  // found by running the official PINT AE schematron: IBR-135-AE (identifier needed), IBR-180-AE (type needed)
  const licOnly = eInvoiceState({ kind: "invoice", doc: si("SI-L2", "c5", [line("A", 1, 100)]), shop, customer: { ...customers[4], tradeLicenseAuthority: "Ajman DED" }, today });
  assert.ok(licOnly.xml.includes("<cac:PartyIdentification><cbc:ID>AJ-9911</cbc:ID></cac:PartyIdentification>"));
  assert.ok(licOnly.xml.includes('<cbc:CompanyID schemeAgencyID="TL" schemeAgencyName="Ajman DED">AJ-9911</cbc:CompanyID>'));
  const foreign = eInvoiceState({ kind: "invoice", doc: si("SI-F2", "c6", [line("A", 1, 100)]), shop, customer: customers[5], today });
  assert.ok(foreign.xml.includes("<cac:PartyIdentification><cbc:ID>CR-1200456</cbc:ID></cac:PartyIdentification>"));
  assert.equal(foreign.xml.includes("<cbc:CompanyID>CR-1200456</cbc:CompanyID>"), false);
  // a foreign buyer with no number at all cannot be identified: blocked with a reason
  const bare = eInvoiceState({ kind: "invoice", doc: si("SI-F3", "c6", [line("A", 1, 100)]), shop, customer: { ...customers[5], tradeLicenseNumber: "" }, today });
  assert.deepEqual(bare.problems, ["buyerId"]);
  assert.match(reasonText("buyerId"), /registration number/);
});
