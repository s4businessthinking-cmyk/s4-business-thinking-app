import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

// ReturnCreditButton.jsx is JSX, so it is bundled with the app's own esbuild and rendered to HTML with react-dom/server.
const here = fileURLToPath(new URL(".", import.meta.url));
const outDir = mkdtempSync(join(tmpdir(), "s4-return-credit-btn-"));
const outFile = join(outDir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      'export { default as ReturnCreditButton } from "./ReturnCreditButton.jsx";',
      'export { planSettleLeftoverReturnCredits, returnCreditPlanSummary } from "../returns/returnsDomain.js";',
      'export { createElement } from "react";',
      'export { renderToStaticMarkup } from "react-dom/server";',
    ].join("\n"),
    resolveDir: here, loader: "js",
  },
  bundle: true, format: "esm", platform: "node", outfile: outFile, logLevel: "silent", loader: { ".js": "jsx", ".jsx": "jsx" }, jsx: "automatic",
  banner: { js: `import { createRequire as __cr } from "node:module"; const require = __cr(${JSON.stringify(import.meta.url)});` },
});
const { ReturnCreditButton, planSettleLeftoverReturnCredits, returnCreditPlanSummary, createElement, renderToStaticMarkup } = await import(pathToFileURL(outFile).href);
test.after(() => rmSync(outDir, { recursive: true, force: true }));

const invoices = [
  { id: "paid", invoiceNo: "PI-1", vendorId: "v1", vendorName: "Gulf", status: "paid", grandTotal: 100, amountPaid: 100, balanceDue: 0, invoiceDate: "2026-01-01" },
  { id: "due1", invoiceNo: "PI-2", supplierInvoiceNo: "G-77", vendorId: "v1", vendorName: "Gulf", status: "confirmed", grandTotal: 30, amountPaid: 0, balanceDue: 30, invoiceDate: "2026-01-10" },
  { id: "due2", invoiceNo: "PI-3", vendorId: "v1", vendorName: "Gulf", status: "confirmed", grandTotal: 50, amountPaid: 0, balanceDue: 50, invoiceDate: "2026-01-12" },
];
const advance = { id: "pr1", returnNo: "PR-1", status: "confirmed", partyId: "v1", partyName: "Gulf", invoiceId: "paid", invoiceNo: "PI-1", appliedToInvoice: 0, refundAmount: 40, refundMode: "advance", returnDate: "2026-01-15" };
const cashRefunded = { id: "pr0", returnNo: "PR-0", status: "confirmed", partyId: "v1", partyName: "Gulf", invoiceId: "paid", invoiceNo: "PI-1", appliedToInvoice: 0, refundAmount: 90, refundVoucherId: "pv0", returnDate: "2026-01-02" };
const planFor = (returns) => (p) => planSettleLeftoverReturnCredits({ returns, invoices, vendorId: p.id, vendorName: p.name, partyIdKey: "vendorId", partyNameKey: "vendorName" });
const vendor = { id: "v1", name: "Gulf" };

test("the confirm lists each return, each bill and the amount", () => {
  const summary = returnCreditPlanSummary(planFor([advance, cashRefunded])(vendor));
  assert.deepEqual(summary, {
    total: 40,
    lines: [{ returnNo: "PR-1", invoiceNo: "PI-2 (G-77)", amount: 30 }, { returnNo: "PR-1", invoiceNo: "PI-3", amount: 10 }],
  });
});

test("button shows the usable credit; rendering it writes nothing", () => {
  let applied = 0;
  const html = renderToStaticMarkup(createElement(ReturnCreditButton, {
    bn: false, party: vendor, getPlan: planFor([advance]), onApply: async () => { applied += 1; },
  }));
  assert.match(html, /Apply open return credit \(40\.00\)/);
  assert.equal(applied, 0);
  const bnHtml = renderToStaticMarkup(createElement(ReturnCreditButton, { bn: true, party: vendor, getPlan: planFor([advance]), onApply: async () => {} }));
  assert.match(bnHtml, /খোলা রিটার্ন ক্রেডিট প্রয়োগ \(40\.00\)/);
});

test("button is hidden with no usable credit (cash-refunded return only, or no supplier)", () => {
  const props = { bn: false, getPlan: planFor([cashRefunded]), onApply: async () => {} };
  assert.equal(renderToStaticMarkup(createElement(ReturnCreditButton, { ...props, party: vendor })), "");
  assert.equal(renderToStaticMarkup(createElement(ReturnCreditButton, { ...props, getPlan: planFor([advance]), party: null })), "");
});
