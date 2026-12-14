# License control gap check - 14-Dec-2026

Working note. Everything below was read in the code or run on a local test shop (erp-server on 8710 with a scratch
SQLite file, Vite on 5174, a test signing key pair, a test admin token, `S4_LICENSE_ENFORCE=1`). No production
admin call was made and the real expired shop was not touched.

## 1. Why the expired website shop could not be renewed

Three faults, each proven on the local test shop before the fix.

| # | Fault | Where | Effect |
|---|---|---|---|
| 1 (P0) | A blocked shop has no server session, and activation needs one | `src/auth/localAuthBootstrap.js` `ensureFirebaseSignedInAfterLocalLogin`, `src/auth/licenseService.js` `recordLicenseActivationOnline` | When the trial or licence has ended, cloud access is switched off, so login did not sign in to the server. `/v1/license/activate` needs a signed-in user, so both the automatic pull and a pasted key failed. The screen said "Internet required to activate or renew" although the device was online. A key issued on the Vendor Desk therefore never reached the customer. Desktop and website sign out on every start, so they always hit this; a phone keeps its session and often did not. |
| 2 (P0) | Vendor Desk re-applied the old saved key on every Save / Issue | `erp-server/src/vendorCrm.js` `update` | If the customer was on another browser or PC (new Device ID), Save and Issue both stopped with "Saved key deviceId does not match this lead Device ID". With the same device it wrote the old licence back to the ledger and put the old dates back on the lead. |
| 3 (P1) | "Expired" was decided by whole days | `vendorCrm.js`, `license.js` `pullLicenseForDevice` | For up to 24 hours after a key ended the desk showed it as active with 0 days, Issue was refused as "already active" unless the operator pressed OK on the replace question, and pull handed out the dead key. |

Other gaps found in the same run:

- The "License expires" date on the desk could be typed over; Save put the key's date back without a word, and a
  typed date never reached the customer.
- There was no renew: "Issue" with replace started a new period from today, so days still left were lost.
- The desk list showed a suspended or revoked licence as "active, N days" (only the Server column said would_deny).
- The app ignored `suspended` from `/v1/license/check`: sync stopped with a 403 but the app stayed open.
- The lock screen said "Free trial expired" for every reason, and had no way to fetch a key the desk had issued
  except waiting or restarting.
- Renew / issue wrote no reason to the licence history.

## 2. The states

| State | Set by | Stored | Server (enforce on) | App | Way back |
|---|---|---|---|---|---|
| trial | first online start of a device | `trial_devices` (one row per device fingerprint) | no ledger row: allowed | open for 15 days | - |
| trial ended | date | same row | no ledger row: still allowed | locked "Free trial expired" | issue a key for that device |
| active | key activated | `license_activations` row, status active | allowed | open | - |
| expired | key's end date | same row; the date is inside the signed key | denied after the grace period (`S4_LICENSE_GRACE_MS`, 7 days by default) | locked at the end date, no grace | Renew or Issue: a NEW key with a new licence id. "Reactivate" does nothing for expiry. |
| suspended | operator, with reason | `license_status` | denied at once; heartbeat and pull refused | locked "License suspended" at the next status check | Reactivate (same key, same dates) |
| revoked | operator, with reason | `license_status`, final | denied at once | locked "License revoked" at the next status check | Issue a new key (new licence id). Reactivate is refused. |

"Reactivate" only undoes a suspend. An expired shop needs Renew or Issue.

## 3. What needs the server

| Step | Online | Offline |
|---|---|---|
| First start of a device (trial) | yes | refused: "Internet needed" |
| Using the app with a running trial or key | no | works until the trial / key end date |
| Activate or renew a key (pull or paste) | yes - the server records the device in the ledger | refused: "Internet required to activate or renew" |
| Take a key the desk issued ("Check for my license") | yes | refused |
| Seeing suspend / revoke | yes - at login / app start, every 5 minutes while the app is open, when the network comes back, or at once with "Check for my license". With a server login `/v1/license/check` answers; without one `/v1/license/pull` names the held licence | not seen; the device runs on until it is online again or the key ends |
| Lock at the end date | no | the open app locks at that moment by the device clock; setting the clock back is caught (CLOCK_ROLLBACK) |

The server's 7-day grace is only for data sync. The app itself locks on the end date.

