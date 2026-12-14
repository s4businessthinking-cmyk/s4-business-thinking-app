# UAE e-invoice gap check - 14-Dec-2026

Local working note. Not a compliance statement: S4 is not certified or accredited by anyone, and nothing in S4 is
"cleared". S4 is the shop system (corner 1); the shop's Accredited Service Provider (ASP, corner 2) validates,
delivers and reports to the FTA. S4 never talks to the FTA or the Peppol authority.

## 1. Sources read on 14-Dec-2026

| Source | Version / date | What was read |
|---|---|---|
| OpenPeppol PINT AE Billing | 1.0.4, released 2026-06-02 (status Final) | BIS, invoice and credit note syntax, rules, code lists, release notes; `resources.zip` (30 example XML files, the two schematron files) |
| MoF "UAE Electronic Invoice Mandatory Fields" | V1.1, 28-Oct-2026 | Full text |
| MoF "UAE Electronic Invoicing Guidelines" | V2.1, 25-Nov-2026 | Sections 2, 6, 10, 11, 12, appendices 4-6 |
| Ministerial Decision 244 of 2025 | - | Full text (phases, B2C) |
| Ministerial Decision 66 of 2026 | - | Full text (ASP date for the first phase) |
| Ministerial Decision 197 of 2026 | in force 1-Oct-2026 | Full text (exclusions, 14 business days, storage) |
| Ministerial Decision 168 of 2026 | - | Title and Article 13 reference only (ASP accreditation; replaces 64 of 2025) |
| Cabinet Decision 173 of 2026 | - | Full text and penalty table (replaces 106 of 2025) |
| FTA e-invoicing page and FAQ | page updated 27-Nov-2026 | FAQ text |
| MoF list of Accredited Service Providers | page updated 13-Dec-2026 | 91 entries |

Links: https://docs.peppol.eu/poac/ae/pint-ae/ , https://tax.gov.ae/en/taxes/Vat/uae.einvoicing.aspx ,
https://mof.gov.ae/einvoicing/ ,
https://mof.gov.ae/en/about-us/initiatives/einvoicing/einvoicing-accredited-service-providers-asps/

Not read: Ministerial Decision 243 of 2025 in its original text (only the articles replaced by 197 of 2026), the
self-billing BIS pages, the full text of 168 of 2026.

## 2. Facts

- Identifiers: CustomizationID `urn:peppol:pint:billing-1@ae-1`, ProfileID `urn:peppol:bis:billing`
  (self-billing: `urn:peppol:bis:selfbilling`). Unchanged from what S4 had.
- Document types: 380 tax invoice, 381 tax credit note, 480 invoice out of scope of tax (commercial invoice), 81 its
  credit note, 389 / 261 self-billed. There is no debit note: an increase is another invoice.
- Transaction flags (BTAE-02, `cbc:ProfileExecutionID`, 8 digits): free trade zone, deemed supply, profit margin
  scheme, summary invoice, continuous supply, disclosed agent billing, e-commerce, exports.
- Mandatory in a tax invoice that S4 did not write before: UUID (BTAE-07), payment due date when an amount is due
  (IBR-127-AE; a spot sale uses the invoice date - FTA FAQ), payment means code (IBR-191-AE), seller legal
  registration identifier with its type and, for a trade licence, the issuing authority (IBR-150/181/172-AE), item
  description, gross price and price base quantity (IBR-126-AE), line amount and line VAT in AED (BTAE-10, BTAE-08),
  credit note reason code (BTAE-03, IBR-158-AE).
- TIN: 10 digits, the first 10 digits of the TRN; it is the participant identifier, scheme 0235. A tax group member
  uses its own TIN, not the group representative's.
- Buyer: endpoint is mandatory. A buyer that is VAT-registered gives its TRN (IBT-048); otherwise its TIN as buyer
  identifier (IBT-046). Predefined endpoints: `0235:9900000098` buyer not on the system / no participant identifier
  (the supplier also gives a normal bill), `0235:9900000099` export to a buyer not in Peppol, `0235:9900000097`
  deemed supply. With these the document is reported to the FTA only.
