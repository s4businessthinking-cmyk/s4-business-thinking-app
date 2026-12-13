// Pure rules behind the Options screen switches that are more than on / off (settings/shopOptions.js):
// the round-off rule, VAT-inclusive rate entry, the shop's own payment modes, freight in the purchase cost,
// the journal entry format, starting document numbers and the extra lines printed under a bill item.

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

// --- journal entry format --------------------------------------------------------------------------------------------
export const VOUCHER_FORMATS = ["drcr", "toby"];
/** The word beside a journal line: Dr / Cr, or By (debit) / To (credit) in the To / By format. "" for an empty line. */
export function voucherParticle(line, format = "drcr") {
  const toBy = format === "toby";
  if (n(line?.debit) > 0) return toBy ? "By" : "Dr";
  if (n(line?.credit) > 0) return toBy ? "To" : "Cr";
  return "";
}
/** Column headings of the journal entry table and its print. */
export const voucherColumns = (format = "drcr") => (format === "toby" ? { debit: "By (Debit)", credit: "To (Credit)" } : { debit: "Debit", credit: "Credit" });

// --- starting document numbers -----------------------------------------------------------------------------------------
// Each document kind takes its next number from the shop record's last-serial field, so a starting number N is that
// field set to N - 1. Allowed only while the shop has no document of the kind.
export const START_NUMBER_KINDS = [
  { key: "si", field: "lastSISerial", collection: "salesInvoices", prefix: "SI", bn: "সেলস ইনভয়েস", en: "Sales invoice" },
  { key: "qt", field: "lastQTSerial", collection: "quotations", prefix: "QT", bn: "কোটেশন", en: "Quotation" },
  { key: "so", field: "lastSOSerial", collection: "salesOrders", prefix: "SO", bn: "সেলস অর্ডার", en: "Sales order" },
  { key: "dn", field: "lastDNSerial", collection: "deliveryNotes", prefix: "DN", bn: "ডেলিভারি নোট", en: "Delivery note" },
  { key: "pi", field: "lastPISerial", collection: "purchaseInvoices", prefix: "PI", bn: "পারচেজ ইনভয়েস", en: "Purchase invoice" },
  { key: "po", field: "lastPOSerial", collection: "purchaseOrders", prefix: "PO", bn: "পারচেজ অর্ডার", en: "Purchase order" },
  { key: "rct", field: "lastReceiptSerial", collection: "salesReceipts", prefix: "RCT", bn: "রিসিট ভাউচার", en: "Receipt voucher" },
  { key: "pay", field: "lastPaymentSerial", collection: "purchasePayments", prefix: "PAY", bn: "পেমেন্ট ভাউচার", en: "Payment voucher" },
  { key: "sr", field: "lastSRSerial", collection: "salesReturns", prefix: "SR", bn: "সেলস রিটার্ন (ক্রেডিট নোট)", en: "Sales return (credit note)" },
  { key: "pr", field: "lastPRSerial", collection: "purchaseReturns", prefix: "PR", bn: "পারচেজ রিটার্ন (ডেবিট নোট)", en: "Purchase return (debit note)" },
  { key: "jo", field: "lastJOSerial", collection: "jobOrders", prefix: "JO", bn: "জব কার্ড", en: "Job card" },
];
export const MAX_START_NUMBER = 9999999;
/** The next number a kind will use as the shop record stands. */
export const nextNumberOf = (shop, kind) => (Number(shop?.[kind.field]) || 0) + 1;
/**
 * typed: { [key]: text }, counts: { [key]: documents the shop already has }.
 * -> { patch: shop fields to save, refused: [{ key, why: "used" | "bad" }] }. An empty box or an unchanged number is skipped.
 */
export function startNumberPatch(typed, counts, shop) {
  const patch = {}, refused = [];
  START_NUMBER_KINDS.forEach((k) => {
    const text = String(typed?.[k.key] ?? "").trim();
    if (!text) return;
    const want = Number(text);
    if (!/^\d+$/.test(text) || want < 1 || want > MAX_START_NUMBER) { refused.push({ key: k.key, why: "bad" }); return; }
    if (want === nextNumberOf(shop, k)) return;
    if (Number(counts?.[k.key]) > 0) { refused.push({ key: k.key, why: "used" }); return; }
    patch[k.field] = want - 1;
  });
  return { patch, refused };
}

// --- extra lines under a bill item ---------------------------------------------------------------------------------------
/**
 * What the Options print under an item of a sales bill: the product specification saved on the line, the delivery
 * note the goods went out on and the MRP. opts: shopOptionsOf(shop). -> [text]
 */
export function billLineNotes(it, invoice, opts, { delivery = false, bn = false } = {}) {
  const out = [];
  // a component of a combo product (products/comboProduct.js) always names its combo
  const combo = String(it?.comboName || "").trim();
  if (combo) out.push(`${bn ? "কম্বো" : "Combo"}: ${combo}`);
  const spec = String(it?.spec || "").trim();
  if (opts?.printSpecOnBill && spec) out.push(spec);
  const dn = String(it?.deliveryNoteNo || invoice?.deliveryNoteNo || "").trim();
  if (opts?.printDnNoOnLines && dn && !delivery) out.push(`${bn ? "ডেলিভারি নোট" : "DN"}: ${dn}`);
  if (opts?.printMrpOnBill && n(it?.mrp) > 0) out.push(`MRP: ${n(it.mrp).toFixed(2)}`);
  return out;
}
/** MRP kept on a saved sales line: the one typed on the bill, else the product's. 0 when there is none. */
export const lineMrpOf = (it, product) => r2(n(it?.mrp) > 0 ? it.mrp : product?.mrp);

