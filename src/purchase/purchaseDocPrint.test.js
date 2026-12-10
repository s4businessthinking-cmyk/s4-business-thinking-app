import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { defaultDocPrintOptions } from "../print/docPrintOptions.js";
import { purchaseDocHtml } from "./purchaseDocPrint.js";

const po = {
  orderNo: "PO-7", orderDate: "2026-12-11", vendorId: "v1", vendorName: "GULF SUPPLIES", vendorMobile: "0501112222", note: "Deliver before Monday", refNo: "R-9",
  items: [
    { name: "OIL FILTER", code: "ME013343", brand: "ANWAR", unit: "Nos", qty: 10, unitCost: 8, taxPerc: 5 },
    { name: "AIR FILTER", code: "AF-2", brand: "", unit: "Nos", qty: 2, unitCost: 50, taxPerc: 5 },
  ],
};
const vendors = [{ id: "v1", vendorName: "GULF SUPPLIES", address: "Al Quoz Industrial", city: "Dubai", trnNumber: "1001" }];
const html = (over = {}, doc = po, kind = "po") => purchaseDocHtml({
  doc, kind, options: { ...defaultDocPrintOptions(kind), ...over }, title: "PURCHASE ORDER", noKey: "orderNo", dateKey: "orderDate", shopName: "MY SHOP", cur: "AED", vendors,
});

describe("purchaseDocHtml (Print Options)", () => {
  it("with nothing switched on it prints company, supplier, brand, code, VAT, rate, amount, remarks and the currency", () => {
    const h = html();
    for (const s of ["MY SHOP", "GULF SUPPLIES", "Al Quoz Industrial", "TRN 1001", "ANWAR", "ME013343", "Subtotal", "VAT", "Rate", "Amount", "Deliver before Monday", "AED 189.00", "Subtotal 180.00 · VAT 9.00"]) assert.ok(h.includes(s), s);
    assert.ok(!h.includes("Dear Sir"));
    assert.ok(!h.includes("Terms and Conditions"));
  });

  it("hide company leaves the shop name off", () => {
    const h = html({ hideCompany: true });
    assert.ok(!h.includes("MY SHOP"));
    assert.ok(h.includes("GULF SUPPLIES"));
  });

  it("hide supplier leaves the name, contact and address off but keeps the remarks", () => {
    const h = html({ hideParty: true });
    for (const s of ["GULF SUPPLIES", "0501112222", "Al Quoz Industrial", "TRN 1001"]) assert.ok(!h.includes(s), s);
    assert.ok(h.includes("Deliver before Monday"));
  });

  it("hide brand and hide code work separately", () => {
    const a = html({ hideBrand: true });
    assert.ok(!a.includes("ANWAR") && a.includes("ME013343"));
    const b = html({ hideCode: true });
    assert.ok(b.includes("ANWAR") && !b.includes("ME013343"));
    const c = html({ hideBrand: true, hideCode: true });
    assert.ok(!c.includes("ANWAR") && !c.includes("ME013343") && c.includes("OIL FILTER"));
  });

  it("hide tax drops the VAT line and folds VAT into each amount so the lines still add to the total", () => {
    const h = html({ hideTax: true });
    assert.ok(!h.includes("Subtotal") && !h.includes("· VAT"));
    assert.ok(h.includes("84.00"));   // 10 x 8 + 5%
    assert.ok(h.includes("105.00"));  // 2 x 50 + 5%
    assert.ok(h.includes("AED 189.00")); // 84 + 105
  });

  it("hide rate and amount removes the money columns and the total", () => {
    const h = html({ hideRateAmount: true });
    assert.ok(!h.includes(">Rate<") && !h.includes(">Amount<") && !h.includes("TOTAL") && !h.includes("AED "));
    assert.ok(h.includes("OIL FILTER"));
    assert.ok(h.includes(">10<"));
  });

  it("hide remarks leaves the note off", () => {
    assert.ok(!html({ hideRemarks: true }).includes("Deliver before Monday"));
  });

  it("print currency off prints the total as a plain number", () => {
    const h = html({ printCurrency: false });
    assert.ok(h.includes("189.00") && !h.includes("AED 189.00"));
  });

  it("covering letter and terms print, blank ones do not, and text is escaped", () => {
    const h = html({ salutation: "Dear Sir,", body: "Please supply <b>fast</b>\nthank you", terms: "Net 30 & paid in AED" });
    assert.ok(h.includes("Dear Sir,"));
    assert.ok(h.includes("Please supply &lt;b&gt;fast&lt;/b&gt;<br>thank you"));
    assert.ok(h.includes("Terms and Conditions") && h.includes("Net 30 &amp; paid in AED"));
    assert.ok(!html({ salutation: "  ", body: "" }).includes("Dear Sir"));
  });

  it("a goods received note has no VAT and prints only when it carries costs", () => {
    const grn = { grnNo: "GRN-1", receiveDate: "2026-12-11", vendorName: "GULF SUPPLIES", items: [{ name: "OIL FILTER", unit: "Nos", qty: 5, unitCost: 0 }] };
    const h = purchaseDocHtml({ doc: grn, kind: "grn", options: defaultDocPrintOptions("grn"), title: "GOODS RECEIVED NOTE", noKey: "grnNo", dateKey: "receiveDate", shopName: "MY SHOP", cur: "AED", vendors });
    assert.ok(!h.includes(">Rate<") && !h.includes("TOTAL"));
    assert.ok(h.includes("GRN-1") && h.includes("OIL FILTER"));
  });

  it("every option together still produces a page", () => {
    const h = html({ hideCompany: true, hideParty: true, hideBrand: true, hideCode: true, hideTax: true, hideRateAmount: true, hideRemarks: true, printCurrency: false, salutation: "Dear Sir,", body: "Hello", terms: "T" });
    assert.ok(h.startsWith("<!DOCTYPE html>"));
    assert.ok(h.includes("OIL FILTER") && h.includes("Dear Sir,") && h.includes("PO-7"));
  });
});