- Scope: every business transaction, whatever the VAT registration of either side. A sale to a natural person not in
  business (B2C) is outside the system until a later decision (244 of 2025, Art. 5(2)).
- Send and receive: both, through the same ASP (FTA FAQ).
- VAT categories: S (5.00), Z (0), E (no rate, exemption reason code needed), O (no rate), AE reverse charge, N. One
  invoice may mix them; an invoice with only E / O lines is type 480.
- Currency: any; when it is not AED the tax currency code AED, the exchange rate and the AED totals are needed.
- Correction: by credit note; "there is no concept of invoice cancellation" (FTA FAQ).
- Time limit: issue and transmit within 14 business days of the transaction date (197 of 2026).
- Storage: keep e-invoices, credit notes and associated data for the Tax Procedures Law period, producible to the
  FTA; the UAE-only storage article (12) is repealed (197 of 2026).
- Tax group: transactions between members are excluded for 24 months from 1-Jan-2027 (197 of 2026).
- QR code: not required. Arabic: the system supports it; some emirates may ask for Arabic on the bill itself.
- Phases: revenue AED 50 million or more - ASP by 30-Oct-2026, live 1-Jan-2027; under AED 50 million - ASP by
  31-Mar-2027, live 1-Jul-2027; government - ASP by 31-Mar-2027, live 1-Oct-2027; pilot and voluntary use from
  1-Jul-2026.
- Penalties (173 of 2026): AED 5,000 for not implementing (late ASP appointment included) and AED 5,000 for each
  further month or part, at most AED 50,000 in 12 months; AED 100 per invoice / credit note not issued, at most
  AED 5,000 a month; AED 250 a day for not telling the ASP of changed registration data.

## 3. Code audit