/**
 * The part of a purchase bill's adjustment (+ added / - deducted, after VAT) that is NOT in the cost of its lines:
 * the whole adjustment for a bill saved with 'freight in cost' off, what is left after the lines' shares when it was on.
 * The ledger books the whole bill total as purchases, so the P&L takes this amount as its own line (+ = a cost,
 * - = an income) and agrees with the Balance Sheet either way.
 */
export function purchaseAdjustOutsideCost(inv) {
  const inCost = (inv?.items || []).reduce((t, it) => t + Math.max(0, n(it?.landedExtra)), 0);
  return r2(n(inv?.adjustment) - inCost);
}

// --- the Rate box of a sales entry row (desktop and mobile forms) -------------------------------------------------------
/**
 * What the Rate box shows. incl: the shop enters prices with VAT and the bill is a tax invoice.
 * While typing, the text typed stays as it is (current.rateInclText) so "10." does not lose its dot.
 */
export function rateBoxValue(current, incl) {
  if (current?.free === true) return "0";
  if (!incl) return current?.unitPrice ?? "";
  return current?.rateInclText ?? inclFromExcl(current?.unitPrice, current?.vatPerc);
}
/** The entry row after typing in the Rate box: unitPrice always without VAT; rateInclText only in inclusive mode. */
export function rateBoxChange(current, text, incl) {
  if (!incl) return { ...rateBoxBlur(current), unitPrice: text };
  return { ...current, rateInclText: text, unitPrice: exclFromIncl(text, current?.vatPerc) };
}
/** Leaving the Rate box: the typed text is dropped, the box shows the saved rate again. */
export function rateBoxBlur(current) {
  const rest = { ...(current || {}) };
  delete rest.rateInclText;
  return rest;
}

// --- the shop's own payment modes outside the sales bill ------------------------------------------------------------------
// Each screen has its own keys for the built-in ways money moves; a custom mode ("as" cash / bank / card) maps onto them.
// A purchase bill has no card method, so a card mode pays through the bank there.
export const PAY_SURFACES = {
  sales: { cash: "cash", bank: "bank", card: "card" },
  purchase: { cash: "cash", bank: "bank", card: "bank" },
  voucher: { cash: "cash", bank: "bank_transfer", card: "card" },
};
/** The screen's method key a custom mode pays through. */
export const ownModeMethod = (mode, surface = "sales") => (PAY_SURFACES[surface] || PAY_SURFACES.sales)[mode?.as] || "cash";
/** Picking a mode by name on a screen -> { method, paymentModeName }; "" or an unknown name clears the name and keeps `method`. */
export function pickOwnMode(name, modes, surface, method = "cash") {
  const mode = ownPayMode(name, modes);
  return mode ? { method: ownModeMethod(mode, surface), paymentModeName: mode.name } : { method, paymentModeName: "" };
}
/** The name to save with a document: kept only while the mode still exists and the document is paid the way it says. */
export function keptModeName(name, method, modes, surface) {
  const mode = ownPayMode(name, modes);
  return mode && ownModeMethod(mode, surface) === method ? mode.name : "";
}

// --- MRP typed on a sales bill, written back to Product Master ------------------------------------------------------------
/**
 * The Product Master changes a saved sales bill asks for (Options: 'MRP on a bill also updates Product Master').
 * Only lines sold in the product's base unit with an MRP different from the master's; free lines and combo parts are
 * left alone; the last line of a product wins. -> [{ productId, mrp }]
 */
export function mrpMasterPatches(items, productOf) {
  const out = new Map();
  (items || []).forEach((it) => {
    const mrp = r2(it?.mrp);
    if (!it?.productId || !(mrp > 0) || it.free === true || it.comboOf) return;
    if (n(it.unitFactor) > 0 && n(it.unitFactor) !== 1) return;
    const product = productOf ? productOf(it.productId) : null;
    if (!product) return;
    if (Math.abs(mrp - r2(product.mrp)) < 0.005) out.delete(it.productId);
    else out.set(it.productId, mrp);
  });
  return [...out.entries()].map(([productId, mrp]) => ({ productId, mrp }));
}

// --- voucher number typed by hand ------------------------------------------------------------------------------------
/**
 * Options > "Voucher number can be typed": the number typed on a new receipt / payment voucher.
 * typed: the box ("" = automatic). existing: voucher numbers the shop already has (cancelled ones too).
 * -> { no: "" } automatic, { no } accepted (upper case), { error: "bad" | "used" }.
 */
export function manualVoucherNo(typed, existing = []) {
  const no = String(typed ?? "").trim().toUpperCase();
  if (!no) return { no: "" };
  if (no.length > 20 || !/^[A-Z0-9][A-Z0-9/-]*$/.test(no)) return { error: "bad" };
  const taken = new Set((existing || []).map((x) => String(x || "").trim().toUpperCase()));
  return taken.has(no) ? { error: "used" } : { no };
}
