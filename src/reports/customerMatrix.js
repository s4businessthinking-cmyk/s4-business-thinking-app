// Party x product matrices for Sales Analytics: one row per customer (or per employee / salesman), one column per product,
// each cell the base quantity and net amount (without VAT, bill discount shared over the lines) of that product on
// that customer's (or salesman's) bills.
// Built from buildSalesAnalytics (byCustomer / bySalesman, byProduct, byCustomerProduct / bySalesmanProduct), so every
// filter of the screen applies and the totals agree with the Customers / Employee bills and Products views. Returns are
// not in the cells (as in the Products view).
import { r2 } from "./reportFilters.js";

const q4 = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
export const OTHER_COLUMN = "__other__";

/**
 * a: the result of buildSalesAnalytics. maxCols: products shown as their own column (the biggest by net); the rest
 * are summed into one "other products" column. maxCols 0 (or less) keeps every product (the export).
 * -> { columns: [{ key, code, name, qty, net }], rows: [{ key, name, cells: [{ qty, net }], qty, net }],
 *      totals: { cells: [{ qty, net }], qty, net }, hidden: number of products folded into "other" }
 */
export function customerProductMatrix(a, { maxCols = 12 } = {}) {
  return productMatrix(a, { rows: a?.byCustomer, cells: a?.byCustomerProduct, maxCols });
}

/** Employee (salesman) x product: rows from bySalesman (a returns-only "-" row has no cells and drops out). */
export function employeeProductMatrix(a, { maxCols = 12 } = {}) {
  return productMatrix(a, { rows: a?.bySalesman, cells: a?.bySalesmanProduct, maxCols });
}

/** rows: [{ key, name? }]; cells: [{ row, product, qty, net }]; the product columns come from a.byProduct. */
export function productMatrix(a, { rows: rowList = [], cells = [], maxCols = 12 } = {}) {
  const products = [...(a?.byProduct || [])].sort((x, y) => y.net - x.net || String(x.name).localeCompare(String(y.name)));
  const limit = maxCols > 0 && products.length > maxCols ? maxCols : products.length;
  const shown = products.slice(0, limit);
  const hidden = products.length - shown.length;
  const colIndex = new Map(shown.map((p, i) => [p.key, i]));
  const width = shown.length + (hidden ? 1 : 0);
  const blank = () => Array.from({ length: width }, () => ({ qty: 0, net: 0 }));

  const rowsByKey = new Map();
  (rowList || []).forEach((c) => rowsByKey.set(c.key, { key: c.key, name: c.name ?? c.key, cells: blank(), qty: 0, net: 0 }));
  (cells || []).forEach((cell) => {
    const row = rowsByKey.get(cell.row);
    if (!row) return;
    const i = colIndex.has(cell.product) ? colIndex.get(cell.product) : hidden ? width - 1 : -1;
    if (i < 0) return;
    row.cells[i].qty = q4(row.cells[i].qty + cell.qty);
    row.cells[i].net = r2(row.cells[i].net + cell.net);
    row.qty = q4(row.qty + cell.qty);
    row.net = r2(row.net + cell.net);
  });
  const rows = [...rowsByKey.values()].filter((r) => r.qty || r.net).sort((x, y) => y.net - x.net || String(x.name).localeCompare(String(y.name)));

  const totals = { cells: blank(), qty: 0, net: 0 };
  rows.forEach((r) => {
    r.cells.forEach((c, i) => { totals.cells[i].qty = q4(totals.cells[i].qty + c.qty); totals.cells[i].net = r2(totals.cells[i].net + c.net); });
    totals.qty = q4(totals.qty + r.qty);
    totals.net = r2(totals.net + r.net);
  });
  const columns = shown.map((p) => ({ key: p.key, code: p.code, name: p.name, qty: p.qty, net: p.net }));
  if (hidden) {
    const rest = products.slice(limit);
    columns.push({ key: OTHER_COLUMN, code: "", name: "", qty: q4(rest.reduce((t, p) => t + p.qty, 0)), net: r2(rest.reduce((t, p) => t + p.net, 0)) });
  }
  return { columns, rows, totals, hidden };
}
