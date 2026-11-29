import React from "react";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round((n2(v) + Number.EPSILON) * 100) / 100;

/** Professional apply-advance control for SI/PI when party has leftover return credit. */
export default function PartyAdvanceApply({
  available = 0,
  apply = false,
  applyAmount = "",
  billTotal = 0,
  lang = "en",
  cur = "AED",
  onToggle,
  onAmountChange,
  style,
}) {
  const bn = lang === "bn";
  const avail = r2(Math.max(0, n2(available)));
  const maxUse = r2(Math.min(avail, Math.max(0, n2(billTotal))));
  // Hide when nothing left to apply (no credit, or bill already covered by prior advance).
  if (!(maxUse > 0.009)) return null;
  const money = (v) => n2(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div
      style={{
        display: "grid",
        gap: 4,
        padding: "6px 8px",
        borderRadius: 6,
        border: "1px solid #86efac",
        background: "#f0fdf4",
        fontSize: 12,
        ...(style || {}),
      }}
    >
      <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontWeight: 700, color: "#166534" }}>
        <input
          type="checkbox"
          checked={!!apply}
          onChange={(e) => {
            const on = e.target.checked;
            onToggle?.(on, on ? maxUse : 0);
          }}
        />
        <span>
          {bn ? "অগ্রিম ব্যবহার করুন" : "Apply advance"}
          <span style={{ fontWeight: 600, color: "#15803d", marginLeft: 6 }}>
            ({bn ? "জমা আছে" : "available"} {cur} {money(avail)})
          </span>
        </span>
      </label>
      {apply && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, paddingLeft: 22 }}>
          <span style={{ color: "#334155" }}>{bn ? "কাটার পরিমাণ" : "Apply amount"}</span>
          <input
            inputMode="decimal"
            value={applyAmount}
            onChange={(e) => onAmountChange?.(e.target.value)}
            onBlur={() => {
              const typed = r2(Math.max(0, n2(applyAmount)));
              const capped = r2(Math.min(typed || maxUse, maxUse));
              onAmountChange?.(capped ? String(capped) : "");
            }}
            style={{
              width: 100,
              textAlign: "right",
              padding: "2px 6px",
              border: "1px solid #86efac",
              borderRadius: 4,
              fontWeight: 700,
            }}
          />
          <button
            type="button"
            onClick={() => onAmountChange?.(String(maxUse))}
            style={{
              border: "1px solid #86efac",
              background: "#fff",
              borderRadius: 4,
              padding: "2px 6px",
              cursor: "pointer",
              fontSize: 11,
            }}
          >
            {bn ? "সর্বোচ্চ" : "Max"}
          </button>
        </div>
      )}
    </div>
  );
}

export function advanceUseAmount(apply, applyAmount, available, billTotal) {
  if (!apply) return 0;
  const avail = r2(Math.max(0, n2(available)));
  const maxUse = r2(Math.min(avail, Math.max(0, n2(billTotal))));
  if (!(maxUse > 0.009)) return 0;
  const typed = r2(Math.max(0, n2(applyAmount)));
  return r2(Math.min(typed || maxUse, maxUse));
}
