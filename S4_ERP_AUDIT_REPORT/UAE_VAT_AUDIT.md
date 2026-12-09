# UAE VAT Audit

## Important disclaimer

This audit verifies **software implementation**. It is **not** FTA legal certification, tax advice, or a compliance attestation.

## Implemented

| Capability | Evidence |
|---|---|
| Country presets incl. AE | `reports/taxDomain.js` |
| Tax invoice fields / TRN on parties | Masters + invoice forms |
| Input/output VAT aggregation | Tax report domain |
| VAT201 box layout UI | `reports/vat201.js`, `Vat201Panel.jsx` |
| Period CSV export | `reports/vatExport.js` |
| Credit notes / returns VAT flow | Returns + tax domain |
| E-invoice UBL (PINT AE) generation | `tax/uaeEInvoice.js` |
| ASP send when configured | `tax/uaeEInvoiceAsp.js` |

## Not implemented / not verified

| Capability | Notes |
|---|---|
| Direct FTA portal filing | Explicitly not filed from app |
| Guaranteed ASP certification | Depends on shop ASP + MoF rules (roadmap: live verify) |
| Continuous regulatory update service | Manual product updates required |
| Rounding edge cases under all FTA scenarios | Unit tests exist in reports; full regulatory matrix not proven here |

## Findings

| ID | Severity | Issue | Recommendation |
|---|---|---|---|
| VAT-01 | High (claim risk) | Marketing “UAE VAT compliant” without e-file | Claim “VAT reporting & tax invoice support” |
| VAT-02 | High | E-invoice incomplete without ASP | Onboarding checklist per customer |
| VAT-03 | Medium | VAT201 assist ≠ return filed | Clear UI wording |
| VAT-04 | Medium | Regulatory change risk | Assign owner for FTA/ASP change watch |

## Verdict on VAT readiness

**Ready to support UAE trading shops’ VAT bookkeeping and invoice documents**, with accountant/FTA process outside the app.  
**Not ready to claim end-to-end automated UAE VAT compliance.**
