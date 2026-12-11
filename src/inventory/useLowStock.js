// Low-stock list for the dashboard card, the notification bell and the Reorder page (replenish.js has the rules).
// Stock is counted for the watched products only (a Min Stock Level, or the automatic mode), from the saved documents
// (computeStockMap, the cached invoice rows) together with the open purchase orders (stock still to arrive) and open
// sales orders (stock promised). Reloaded when the window comes back into focus and every few minutes - not on every render.
import { useEffect, useMemo, useState } from "react";
import { offlineList } from "../offline/offlineRepository";
import { stockMovements } from "../reports/stockHub.js";
import { computeStockMap, loadInvoiceRows, rowsOf } from "./stockFromInvoices";
import { onOrderByProduct, replenishRows, reorderPolicyOf, reservedByProduct, salesRates, supplierOptions, watchedProducts } from "./replenish.js";

const listOf = (p) => p.then((res) => rowsOf(res)).catch(() => []);

export function useLowStock(products, shopId, { enabled = true, intervalMs = 5 * 60 * 1000, tick = 0, shop = null, vendors = null } = {}) {
  const watched = useMemo(() => watchedProducts(products), [products]);
  const policy = useMemo(() => reorderPolicyOf(shop), [shop?.reorderPolicy]); // eslint-disable-line react-hooks/exhaustive-deps
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [nudge, setNudge] = useState(0);

  useEffect(() => {
    if (!enabled || !watched.length) { setData({ stockMap: new Map(), movements: [], orders: [], salesOrders: [], purchaseInvoices: [], goodsReceipts: [] }); return undefined; }
    let cancelled = false;
    const load = async () => {
      try {
        const [rows, orders, salesOrders] = await Promise.all([loadInvoiceRows(), listOf(offlineList("purchaseOrders")), listOf(offlineList("salesOrders"))]);
        const { purchaseInvoices, salesInvoices, deliveryNotes, extras } = rows;
        if (!cancelled) {
          setData({
            stockMap: computeStockMap(watched, purchaseInvoices, salesInvoices, shopId, deliveryNotes, extras),
            movements: stockMovements(watched, rows, shopId),
            orders, salesOrders, purchaseInvoices, goodsReceipts: extras?.goodsReceipts || [],
          });
          setError("");
        }
      } catch (err) {
        console.warn("[S4 Reorder] stock load failed", err);
        if (!cancelled) setError(String(err?.message || err));
      }
    };
    load();
    window.addEventListener("focus", load);
    const timer = window.setInterval(load, intervalMs);
    return () => { cancelled = true; window.clearInterval(timer); window.removeEventListener("focus", load); };
  }, [watched, shopId, enabled, intervalMs, tick, nudge]);

  const result = useMemo(() => {
    if (!data) return { rows: [], covered: [] };
    const base = {
      stockMap: data.stockMap, policy, vendors,
      rates: salesRates(watched, data.movements, { lookbackDays: policy.lookbackDays }),
      onOrder: onOrderByProduct(watched, data.orders, data.purchaseInvoices, data.goodsReceipts, shopId),
      reserved: reservedByProduct(watched, data.salesOrders, shopId),
    };
    // First pass finds which products are low; only those need their supplier history read from the bills.
    const first = replenishRows(watched, base);
    const ids = new Set([...first.rows, ...first.covered].map((r) => r.id));
    return replenishRows(watched, { ...base, suppliers: supplierOptions(data.purchaseInvoices, ids, shopId) });
  }, [data, watched, policy, vendors, shopId]);

  return { rows: result.rows, covered: result.covered, policy, loaded: !!data, watchedCount: watched.length, error, refresh: () => setNudge((v) => v + 1) };
}
