import React from "react";
import { useLowStock } from "./useLowStock.js";
import { urgencyLabel, urgencyColor, daysLeftText } from "./replenishText.js";

const MAX_ROWS = 50;

// Dashboard card: products at or below their reorder level (rules in replenish.js, stock from useLowStock).
export default function ReorderAlertCard({ products = [], shopId, lang = "en", s = {}, wrapStyle, onOpenProducts, onOpenList, shop = null, vendors = null }) {
  const bn = lang === "bn";
  const { rows: lowStock, covered } = useLowStock(products, shopId, { shop, vendors });

  if (!lowStock.length) return null;
  const urgent = lowStock.filter((r) => r.urgency === "out" || r.urgency === "urgent").length;

  return (
    <div style={wrapStyle}>
    <div style={{ ...(s.card || {}), border: "1px solid #b45309", background: "rgba(180,83,9,0.08)", marginTop: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8 }}>
        <div style={{ fontWeight: 700, color: "#f59e0b" }}>
          {bn ? `স্টক কম — রি-অর্ডার করুন (${lowStock.length})` : `Low stock — reorder needed (${lowStock.length})`}
          {urgent > 0 && <span style={{ marginLeft: 8, color: "#ef4444", fontWeight: 600, fontSize: 12.5 }}>{bn ? `${urgent}টি জরুরি` : `${urgent} urgent`}</span>}
        </div>
        {onOpenList && (
          <button type="button" onClick={onOpenList}
            style={{ background: "transparent", border: "1px solid #f59e0b", color: "#f59e0b", borderRadius: 6, padding: "3px 10px", cursor: "pointer", fontSize: 12 }}>
            {bn ? "রি-অর্ডার তালিকা" : "Reorder list"}
          </button>
        )}
        {onOpenProducts && (
          <button type="button" onClick={onOpenProducts}
            style={{ background: "transparent", border: "1px solid #f59e0b", color: "#f59e0b", borderRadius: 6, padding: "3px 10px", cursor: "pointer", fontSize: 12 }}>
            {bn ? "পণ্য দেখুন" : "Open Products"}
          </button>
        )}
      </div>
      <div style={{ maxHeight: 260, overflowY: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: "left", opacity: 0.75 }}>
              <th style={{ padding: "4px 6px" }}>{bn ? "পণ্য" : "Product"}</th>
              <th style={{ padding: "4px 6px", textAlign: "right" }}>{bn ? "স্টক" : "Stock"}</th>
              <th style={{ padding: "4px 6px", textAlign: "right" }}>{bn ? "অর্ডারে আছে" : "On order"}</th>
              <th style={{ padding: "4px 6px", textAlign: "right" }}>{bn ? "কতদিন চলবে" : "Lasts"}</th>
              <th style={{ padding: "4px 6px", textAlign: "right" }}>{bn ? "কিনুন" : "Buy"}</th>
            </tr>
          </thead>
          <tbody>
            {lowStock.slice(0, MAX_ROWS).map((r) => (
              <tr key={r.id} style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}>
                <td style={{ padding: "4px 6px" }}>
                  {r.name}{r.code ? <span style={{ opacity: 0.6 }}> · {r.code}</span> : null}
                </td>
                <td style={{ padding: "4px 6px", textAlign: "right", color: r.out ? "#ef4444" : "#f59e0b", fontWeight: 600 }}>
                  {r.stock} {r.unit}
                </td>
                <td style={{ padding: "4px 6px", textAlign: "right" }}>{r.onOrder > 0 ? `${r.onOrder} ${r.unit}` : "-"}</td>
                <td style={{ padding: "4px 6px", textAlign: "right", color: urgencyColor(r.urgency), fontWeight: 600 }} title={urgencyLabel(r.urgency, bn)}>
                  {r.urgency === "out" ? urgencyLabel("out", bn) : daysLeftText(r, bn)}
                </td>
                <td style={{ padding: "4px 6px", textAlign: "right" }}>{r.suggest || "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {lowStock.length > MAX_ROWS && (
          <div style={{ opacity: 0.7, fontSize: 12, marginTop: 6 }}>
            {bn ? `আরও ${lowStock.length - MAX_ROWS}টি পণ্য…` : `+${lowStock.length - MAX_ROWS} more…`}
          </div>
        )}
      </div>
      {covered.length > 0 && (
        <div style={{ opacity: 0.75, fontSize: 12, marginTop: 8 }}>
          {bn ? `আরও ${covered.length}টি পণ্যের স্টক কম, কিন্তু অর্ডার দেওয়া আছে।` : `${covered.length} more product(s) are low but already on order.`}
        </div>
      )}
    </div>
    </div>
  );
}
