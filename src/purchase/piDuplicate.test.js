import assert from "node:assert/strict";
import test from "node:test";
import { findPiDuplicates, piDuplicateHeaderKey, piSaveDuplicate } from "./piDuplicate.js";

test("the early warning waits until supplier, supplier invoice no and date are all in", () => {
  assert.equal(piDuplicateHeaderKey({ vendorId: "v1", supplierInvoiceNo: "", invoiceDate: "2026-11-30" }), "");
  assert.equal(piDuplicateHeaderKey({ vendorId: "", vendorName: " ", supplierInvoiceNo: "A1", invoiceDate: "2026-11-30" }), "");
  assert.equal(piDuplicateHeaderKey({ vendorId: "v1", supplierInvoiceNo: "A1", invoiceDate: "" }), "");
  // Same normalisation as the save check: case and spacing do not make a new header.
  assert.equal(
    piDuplicateHeaderKey({ vendorId: "v1", supplierInvoiceNo: "  inv  7 ", invoiceDate: "2026-11-30T09:00" }),
    piDuplicateHeaderKey({ vendorId: "v1", supplierInvoiceNo: "INV 7", invoiceDate: "2026-11-30" }),
  );
  assert.equal(piDuplicateHeaderKey({ vendorName: "Parts Co", supplierInvoiceNo: "A1", invoiceDate: "2026-11-30" }), "parts co|a1|2026-11-30");
});

test("a second save of the same supplier bill on the same date is caught; another date only warns", () => {
  const first = { id: "pi-1", invoiceNo: "PI-0001", vendorId: "v1", vendorName: "Parts Co", supplierInvoiceNo: "INV-7", invoiceDate: "2026-11-30", status: "confirmed" };
  const second = { vendorId: "v1", vendorName: "Parts Co", supplierInvoiceNo: " inv-7 ", invoiceDate: "2026-11-30" };

  // Nothing saved yet: the first save goes through.
  assert.deepEqual(findPiDuplicates(second, []), { sameDay: null, other: null });
  // Once the first is in the list (on screen or on the device), the second is the same bill: refused.
  assert.equal(findPiDuplicates(second, [first]).sameDay.invoiceNo, "PI-0001");
  // Matched by supplier name when the bill was typed without picking the vendor.
  assert.equal(findPiDuplicates({ ...second, vendorId: "", vendorName: "PARTS co" }, [first]).sameDay.id, "pi-1");
  // Another date: not the same-day block, but reported so the user is asked.
  const otherDay = findPiDuplicates({ ...second, invoiceDate: "2026-12-01" }, [first]);
  assert.equal(otherDay.sameDay, null);
  assert.equal(otherDay.other.id, "pi-1");
  // A cancelled or deleted bill, another supplier, or the bill being edited itself does not count.
  assert.equal(findPiDuplicates(second, [{ ...first, status: "cancelled" }]).sameDay, null);
  assert.equal(findPiDuplicates(second, [{ ...first, isDeleted: true }]).sameDay, null);
  assert.equal(findPiDuplicates({ ...second, vendorId: "v2", vendorName: "Other" }, [first]).sameDay, null);
  assert.equal(findPiDuplicates(second, [first], "pi-1").sameDay, null);
});

test("save check blocks a same-day, other-day or lookalike duplicate", () => {
  const first = { id: "pi-1", invoiceNo: "PI-0001", vendorId: "v1", vendorName: "Parts Co", supplierInvoiceNo: "INV-7", invoiceDate: "2026-11-30", grandTotal: 525, status: "confirmed" };
  const bill = { vendorId: "v1", vendorName: "Parts Co", supplierInvoiceNo: "inv-7", invoiceDate: "2026-11-30", grandTotal: 100 };

  assert.equal(piSaveDuplicate(bill, [first]).kind, "sameDay");
  const otherDay = piSaveDuplicate({ ...bill, invoiceDate: "2026-12-02" }, [first]);
  assert.equal(otherDay.kind, "otherDay");
  assert.equal(otherDay.match.invoiceNo, "PI-0001");

  const noRef = { vendorId: "v1", vendorName: "Parts Co", supplierInvoiceNo: "", invoiceDate: "2026-11-30", grandTotal: 525.004 };
  assert.equal(piSaveDuplicate(noRef, [first]).kind, "lookalike");
  assert.equal(piSaveDuplicate({ ...noRef, vendorId: "", vendorName: "parts  co" }, [first]).kind, "lookalike");
});

test("save check lets a distinct bill, the bill being edited and cancelled bills through", () => {
  const first = { id: "pi-1", invoiceNo: "PI-0001", vendorId: "v1", vendorName: "Parts Co", supplierInvoiceNo: "INV-7", invoiceDate: "2026-11-30", grandTotal: 525, status: "confirmed" };
  const bill = { vendorId: "v1", vendorName: "Parts Co", supplierInvoiceNo: "INV-8", invoiceDate: "2026-11-30", grandTotal: 525 };

  assert.equal(piSaveDuplicate(bill, [first]), null);
  assert.equal(piSaveDuplicate({ ...bill, supplierInvoiceNo: "INV-7" }, [first], "pi-1"), null);
  assert.equal(piSaveDuplicate({ ...bill, supplierInvoiceNo: "INV-7" }, [{ ...first, status: "cancelled" }]), null);

  const noRef = { ...bill, supplierInvoiceNo: "" };
  assert.equal(piSaveDuplicate({ ...noRef, grandTotal: 526 }, [first]), null);
  assert.equal(piSaveDuplicate({ ...noRef, invoiceDate: "2026-12-01" }, [first]), null);
  assert.equal(piSaveDuplicate({ ...noRef, vendorId: "v2", vendorName: "Other" }, [first]), null);
  assert.equal(piSaveDuplicate(noRef, [{ ...first, isDeleted: true }]), null);
});
