# What to ask your ASP before connecting S4

S4 sends each e-invoice as one PINT AE UBL 2.1 XML in an HTTPS POST, and reads the ASP's answer. Every ASP has its
own API, so S4 needs these from the ASP's onboarding / API document. Enter them in Tax > e-Invoice > ASP connection.

| Ask the ASP for | Where it goes in S4 |
|---|---|
| API base address (https://...) for the sandbox, and later for production | API address |
| The path that accepts one invoice / credit note XML (POST, body = the XML) | Submit path |
| A path that only checks the credentials (GET or POST) | Test path, test method |
| How to authenticate: API key in a header (which header), Bearer token, or client id + secret (Basic) | Auth type and the key fields |
| In the answer: the field with the ASP's reference, the field with the status, the field with the error text | Reference / status / message fields |
| The status words that mean accepted and rejected | S4 reads accepted / valid / delivered / reported ... and reject / invalid / fail / error |
| Whether the API accepts requests from a browser (CORS) | If not, send from the S4 desktop app |
| How received (supplier) e-invoices are handed over: portal download, or an API to list and fetch them | Portal download works today (Received e-invoices > Choose XML files); an API needs its document first |
| Whether the ASP stores the documents for the retention period on your behalf | Your own records: S4 keeps the sent XML and the received XML on the bills |

Also confirm with the ASP:

- your TIN (10 digits) is registered as your participant identifier (scheme 0235);
- which of your customers are already on the system (their TIN goes on the customer master);
- how the ASP treats the predefined buyer addresses 0235:9900000098 (buyer not on the system) and 0235:9900000099
  (export, buyer not in Peppol) - S4 uses them when the customer has no TIN / is abroad;
- that documents S4 cannot build (exempt or out-of-scope supplies, foreign currency, free zone, margin scheme, agent
  billing, self-billing) can be issued on the ASP's portal.

If the ASP has no API for your plan: choose "Portal only" in S4, download each XML from the e-Invoice list and
upload it in the ASP's portal. S4 then shows no Submitted / Accepted status, because it has no reply to read.

The list of accredited providers is on the Ministry of Finance site:
https://mof.gov.ae/en/about-us/initiatives/einvoicing/einvoicing-accredited-service-providers-asps/
