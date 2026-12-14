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
| Seeing suspend / revoke | yes - `/v1/license/check`, at most every 30 minutes, or at once with "Check for my license" | not seen; the device runs on until it is online again or the key ends |
| Lock at the end date | no | locks by the device clock; setting the clock back is caught (CLOCK_ROLLBACK) |

The server's 7-day grace is only for data sync. The app itself locks on the end date.

## 4. Client matrix

All clients run the same `src/` code. Checked = clicked on the local test shop in this session.

| Client | Online | Offline | Evidence |
|---|---|---|---|
| Website (Vite build of the web app) | activate, renew, pull, lock, unlock: checked | not checked in this session | click-through below |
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
- Left as is: a manual key pasted by the customer does not retire the desk key of the same device, so the ledger
  shows two live licences for that device (the device count is not affected).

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
| H. Staff | not clicked. By code the License page is open to staff and the lock screen is the same for every user of the device. |
| I. Desk status after each action | trial_expired, active 30, suspended, active, active 120, revoked, active 365 - each matched the server |
| J. Audit | `vendor_desk_issue`, `vendor_desk_renew`, `vendor_desk_replaced`, `admin_suspend`, `admin_reactivate`, `admin_revoke`, `activate` written with reasons |

## 7. Not done

- EXE, APK and installed PWA were not clicked. Offline behaviour was not clicked on any client.
- Bangla lock-screen texts are covered by a unit test only, not looked at on screen.
- Staff login was not clicked for the License page.
- Suspend / revoke reach an open app within 30 minutes, not at once (or at once with "Check for my license").
- `S4_LICENSE_GRACE_MS=0` is read as "not set" and gives the 7-day default.
- The Settings row still says "Optional license activation".
- Once in the session the stored licence was missing after a development hot-reload of edited files; it did not
  happen again on plain reloads after the code stopped changing. Cause not found.
