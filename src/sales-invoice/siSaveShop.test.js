import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

// The shop settings must reach the sales save (siSaveActions.js): SalesInvoiceTab passes `shop` to
// createSiSaveActions. siSaveActions.js is bundled as shipped with the app's own esbuild; only the local store,
// the Firebase-backed shared module, audit log and WhatsApp hook are swapped for in-memory versions.
const fn = (names, body = "() => undefined") => names.map((x) => `export const ${x} = ${body};`).join("\n");
const STUBS = {
  offlineRepository: `
    export async function offlineList(c) { return (globalThis.__lists || {})[c] || []; }
    ${fn(["offlineBulkUpsert", "offlineCacheCloudRecord", "offlineCacheCloudRecords", "offlineClearShopCollection", "offlineCreate", "offlineDirtyRecords", "offlineGetById", "offlinePatch", "offlinePurgeCleanLocal", "offlinePurgeLocal", "offlineRemove", "offlineUpdate", "offlineUpsert"], "async () => null")}
  `,
  sqliteDb: `export const SYNC_QUEUED_EVENT = "q"; ${fn(["bootOfflineSqlite", "dropSyncQueueForShop", "persistOfflineDb"], "async () => null")}`,
  appShared: `
    export const STOCK_AFFECTING_INVOICE_STATUSES = ["confirmed", "paid", "partial"];
    export const DEFAULT_PERMISSIONS = {};
    export const PI_VOUCHER_METHODS = { cash: { en: "Cash" }, bank_transfer: { en: "Bank Transfer" } };
    export const piR2 = (n) => Math.round(((parseFloat(n) || 0) + Number.EPSILON) * 100) / 100;
    export const piFmt2 = (n) => piR2(n).toFixed(2);
    export const piN2 = (v) => parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
    ${fn(["applyInvoiceStockEffect", "unlinkedStockOk", "deviceSerialTag", "reserveShopSerial", "nextPartyCode"])}
  `,
  autoWhatsApp: fn(["afterInvoiceSaved", "autoWhatsAppDue"]),
  auditLog: `export const AUDIT_ACTIONS = {}; export const AUDIT_COLLECTION_LABELS = {}; ${fn(["auditActionKey", "auditCollectionKey", "logAudit"])}`,
};
const STUB_RE = /(shared\/appShared\.jsx|offline\/offlineRepository|offline\/sqliteDb|share\/autoWhatsApp|utils\/auditLog)(\.js)?$/;
const here = fileURLToPath(new URL(".", import.meta.url));
const outDir = mkdtempSync(join(tmpdir(), "s4-si-save-shop-"));
const outFile = join(outDir, "bundle.mjs");
await build({
  stdin: { contents: 'export { createSiSaveActions } from "./siSaveActions.js";', resolveDir: here, loader: "js" },
  bundle: true, format: "esm", platform: "node", outfile: outFile, logLevel: "silent", jsx: "automatic",
  loader: { ".js": "jsx", ".png": "empty", ".svg": "empty", ".css": "empty" },
  plugins: [{
    name: "stub-store",
    setup(b) {
      b.onResolve({ filter: STUB_RE }, (a) => ({ path: a.path.match(STUB_RE)[1].split("/")[1].replace(".jsx", ""), namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: STUBS[a.path], loader: "js" }));
    },
  }],
});
const { createSiSaveActions } = await import(pathToFileURL(outFile).href);
test.after(() => rmSync(outDir, { recursive: true, force: true }));

