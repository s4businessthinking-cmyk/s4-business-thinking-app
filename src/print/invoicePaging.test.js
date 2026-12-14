import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { invoiceRowLimits, paginateInvoiceItems } from "./invoicePaging.js";

const rows = (n) => Array.from({ length: n }, (_, i) => i + 1);
const sizes = (pages) => pages.map((p) => p.length);

describe("invoice page split", () => {
  it("a bill that fits is one page, from no lines up to the limit", () => {
    for (const n of [0, 1, 14, 22]) assert.deepEqual(sizes(paginateInvoiceItems(rows(n), 22, 22)), [n]);
  });

  it("a second page starts only when the first is full, and the totals never stand alone", () => {
    assert.deepEqual(sizes(paginateInvoiceItems(rows(23), 22, 22)), [22, 1]);
    assert.deepEqual(sizes(paginateInvoiceItems(rows(44), 22, 22)), [22, 22]);
    assert.deepEqual(sizes(paginateInvoiceItems(rows(45), 22, 22)), [22, 22, 1]);
    // the last page holds fewer rows than the others (terms under the totals)
    assert.deepEqual(sizes(paginateInvoiceItems(rows(20), 19, 22)), [19, 1]);
    assert.deepEqual(sizes(paginateInvoiceItems(rows(41), 19, 22)), [22, 19]);
    assert.deepEqual(sizes(paginateInvoiceItems(rows(42), 19, 22)), [22, 19, 1]);
  });

  it("keeps every line once and in order", () => {
    assert.deepEqual(paginateInvoiceItems(rows(60), 19, 22).flat(), rows(60));
  });

  it("is safe with something that is not a list", () => {
    assert.deepEqual(paginateInvoiceItems(null), [[]]);
  });
});

describe("rows per page", () => {
  it("22 rows at normal text; more at smaller text", () => {
    assert.deepEqual(invoiceRowLimits({ fontScale: 100 }), { lastMax: 22, contMax: 22 });
    assert.deepEqual(invoiceRowLimits({ fontScale: 90 }), { lastMax: 24, contMax: 24 });
    assert.deepEqual(invoiceRowLimits({ fontScale: 80 }), { lastMax: 27, contMax: 27 });
    assert.deepEqual(invoiceRowLimits({}), { lastMax: 22, contMax: 22 });
  });

  it("fewer at larger text, never more than at the step before", () => {
    let prev = 22;
    for (const scale of [105, 110, 115, 120, 125, 130, 135, 140]) {
      const { lastMax, contMax } = invoiceRowLimits({ fontScale: scale });
      assert.ok(lastMax <= prev && lastMax >= 1, `scale ${scale}`);
      assert.equal(contMax, lastMax);
      prev = lastMax;
    }
    assert.equal(invoiceRowLimits({ fontScale: 110 }).lastMax, 15);
    assert.equal(invoiceRowLimits({ fontScale: 120 }).lastMax, 12);
    // a size between two steps takes the next step up
    assert.equal(invoiceRowLimits({ fontScale: 112 }).lastMax, invoiceRowLimits({ fontScale: 115 }).lastMax);
  });

  it("terms and conditions take rows from the last page only", () => {
    const terms = "1. No returns.\n2. Warranty as per maker.\n3. Pay in 30 days.\n4. Dubai courts.";
    assert.deepEqual(invoiceRowLimits({ fontScale: 100, termsText: terms }), { lastMax: 19, contMax: 22 });
    assert.deepEqual(invoiceRowLimits({ fontScale: 100, termsText: "\n \n" }), { lastMax: 22, contMax: 22 });
  });
});
