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
export function invoiceRowLimits({ fontScale = 100, termsText = "", pageHeightMm = 297 } = {}) {
  const scale = clampFontScale(fontScale);
  const a4Rows = scale <= 100 ? Math.floor(PAGE_ROWS / (scale / 100)) : (ROWS_AT_SCALE.find(([s]) => scale <= s) || ROWS_AT_SCALE[ROWS_AT_SCALE.length - 1])[1];
  // The counts above are for A4. A shorter paper loses a row for every 5.3 mm (at this text size), a longer one gains.
  const paperRows = Math.floor(((Number(pageHeightMm) || 297) - 297) / (5.3 * (scale / 100)));
  // A5 and smaller are narrower as well, so the lines wrap: three rows a page, measured on A5.
  const rows = Math.max(1, (Number(pageHeightMm) || 297) < 250 ? Math.min(3, a4Rows + paperRows) : a4Rows + paperRows);
  const termLines = String(termsText || "").split(/\r?\n/).filter((x) => x.trim()).length;
  const contMax = Math.max(2, rows);
  const lastMax = Math.max(1, rows - Math.ceil(termLines * 0.6));
  return { lastMax, contMax };
}

/**
 * Split invoice lines across pages. The last page carries the totals, words, signatures and terms and holds up to
 * lastMax rows; every page before it holds contMax. A bill that fits is one page. unitsOf(item) is the height of a
 * line in plain rows (invoiceLineUnits): a long description that wraps counts as more than one, so a page of long
 * lines is cut earlier instead of running over.
 */
export function paginateInvoiceItems(items, lastMax = PAGE_ROWS, contMax = PAGE_ROWS, unitsOf = null) {
  const list = Array.isArray(items) ? items : [];
  const units = list.map((it) => (unitsOf ? Math.max(1, Number(unitsOf(it)) || 1) : 1));
  const pages = [];
  let i = 0;
  while (i < list.length) {
    const rest = units.slice(i).reduce((t, u) => t + u, 0);
    if (rest <= lastMax || i === list.length - 1) break;
    // At least one row goes on this page, and at least one stays for the last, so the totals never stand alone.
    let used = 0;
    let j = i;
    while (j < list.length - 1 && (j === i || used + units[j] <= contMax)) { used += units[j]; j += 1; }
    pages.push(list.slice(i, j));
    i = j;
  }
  pages.push(list.slice(i));
  return pages;
}

// One plain item row on the printed bill, in mm at 100% text (11 px type, 3 px padding, 1 px rule).
const ROW_MM = 5;
// Share of the free paper that is used: the rest stays as a margin for a line that wraps once more than estimated.
const FILL_SHARE = 0.8;
// A row grows to at most twice its plain height, so a one-line bill does not turn into a poster.
const MAX_ROW_EXTRA_MM = 5;
// Description column of the tax invoice (the narrowest), measured with wide letters in 11 px bold: a name of 35 with a
// 17-letter code and brand after it (51 by the weighting below) stays on one line, 56 wraps. Larger text size makes
// the column narrower in the same proportion.
const CHARS_PER_LINE = 48;
// A page that is not the last carries the short "continued" box instead of the totals: with a full load of lines it
// still has about 45 mm free above that box (measured). Counted as 30.
const CONTINUED_SPARE_MM = 30;
// Larger type also widens the number columns and so narrows the description: it is used only where every
// description is short enough to stay on one line at that size.
const NAME_FOR_12PX = 24;
const NAME_FOR_13PX = 20;
const SUFFIX_FOR_LARGER = 20;

// What a row gains in height from the larger type alone, in mm.
export const ROW_TYPE_COST_MM = { 12: 0.9, 13: 1.6 };

const MEASURED_WIDTH = 38;

const suffixOf = (item) => [item?.code, item?.brand].filter(Boolean).join(" · ");

