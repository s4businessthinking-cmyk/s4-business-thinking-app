# Secrets hygiene (operator PC)

**Updated:** 2026-12-09

## Done on this PC

| Item | Action |
|---|---|
| Vite `.env.local` | Default API is `http://127.0.0.1:8710` (not production). See `.env.local.example`. |
| Admin token file | **Primary (USB):** `s4-license-generator/VENDOR-DESK.txt` (travels with the stick; gitignored). **Optional PC backup:** `%USERPROFILE%\.s4erp\secrets\VENDOR-DESK.txt`. `open-vendor-desk.bat` prefers USB file first. |
| `production-private.jwk` | Remains next to generator scripts (scripts need it); ACL locked to current Windows user. |
| Git | `.env.local` already ignored; generator secrets already in that folder's `.gitignore`. |

## Still owner / VPS (do on next server session)

1. Rotate `S4_ADMIN_TOKEN` on VPS (`/etc/s4erp/admin-token.txt` or container env).
2. Recreate/restart erp-server so the new token loads.
3. Update `%USERPROFILE%\.s4erp\secrets\VENDOR-DESK.txt` to the new token.
4. Prefer storing the same values in a password manager; keep the local file as a working copy only.

## Local QA rule

```bash
# Always for UI smoke against this machine:
VITE_S4_API_URL=http://127.0.0.1:8710 npm run dev
```

Do not leave production URL as the default in `.env.local`.
