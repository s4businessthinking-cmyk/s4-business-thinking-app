import { offlineGetById, offlineUpsert } from "./offlineRepository";
import { capsSavedText } from "../utils/capsSavedText.js";
import { shopCountryName } from "../settings/shopCountry.js";
import { SHOP_SECRETS_COLLECTION, mergeSecretsDoc, shopSecretsDocId, splitShopSecrets, stripShopSecrets } from "../shared/shopSecrets.js";

export const S4_SHOP_CACHE_KEY = "s4-auth-shop-cache-v1";

function shopCacheKey(shopId) {
  return `${S4_SHOP_CACHE_KEY}:${shopId}`;
}

export function loadCachedShop(shopId) {
  if (!shopId || typeof localStorage === "undefined") return null;

  try {
    const raw = localStorage.getItem(shopCacheKey(shopId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveCachedShop(shopId, shop) {
  if (!shopId || !shop || typeof localStorage === "undefined") return;

  try {
    localStorage.setItem(
      shopCacheKey(shopId),
      JSON.stringify({ ...stripShopSecrets(shop), id: shop.id || shopId, cachedAt: new Date().toISOString() })
    );
  } catch {}
}

export function shopNeedsSetup(shop) {
  if (!shop) return true;
  return !String(shop.companyName || "").trim();
}

export async function loadShopRecord(shopId) {
  if (!shopId) return null;

  const cached = loadCachedShop(shopId);
  let offlineData = null;

  try {
    const offline = await offlineGetById("shops", shopId);
    offlineData = offline?.data || null;
  } catch (error) {
    console.warn("[S4 Shop] offline load failed", error);
  }

  if (!cached && !offlineData) return null;

  const merged = {
    ...(cached || {}),
    ...(offlineData || {}),
    id: shopId,
    shopId,
  };
  // Print uses this name. Keep it aligned with Country so a leftover sign-up name cannot stay on the bill.
  const alignedName = shopCountryName(merged);
  if (alignedName) merged.countryName = alignedName;

  saveCachedShop(shopId, merged);
  return merged;
}

async function syncOwnerUserRecord(user, profile, shop) {
  if (!user?.uid || profile?.role !== "owner") return;

  const userDoc = {
    uid: user.uid,
    id: user.uid,
    role: "owner",
    shopId: shop.id || shop.shopId,
    personName: profile.personName || shop.ownerName || "",
    email: profile.email || shop.email || "",
    mobile: shop.mobile || profile.mobile || "",
    country: shop.country || profile.country || "BD",
    countryName: shopCountryName(shop) || shop.countryName || profile.countryName || "",
    area: shop.area || profile.area || "",
    companyName: shop.companyName || "",
    position: profile.position || "মালিক",
    permissions: null,
    updatedAt: new Date().toISOString(),
  };

  await offlineUpsert("users", user.uid, userDoc);
}

export async function saveShopRecord(shopId, patch = {}, meta = {}) {
  if (!shopId) throw new Error("shopId is required.");

  const existing = (await loadShopRecord(shopId)) || { id: shopId, shopId, positions: [] };
  const now = new Date().toISOString();

  const updated = capsSavedText({
    ...existing,
    ...patch,
    id: shopId,
    shopId,
    updatedAt: now,
    ...(existing.createdAt ? {} : { createdAt: now }),
  });
  const alignedName = shopCountryName(updated);
  if (alignedName) updated.countryName = alignedName;

  if (meta.ownerUid && !updated.ownerUid) {
    updated.ownerUid = meta.ownerUid;
  }

  // Integration secrets go to the owner-only settings document, never onto the shop record staff read.
  const { shop: publicShop, secrets } = splitShopSecrets(updated);
  if (Object.keys(secrets).length) await saveShopSecrets(shopId, secrets);

  saveCachedShop(shopId, publicShop);
  await offlineUpsert("shops", shopId, publicShop);

  if (meta.user && meta.profile) {
    await syncOwnerUserRecord(meta.user, meta.profile, publicShop);
  }

  if (typeof window !== "undefined" && window.S4Offline?.syncNow && navigator.onLine) {
    window.S4Offline.syncNow().catch((error) => {
      console.warn("[S4 Shop] background sync failed", error);
    });
  }

  return publicShop;
}

const secretListeners = new Set();
/** Owner view: listener(shopId, secretsDoc) after the secrets document is saved on this device. */
export function subscribeShopSecrets(listener) {
  secretListeners.add(listener);
  return () => secretListeners.delete(listener);
}

export async function loadShopSecrets(shopId) {
  if (!shopId) return null;
  const row = await offlineGetById(SHOP_SECRETS_COLLECTION, shopSecretsDocId(shopId)).catch(() => null);
  return row?.data || null;
}

async function saveShopSecrets(shopId, secrets) {
  const next = { ...mergeSecretsDoc(await loadShopSecrets(shopId), secrets), shopId, updatedAt: new Date().toISOString() };
  await offlineUpsert(SHOP_SECRETS_COLLECTION, shopSecretsDocId(shopId), next);
  secretListeners.forEach((fn) => { try { fn(shopId, next); } catch { /* a closed screen */ } });
}
