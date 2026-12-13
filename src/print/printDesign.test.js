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

it("custom layout: the bill-number barcode sits under the bill-number field, once per copy, only when asked", async () => {
  const { renderLayoutDocument: render, defaultLayout: layoutOf, SAMPLE_DATA: sample } = await import("./printDesign.js");
  const layout = layoutOf("invoice");
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="5"><rect width="1" height="5"/></svg>';
  const plain = render(layout, "invoice", sample.invoice, { copies: 1 });
  assert.equal(plain.includes('class="el bc"'), false);
  const withCode = render(layout, "invoice", sample.invoice, { copies: 2, barcodeSvg: svg });
  assert.equal(withCode.split('class="el bc"').length - 1, 2);
  const no = layout.elements.find((e) => e.type === "field" && e.field === "invoiceNo");
  assert.ok(withCode.includes(`left:${no.x}mm;top:${no.y + no.h}mm;width:${no.w}mm;height:8mm`));
  // a layout without the field: top right corner
  const bare = { ...layout, elements: layout.elements.filter((e) => e !== no) };
  assert.ok(render(bare, "invoice", sample.invoice, { barcodeSvg: svg }).includes(`left:${(parseFloat(layout.width) || 210) - 70}mm;top:4mm`));
});
