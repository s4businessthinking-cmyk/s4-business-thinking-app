export const LIVE = ["confirmed", "paid", "partial"];
export const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
export const r2 = (v) => Math.round((n(v) + Number.EPSILON) * 100) / 100;
export const dayOf = (v) => String(v || "").slice(0, 10);
export const inRange = (d, from, to) => (!from || d >= from) && (!to || d <= to);

/**
 * Distinct non-blank shopIds in a list. Used to decide whether blank-shopId
 * legacy rows are safe to treat as the active shop (P-OFF-01 / MT-01).
 */
export function taggedShopIdsIn(list) {
  const ids = new Set();
  for (const d of list || []) {
    const s = String(d?.shopId || "").trim();
    if (s) ids.add(s);
  }
  return ids;
}

/**
 * Blank shopId rows are legacy single-shop data. Once the same list holds two
 * (or more) tagged shops — or only a *different* shop than the filter — blanks
 * must not leak into every shop's reports.
 */
export function allowUntaggedShopRows(list, shopId) {
  const tagged = taggedShopIdsIn(list);
  if (tagged.size > 1) return false;
  const want = String(shopId || "").trim();
  if (tagged.size === 1 && want && !tagged.has(want)) return false;
  return true;
}

/**
 * @param {object|null|undefined} doc
 * @param {string} [shopId]
 * @param {{ allowUntagged?: boolean }} [opts] — default true (single-shop legacy)
 */
export const isLive = (doc, shopId, opts = {}) => {
  if (!doc || doc.isDeleted || doc.deleted) return false;
  const want = String(shopId || "").trim();
  if (!want) return true;
  const docShop = String(doc.shopId || "").trim();
  if (!docShop) return opts.allowUntagged !== false;
  return docShop === want;
};

/** List-aware live check: auto-tightens blank shopId when multi-shop data is present. */
export const isLiveInList = (doc, shopId, list) =>
  isLive(doc, shopId, { allowUntagged: allowUntaggedShopRows(list, shopId) });

/** Filter a list with P-OFF-01 multi-shop blank-shopId rules; optional extra predicate. */
export function filterLive(list, shopId, pred = () => true) {
  const allowUntagged = allowUntaggedShopRows(list, shopId);
  return (list || []).filter((d) => isLive(d, shopId, { allowUntagged }) && pred(d));
}

// A party's opening balance is money owed from before, not a sale or purchase of goods; callers drop it where needed.
export const liveSalesOf = (list, shopId) =>
  filterLive(
    list,
    shopId,
    (inv) => LIVE.includes(inv.status) && inv.docKind !== "quotation" && inv.invoiceType !== "delivery"
  );
export const livePurchasesOf = (list, shopId) =>
  filterLive(
    list,
    shopId,
    (inv) =>
      LIVE.includes(inv.status) && !inv.internalTransfer && inv.sourceType !== "branch_transfer"
  );
export const liveReturnsOf = (list, shopId) => filterLive(list, shopId, (r) => r.status !== "cancelled");
