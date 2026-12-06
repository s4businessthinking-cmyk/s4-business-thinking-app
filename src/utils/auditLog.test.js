import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const outDir = mkdtempSync(join(tmpdir(), "s4-audit-"));
const outFile = join(outDir, "bundle.mjs");
await build({
  entryPoints: [fileURLToPath(new URL("./auditLog.js", import.meta.url))],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: outFile,
  logLevel: "error",
  plugins: [{
    name: "stub-offline",
    setup(b) {
      b.onResolve({ filter: /offlineRepository/ }, () => ({ path: "offline", namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
        contents: "export async function offlineCreate() { return { ok: true }; }",
        loader: "js",
      }));
    },
  }],
});
test.after(() => rmSync(outDir, { recursive: true, force: true }));

const { auditActionKey, auditCollectionKey, AUDIT_ACTIONS, AUDIT_COLLECTION_LABELS } = await import(pathToFileURL(outFile).href);

test("auditActionKey normalizes capitals and update→edit", () => {
  assert.equal(auditActionKey("EDIT"), "edit");
  assert.equal(auditActionKey("CANCEL"), "cancel");
  assert.equal(auditActionKey("DELETE"), "delete");
  assert.equal(auditActionKey("CREATE"), "create");
  assert.equal(auditActionKey("update"), "edit");
  assert.equal(auditActionKey("edit"), "edit");
  assert.equal(auditActionKey("DOCSATTACHED"), "docsAttached");
  assert.equal(auditActionKey("docsAttached"), "docsAttached");
  assert.equal(auditActionKey("CLOSUREREQUESTED"), "closureRequested");
});

test("auditCollectionKey maps warrantyClaims and uppercased keys", () => {
  assert.equal(auditCollectionKey("WARRANTYCLAIMS"), "warrantyClaims");
  assert.equal(auditCollectionKey("warrantyClaims"), "warrantyClaims");
  assert.equal(AUDIT_COLLECTION_LABELS.warrantyClaims.en, "Warranty Claim");
  assert.equal(auditCollectionKey("SECURITYCHEQUES"), "securityCheques");
});

test("extra audit actions have labels", () => {
  for (const key of ["opening", "import", "docsAttached", "closureRequested", "closureApproved", "returned", "presented", "receive", "yearEnd", "yearReopen"]) {
    assert.ok(AUDIT_ACTIONS[key]?.en, key);
  }
});