| Requirement | S4 before (file) | Before | Now | Change |
|---|---|---|---|---|
| Customization / profile ids | `src/tax/uaeEInvoice.js` constants | FULL | FULL | none |
| UUID (BTAE-07) | not written | BUG | FULL | `documentUuid`: the document id when it is a UUID, else a fixed one derived from it |
| Payment due date | not written | BUG | FULL | bill's due date, else the invoice date |
| Payment means code | not written | BUG | PARTIAL | cash 10, card 54, cheque 20; bank transfer / credit go as 1 (the payee account needed for code 30 is not on the shop record) |
| Seller legal registration + type + authority | licence without type | BUG | FULL | `schemeAgencyID="TL"` + authority; new shop field "Licence authority"; blocked with a reason when missing |
| Seller TIN | first 10 of TRN | PARTIAL | FULL | shop field TIN, default first 10 of TRN |
| Item description, gross price, base quantity | not written | BUG | FULL | written per line; the item discount is the price allowance |
| Line amount and VAT in AED (BTAE-10 / 08) | line TaxTotal in the wrong place | BUG | FULL | `cac:ItemPriceExtension` |
| Element order | line allowance before item, no due date | BUG | FULL | order of the PINT AE syntax, tested |
| Amount due / prepaid | payable = total - paid, PrepaidAmount written | BUG | FULL | payable = total; counter money is not an advance payment |
| Credit note 381 | no reason code | BUG | FULL | DL8.61.1.D goods return, DL8.61.1.C value note |
| Debit note | - | N/A | N/A | PINT AE has none; a price increase is a new invoice |
| B2C | shown Blocked (buyer TRN missing) | BUG | FULL | status "B2C - not in this phase", not checked, queued or sent |
| Business buyer without VAT TRN | Blocked | BUG | FULL | in scope: TIN as endpoint and buyer identifier; with no TIN the predefined 9900000098 and a note to give the bill by hand |
| Customer neither business nor consumer | Blocked as "TRN missing" | BUG | FULL | reason "add TRN / TIN / licence or tick Individual consumer" |
| Export | flags always 00000000, emirate demanded | BUG | PARTIAL | buyer country outside the UAE and a zero-rated bill: flag 00000001, 9900000099 (or the buyer's Peppol address from the master), delivery address. The bill has no export field of its own: the rule is the buyer's country plus 0% lines |
| Other transaction flags | always 0 | PARTIAL | PARTIAL | no S4 bill field for free zone, deemed supply, margin scheme, summary, continuous supply, agent billing, e-commerce |
| VAT categories E / O / AE | only S and Z | PARTIAL | NO | S4 bills have no exempt / out-of-scope / reverse-charge marker. 0% goes as Z; a shop whose VAT201 puts 0% sales in box 5 (exempt) is blocked with a reason |
| Commercial invoice 480 / 81 | - | NO | NO | a non-VAT shop's bills are not built; only tax invoices |
| Currency other than AED | Blocked | PARTIAL | PARTIAL | still blocked: needs tax currency, exchange rate, AED totals |
| HS code / item type | - | NO | NO | optional in the syntax; S4 products hold no HS code |
| Cancelled after sending | dropped from the list | BUG | FULL | stays listed as sent with "issue a credit note" |
| Changed after sending | "tell the ASP" | PARTIAL | FULL | stays sent; text says credit note or new bill |
| ASP reject | kept Ready with the error | PARTIAL | FULL | status Rejected with the ASP's words; "Check again" after the fix |
| ASP accepted / submitted | only from HTTP 2xx | FULL | FULL | none |
| Sent payload kept | digest and reference only | PARTIAL | FULL | the XML that went out and its UUID are saved on the document; "Sent XML" download |
| Inbound e-invoices | - | NO | PARTIAL | "Received e-invoices": import the XML saved from the ASP, read, check the addressee, match to the purchase bill / return, keep on the bill. No fetch from an ASP: no ASP API document is in the repo |
| Self-billing (389 / 261) | - | NO | NO | S4 has no self-billed purchase; a received 389 / 261 file is flagged |
| VAT group | - | NO | NO | S4 has no tax-group setup. A member's own TIN can be typed in the shop TIN field; intra-group exclusion is not handled |
| Send on bill save | manual | - | NO (v1) | sending stays a button on the Tax tab; no automatic send |
| Named ASP presets | generic / portal / custom | PARTIAL | PARTIAL | none added: no ASP's public API document was checked into the repo |
| Staff vs owner secrets | `shared/shopSecrets.js` | FULL | FULL | none |
| QR | not produced | FULL | FULL | none |
| Arabic | optional Arabic name on masters / print | PARTIAL | PARTIAL | not written into the XML |
| Official schematron run | - | NO | DONE (14-Dec-2026) | 14 XML files S4 builds (standard, buyer without licence, line discount, bill discount, credit sale, TIN-only buyer, buyer not a participant, zero-rated, mixed 5% / 0%, export, foreign buyer with VAT, units Set / Kg, credit note for a goods return, credit note for a value note) were run through both official PINT AE 1.0.4 schematron files (PINT-UBL-validation-preprocessed, PINT-jurisdiction-aligned-rules) with Saxon HE (saxonche) + SchXslt 1.10.1: 0 fatal, 0 warning. The three official example files gave 0 fatal on the same setup. First run found 2 rules broken, fixed in the same commit: IBR-135-AE (a buyer identifier is needed with a predefined address - the licence / registration number is now written as IBT-046) and IBR-180-AE (a foreign registration number may not sit in the legal-entity id without a UAE type - it is now the buyer identifier only). The published .sch uses the prefix xsd: without declaring it; it was bound to XML Schema for the run. Not covered by the run: an ASP's own checks, the participant lookup, and documents S4 does not build |

## 4. What a shop can do the day it has ASP credentials

- Add the ASP (generic HTTPS API or portal only), test the connection.
- Send a B2B tax invoice and a credit note; see Submitted / Accepted / Rejected from the ASP's reply; send again
  after a fix.
- Download the XML of any in-scope bill; download the XML that was sent.
- B2C bills are shown as such and are not sent.
- Import suppliers' e-invoices from files and link them to purchase bills.

Open before real use: run a few documents through the ASP's sandbox (the ASP may add checks of its own), and ask
the ASP for the items in `docs/UAE_EINVOICE_ASP_CHECKLIST.md`.
