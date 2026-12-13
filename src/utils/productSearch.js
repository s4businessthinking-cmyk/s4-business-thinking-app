import { specValues } from "../product-master/productSpecs.js";
import { isInactiveProduct } from "../products/productStatus.js";

export function nsq(str) {
  return String(str || "").replace(/[\.\-\/\\\s_,]+/g, "").toLowerCase();
}

export function nsmatch(haystack, needle) {
  if (!needle) return true;
  const n = nsq(needle);
  if (nsq(haystack).includes(n)) return true;
  return String(haystack || "").toLowerCase().includes(String(needle).toLowerCase());
}

// moreBarcodes may be an array or a ";,/|" string from older imports — never spread a raw string.
export function listMoreBarcodes(value) {
  if (Array.isArray(value)) return value.map((v) => String(v || "").trim()).filter(Boolean);
  return String(value || "").split(/[;,|]/).map((v) => v.trim()).filter(Boolean);
}

// Every scan/code a product answers to: main code, barcode, EAN, more barcodes, unit barcodes.
export function productScanCodes(product) {
  if (!product) return [];
  return [
    product.code,
    product.barcode,
    product.ean,
    ...listMoreBarcodes(product.moreBarcodes),
    ...(Array.isArray(product.unitPrices) ? product.unitPrices.map((row) => row?.barcode) : []),
  ].map((v) => String(v || "").trim()).filter(Boolean);
}

export function buildProductHaystack(product) {
  if (!product) return "";
  return [
    product.name,
    product.brand,
    product.company,
    product.category,
    ...productScanCodes(product),
    specValues(product),
  ]
    .filter(Boolean)
    .join(" ");
}

function productIdentityKeys(product) {
  return productScanCodes(product).map(nsq);
}

function bestScanRank(product, q) {
  let best = 0;
  for (const raw of productScanCodes(product)) {
    const code = nsq(raw);
    if (!code) continue;
    if (code === q) best = Math.max(best, 150);
    else if (code.startsWith(q)) best = Math.max(best, 110);
    else if (code.includes(q)) best = Math.max(best, 80);
  }
  return best;
}

function productRank(product, query, field = "any") {
  const q = nsq(query);
  if (!q) return 0;

  const name = nsq(product.name);
  let score = 0;

  if (field === "name" || field === "any") {
    if (name === q) score += 120;
    else if (name.startsWith(q)) score += 90;
    else if (name.includes(q)) score += 60;
  }

  if (field === "code" || field === "any") {
    score = Math.max(score, bestScanRank(product, q));
  }

  if (nsmatch(buildProductHaystack(product), query)) score += 20;
  return score;
}

// A deactivated product (products/productStatus.js) is not offered when picking for a new line; a screen that must
// still reach it (stock adjustment, label printing of old stock) passes includeInactive.
export function filterProducts(products = [], query = "", { field = "any", limit = 8, includeInactive = false } = {}) {
  const q = String(query || "").trim();
  if (!q || q.length < 1) return [];

  return (includeInactive ? [...products] : products.filter((p) => !isInactiveProduct(p)))
    .map((product) => ({
      product,
      score: productRank(product, q, field),
    }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || (a.product.name || "").localeCompare(b.product.name || ""))
    .slice(0, limit)
    .map((row) => row.product);
}

export function findExactProductMatch(products = [], { name = "", code = "", includeInactive = false } = {}) {
  const codeKey = nsq(code);
  if (codeKey) {
    // Shared code / more-barcode across brands: only auto-pick when exactly one hit.
    const byCode = products.filter((p) => (includeInactive || !isInactiveProduct(p)) && productIdentityKeys(p).includes(codeKey));
    if (byCode.length === 1) return byCode[0];
    if (byCode.length > 1) return null;
  }

  const nameKey = nsq(name);
  if (nameKey) {
    const matches = products.filter((p) => {
      const status = String(p.status || "active").toLowerCase();
      return status === "active" && nsq(p.name) === nameKey;
    });
    return matches.length === 1 ? matches[0] : null;
  }

  return null;
}