## 4. Client matrix

All clients run the same `src/` code. Checked = clicked on the local test shop in this session.

| Client | Online | Offline | Evidence |
|---|---|---|---|
| Website (Vite build of the web app) | activate, renew, pull, lock, unlock: checked | checked in the second run (section 7) | click-through below |
| PWA (same web build, installed) | same code as the website; keeps its login between starts | not checked | code only |
| Windows EXE (Electron) | same code; signs out on every start like the website | not checked | code only |
| Android APK (Capacitor) | same code; keeps its login between starts | not checked | code only |

Differences that matter:

- Device ID. Each browser profile, PC and phone is its own device with its own trial and its own key. On the
  website a different browser, a private window or cleared site data is a new device.
- Session. Website and EXE sign out when closed; the fix signs the existing account in at login even when the shop
  is blocked. If the page is reloaded while blocked and no session is left, the screen says to log out and log in.
- A key from the manual generator made without "cloud = yes" turns cloud sync off. On a website shop that leaves
  the data in that browser only. Always answer cloud = yes for a website shop.

## 5. Manual generator and Vendor Desk

- Vendor Desk "Issue new key" / "Renew": the server signs the key, saves it on the lead, writes the ledger row and
  the history event, and the device takes it with "Check for my license" (or at login / app start).
- Manual generator (`s4-license-generator`): the key is signed on the vendor PC. The customer pastes it in
  Settings -> License; the app calls `/v1/license/activate`, which writes the same ledger and updates the desk
  lead. Checked with a key signed by the test key in the generator's format.
- A manual key can also be pasted into the lead on the desk ("Saved license key" + Save). That writes the ledger
  row and the device can then pull it.
- A key saved by hand on a desk lead retires the desk key that was on the lead (ledger status `replaced`, event
  `vendor_desk_replaced`).
- Left as is: a manual key pasted by the customer in the app does not retire the desk key of the same device, so
  the ledger shows two live licences for that device (the device count is not affected).

## 6. Local click-through after the fix

| Case | Result |
|---|---|
| A. Trial shop, desk issues 30 days | lead: active, 30 days, entitled |
| B. Trial end date in the past | app locks: "Free trial expired", device ID and fingerprint shown |
| C. Expired shop, desk issues a key, customer logs in and presses "Check for my license" | unlocked, real mouse click. Before the fix: still locked, message "Internet required". |
| C2. Desk "Renew / add days" 90 days on a 30-day key | 120 days, history shows `vendor_desk_renew` with the reason; the device took the new key by itself |
| D. Suspend, check, reactivate, check | locked "License suspended", then open again; the key on the device is untouched |
| E. Revoke, check, reactivate, new key, check | locked "License revoked"; reactivate refused; new licence id; unlocked |
| F. Manual key pasted in Settings -> License | activated; ledger event `activate`; desk lead follows; cloud sync off because the test key had no cloud feature |
| G. Key for another device / wrong mobile / not a key | "This key is for another device - issue a key for this device ID" / "Mobile number does not match the key" / "Invalid license key format" |
| H. Staff | clicked in the second run (section 7): the License page opens, check and paste both work. |
| I. Desk status after each action | trial_expired, active 30, suspended, active, active 120, revoked, active 365 - each matched the server |
| J. Audit | `vendor_desk_issue`, `vendor_desk_renew`, `vendor_desk_replaced`, `admin_suspend`, `admin_reactivate`, `admin_revoke`, `activate` written with reasons |

## 7. Second run - 14-Dec-2026 (website path, local test shop, Bangla screen)

| Check | Result |
|---|---|
| Staff opens Settings -> License | opens; same panel as the owner |
| Staff presses "Check for my license" on the lock screen after the desk issued a key | unlocked |
| Staff pastes a key in Settings -> License | activated |
| Bangla lock screen: trial ended / licence expired / suspended / revoked | each has its own title and note; read on screen |
| Server stopped, "Check for my license" and paste + Activate | refused, stays locked: "Could not reach the server - check the internet and try again" (Bangla text shown) |
| Browser reports offline (simulated with navigator.onLine = false, server also stopped) | refused: "Internet required to activate or renew" (Bangla text shown) |
| Server stopped, log in with a running key | app opens, badge says offline |
| Reload while locked, same tab | lock screen again, login kept; "Check for my license" works |
| Reload while locked after the desk issued a new key | the app took the key at start and opened without a click |
| New tab after a suspend was lifted | login screen, then the app opens |
| Suspend, then "Check for my license" in Settings (logged in online) | locked about 10 seconds after the suspend, no waiting |
| Development hot-reload with an active licence (2 page reloads, 3 module updates) | licence still there. The earlier loss was not reproduced: PARTIAL, cause unknown. |

