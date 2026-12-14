# Login / OTP / email check - 14-Dec-2026

Working note. Code was read, the fixes below were run on a local test shop (erp-server on 8710 with a scratch
SQLite file, Vite on 5174, a local SMTP sink on 2525). Production was not touched and no mail was sent through
the production mail account.

## 1. The real Gmail check (production, one code, no account created)

One sign-up code was requested from the production server for `s4businessthinking+otp@gmail.com` and read in the
owner's Gmail. Production was running the code from before the fixes in section 4.

| Question | Result |
|---|---|
| Arrived? | Yes. Gmail: "Delivered after 0 seconds"; it was in the mailbox at the first look, 19 seconds after the request |
| Where | Inbox. Not in Spam, not in Promotions. Primary or Updates could not be told apart (the search matched both) |
| Sent through | Brevo (received from `gx.d.sender-sib.com`, 77.32.148.24; `Feedback-ID ... Sendinblue`) |
| From | "S4 Business Thinking" <noreply@s4businessthinking.com> |
| SPF | PASS - for Brevo's own bounce address, not for s4businessthinking.com |
| DKIM | PASS, domain s4businessthinking.com, selector `brevo1` |
| DMARC | PASS (through DKIM; policy p=none) |
| Code in the mail | 6 digits, same in the English and Bangla lines |

What Brevo adds to the mail (not in our code):

- an invisible open-tracking image,
- a `List-Unsubscribe` header, as on a newsletter,
- the text is turned into HTML; there is no plain-text part.

A login code needs none of the first two. They are switched off in the Brevo account (transactional / SMTP
settings: tracking), not in this repository.

The SPF record of the domain does not list Brevo. That did not hurt here: Brevo uses its own bounce address, and
DMARC passes on DKIM.

## 2. The mail path

| Mail | Route | Rules |
|---|---|---|
| Sign-up code (owner and staff, same path) | `POST /v1/auth/signup-code`, `erp-server/src/auth.js` | 6 digits, 10 minutes, one per minute and five per hour for one address, dead after 5 wrong tries, only the hash is stored |
| Owner PIN reset code | `POST /v1/pin/request-code`, `erp-server/src/pinReset.js` | the same rules, per owner |
| Sending | `erp-server/src/mailer.js` (nodemailer, `SMTP_*`) | From = `SMTP_FROM` |

A staff member the owner adds in Settings -> Team Members needs no code. There is no password reset by email.

## 3. DNS of s4businessthinking.com (public lookup, 14-Dec-2026)

| Record | Value | Meaning |
|---|---|---|
| Brevo DKIM | `brevo1._domainkey` and `brevo2._domainkey` are CNAMEs to Brevo | set up |
| Brevo domain check | `brevo-code:...` TXT present | set up |
| SPF | `v=spf1 ip4:104.223.14.202 ~all` | one IP only; Brevo is not in it |
| Own DKIM | `mail._domainkey` TXT present | from an earlier own mail server |
| DMARC | `v=DMARC1; p=none; rua=mailto:admin@s4businessthinking.com` | report only |
| MX | none | no mail reaches the domain: DMARC reports, replies and bounces are lost |

## 4. Found in the code and fixed

| # | Problem | Fix |
|---|---|---|
| 1 | A mail server that refuses the message gave a bare 500; the screen showed "internal error" | The server answers 503 `auth/email-send-failed` and stores no code; the screen says the code email could not be sent (EN + BN). Same for the PIN reset mail. |
| 2 | Auth error texts existed in Bangla only; four codes had no text at all and showed "[object Object]" (short password, passwords differ, invite code missing, email missing) | One table with English and Bangla for every code (`src/firebase-config.js`). |
| 3 | The screen said "min 6 characters"; the rule is 8 with letters and numbers. A weak password was refused only after the code had been mailed. The invite code was described as 6 characters; it has 10. | Texts corrected; the password is checked before the code is requested. |
| 4 | Mail was text only, the From had no display name, the subject carried a long dash | Text + HTML in both languages, no links or images, From "S4 Business Thinking <address>", plain subject "NNNNNN - S4 Business Thinking verification code". |
| 5 | No limit per address beyond one code a minute | Five codes an hour for one address (sign-up) - the PIN reset already had it. The limit of 10 requests per 15 minutes per IP stays. |
| 6 | Codes lived in memory: a server restart between "send" and "enter" killed the code | Codes are kept in a `mail_codes` table (hash only). SQLite and MySQL; the table is created at start. |

Local results (English and Bangla screen):

- Weak password "abcdef": refused on the form, no mail sent.
- Sign-up code: one mail in the sink - From "S4 Business Thinking <noreply@s4businessthinking.com>", multipart
  text + HTML, subject as above.
- Second request within a minute: 429 `auth/code-resend-too-soon`.
- Wrong code: "Wrong code - check the email again".
- Server restarted, then the right code entered: account created; wrong password refused; right password opens the shop.
- SMTP sink stopped: "The code email could not be sent - try again in a few minutes, or contact support" and its
  Bangla text; the form stays on the first step.

Tests: `erp-server/test/mail-codes.test.js` (mail shape, limits, failed send, restart). Server 92 pass, app 1130 pass.

## 5. Not checked / left as is

- The new mail (HTML + text, plain subject) has not been seen in Gmail: production still runs the old code.
- Other mailboxes (Outlook, Yahoo) were not checked.
- The MySQL statements for `mail_codes` were written after the `license_status` ones and have not been run against
  a MySQL server here; the tests use SQLite.
- The PIN reset mail was checked by the server tests, not clicked in the app.
- `signup-code` tells whether an address already has an account ("already in use"). Kept: the sign-up screen needs it.
- The "Forgot password" screen only says that reset by email is not available.
- During the one-minute gap the Resend button is disabled, so the "too soon" text was seen on the API only.
