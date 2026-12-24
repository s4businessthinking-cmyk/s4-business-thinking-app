import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

// The purchase bill window is a browser component (.jsx imports): it is bundled and rendered to HTML as-is.
const here = fileURLToPath(new URL(".", import.meta.url));
const outDir = mkdtempSync(join(tmpdir(), "s4-po-window-"));
const outFile = join(outDir, "bundle.mjs");
await build({
  stdin: {
    contents: `
      import React from "react";
      import { renderToStaticMarkup } from "react-dom/server.browser";
      import PurchaseInvoiceDesktopForm from "./PurchaseInvoiceDesktopForm.jsx";
      import { PI_PAY_METHODS, PI_STATUSES, PI_UNITS, piCalcLine, piEmptyCurrent } from "./purchaseShared.js";
      import { piFmt2, piN2 } from "../shared/appShared.jsx";
      export function render(props) {
        const helpers = { piCalcLine, piFmt2, piN2, PI_PAY_METHODS, PI_STATUSES, PI_UNITS, emptyCurrent: piEmptyCurrent };
        const noop = () => {};
        return renderToStaticMarkup(React.createElement(PurchaseInvoiceDesktopForm, {
          lang: "en", shopId: "s1", shop: {}, products: [], vendors: [], invoices: [], helpers,
          form: { invoiceDate: "2026-12-20", expectedDate: "2026-12-24", supplierInvoiceNo: "", vendorName: "Gulf Spares", vendorId: "v1", vendorMobile: "", refNo: "R-1", note: "", paymentMethod: "credit", amountPaid: "" },
          setField: noop, setLines: noop, setCurrent: noop, current: piEmptyCurrent(),
          lines: [{ id: "a", productId: "p1", name: "Brake Pad", code: "BP-1", brand: "Bosch", unit: "Pcs", qty: "2", unitCost: "50", taxPerc: "5", discountPerc: "0", discountFlat: "", salePrice: "" }],
          totals: { sub: 100, disc: 0, tax: 5, adjustment: 0, grand: 105 }, paid: 0, balance: 0,
          invoiceNo: "PO-0001", saving: false, nameRef: React.createRef(), qtyRef: React.createRef(),
          onSelectProduct: noop, onChangeCurrentUnit: noop, onAddCurrent: noop, onDelLine: noop, onPickVendor: noop,
          onConfirm: noop, onSaveDraft: noop, onClose: noop, onNew: noop, onOpenInvoice: noop, toast: noop, canPrint: true,
          ...props,
        }));
      }`,
    resolveDir: here, loader: "jsx",
  },
  bundle: true, format: "esm", platform: "node", outfile: outFile, logLevel: "silent", jsx: "automatic",
  loader: { ".js": "jsx", ".jsx": "jsx", ".png": "dataurl", ".jpg": "dataurl", ".svg": "dataurl", ".css": "empty" },
  external: ["firebase", "firebase/*"],
});
const { render } = await import(pathToFileURL(outFile).href);
test.after(() => rmSync(outDir, { recursive: true, force: true }));

test("purchase order window: the purchase bill window in order mode", () => {
  const h = render({ docMode: "order", onPrintDoc: () => {} });
  for (const text of ["PURCHASE ORDER", "PO No", "PO-0001", "Order Date", "Expected On", "Ref. No", "Gulf Spares", "Brake Pad", "New Product [F9]", "(F10)", "F8 - Purchase History", "▼ Home", "Search (F7)", "New (Ctrl+N)", "Print (Ctrl+P)", "Save (Ctrl+S)", "TOTAL"]) {
    assert.ok(h.includes(text), text);
  }
  for (const text of ["PURCHASE INVOICE", "Supplier Inv. No", "Pay Mode", "Amount Paid", "Scan Bill", "Sale Price", "Dis Amt", "Dis %", "Supplier TRN", "Draft (Ctrl+Shift+S)", "Paid 0.00", "Adj."]) {
    assert.ok(!h.includes(text), `no ${text}`);
  }
  assert.ok(!/readonly|disabled=""[^>]*Save/i.test(h.match(/<fieldset[^>]*>/)?.[0] || ""), "the order is editable");
});

test("purchase bill window keeps its own fields", () => {
  const h = render({});
  for (const text of ["PURCHASE INVOICE", "PI No", "Supplier Inv. No", "Pay Mode", "Sale Price", "Dis %", "Scan Bill", "Draft (Ctrl+Shift+S)"]) {
    assert.ok(h.includes(text), text);
  }
  assert.ok(!h.includes("PURCHASE ORDER") && !h.includes("Expected On"));
});
