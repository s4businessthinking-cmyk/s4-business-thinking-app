// Document id lists (goodsReceiptIds, purchaseInvoiceIds, appliedReceiptIds ...) saved before the capital-letters fix
// may hold an id in capitals, so ids are compared without case. New saves keep the id as it is.
export const sameId = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();

/** true when the list holds the id, whatever the case it was saved in. */
export const hasId = (list, id) => Array.isArray(list) && list.some((x) => sameId(x, id));

/** The list with the ids added once each (no case duplicates); an id added again replaces its old spelling, so an id
 *  saved in capitals is put back in its real case. Empty ids are dropped. */
export function mergeIds(list, ...ids) {
  const out = new Map();
  [...(Array.isArray(list) ? list : []), ...ids].forEach((id) => {
    if (!id) return;
    const k = String(id).toLowerCase();
    out.delete(k);
    out.set(k, id);
  });
  return [...out.values()];
}
