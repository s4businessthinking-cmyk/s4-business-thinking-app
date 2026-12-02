import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { attachKindLabel } from "./warrantyAttachments.js";
import { productWarrantyMonths } from "./warrantyClaim.js";

const src = fileURLToPath(new URL("..", import.meta.url));
const read = (f) => readFileSync(join(src, f), "utf8");

test("the guarantee menu is product-neutral everywhere it is named", () => {
  for (const f of ["app/useNavigationState.jsx", "dashboard/DashboardTab.jsx", "returns/WarrantyClaimTab.jsx", "returns/ProductExchangeTab.jsx"]) {
    const text = read(f);
    assert.doesNotMatch(text, /Battery \/ (Company )?Guarantee|Battery guarantee"|ব্যাটারি \/ (কোম্পানি )?গ্যারান্টি/, f);
  }
  assert.match(read("app/useNavigationState.jsx"), /"কোম্পানি গ্যারান্টি \/ এক্সচেঞ্জ":"Company Guarantee \/ Exchange"/);
});

test("a new claim does not start as a battery claim; battery fields only for a battery claim", () => {
  const tab = read("returns/WarrantyClaimTab.jsx");
  assert.doesNotMatch(tab, /setReason\("battery"\)|useState\("battery"\);\s*\n\s*const \[note/);
  assert.match(tab, /\{product && reason === "battery" && \(/);
  assert.match(tab, /\{editForm\.reason === "battery" && \(/);
  assert.match(tab, /claimBatteryFields\(reason === "battery" \?/);
  // print rows only when filled
  assert.match(tab, /\.\.\.\(r\.batteryAh != null \? \[\[L\("ব্যাটারি Ah", "Battery Ah"\)/);
  assert.equal(productWarrantyMonths(null, "product"), 6);
  assert.equal(attachKindLabel("battery", false), "Unit photo");
});
