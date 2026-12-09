import { openDb } from "./db/index.js";
import { createAuthService } from "./auth.js";
import { createStore } from "./store.js";
import { createHttpServer } from "./http.js";
import { attachRealtime } from "./realtime.js";
import { createMailer } from "./mailer.js";
import { createPinResetService } from "./pinReset.js";
import { startAutoRemindersJob } from "./autoRemindersJob.js";
import { createLicenseService } from "./license.js";
import { createTrialDeviceService } from "./trialDevices.js";
import { createVendorCrmService } from "./vendorCrm.js";
import { createVendorDeskSync } from "./vendorDeskSync.js";

export async function startServer(cfg) {
  const db = await openDb(cfg);
  const sendMail = createMailer(cfg);
  const auth = createAuthService({ db, cfg, sendMail });
  const vendorDeskSync = createVendorDeskSync({ db });
  // License service is created first without store, then store gets the license guard; activate binds shop via a late store ref.
  const licenseHolder = { current: null };
  const store = createStore({
    db,
    license: {
      assertCanAddShopMember: (shopId) => licenseHolder.current.assertCanAddShopMember(shopId),
      assertCanAddBranch: (shopId) => licenseHolder.current.assertCanAddBranch(shopId),
    },
    vendorDeskSync,
  });
  const movedSecrets = await store.moveLegacyShopSecrets();
  if (movedSecrets) console.log(`[S4 ERP] moved integration secrets off ${movedSecrets} shop record(s)`);
  const pinReset = createPinResetService({ db, store, sendMail });
  const license = createLicenseService({ cfg, db, store, vendorDeskSync });
  licenseHolder.current = license;
  const trialDevices = createTrialDeviceService({ db, cfg, vendorDeskSync });
  const vendorCrm = createVendorCrmService({ license, db, cfg });
  const server = createHttpServer({ cfg, auth, store, pinReset, license, trialDevices, vendorCrm });
  const realtime = attachRealtime({ server, store, auth, license });
  const autoRemindersJob = startAutoRemindersJob({ db, cfg });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(cfg.port, cfg.host, resolve);
  });

  return {
    server,
    db,
    store,
    port: server.address().port,
    async close() {
      autoRemindersJob.stop();
      realtime.close();
      await new Promise((resolve) => server.close(resolve));
      await db.close();
    },
  };
}
