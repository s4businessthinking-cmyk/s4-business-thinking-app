// Purchase orders waiting for the owner's approval (for the notification bell). Follows the saved orders live.
import { useEffect, useState } from "react";
import { subscribeShopCollection } from "../offline/realtimeSync";
import { pendingApprovals } from "./poApproval.js";

export function usePendingPoApprovals(shopId, enabled = true) {
  const [list, setList] = useState([]);
  useEffect(() => {
    if (!enabled || !shopId) { setList([]); return undefined; }
    const off = subscribeShopCollection({ collectionName: "purchaseOrders", shopId, onRows: (rows) => setList(pendingApprovals(rows || [], shopId)) });
    return () => { try { off?.(); } catch { /* ignore */ } };
  }, [shopId, enabled]);
  return list;
}
