import test from "node:test";
import assert from "node:assert/strict";
import { buildEDocument, eInvoiceXml } from "./uaeEInvoice.js";
import { addressedToShop, inboxProblemText, matchReceived, parseReceivedXml, receivedRecord } from "./uaeEInvoiceInbox.js";

// The supplier's side: an e-invoice as another PINT AE system (here S4 itself) writes it, addressed to our shop.
const supplier = { companyName: "Gulf Parts Trading LLC", trnNumber: "100555666700003", address: "Deira", emirate: "Dubai", tradeLicenseNumber: "DED-1", tradeLicenseAuthority: "Dubai Economy and Tourism" };
const us = { id: "s1", companyName: "S4 Auto Parts LLC", trnNumber: "100123456700003", address: "Industrial Area 4", emirate: "Sharjah" };
const usAsCustomer = { id: "c-us", customerName: us.companyName, trnNumber: us.trnNumber, address: us.address, emirate: us.emirate };
const theirBill = { id: "x1", invoiceNo: "GP-7781", invoiceType: "tax", invoiceDate: "2026-12-01", status: "confirmed", customerId: "c-us", currency: "AED", totalVat: 50, grandTotal: 1050, amountPaid: 0,
  items: [{ name: "Brake Disc & Pad", code: "BD-1", qty: 10, unit: "Pcs", discountAmt: 0, vatPerc: 5, vatAmt: 50, lineTotal: 1050 }] };
const xml = eInvoiceXml(buildEDocument({ kind: "invoice", doc: theirBill, shop: supplier, customer: usAsCustomer }));

test("a received PINT AE invoice is read: number, dates, both parties, totals, lines", () => {
  const r = parseReceivedXml(xml);
  assert.deepEqual([r.ok, r.errors, r.warnings], [true, [], []]);
  const d = r.doc;
  assert.deepEqual([d.kind, d.typeCode, d.id, d.issueDate, d.dueDate, d.currency], ["invoice", "380", "GP-7781", "2026-12-01", "2026-12-01", "AED"]);
  assert.deepEqual([d.seller.name, d.seller.trn, d.seller.endpoint, d.buyer.trn, d.buyer.endpoint], ["Gulf Parts Trading LLC", "100555666700003", "1005556667", "100123456700003", "1001234567"]);
  assert.deepEqual(d.totals, { taxExclusive: 1000, tax: 50, taxInclusive: 1050, payable: 1050 });
  assert.deepEqual(d.lines, [{ name: "Brake Disc & Pad", qty: 10, net: 1000 }]);
  assert.match(d.uuid, /^[0-9a-f-]{36}$/);
  assert.equal(addressedToShop(d, us), true);
  assert.equal(addressedToShop(d, { ...us, trnNumber: "100999999900003" }), false);
  assert.equal(addressedToShop({ buyer: {} }, us), null);
});

test("other prefixes, comments, a credit note; what is not an e-invoice is refused with a reason", () => {
  const other = xml.replace(/cbc:/g, "b:").replace(/cac:/g, "a:").replace("<b:ID>GP-7781</b:ID>", "<!-- number --><b:ID>GP-7781</b:ID>");
  assert.equal(parseReceivedXml(other).doc.id, "GP-7781");
  assert.equal(parseReceivedXml(other).doc.totals.taxInclusive, 1050);
  const ret = { id: "r1", returnNo: "GP-CN-12", returnDate: "2026-12-05", status: "confirmed", invoiceId: "x1", noteType: "value", reason: "Rate difference", items: [], total: 105, totalVat: 5 };
  const cn = parseReceivedXml(eInvoiceXml(buildEDocument({ kind: "credit", doc: ret, original: theirBill, shop: supplier, customer: usAsCustomer })));
  assert.deepEqual([cn.ok, cn.doc.kind, cn.doc.typeCode, cn.doc.id, cn.doc.billingRef, cn.doc.totals.taxInclusive], [true, "credit", "381", "GP-CN-12", "GP-7781", 105]);
  assert.deepEqual(parseReceivedXml("").errors, ["empty"]);
  assert.deepEqual(parseReceivedXml("<html><body>hello</body></html>").errors, ["notUbl"]);
  assert.deepEqual(parseReceivedXml("<Invoice><cbc:IssueDate>2026-12-01</cbc:IssueDate></Invoice>").errors, ["noId", "noSeller", "noTotal"]);
  assert.ok(parseReceivedXml(xml.replace("billing-1@ae-1", "billing-1@sg-1")).warnings.includes("notPintAe"));
  assert.ok(parseReceivedXml(xml.replace("<cbc:InvoiceTypeCode>380<", "<cbc:InvoiceTypeCode>389<")).warnings.includes("selfBilled"));
  assert.match(inboxProblemText("notForShop"), /not addressed/);
});