const products = [
  { id: "p1", name: "Phone", code: "PH-1", unit: "Pcs", trackSerial: true, averageCost: 50 },
  { id: "p2", name: "Cable", code: "CB-1", unit: "Pcs", averageCost: 2 },
];
const customers = [{ id: "c1", customerName: "Star Garage", loyaltyMember: true }];
const form = (extra = {}) => ({
  invoiceType: "tax", invoiceDate: "2026-12-10", customerId: "", customerName: "Walk-in", customerMobile: "", customerAddress: "", customerTrn: "", customerType: "",
  paymentMethod: "cash", amountPaid: "", cashPartial: false, paymentBank: "", applyPartyAdvance: false, partyAdvanceAmt: "",
  deliveryNoteNo: "", vehicleNo: "", note: "", refNo: "", salesmanId: "", salesmanName: "", currency: "AED", exchangeRate: "", stockLocation: "main", stockLocationName: "Main",
  billDiscPerc: "", billDiscAmt: "", adjustment: "", adjustmentReasonId: "", adjustmentReason: "", roundOff: "", loyaltyRedeemPts: "", creditDays: "", hideCodeInPrint: false, validUntil: "", locationId: "",
  ...extra,
});
const line = (productId, extra = {}) => {
  const p = products.find((x) => x.id === productId);
  return { id: `l-${productId}`, productId, name: p.name, code: p.code, brand: "", qty: "1", unit: "Pcs", unitPrice: "100", discountPerc: "0", discountFlat: "", vatPerc: "5", ...extra };
};
function buildWith(shop, { siForm = form(), siLines = [line("p2")] } = {}) {
  const toasts = [];
  const { siBuild } = createSiSaveActions({
    shop, COL: "salesInvoices", billReturns: [], bumpShopSiSerial: () => {}, canDiscount: true, customers, editInvId: null, invoices: [], isDN: false, isOwner: true,
    isQuote: false, isSO: false, kind: "sales", lang: "en", products, profile: { personName: "Owner" }, receipts: [], shopId: "S1", siAutoDisc: () => 0,
    siCurrent: { name: "" }, siFindProduct: (id) => products.find((p) => p.id === id) || null, siForm, siInvoiceNo: "SI-1", siLines, siLoadedPaidRef: { current: 0 },
    t: { si_errItems: "no items", si_errQty: "qty", si_errPrice: "price" }, toast: (m, kind) => toasts.push([m, kind]), user: { uid: "u1" },
  });
  return { run: () => siBuild("confirmed"), toasts };
}

test("serial: the shop's 'serial required on sales' setting stops a marked product without its serial", async () => {
  const shop = { id: "S1", requireSerialOnSales: true };
  const missing = buildWith(shop, { siLines: [line("p1")] });
  assert.equal(await missing.run(), null);
  assert.match(missing.toasts[0][0], /serial/i);
  const given = await buildWith(shop, { siLines: [line("p1", { serialNo: "IMEI-1" })] }).run();
  assert.equal(given.items[0].serialNo, "IMEI-1");
  // the setting off (or no shop) saves as before
  assert.ok(await buildWith({ id: "S1" }, { siLines: [line("p1")] }).run());
});

test("godown: a shop with godowns stores the godown the bill sells from", async () => {
  const shop = { id: "S1", stockLocations: [{ id: "g1", name: "Back Godown", kind: "godown" }] };
  const doc = await buildWith(shop, { siForm: form({ locationId: "g1" }) }).run();
  assert.equal(doc.locationId, "g1");
  assert.match(doc.locationName, /Back Godown/);
  const mainOnly = await buildWith({ id: "S1" }, { siForm: form({ locationId: "g1" }) }).run();
  assert.equal("locationId" in mainOnly, false);
});

test("loyalty: redeeming points uses the shop's loyalty settings", async () => {
  // an earlier bill of 1000 net at 10 per point earned 100 points
  globalThis.__lists = { salesInvoices: [{ id: "old", shopId: "S1", status: "paid", customerId: "c1", invoiceDate: "2026-11-01", grandTotal: 1050, totalVat: 50 }], salesReturns: [] };
  try {
    const shop = { id: "S1", loyaltySettings: { enabled: true, rates: [{ from: "2026-01-01", per: 10 }], redeemValue: 1 } };
    const siForm = form({ customerId: "c1", customerName: "Star Garage", loyaltyRedeemPts: "5" });
    const doc = await buildWith(shop, { siForm }).run();
    assert.equal(doc.loyaltyRedeemPoints, 5);
    assert.equal(doc.loyaltyRedeemAmount, 5);
    const off = buildWith({ id: "S1" }, { siForm });
    assert.equal(await off.run(), null);
    assert.match(off.toasts[0][0], /redeem is off/i);
  } finally {
    delete globalThis.__lists;
  }
});

test("bank: a bank-paid bill records the shop's default bank account", async () => {
  const doc = await buildWith({ id: "S1", defaultBankAccount: "ENBD CURRENT" }, { siForm: form({ paymentMethod: "bank" }) }).run();
  assert.equal(doc.paymentBank, "ENBD CURRENT");
  // a bank typed on the bill wins
  const typed = await buildWith({ id: "S1", defaultBankAccount: "ENBD CURRENT" }, { siForm: form({ paymentMethod: "bank", paymentBank: "ADCB" }) }).run();
  assert.equal(typed.paymentBank, "ADCB");
});

test("SalesInvoiceTab hands its shop to the sales save", () => {
  const src = readFileSync(join(here, "SalesInvoiceTab.jsx"), "utf8");
  const call = src.match(/createSiSaveActions\(\{([^}]*)\}\)/);
  assert.ok(call, "createSiSaveActions call not found");
  assert.match(call[1], /(^|[\s,])shop\s*[,}]|(^|[\s,])shop\s*:/);
});
