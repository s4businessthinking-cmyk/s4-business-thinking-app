import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { shopAddressLine, shopCountryKey, shopCountryName } from "./shopCountry.js";

describe("shop country on the printed address", () => {
  it("folds sign-up codes to Shop Info keys", () => {
    assert.equal(shopCountryKey("AE"), "ae");
    assert.equal(shopCountryKey("BD"), "bd");
    assert.equal(shopCountryKey("UAE"), "ae");
    assert.equal(shopCountryKey("Bangladesh"), "bd");
  });

  it("prints the Country choice, not a leftover sign-up name", () => {
    const shop = { country: "ae", countryName: "BANGLADESH", area: "MUSAFFAH M30 ABU DHABI" };
    assert.equal(shopCountryName(shop), "UAE");
    assert.equal(shopAddressLine(shop), "MUSAFFAH M30 ABU DHABI, UAE");
  });

  it("does not repeat UAE when the address already has it", () => {
    const shop = { country: "AE", countryName: "Bangladesh", area: "MUSAFFAH M30 ABU DHABI UAE" };
    assert.equal(shopAddressLine(shop), "MUSAFFAH M30 ABU DHABI UAE");
  });

  it("still prints Bangladesh when that is the shop country", () => {
    assert.equal(shopAddressLine({ country: "BD", countryName: "Bangladesh", area: "Mirpur" }), "Mirpur, Bangladesh");
  });
});
