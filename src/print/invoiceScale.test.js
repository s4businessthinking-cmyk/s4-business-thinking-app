import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyDesign, clampFontScale, fullSheetMinHeight, invoiceScaleCss } from "./printDesign.js";

describe("invoice text-size scale", () => {
  it("leaves 100% unzoomed", () => {
    assert.equal(clampFontScale(100), 100);
    assert.equal(invoiceScaleCss(100), "");
  });

  it("zooms the type and never sets the sheet height itself", () => {
    // min-height:100% of the page here put a one-line bill's totals on page 2 at 80 / 90 / 95%.
    for (const scale of [70, 80, 90, 95, 105, 120, 140]) {
      const css = invoiceScaleCss(scale);
      assert.match(css, new RegExp(`zoom:${scale / 100}`));
      assert.match(css, new RegExp(`--s4-zoom:${scale / 100}`));
      assert.doesNotMatch(css, /min-height/);
    }
  });

  it("a full-page sheet is the page less both margins and a spare, divided by the zoom", () => {
    assert.equal(fullSheetMinHeight(297, 8), "calc(279mm / var(--s4-zoom, 1))");
    assert.equal(fullSheetMinHeight(210, 8), "calc(192mm / var(--s4-zoom, 1))");
    assert.equal(fullSheetMinHeight(279.4, 8), "calc(261.4mm / var(--s4-zoom, 1))");
  });
});

describe("design CSS added to a built-in document", () => {
  const doc = (page) => `<html><head><style>@page{${page}}.invoice{}</style></head><body><div class="invoice"><div class="shop-name">S</div></div></body></html>`;
  const style = { template: "pro", fontScale: 90, logo: "", headerNote: "", footerText: "" };

  it("keeps the paper the document asked for (A5, Letter and thermal were printed on A4)", () => {
    for (const page of ["size:A5;margin:8mm", "size:8.5in 11in;margin:8mm", "size:80mm auto;margin:3mm"]) {
      const out = applyDesign(doc(page), "invoice", style);
      assert.equal((out.match(/@page/g) || []).length, 1);
      assert.ok(out.includes(`@page{${page}}`));
      assert.doesNotMatch(out, /size:A4/);
    }
  });
});

describe("status stamp", () => {
  it("marks a draft and a cancelled bill, nothing else", async () => {
    const { statusStamp } = await import("./printDesign.js");
    assert.match(statusStamp("draft").html, />DRAFT</);
    assert.match(statusStamp("cancelled").html, />CANCELLED</);
    assert.match(statusStamp("cancelled", true).html, />বাতিল</);
    // out of the layout flow, so it can never add a page
    assert.match(statusStamp("draft").css, /position:absolute/);
    for (const status of ["confirmed", "paid", "partial", "", undefined]) assert.deepEqual(statusStamp(status), { html: "", css: "" });
  });
});

describe("totals stay at the bottom of every page", () => {
  const style = { template: "pro", fontScale: 100, logo: "", headerNote: "", footerText: "" };
  // What the invoice builders write for a page-size bill: every sheet fills its page and pins its bottom block.
  const doc = `<html><head><style>@page{size:A4;margin:8mm}.invoice{display:flex;flex-direction:column;min-height:${fullSheetMinHeight(297, 8)}}.sheet-bot{flex:0 0 auto;margin-top:auto}</style></head><body><div class="invoice paged"><div class="shop-name">S</div><div class="sheet-bot"></div></div><div class="invoice paged"><div class="sheet-bot"></div></div></body></html>`;

  it("the design CSS does not un-pin or shrink the sheets of a multi-page bill", () => {
    const out = applyDesign(doc, "invoice", style);
    // a multi-page sheet used to get min-height:0 and margin-top:0 here: the totals floated under the last line
    assert.doesNotMatch(out, /\.invoice\.paged\{[^}]*min-height:0/);
    assert.doesNotMatch(out, /\.sheet-bot\{[^}]*margin-top:0/);
    assert.match(out, /min-height:calc\(279mm \/ var\(--s4-zoom, 1\)\)/);
    assert.match(out, /\.sheet-bot\{flex:0 0 auto;margin-top:auto\}/);
  });

  it("each sheet still ends its page, the last one does not start an empty one", () => {
    const out = applyDesign(doc, "invoice", style);
    assert.match(out, /\.invoice\.paged\{page-break-after:always;break-after:page\}/);
    assert.match(out, /\.invoice\.paged:last-of-type\{page-break-after:auto;break-after:auto\}/);
  });
});
