// How the lines of a sales or purchase invoice are split across A4 pages. Pure, so it can be tested without a browser.
import { clampFontScale } from "./printDesign.js";

const PAGE_ROWS = 22;
// Rows that fit with the totals on one A4 page at larger text, measured by printing (docs/PRINT_GAP_2026-12-14.md) and
// taken one lower. Above 120% the header and totals wrap onto more lines, so the count drops sharply.
const ROWS_AT_SCALE = [[105, 18], [110, 15], [115, 14], [120, 12], [125, 5], [130, 4], [135, 4], [140, 3]];
/**
 * How many item rows fit on an A4 page at a text size. Smaller text: 22 / zoom. Larger text: the measured table. On
 * the last page each line of terms and conditions under the totals takes about half a row.
 */
export function invoiceRowLimits({ fontScale = 100, termsText = "" } = {}) {
  const scale = clampFontScale(fontScale);
  const rows = scale <= 100 ? Math.floor(PAGE_ROWS / (scale / 100)) : (ROWS_AT_SCALE.find(([s]) => scale <= s) || ROWS_AT_SCALE[ROWS_AT_SCALE.length - 1])[1];
  const termLines = String(termsText || "").split(/\r?\n/).filter((x) => x.trim()).length;
  const contMax = Math.max(2, rows);
  const lastMax = Math.max(1, rows - Math.ceil(termLines * 0.6));
  return { lastMax, contMax };
}

/**
 * Split invoice lines across pages. The last page carries the totals, words, signatures and terms and holds up to
 * lastMax rows; every page before it holds contMax. A bill that fits is one page.
 */
export function paginateInvoiceItems(items, lastMax = PAGE_ROWS, contMax = PAGE_ROWS) {
  const list = Array.isArray(items) ? items : [];
  const pages = [];
  const rest = list.slice();
  // At least one row stays for the last page, so the totals never stand alone under a bare header.
  while (rest.length > lastMax) pages.push(rest.splice(0, Math.min(contMax, rest.length - 1)));
  pages.push(rest);
  return pages;
}
