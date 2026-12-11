// The reorder level the stock badge compares against. A manual product answers at once from its typed Min Stock Level;
// an automatic product is worked out from its sales history (the cached invoice rows) and refreshed when they change.
import { useEffect, useMemo, useState } from "react";
import { loadInvoiceRows } from "./stockFromInvoices";
import { invoiceRowsCacheGen, subscribeInvoiceRowsCache } from "./stockRowsCache.js";
import { reorderLevels, reorderModeOf, reorderPolicyOf } from "./replenish.js";
import { reorderPointForProduct } from "./reorderPoint.js";

export function useReorderPoint(product, shopId, shop = null) {
  const typed = reorderLevels(product).min;
  const auto = reorderModeOf(product) === "auto";
  const productId = product?.id || "";
  const policyKey = JSON.stringify(shop?.reorderPolicy || {});
  const policy = useMemo(() => reorderPolicyOf(shop), [policyKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [rev, setRev] = useState(invoiceRowsCacheGen);
  const [point, setPoint] = useState(null);

  useEffect(() => (auto ? subscribeInvoiceRowsCache(setRev) : undefined), [auto]);
  useEffect(() => {
    if (!auto || !productId) { setPoint(null); return undefined; }
    let cancelled = false;
    loadInvoiceRows()
      .then((rows) => { if (!cancelled) setPoint(reorderPointForProduct(product, rows, shopId, policy)); })
      .catch(() => { if (!cancelled) setPoint(null); });
    return () => { cancelled = true; };
  }, [auto, productId, product?.reorderMin, product?.leadTimeDays, product?.safetyDays, shopId, policy, rev]); // eslint-disable-line react-hooks/exhaustive-deps

  return auto && point != null ? point : typed;
}
