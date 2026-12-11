// Plain wording and colours for the urgency of a reorder row (replenish.js), shared by the dashboard card and the Reorder page.
export const URGENCY_COLORS = { out: "#ef4444", urgent: "#f97316", soon: "#f59e0b", low: "#94a3b8" };
export const urgencyColor = (u) => URGENCY_COLORS[u] || URGENCY_COLORS.low;

export function urgencyLabel(u, bn = false) {
  if (u === "out") return bn ? "স্টক শেষ" : "Out of stock";
  if (u === "urgent") return bn ? "জরুরি" : "Urgent";
  if (u === "soon") return bn ? "শিগগির" : "Soon";
  return bn ? "কম" : "Low";
}

/** "5 days", "less than a day", or "" when there is no sales history to judge by. */
export function daysLeftText(row, bn = false) {
  if (row.daysLeft == null) return "-";
  if (row.daysLeft < 1) return bn ? "১ দিনের কম" : "< 1 day";
  const d = Math.floor(row.daysLeft);
  return bn ? `${d} দিন` : `${d} day${d === 1 ? "" : "s"}`;
}

/** One sentence for the bell and the list: why this product is on the list. */
export function whyText(row, bn = false) {
  const stock = `${row.stock} ${row.unit}`;
  if (row.daysLeft != null && row.mode === "auto") {
    return bn
      ? `গড় বিক্রিতে ${daysLeftText(row, true)} চলবে (সাপ্লাইয়ার আনতে ${row.leadDays} দিন লাগে), স্টক ${stock}`
      : `Lasts ${daysLeftText(row, false)} at the current sales rate (supplier needs ${row.leadDays} days), stock ${stock}`;
  }
  return bn ? `স্টক ${stock}, রি-অর্ডার লেভেল ${row.min}` : `Stock ${stock}, reorder level ${row.min}`;
}
