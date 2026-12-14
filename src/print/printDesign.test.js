import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyDesign, generateStatementHTML } from "./printDesign.js";

const styleBase = {
  template: "pro",
  accent: "",
  fontScale: 100,
  logo: "",
  logoSize: 56,
  logoAlign: "left",
  logoX: 0,
  logoY: 0,
  headerNote: "",
  footerText: "TERMS & CONDITIONS\n1. Pay within 7 days",
  showSignatures: true,
};

const shell = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>t</title>
<style>.x{}</style></head><body>
<div class="invoice"><div class="hdr"><div class="shop-block"><div class="shop-name">Acme Shop</div></div></div>
<div class="footer">stamp</div></div></body></html>`;

describe("printDesign applyDesign footer + logo clearance", () => {
  it("applies footerText terms only on invoice kind", () => {
    const inv = applyDesign(shell, "invoice", styleBase);
    assert.match(inv, /class="footer s4-terms"/);
    assert.match(inv, /TERMS &amp; CONDITIONS/);

    const statement = applyDesign(shell, "statement", styleBase);
    assert.doesNotMatch(statement, /s4-terms/);
    assert.doesNotMatch(statement, /TERMS/);
    assert.match(statement, />stamp</);

    const voucher = applyDesign(shell, "voucher", styleBase);
    assert.doesNotMatch(voucher, /s4-terms/);
    assert.doesNotMatch(voucher, /TERMS/);
    assert.match(voucher, />stamp</);
  });

  it("reserves shop-name space for wide left logo and does not clip statement invoice", () => {
    const withLogo = { ...styleBase, logo: "data:image/png;base64,xx", logoSize: 56, logoAlign: "left" };
    const html = generateStatementHTML({
      shopName: "Acme Shop",
      title: "DEBIT NOTE",
      cols: [{ label: "Item" }],
      rows: [["A"]],
    }, withLogo);
    assert.match(html, /overflow:visible/);
    assert.match(html, /padding-left:171px/);
    assert.match(html, /s4-logo-wrap/);
    assert.doesNotMatch(html, /s4-terms/);
  });
});

it("custom layout: the bill-number barcode takes the first free place, once per copy, only when asked", async () => {
  const { renderLayoutDocument: render, defaultLayout: layoutOf, SAMPLE_DATA: sample, barcodeBoxFor } = await import("./printDesign.js");
  const layout = layoutOf("invoice");
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="5"><rect width="1" height="5"/></svg>';
  assert.equal(render(layout, "invoice", sample.invoice, { copies: 1 }).includes('class="el bc"'), false);
  const withCode = render(layout, "invoice", sample.invoice, { copies: 2, barcodeSvg: svg });
  assert.equal(withCode.split('class="el bc"').length - 1, 2);
  // the place lies over no other element of the layout
  const box = barcodeBoxFor(layout);
  const over = layout.elements.filter((e) => e.type !== "line").some((e) => e.x < box.x + box.w && e.x + e.w > box.x && e.y < box.y + 8 && e.y + e.h > box.y);
  assert.equal(over, false);
  assert.ok(withCode.includes(`left:${box.x}mm;top:${box.y}mm;width:${box.w}mm;height:8mm`));
  // a bill-number field with free room under it: the barcode goes there
  const roomy = { width: 210, height: 297, elements: [{ type: "field", field: "invoiceNo", x: 20, y: 50, w: 60, h: 5, align: "left" }] };
  assert.deepEqual(barcodeBoxFor(roomy), { x: 20, y: 55, w: 60, align: "left" });
});

it("default custom layouts keep every element inside the page", async () => {
  const { defaultLayout } = await import("./printDesign.js");
  for (const kind of ["invoice", "voucher", "statement"]) {
    const layout = defaultLayout(kind);
    for (const el of layout.elements) {
      const bottom = Number(el.y) + (Number(el.h) || 0);
      const right = Number(el.x) + (Number(el.w) || 0);
      // The voucher signatures sat at 152 mm on a 148 mm page and printed a blank second page.
      assert.ok(bottom <= layout.height, `${kind}: ${el.field || el.text || el.type} ends at ${bottom} mm on a ${layout.height} mm page`);
      assert.ok(right <= layout.width, `${kind}: ${el.field || el.text || el.type} ends at ${right} mm across a ${layout.width} mm page`);
    }
  }
});

it("a custom layout page is a closed box: an element placed below it adds no page", async () => {
  const { renderLayoutDocument, defaultLayout } = await import("./printDesign.js");
  const html = renderLayoutDocument(defaultLayout("voucher"), "voucher", { fields: { shopName: "S" }, items: [] }, { title: "T" });
  assert.match(html, /\.pg\{[^}]*overflow:hidden;contain:strict/);
  assert.equal((html.match(/class="pg"/g) || []).length, 1);
});
