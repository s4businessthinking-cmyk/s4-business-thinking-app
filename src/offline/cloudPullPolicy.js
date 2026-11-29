/** Cap auto heal full pulls after a partial cloud download (then use Settings > Sync). */
export const MAX_AUTO_HEAL_CLOUD_PULLS = 5;

/**
 * Full cloud download only when this device has no local shop cache (fresh install / reinstall / new phone).
 * If SQLite already has shop rows but pull metadata was cleared, stamp metadata only — no full re-pull.
 * If the last download left failed collections, schedule one heal pull (not on every login after success).
 * Ongoing freshness: Firestore listeners + periodic syncNow (incremental).
 */
export function evaluateShopCloudPullPolicy({
  localRowCount = 0,
  hasPullMeta = false,
  needsHealPartialPull = false,
} = {}) {
  if (needsHealPartialPull) return { needsFullPull: true, stampMetaOnly: false };
  if (localRowCount <= 0) return { needsFullPull: true, stampMetaOnly: false };
  if (!hasPullMeta) return { needsFullPull: false, stampMetaOnly: true };
  return { needsFullPull: false, stampMetaOnly: false };
}