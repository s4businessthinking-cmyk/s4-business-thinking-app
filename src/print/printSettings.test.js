import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PRINT_SETTINGS } from "./printSettings.js";

describe("print settings", () => {
  it("keeps customer-balance global and discount/round-off on each bill type", () => {
    assert.equal(DEFAULT_PRINT_SETTINGS.printCustomerBalance, false);
    assert.equal(DEFAULT_PRINT_SETTINGS.tax.printDiscount, true);
    assert.equal(DEFAULT_PRINT_SETTINGS.tax.printRoundOff, true);
    assert.equal(DEFAULT_PRINT_SETTINGS.retail.printDiscount, true);
    assert.equal(DEFAULT_PRINT_SETTINGS.retail.printRoundOff, true);
  });
});

describe("print settings window reload", () => {
  it("gives the settings as they are now, not the answer of the first read", async () => {
    const { hydratePrintSettingsFromDisk, loadPrintSettings, savePrintSettings } = await import("./printSettings.js");
    const first = await hydratePrintSettingsFromDisk();
    assert.equal(first.printTime, false);
    savePrintSettings({ ...loadPrintSettings(), printTime: true, tax: { ...loadPrintSettings().tax, copies: 3 } });
    const second = await hydratePrintSettingsFromDisk();
    assert.equal(second.printTime, true);
    assert.equal(second.tax.copies, 3);
    savePrintSettings({ ...loadPrintSettings(), printTime: false, tax: { ...loadPrintSettings().tax, copies: 1 } });
  });
});
