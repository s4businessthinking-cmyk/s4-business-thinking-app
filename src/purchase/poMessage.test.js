import test from "node:test";
import assert from "node:assert/strict";
import { poEmailParts } from "./poMessage.js";

test("e-mail lists every line with quantity and rate, the total and the shop", () => {
  const { subject, body } = poEmailParts({
    orderNo: "PO-0007", orderDate: "2026-12-10", expectedDate: "2026-12-17", vendorName: "Gulf Auto", grandTotal: 132.5,
    items: [{ name: "Air Filter", code: "A1", qty: 10, unit: "Pcs", unitCost: 5 }, { name: "Brake Pad", qty: 4, unit: "Box", unitCost: 0 }],
  }, { shopName: "My Shop", cur: "AED" });
  assert.equal(subject, "Purchase order PO-0007 - My Shop");
  const lines = body.split("\n");
  assert.equal(lines[0], "Dear Gulf Auto,");
  assert.ok(lines.includes("1. Air Filter [A1] - 10 Pcs x 5.00"));
  assert.ok(lines.includes("2. Brake Pad - 4 Box"), "no rate typed: no rate shown");
  assert.ok(lines.includes("Total (incl. VAT): AED 132.50"));
  assert.ok(lines.includes("Needed by: 17/12/2026"));
  assert.equal(lines.at(-1), "- My Shop");
});
