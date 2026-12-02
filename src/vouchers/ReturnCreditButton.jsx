import React, { useMemo, useState } from "react";
import { returnCreditPlanSummary } from "../returns/returnsDomain.js";

const f2 = (n) => (Math.round((parseFloat(n) || 0) * 100) / 100).toFixed(2);

// Applies a supplier's unpaid return advances to its open bills - only after the user confirms every line.
// getPlan(party): the planSettleLeftoverReturnCredits preview (writes nothing); onApply(party): the write.
// Hidden while there is no usable credit for this party.
export default function ReturnCreditButton({ bn = false, party, getPlan, onApply, onApplied, refreshKey = 0, style = null }) {
  const [busy, setBusy] = useState(false);
  const summary = useMemo(
    () => (party && getPlan ? returnCreditPlanSummary(getPlan(party)) : null),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- getPlan is rebuilt by the parent on every render
    [party?.id, party?.name, refreshKey, getPlan],
  );
  if (!summary || !(summary.total > 0.009) || !onApply) return null;

  const run = async () => {
    if (busy) return;
    const lines = summary.lines.map((l) => `${l.returnNo || "-"} : ${l.invoiceNo || "-"}  ${f2(l.amount)}`).join("\n");
    const ok = window.confirm(bn
      ? `খোলা রিটার্ন ক্রেডিট ${f2(summary.total)} এই বিলগুলোর বাকি থেকে কাটা হবে:\n\nরিটার্ন : বিল  টাকা\n${lines}\n\nকোনো নগদ লেনদেন হবে না।`
      : `Apply open return credit ${f2(summary.total)} to these bills:\n\nReturn : Bill  Amount\n${lines}\n\nThe bills' balance drops by these amounts. No cash moves.`);
    if (!ok) return;
    setBusy(true);
    try {
      await onApply(party);
      onApplied?.();
    } catch (err) {
      console.warn("[S4 Payment] return credit apply failed", err);
      window.alert((bn ? "রিটার্ন ক্রেডিট প্রয়োগ হয়নি: " : "Return credit was not applied: ") + (err?.message || err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" onClick={run} disabled={busy}
      style={{ border: "1px solid #15803d", background: "#f0fdf4", color: "#166534", borderRadius: 8, padding: "5px 10px", fontSize: 12, fontWeight: 800, cursor: busy ? "default" : "pointer", whiteSpace: "nowrap", ...(style || {}) }}>
      {busy ? "…" : (bn ? `খোলা রিটার্ন ক্রেডিট প্রয়োগ (${f2(summary.total)})` : `Apply open return credit (${f2(summary.total)})`)}
    </button>
  );
}
