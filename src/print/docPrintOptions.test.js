import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { coverTextOf, defaultDocPrintOptions, defaultDocPrintTexts, itemLabelOf, mergeDocPrintOptions } from "./docPrintOptions.js";

describe("docPrintOptions", () => {
  it("starts with nothing hidden and no covering letter", () => {
    const o = defaultDocPrintOptions("po");
    assert.equal(o.hideCompany, false);
    assert.equal(o.hideParty, false);
    assert.equal(o.hideBrand, false);
    assert.equal(o.hideRateAmount, false);
    assert.equal(o.salutation, "");
    assert.equal(o.body, "");
    assert.equal(o.showPreview, null);
  });

  it("keeps the old print look: purchase documents show the currency, sales documents do not", () => {
    assert.equal(defaultDocPrintOptions("po").printCurrency, true);
    assert.equal(defaultDocPrintOptions("so").printCurrency, false);
    assert.equal(defaultDocPrintOptions("quote").printCurrency, false);
  });

  it("merges saved choices and ignores wrongly typed or unknown values", () => {
    const o = mergeDocPrintOptions("quote", { hideBrand: true, hideTax: "yes", salutation: "Dear Sir,", bogus: 1, showPreview: false });
    assert.equal(o.hideBrand, true);
    assert.equal(o.hideTax, false);
    assert.equal(o.salutation, "Dear Sir,");
    assert.equal(o.showPreview, false);
    assert.equal(o.bogus, undefined);
    assert.equal(mergeDocPrintOptions("quote", null).hideBrand, false);
  });

  it("an unknown kind falls back to the purchase order set", () => {
    assert.equal(defaultDocPrintOptions("zzz").printCurrency, true);
  });

  it("load default values gives a salutation and body per language", () => {
    assert.equal(defaultDocPrintTexts("po", "en").salutation, "Dear Sir,");
    assert.match(defaultDocPrintTexts("po", "en").body, /supply the following items/);
    assert.ok(defaultDocPrintTexts("quote", "bn").body.length > 0);
  });

  it("cover text is trimmed and blank parts stay empty", () => {
    assert.deepEqual(coverTextOf({ salutation: " Dear Sir, ", body: "", terms: "Net 30\r\n" }), { salutation: "Dear Sir,", body: "", terms: "Net 30" });
    assert.deepEqual(coverTextOf(null), { salutation: "", body: "", terms: "" });
  });

  it("item text drops code and brand when switched off", () => {
    const it = { name: "OIL FILTER", code: "ME01", brand: "ANWAR" };
    assert.equal(itemLabelOf(it, {}), "OIL FILTER · ME01 · ANWAR");
    assert.equal(itemLabelOf(it, { hideBrand: true }), "OIL FILTER · ME01");
    assert.equal(itemLabelOf(it, { hideCode: true }), "OIL FILTER · ANWAR");
    assert.equal(itemLabelOf(it, { hideCode: true, hideBrand: true }), "OIL FILTER");
  });
});
