import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { invoiceRowLimits, paginateInvoiceItems, invoiceLineUnits, invoiceRowFill, invoiceRowFillHtml, invoiceRowTypeLimit, ROW_TYPE_COST_MM } from "./invoicePaging.js";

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
      assert.ok(lastMax <= prev && lastMax >= 10, `scale ${scale} → ${lastMax}`);
      assert.equal(contMax, lastMax);
      prev = lastMax;
    }
    assert.equal(invoiceRowLimits({ fontScale: 110 }).lastMax, 16);
    assert.equal(invoiceRowLimits({ fontScale: 120 }).lastMax, 13);
    assert.equal(invoiceRowLimits({ fontScale: 125 }).lastMax, 12);
    assert.equal(invoiceRowLimits({ fontScale: 140 }).lastMax, 10);
    // a size between two steps takes the next step up
    assert.equal(invoiceRowLimits({ fontScale: 112 }).lastMax, invoiceRowLimits({ fontScale: 115 }).lastMax);
  });

  it("terms and conditions take rows from the last page only", () => {
    const terms = "1. No returns.\n2. Warranty as per maker.\n3. Pay in 30 days.\n4. Dubai courts.";
    assert.deepEqual(invoiceRowLimits({ fontScale: 100, termsText: terms }), { lastMax: 19, contMax: 22 });
    assert.deepEqual(invoiceRowLimits({ fontScale: 100, termsText: "\n \n" }), { lastMax: 22, contMax: 22 });
  });
});

describe("filling the paper between the lines and the pinned totals", () => {
  const plain = (n) => ({ units: n, rows: n, limit: 22, maxFontPx: 13 });

  it("a full page is left as it is", () => {
    assert.deepEqual(invoiceRowFill(plain(22)), { fontPx: 11, padMm: 0, fillerMm: 0 });
    assert.deepEqual(invoiceRowFill({ units: 25, rows: 20, limit: 22 }), { fontPx: 11, padMm: 0, fillerMm: 0 });
    assert.deepEqual(invoiceRowFill({}), { fontPx: 11, padMm: 0, fillerMm: 0 });
  });

  it("17 lines: modest pad, plain type, no empty stretch (dense sheet may grow a little)", () => {
    const fill = invoiceRowFill(plain(17));
    assert.equal(fill.fontPx, 11);
    assert.ok(fill.padMm > 0.05 && fill.padMm < 0.5, `pad ${fill.padMm}`);
    assert.equal(fill.fillerMm, 0);
  });

  it("never uses more than about half of the free paper", () => {
    for (let n = 1; n <= 22; n += 1) {
      const fill = invoiceRowFill(plain(n));
      const fromFont = ROW_TYPE_COST_MM[fill.fontPx] || 0;
      const used = n * (2 * fill.padMm + fromFont) + fill.fillerMm;
      assert.ok(used <= (22 - n) * 5 * 0.55 + 0.5, `${n} lines use ${used} mm`);
    }
  });

  it("a sparse sheet keeps plain item rows; free space is an empty stretch only", () => {
    const one = invoiceRowFill(plain(1));
    assert.deepEqual(one, { fontPx: 11, padMm: 0, fillerMm: 57.8 });
    const five = invoiceRowFill(plain(5));
    assert.deepEqual(five, { fontPx: 11, padMm: 0, fillerMm: 46.8 });
    assert.equal(invoiceRowFill(plain(0)).fillerMm, 60.5);
    assert.equal(invoiceRowFill(plain(2)).fontPx, 11);
    assert.equal(invoiceRowFill(plain(2)).padMm, 0);
  });

  it("wrapped descriptions count as more than one line, so they keep their room", () => {
    assert.equal(invoiceLineUnits({ name: "Brake pad set front 17", code: "BRK-1017", brand: "Bosch" }), 1);
    const long = invoiceLineUnits({ name: "Heavy duty brake pad set front axle ceramic compound with wear sensor and fitting kit", code: "BRK-1", brand: "Bosch" });
    assert.equal(long, 2.6);
    // larger text size narrows the column: the same name takes a line more
    assert.ok(invoiceLineUnits({ name: "Brake pad set front ceramic compound 4 pcs", code: "BRK-1017", brand: "Bosch" }, { fontScale: 110 }) > 1);
    // the name the row counts were measured with stays one row at every text size
    for (const fontScale of [105, 110, 120, 130, 140]) assert.equal(invoiceLineUnits({ name: "Brake pad set front 17", code: "BRK-1017", brand: "Bosch" }, { fontScale }), 1);
    assert.ok(invoiceLineUnits({ name: "Brake pad", nameAr: "x" }, { arabic: true }) > invoiceLineUnits({ name: "Brake pad", nameAr: "x" }));
    // twenty lines, three of them long: they need the whole page, no room is taken
    assert.deepEqual(invoiceRowFill({ units: 17 + 3 * long, rows: 20, limit: 22 }), { fontPx: 11, padMm: 0, fillerMm: 0 });
  });

  it("a page before the last one uses the room above its 'continued' box", () => {
    const cont = invoiceRowFill({ units: 22, rows: 22, limit: 22, continued: true });
    assert.ok(cont.padMm > 0 || cont.fontPx > 11);
    assert.deepEqual(invoiceRowFill({ units: 22, rows: 22, limit: 22 }), { fontPx: 11, padMm: 0, fillerMm: 0 });
  });

  it("writes the table variables and an empty row with one cell per column", () => {
    const html = invoiceRowFillHtml({ fontPx: 13, padMm: 2.18, fillerMm: 79 }, 9);
    assert.equal(html.style, ' style="--s4-row-pad:2.18mm;--s4-row-font:13px"');
    assert.equal((html.filler.match(/<td style="height:79mm"><\/td>/g) || []).length, 9);
    assert.deepEqual(invoiceRowFillHtml({ fontPx: 11, padMm: 0, fillerMm: 0 }, 9), { style: "", filler: "" });
  });
});

