import { childCopyId } from "./branchCompanyFileIds.js";

// Stock of `list` (the open file's products) in a company file: each product is counted under that file's own id
// for it (HQ id at HQ, childCopyId in a branch file); the result is keyed back to the open file's ids.
// countInFile(listWithFileIds) -> Map(id -> qty).
export function stockMapInFile(list, fileShopId, homeShopId, countInFile) {
  const idThere = (p) => {
    const hqId = p.sourceProductId || p.id;
    return fileShopId === homeShopId ? hqId : childCopyId(fileShopId, hqId);
  };
  const qty = countInFile((list || []).map((p) => ({ ...p, id: idThere(p) })));
  return new Map((list || []).map((p) => [p.id, qty.get(idThere(p)) ?? 0]));
}

export function resolveHomeShopId(shop) {
  return String(shop?.parentShopId || shop?.shopId || shop?.id || "").trim();
}

export function crossBranchQtyRows(crossRows, productId) {
  if (!productId) return [];
  return (crossRows || []).map((row) => ({
    branchId: row.branchId,
    name: row.name,
    ledgerShopId: row.ledgerShopId,
    qty: Number(row.qtyByProductId?.get?.(productId) ?? 0),
  }));
}

export function buildCrossBranchRows({ homeShopId, branches = [], productList = [], stockMapForShopId }) {
  if (!homeShopId || typeof stockMapForShopId !== "function") return [];
  const activeBranches = (branches || []).filter((b) => b.active !== false && b.shopId === homeShopId);
  const out = [{
    branchId: "main",
    name: "Main / HQ",
    ledgerShopId: homeShopId,
    qtyByProductId: stockMapForShopId(productList, homeShopId),
  }];
  for (const branch of activeBranches) {
    const lid = String(branch.ledgerShopId || "").trim();
    if (!lid || lid === homeShopId) continue;
    out.push({
      branchId: branch.id,
      name: branch.name || branch.code || branch.id,
      ledgerShopId: lid,
      qtyByProductId: stockMapForShopId(productList, lid),
    });
  }
  return out;
}