/** Printed height of one item in plain rows: a long description wraps, an Arabic name takes a line of its own. */
export function invoiceLineUnits(item, { arabic = false, fontScale = 100 } = {}) {
  // the code and brand follow the name in smaller type
  const suffix = suffixOf(item);
  const width = String(item?.name || "").length + (suffix ? (suffix.length + 3) * 0.8 : 0);
  const perLine = CHARS_PER_LINE / Math.max(1, clampFontScale(fontScale) / 100);
  // The row counts above 100% text were measured with a description of this width, wrapped where it wraps: only
  // the lines beyond that count as extra.
  const counted = clampFontScale(fontScale) > 100 ? Math.ceil(MEASURED_WIDTH / perLine) : 1;
  const lines = Math.max(1, Math.ceil(width / perLine) - (counted - 1)) + (arabic && item?.nameAr ? 1 : 0);
  return 1 + (lines - 1) * 0.8;
}

/** The largest row type (px) these items can take without a description wrapping: 13, 12 or 11. */
export function invoiceRowTypeLimit(items, { arabic = false, fontScale = 100 } = {}) {
  if (arabic || clampFontScale(fontScale) > 100) return 11;
  const list = Array.isArray(items) ? items : [];
  const name = list.reduce((m, it) => Math.max(m, String(it?.name || "").length), 0);
  const suffix = list.reduce((m, it) => Math.max(m, suffixOf(it).length), 0);
  if (suffix > SUFFIX_FOR_LARGER || name > NAME_FOR_12PX) return 11;
  return name <= NAME_FOR_13PX ? 13 : 12;
}

/**
 * How one sheet uses the paper between its last line and the bottom block (totals / signatures), which is pinned to
 * the bottom of the page. The lines get taller and, where the descriptions are short, their type a little larger, up
 * to a cap; what is still free after that is drawn as an empty stretch of the same table, so the column rules run
 * down to the totals instead of leaving a white hole. units: the sheet's lines in plain rows (invoiceLineUnits),
 * limit: the rows the sheet can hold, continued: the sheet is not the last page, maxFontPx: invoiceRowTypeLimit().
 * -> { fontPx, padMm (added above and below each line), fillerMm (0 = no empty stretch) }
 */
export function invoiceRowFill({ units = 0, rows = 0, limit = 0, continued = false, maxFontPx = 11 } = {}) {
  const none = { fontPx: 11, padMm: 0, fillerMm: 0 };
  const used = Math.max(Number(units) || 0, Number(rows) || 0);
  const freeMm = Math.max(0, (Number(limit) || 0) - used) * ROW_MM + (continued && used <= limit ? CONTINUED_SPARE_MM : 0);
  const usableMm = freeMm * FILL_SHARE;
  if (usableMm < 1) return none;
  const perRow = rows > 0 ? Math.min(MAX_ROW_EXTRA_MM, usableMm / rows) : 0;
  const fontPx = Math.min(Math.max(11, Number(maxFontPx) || 11), perRow >= 3 ? 13 : perRow >= 1 ? 12 : 11);
  // larger type makes the line taller by itself (measured on the printed row, rounded up)
  const fromFont = ROW_TYPE_COST_MM[fontPx] || 0;
  const padMm = Math.round((Math.max(0, perRow - fromFont) / 2) * 100) / 100;
  const left = usableMm - rows * perRow;
  return { fontPx, padMm, fillerMm: left >= ROW_MM ? Math.round(left * 10) / 10 : 0 };
}

/** CSS variables for the sheet's item table and its empty closing stretch (HTML), from invoiceRowFill(). */
export function invoiceRowFillHtml(fill, columns) {
  const style = fill.padMm || fill.fontPx !== 11 ? ` style="--s4-row-pad:${fill.padMm}mm;--s4-row-font:${fill.fontPx}px"` : "";
  const filler = fill.fillerMm > 0
    ? `<tr class="s4-fill">${Array.from({ length: Math.max(1, columns) }, () => `<td style="height:${fill.fillerMm}mm"></td>`).join("")}</tr>`
    : "";
  return { style, filler };
}

export const INVOICE_ROW_FILL_CSS = "table.items tbody td{padding-top:calc(3px + var(--s4-row-pad,0mm));padding-bottom:calc(3px + var(--s4-row-pad,0mm));font-size:var(--s4-row-font,11px)}table.items tr.s4-fill td{padding:0}";