describe("larger row type only where no description can wrap", () => {
  const item = (name, code = "BRK-1017", brand = "Bosch") => ({ name, code, brand });

  it("short names allow 13 px, medium 12 px, long none", () => {
    assert.equal(invoiceRowTypeLimit([item("Brake pad set front")]), 13);
    assert.equal(invoiceRowTypeLimit([item("Brake pad set front 17")]), 12);
    assert.equal(invoiceRowTypeLimit([item("Brake pad set front"), item("Brake pad set front ceramic compound")]), 11);
    assert.equal(invoiceRowTypeLimit([item("Brake pad", "A-VERY-LONG-PART-NUMBER-0001")]), 11);
  });

  it("never with Arabic names or a text size above 100%", () => {
    assert.equal(invoiceRowTypeLimit([item("Brake pad")], { arabic: true }), 11);
    assert.equal(invoiceRowTypeLimit([item("Brake pad")], { fontScale: 110 }), 11);
    assert.equal(invoiceRowTypeLimit([item("Brake pad")], { fontScale: 90 }), 13);
  });

  it("the fill never goes above the type the items allow", () => {
    // Dense enough to grow type; sparse sheets stay at 11 px by design.
    assert.equal(invoiceRowFill({ units: 12, rows: 12, limit: 22, maxFontPx: 11 }).fontPx, 11);
    assert.equal(invoiceRowFill({ units: 12, rows: 12, limit: 22, maxFontPx: 12 }).fontPx, 12);
    assert.equal(invoiceRowFill({ units: 12, rows: 12, limit: 22, maxFontPx: 13 }).fontPx, 12);
    assert.equal(invoiceRowFill({ units: 1, rows: 1, limit: 22, maxFontPx: 13 }).fontPx, 11);
  });
});

describe("rows per page on other paper", () => {
  it("a shorter page holds fewer rows, a longer one more, never less than one", () => {
    assert.equal(invoiceRowLimits({ pageHeightMm: 297 }).lastMax, 22);
    assert.equal(invoiceRowLimits({ pageHeightMm: 279.4 }).lastMax, 18);
    assert.equal(invoiceRowLimits({ pageHeightMm: 304.8 }).lastMax, 23);
    assert.equal(invoiceRowLimits({ pageHeightMm: 210 }).lastMax, 3);
    assert.equal(invoiceRowLimits({ pageHeightMm: 152.4 }).lastMax, 1);
  });
});

describe("page split by the height of the lines", () => {
  const item = (name) => ({ name, code: "BRK-1", brand: "Bosch" });
  const short = item("Brake pad set");
  const long = item("Heavy duty brake pad set front axle ceramic compound with wear sensor and fitting kit");
  const units = (it) => invoiceLineUnits(it);

  it("long descriptions cut the page earlier", () => {
    // 15 long lines are 39 plain rows: one page of 22 rows cannot hold them
    const pages = paginateInvoiceItems(Array.from({ length: 15 }, () => long), 22, 22, units);
    assert.ok(pages.length >= 2);
    for (const page of pages) assert.ok(page.reduce((t, it) => t + units(it), 0) <= 22);
    assert.equal(pages.flat().length, 15);
  });

  it("short lines split exactly as a plain count", () => {
    const list = Array.from({ length: 45 }, () => short);
    assert.deepEqual(paginateInvoiceItems(list, 22, 22, units).map((p) => p.length), [22, 22, 1]);
  });

  it("a single line taller than a page still gets a page and does not loop", () => {
    const giant = item("x".repeat(3000));
    assert.deepEqual(paginateInvoiceItems([giant], 22, 22, units).map((p) => p.length), [1]);
    assert.deepEqual(paginateInvoiceItems([giant, giant, short], 22, 22, units).map((p) => p.length), [1, 1, 1]);
  });

  it("two long names stay on one page at 100–140% text (regression: 2 items → 2 pages)", () => {
    const two = [long, long];
    for (const fontScale of [100, 110, 125, 140]) {
      const { lastMax, contMax } = invoiceRowLimits({ fontScale });
      const pages = paginateInvoiceItems(two, lastMax, contMax, (it) => invoiceLineUnits(it, { fontScale }));
      assert.equal(pages.length, 1, `fontScale ${fontScale}`);
      assert.equal(pages[0].length, 2);
    }
  });
});