Found in this run (all fixed in the third run, section 9):

- Staff sign-up with an invite code fails on the server: "Missing or insufficient permissions (get shops/...)".
  The sign-up screen reads the shop record before the account exists and the server allows that read to shop
  members only. The staff user for this run was added by the owner in Settings -> Team Members.
- An open app does not lock by itself. Access is worked out when the app starts and when "Check for my license"
  or Activate is pressed. A key that ended while the app was open kept the app open (watched for 45 seconds)
  until the page was reloaded. The same holds for suspend / revoke.
- A fresh online login does not look for a suspend at once; the app opened and locked only after "Check for my
  license".
- If the user logged in while the server was unreachable, "Check for my license" later shows "S4 has put this
  licence on hold" but does not lock, because the status call needs a server login. Log out and log in online.
- On the suspended and revoked lock screens the lower "Access status" box still shows trial wording and the old
  trial end date.
- A key saved by hand on a desk lead leaves the earlier desk key active in the ledger, so the device may pull the
  longer one.

## 9. Third run - 14-Dec-2026: fixes for section 7, clicked on the local test shop (website path, Bangla)

| Gap | Fix | Live result |
|---|---|---|
| Staff sign-up with an invite code refused | Two causes. The screen read the shop record before the account had joined: it now reads only the code first and the shop after joining (`localAuthBootstrap.js`). The server's sign-up permission list was shorter than what the app sends, so the profile was refused too: the list is now the app's default set (`rules.js`). | Staff account created with a code, profile on the server with the shop name, staff login opens the shop. |
| Open app does not lock by itself | The app shell asks at start, every 5 minutes, and when the network returns; a timer fires at the end date (`useCloudSync.js`). | Suspended while open: locked 4 min 32 s later, no click. Key ended 18:24:55: locked 18:24:56. |
| Fresh online login does not see a suspend | Login / app start asks the server at once. | Suspended while logged out: app locked 1.2 s after login. |
| Logged in while the server was down: check says "on hold" but stays open | `/v1/license/pull` names the held licence and its status; the device applies it without a server login, and lifts it the same way (`license.js`, `licenseService.js`). | Check locked the app; after reactivate, Check opened it; revoke was applied the same way. |
| "Access status" box shows trial wording when the licence is the reason | The box reports the licence: expired / suspended / revoked, its end date ("Ended" when past), no days for revoked; the status line says SUSPENDED / REVOKED (`SettingsPanels.jsx`). | Read on all three lock screens. |
| Key saved by hand on a desk lead leaves the old desk key live | Save retires the key that was on the lead (`vendorCrm.js`). | Ledger: old key `replaced`, only the pasted key active; after it ended the pull returned nothing. |

Seen in this run, not changed:

- A device whose licence is revoked or has ended kept working while its 15-day trial still had days left: access
  fell back to the trial. Changed after this run: such a device is locked ("License expired" / "License
  revoked") and cloud sync stays off, whatever the trial says (`licenseService.js`, `cloudAccessPolicy.js`).
  Clicked on the local test shop with the trial running until 29-Dec: revoke, then "Check for my license" -
  locked "License revoked"; a key that ended at 19:15:39 locked the open app at 19:15:40 and stayed locked after a
  reload; a new key (desk save, then desk renew) opened it again both times.
- A session that logged in while the server was unreachable cannot activate a new key ("Not signed in to the
  server - log out, log in again"). It can be suspended, revoked and reactivated.
- During staff sign-up on the owner's own browser the server refused one write to the owner's profile
  ("update users/<owner>"); the sign-up itself completed.

## 8. Not done

- EXE, APK and installed PWA were not clicked; they run the same `src/` code. Offline was clicked on the website
  path only.
- `S4_LICENSE_GRACE_MS=0` is read as "not set" and gives the 7-day default.
- The Settings row still says "Optional license activation".
