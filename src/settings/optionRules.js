// Pure rules behind the Options screen switches that are more than on / off (settings/shopOptions.js):
// the round-off rule, VAT-inclusive rate entry, the shop's own payment modes and freight in the purchase cost.

const n = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const r2 = (v) => Math.round((n(v) + Number.EPSILON) * 100) / 100;
const trimNum = (v, places) => String(parseFloat(n(v).toFixed(places)));

// --- round-off rule -------------------------------------------------------------------------------------------------
export const ROUND_STEPS = ["1", "0.5", "0.25", "0.1", "0.05"];
export const ROUND_MODES = ["nearest", "up", "down"];

/**
 * The round-off for a bill total: what to add (+) or take off (-) so the total lands on the step.
 * step: one of ROUND_STEPS (1 = whole numbers); mode: nearest | up | down. Already on the step -> 0.
 */
export function roundOffFor(amount, step = "1", mode = "nearest") {
  const s = ROUND_STEPS.includes(String(step)) ? Number(step) : 1;
  const cents = Math.round(n(amount) * 100), unit = Math.round(s * 100);
  if (!unit || cents % unit === 0) return 0;
  const down = Math.floor(cents / unit) * unit, up = down + unit;
  const target = mode === "up" ? up : mode === "down" ? down : (cents - down < up - cents ? down : up);
  return r2((target - cents) / 100);
}

// --- VAT-inclusive rate entry ----------------------------------------------------------------------------------------
/** The rate without VAT for a rate typed with VAT (kept to 6 places so qty x rate + VAT lands back on the typed price). */
export const exclFromIncl = (incl, vatPerc) => (String(incl ?? "").trim() === "" ? "" : trimNum(n(incl) / (1 + Math.max(0, n(vatPerc)) / 100), 6));
/** The rate with VAT shown for a saved rate without VAT. */
export const inclFromExcl = (excl, vatPerc) => (String(excl ?? "").trim() === "" ? "" : trimNum(n(excl) * (1 + Math.max(0, n(vatPerc)) / 100), 4));

// --- the shop's own payment modes ------------------------------------------------------------------------------------
// A custom mode is a name for money that arrives like one of the built-in ways, so the books need nothing new:
// the bill keeps paymentMethod = that built-in way and carries the name beside it (paymentModeName).
export const PAY_MODE_BASES = ["cash", "bank", "card"];
export const MAX_PAY_MODES = 12;
const BUILT_IN_NAMES = new Set(["cash", "bank transfer", "bank", "card", "cheque", "credit"]);

/** Saved modes cleaned: [{ name, as }] - trimmed, no blank, built-in or repeated names, a known base, at most 12. */
export function normalizePaymentModes(list) {
  const out = [];
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((m) => {
    const name = String(m?.name ?? "").trim().replace(/\s+/g, " ").slice(0, 30);
    const key = name.toLowerCase();
    if (!name || BUILT_IN_NAMES.has(key) || seen.has(key) || out.length >= MAX_PAY_MODES) return;
    seen.add(key);
    out.push({ name, as: PAY_MODE_BASES.includes(String(m?.as || "").toLowerCase()) ? String(m.as).toLowerCase() : "bank" });
  });
  return out;
}

const CUSTOM = "custom:";
/** The Pay Mode select value of a bill / form: its custom mode when it has one, else the built-in key. */
export const payModeValue = (doc, modes) => {
  const name = String(doc?.paymentModeName || "").trim();
  return name ? `${CUSTOM}${ownPayMode(name, modes)?.name || name}` : doc?.paymentMethod || "cash";
};
/** A select value back to what is saved: { paymentMethod, paymentModeName }. An unknown custom name falls back to cash. */
export function payModeFromValue(value, modes) {
  const v = String(value || "");
  if (!v.startsWith(CUSTOM)) return { paymentMethod: v || "cash", paymentModeName: "" };
  const name = v.slice(CUSTOM.length);
  const mode = normalizePaymentModes(modes).find((m) => m.name.toLowerCase() === name.toLowerCase());
  return mode ? { paymentMethod: mode.as, paymentModeName: mode.name } : { paymentMethod: "cash", paymentModeName: "" };
}
export const payModeOptionValue = (mode) => `${CUSTOM}${mode.name}`;
/** The shop's mode a bill's saved name still stands for (any letter case), or null - e.g. after the owner removed it. */
export function ownPayMode(name, modes) {
  const key = String(name || "").trim().toLowerCase();
  return (key && normalizePaymentModes(modes).find((m) => m.name.toLowerCase() === key)) || null;
}

// --- freight and expenses in the purchase cost -------------------------------------------------------------------------
/**
 * A purchase bill's adjustment (freight, loading ... added after VAT) shared over its lines by each line's value
 * without VAT, to the cent, the shares adding up to the adjustment exactly. Only an amount added to the bill counts
 * (a deduction is a discount, not a cost); free lines and lines with no value take nothing.
 * lines: [{ lineTotal, taxAmt, free }] -> [share per line]
 */
export function landedShares(lines, adjustment) {
  const list = lines || [];
  const total = Math.round(n(adjustment) * 100);
  const nets = list.map((it) => (it?.free === true ? 0 : Math.max(0, n(it?.lineTotal) - n(it?.taxAmt))));
  const sum = nets.reduce((t, v) => t + v, 0);
  if (!(total > 0) || !(sum > 0)) return list.map(() => 0);
  const exact = nets.map((v) => (total * v) / sum);
  const cents = exact.map(Math.floor);
  let left = total - cents.reduce((t, v) => t + v, 0);
  exact.map((v, i) => [v - cents[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (left > 0 && nets[i] > 0) { cents[i] += 1; left -= 1; } });
  return cents.map((c) => c / 100);
}

/** A purchase line's cost without VAT, with its share of the bill's freight when the bill was saved that way. */
export const lineLandedNet = (it) => n(it?.lineTotal) - n(it?.taxAmt) + Math.max(0, n(it?.landedExtra));
