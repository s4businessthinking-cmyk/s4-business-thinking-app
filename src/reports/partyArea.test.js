import test from "node:test";
import assert from "node:assert/strict";
import { areaText, NO_AREA_KEY, partyAreaLookup } from "./partyArea.js";

const customers = [
  { id: "c1", customerName: "Al Noor", mobileNumber: "050 111 2222", area: "Deira", city: "Dubai" },
  { id: "c2", customerName: "Star Garage", mobileNumber: "0553334444", city: "Sharjah" },
  { id: "c3", customerName: "Old", mobileNumber: "0505556666", emirate: "Ajman", isDeleted: true },
  { id: "c4", customerName: "No Area", mobileNumber: "0507778888" },
];

test("area, else city, else emirate; grouped without case", () => {
  assert.equal(areaText({ area: " Deira ", city: "Dubai" }), "Deira");
  assert.equal(areaText({ city: "Sharjah", emirate: "Sharjah" }), "Sharjah");
  assert.equal(areaText({ emirate: "Ajman" }), "Ajman");
  const areaOf = partyAreaLookup([...customers, { id: "c5", area: "DEIRA" }]);
  assert.deepEqual(areaOf("c1"), { key: "deira", name: "Deira" });
  assert.deepEqual(areaOf("c5"), { key: "deira", name: "DEIRA" });
  assert.deepEqual(areaOf("c2"), { key: "sharjah", name: "Sharjah" });
});

test("a bill without an id finds its party by mobile; walk-in, deleted and no-area parties have no area", () => {
  const areaOf = partyAreaLookup(customers);
  assert.equal(areaOf("", "+971 50 111 2222".replace("+971 ", "0")).key, "deira");
  assert.equal(areaOf("", "0505556666").key, NO_AREA_KEY);
  assert.equal(areaOf("c4").key, NO_AREA_KEY);
  assert.deepEqual(areaOf("", ""), { key: NO_AREA_KEY, name: "" });
  assert.equal(areaOf("unknown", "123").key, NO_AREA_KEY);
});
