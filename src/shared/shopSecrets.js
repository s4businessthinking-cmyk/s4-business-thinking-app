// Integration secrets (e-invoice ASP key / client secret, payment-reminder provider address + token) are kept off the
// shop record, which every shop member reads and caches offline. They live in the owner-only settings collection
// (erp-server rules: settings = ownerOnly) as one document per shop. Pure, so erp-server uses the same split.
import { aspState } from "../tax/uaeEInvoiceAsp.js";

export const SHOP_SECRETS_COLLECTION = "settings";
export const shopSecretsDocId = (shopId) => `integrations-${shopId}`;

const ASP_SECRET_KEYS = ["apiKey", "clientSecret"];
const PROVIDER_KEYS = ["whatsappProvider", "smsProvider", "emailProvider"];

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const has = (o, k) => isObj(o) && Object.prototype.hasOwnProperty.call(o, k);
const provider = (p) => ({ url: String(p?.url ?? "").trim(), token: String(p?.token ?? "").trim() });

/**
 * shop -> { shop: the record without secrets, secrets: { eInvoiceAsp?, overdueReminders? } }.
 * A secrets section is returned only when the record carries it (the key is present, even blank), so saving a
 * record that never had its secrets merged in leaves the stored secrets alone. eInvoiceAsp: null clears the ASP.
 */
export function splitShopSecrets(shop) {
  if (!isObj(shop)) return { shop, secrets: {} };
  const out = { ...shop };
  const secrets = {};

  if (has(shop.taxSettings, "eInvoiceAsp")) {
    const asp = shop.taxSettings.eInvoiceAsp;
    if (!isObj(asp)) {
      secrets.eInvoiceAsp = { apiKey: "", clientSecret: "" };
    } else if (ASP_SECRET_KEYS.some((k) => has(asp, k))) {
      const pub = { ...asp };
      ASP_SECRET_KEYS.forEach((k) => delete pub[k]);
      // Staff see whether the ASP is connected without the credentials the check needs.
      pub.sharedState = aspState(asp);
      out.taxSettings = { ...shop.taxSettings, eInvoiceAsp: pub };
      secrets.eInvoiceAsp = Object.fromEntries(ASP_SECRET_KEYS.map((k) => [k, String(asp[k] ?? "")]));
    }
  }

  const rem = shop.overdueReminders;
  if (PROVIDER_KEYS.some((k) => has(rem, k))) {
    const pub = { ...rem };
    const sec = {};
    PROVIDER_KEYS.forEach((k) => {
      if (has(rem, k)) sec[k] = provider(rem[k]);
      delete pub[k];
    });
    out.overdueReminders = pub;
    secrets.overdueReminders = sec;
  }
  return { shop: out, secrets };
}

/** The record without secrets (what staff may hold). */
export const stripShopSecrets = (shop) => splitShopSecrets(shop).shop;

/** True when the record still carries a secret value (a record saved before the move). */
export function shopHasSecrets(shop) {
  const { secrets } = splitShopSecrets(shop);
  const asp = secrets.eInvoiceAsp;
  const rem = secrets.overdueReminders;
  return !!((isObj(shop?.taxSettings?.eInvoiceAsp) && asp && (asp.apiKey || asp.clientSecret))
    || (rem && Object.values(rem).some((p) => p.url || p.token)));
}

/** Folds a stored secrets section into the secrets document; blank values in `next` clear what was there. */
export function mergeSecretsDoc(stored, next) {
  const out = { ...(isObj(stored) ? stored : {}) };
  if (isObj(next?.eInvoiceAsp)) out.eInvoiceAsp = { ...(out.eInvoiceAsp || {}), ...next.eInvoiceAsp };
  if (isObj(next?.overdueReminders)) out.overdueReminders = { ...(out.overdueReminders || {}), ...next.overdueReminders };
  return out;
}

/** The owner's working view: the public record with the secrets document folded back in. */
export function mergeShopSecrets(shop, secretsDoc) {
  if (!isObj(shop)) return shop;
  const base = stripShopSecrets(shop);
  if (!isObj(secretsDoc)) return base;
  const out = { ...base };
  const asp = base.taxSettings?.eInvoiceAsp;
  if (isObj(asp) && isObj(secretsDoc.eInvoiceAsp)) {
    const pub = { ...asp, ...Object.fromEntries(ASP_SECRET_KEYS.map((k) => [k, String(secretsDoc.eInvoiceAsp[k] ?? "")])) };
    delete pub.sharedState;
    out.taxSettings = { ...base.taxSettings, eInvoiceAsp: pub };
  }
  if (isObj(secretsDoc.overdueReminders)) {
    out.overdueReminders = { ...(base.overdueReminders || {}) };
    PROVIDER_KEYS.forEach((k) => {
      if (isObj(secretsDoc.overdueReminders[k])) out.overdueReminders[k] = provider(secretsDoc.overdueReminders[k]);
    });
  }
  return out;
}
