// Product Code / Model uniqueness (Settings -> Options -> "Do not allow the same Code / Model on two products").
// Codes are compared the way the product search reads them: case and separators (space . - / _ ,) do not count,
// so "OF-12" and "of 12" are the same code. Deleted products do not hold a code.
import { nsq } from "../utils/productSearch.js";

/** The live product (other than skipId) that already has this code, or null. An empty code never clashes. */
export function duplicateCodeProduct(products, code, skipId = null) {
  const key = nsq(code);
  if (!key) return null;
  return (products || []).find((p) => p && p.id !== skipId && !p.isDeleted && !p.deleted && nsq(p.code) === key) || null;
}
