// Owner switches for behaviour the shop can turn on or off (Settings -> Options). Saved on the shop record as
// shop.shopOptions; every switch defaults to how S4 worked before the switch existed, so nothing changes until the
// owner changes it.
import { ROUND_MODES, ROUND_STEPS, VOUCHER_FORMATS, normalizePaymentModes } from "./optionRules.js";

export const SHOP_OPTION_DEFAULTS = Object.freeze({
  // warn on the sales bill, quotation and sales order when a product is sold below its cost (reports/saleCost.js)
  warnBelowCost: false,
  // warn when a sales line is priced above the product's MRP (sales-invoice/billWarnings.js)
  warnAboveMrp: false,
  // warn when the bill takes a product below its reorder level (billWarnings.js)
  warnBelowReorder: false,
  // warn when a bill sells more than the stock on hand - was always on
  warnNegativeStock: true,
  // stop / ask when a credit bill takes the customer over their credit limit - was always on
  warnCreditLimit: true,
  // warn when the same product is on two lines of one sales bill (billWarnings.js)
  warnDuplicateLine: false,
  // refuse a product whose Code / Model another product already has (barcodes are always unique)
  blockDuplicateCode: false,
  // the sales bill's Rate box takes the price with VAT (the saved line rate stays without VAT) - optionRules.js
  salePriceVatInclusive: false,
  // a Sale Price typed on a purchase line updates the product's price - was always on
  purchaseUpdatesSalePrice: true,
  // what the sales bill's round-off "Auto" button rounds the total to: step and direction (was: nearest whole number)
  roundOffStep: "1",
  roundOffMode: "nearest",
  // the shop's own payment modes for the sales bill: [{ name, as: "cash" | "bank" | "card" }]
  paymentModes: [],
  // a purchase bill's added adjustment (freight, loading ...) is shared over its lines and counted in their cost
  freightToCost: false,
  // journal entry table and print: Debit / Credit columns, or By / To beside each line (optionRules.js voucherParticle)
  voucherEntryFormat: "drcr",
  // the sales bill hides Lnd. Cost / Avg. Cost even from users allowed to see cost
  hideCostInSales: false,
  // MRP on the sales bill: shown while billing (was always on), typed per line, printed under the item
  showMrpInSales: true,
  allowMrpEdit: false,
  printMrpOnBill: false,
  // the product specification (Product Master, "Show in Sales") is saved on the line and printed under the item
  printSpecOnBill: false,
  // a bill made from a delivery note prints that note's number under every item
  printDnNoOnLines: false,
  // the bill number is also printed as a Code 128 barcode
  printBillBarcode: false,
  // a new receipt / payment voucher may carry a number typed by hand (empty box = the automatic number)
  manualVoucherNo: false,
  // a loyalty member's card / member number is the customer code (counter/loyalty.js cardNoFor)
  customerCodeIsCardNo: false,
  // a name typed on a bill that is not in the master becomes a master record when the bill is saved (masters/partyAutoCreate.js)
  autoCreateCustomer: false,
  autoCreateVendor: false,
  // with 'Allow MRP edit': the MRP typed on a sales bill line is also written to Product Master
  mrpEditUpdatesMaster: false,
});

// switches that are a choice from a list, and the ones that are a list
const CHOICES = { roundOffStep: ROUND_STEPS, roundOffMode: ROUND_MODES, voucherEntryFormat: VOUCHER_FORMATS };
const LISTS = { paymentModes: normalizePaymentModes };

/** The shop's options with defaults filled in; unknown keys are dropped and values coerced to the default's type. */
export function shopOptionsOf(shop) {
  const saved = shop?.shopOptions && typeof shop.shopOptions === "object" ? shop.shopOptions : {};
  const out = {};
  Object.entries(SHOP_OPTION_DEFAULTS).forEach(([key, def]) => {
    const v = saved[key];
    if (LISTS[key]) out[key] = LISTS[key](v);
    else if (CHOICES[key]) out[key] = CHOICES[key].includes(String(v ?? "").toLowerCase()) ? String(v).toLowerCase() : def;
    else out[key] = typeof def === "boolean" ? (v == null ? def : v === true || v === "true") : v ?? def;
  });
  return out;
}