test("matching to the purchase bill: supplier bill number + supplier TRN + total; kept on the bill once linked", () => {
  const d = parseReceivedXml(xml).doc;
  const vendors = [{ id: "v1", vendorName: "Gulf Parts", trnNumber: "100555666700003" }, { id: "v2", vendorName: "Other", trnNumber: "100111111100003" }];
  const pi = (id, no, vendorId, total, extra = {}) => ({ id, shopId: "s1", invoiceNo: id, supplierInvoiceNo: no, vendorId, grandTotal: total, status: "confirmed", ...extra });
  const ctx = (list, returns = []) => ({ purchaseInvoices: list, purchaseReturns: returns, vendors, shopId: "s1" });
  assert.deepEqual([matchReceived(d, ctx([])).state, matchReceived(d, ctx([pi("PI-1", "OTHER-1", "v1", 1050)])).state], ["notEntered", "notEntered"]);
  const ok = matchReceived(d, ctx([pi("PI-1", "gp-7781", "v1", 1050)]));
  assert.deepEqual([ok.state, ok.target.id, ok.collection, ok.difference], ["matched", "PI-1", "purchaseInvoices", 0]);
  assert.deepEqual([matchReceived(d, ctx([pi("PI-1", "GP-7781", "v1", 1000)])).state, matchReceived(d, ctx([pi("PI-1", "GP-7781", "v1", 1000)])).difference], ["amountDiffers", 50]);
  assert.equal(matchReceived(d, ctx([pi("PI-1", "GP-7781", "v2", 1050)])).state, "supplierDiffers");
  assert.equal(matchReceived(d, ctx([pi("PI-1", "GP-7781", "v1", 1050, { status: "cancelled" })])).state, "notEntered");
  const rec = receivedRecord(d, xml, { by: "Owner", uid: "u1", fileName: "GP-7781.xml", now: new Date("2026-12-14T08:00:00Z") });
  assert.deepEqual([rec.source, rec.id, rec.sellerTrn, rec.taxInclusive, rec.importedAt, rec.xml === xml, rec.digest], ["file", "GP-7781", "100555666700003", 1050, "2026-12-14T08:00:00.000Z", true, d.digest]);
  // importing the same file again is the same link; a different e-invoice on a linked bill is flagged
  assert.equal(matchReceived(d, ctx([pi("PI-1", "GP-7781", "v1", 1050, { receivedEInvoice: rec })])).state, "matched");
  assert.equal(matchReceived(d, ctx([pi("PI-1", "GP-7781", "v1", 1050, { receivedEInvoice: { ...rec, digest: "zz" } })])).state, "alreadyLinked");
  // a supplier's credit note is matched to the purchase return of the bill it refers to
  const cnDoc = { ...d, kind: "credit", id: "GP-CN-12", billingRef: "GP-7781", totals: { ...d.totals, taxInclusive: 105 } };
  const returns = [{ id: "PR-1", shopId: "s1", supplierInvoiceNo: "GP-7781", partyId: "v1", total: 52.5, status: "confirmed" }, { id: "PR-2", shopId: "s1", supplierInvoiceNo: "GP-7781", partyId: "v1", total: 105, status: "confirmed" }];
  const cn = matchReceived(cnDoc, ctx([], returns));
  assert.deepEqual([cn.state, cn.target.id, cn.collection], ["matched", "PR-2", "purchaseReturns"]);
});
