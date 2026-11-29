import assert from "node:assert/strict";
import test from "node:test";
import { DOC_TARGET_BYTES, decodePagesPack, encodePagesPack, isDocPayload, S4_PAGES_PREFIX } from "./docFiles.js";
import { dataUrlByteLength } from "../vouchers/chequeDocs.js";
import { buildSecurityChequeReceiptHTML } from "../securityCheque/securityChequeReceipt.js";
import { hasSecurityChequeDocs, normalizeSecurityChequeDocs } from "../securityCheque/securityChequeDocsShape.js";

test("doc size targets: photo budget is KB-range", () => {
  assert.ok(DOC_TARGET_BYTES <= 512 * 1024);
  assert.ok(DOC_TARGET_BYTES >= 100 * 1024);
});

test("dataUrlByteLength: empty and base64 payload", () => {
  assert.equal(dataUrlByteLength(""), 0);
  assert.equal(dataUrlByteLength("not-a-data-url"), 0);
  assert.equal(dataUrlByteLength("data:image/jpeg;base64,AAAA"), 3);
});

test("pages pack: encode/decode keeps every page image", () => {
  const pages = ["data:image/jpeg;base64,AAAA", "data:image/jpeg;base64,BBBB"];
  const packed = encodePagesPack(pages, { fileName: "a.pdf" });
  assert.ok(packed.startsWith(S4_PAGES_PREFIX));
  const decoded = decodePagesPack(packed);
  assert.deepEqual(decoded.pages, pages);
  assert.equal(decoded.fileName, "a.pdf");
  assert.equal(decodePagesPack("data:application/pdf;base64,JVBERi0="), null);
  assert.equal(isDocPayload(packed), true);
  assert.equal(isDocPayload("data:application/pdf;base64,JVBERi0="), true);
});

test("security cheque docs: legacy single becomes list; lists mirror first to single", () => {
  const n = normalizeSecurityChequeDocs({ agreementFile: "data:application/pdf;base64,JVBERi0=" }, { agreementFile: "deal.pdf" });
  assert.equal(n.agreementFiles.length, 1);
  assert.equal(n.agreementFiles[0].fileName, "deal.pdf");
  assert.equal(n.agreementFile, "data:application/pdf;base64,JVBERi0=");
  const multi = normalizeSecurityChequeDocs({
    agreementFiles: [
      { file: "data:application/pdf;base64,AAA=", fileName: "a.pdf" },
      { file: "data:image/jpeg;base64,AAAA", fileName: "b.jpg" },
    ],
  });
  assert.equal(multi.agreementFiles.length, 2);
  assert.equal(multi.agreementFile, "data:application/pdf;base64,AAA=");
  assert.equal(hasSecurityChequeDocs(multi), true);
  assert.equal(hasSecurityChequeDocs({}), false);
});

test("security cheque docs: print fields survive normalize; extraFiles count as hasDocs", () => {
  const raw = {
    chequePhoto: "data:image/jpeg;base64,AAAA",
    idFront: "data:image/jpeg;base64,BBBB",
    extraFiles: [{ file: "data:application/pdf;base64,JVBERi0=", fileName: "x.pdf" }],
  };
  const n = normalizeSecurityChequeDocs(raw);
  assert.equal(n.chequePhoto, raw.chequePhoto);
  assert.equal(n.idFront, raw.idFront);
  assert.equal(n.extraFiles.length, 1);
  assert.equal(hasSecurityChequeDocs({ extraFiles: raw.extraFiles }), true);
});

test("security cheque A4 HTML: fixed one-page box heights, no PDF embed", () => {
  const html = buildSecurityChequeReceiptHTML(
    { id: "SC1", party: "Acme", partyType: "vendor", direction: "give", chequeNo: "9", amount: "100", bank: "ADCB", handoverDate: "2026-01-01" },
    { companyName: "Shop" },
    "en",
    "AED",
    {
      chequePhoto: "data:image/jpeg;base64,AAAA",
      idFront: "data:application/pdf;base64,JVBERi0=",
      idBack: "data:image/jpeg;base64,AAAA",
    },
  );
  assert.match(html, /@page\{size:A4 portrait;margin:8mm\}/);
  assert.match(html, /\.chequearea\{[^}]*height:40mm/);
  assert.match(html, /\.idbox\{[^}]*height:32mm/);
  assert.doesNotMatch(html, /<embed\b/i);
  assert.match(html, /Attachment on file \(not shown as image\)/);
  assert.match(html, /<img src="data:image\/jpeg;base64,AAAA"/);
});
