import test from "node:test";
import assert from "node:assert/strict";
import { clearSiSuspended, loadSiSuspended, saveSiSuspended, siSuspendHasContent } from "./siSuspendedDraft.js";

const shopId = "shop-si-hold";

function stubLocalStorage() {
  const storage = {};
  globalThis.localStorage = {
    getItem: (k) => storage[k] ?? null,
    setItem: (k, v) => { storage[k] = v; },
    removeItem: (k) => { delete storage[k]; },
  };
}

test("siSuspendHasContent", () => {
  assert.equal(siSuspendHasContent({}, [], {}), false);
  assert.equal(siSuspendHasContent({ customerName: "Ali" }, [], {}), true);
  assert.equal(siSuspendHasContent({}, [{ name: "Item" }], {}), true);
});

test("save, load, clear suspended SI draft", () => {
  stubLocalStorage();
  clearSiSuspended(shopId, "sales");
  assert.equal(saveSiSuspended(shopId, "sales", {
    siForm: { customerName: "Ali" },
    siLines: [{ name: "Part", qty: "1" }],
    siCurrent: {},
    siInvoiceNo: "SI-0001",
    editInvId: null,
  }), true);
  assert.equal(loadSiSuspended(shopId, "sales")?.siForm?.customerName, "Ali");
  clearSiSuspended(shopId, "sales");
  assert.equal(loadSiSuspended(shopId, "sales"), null);
});
