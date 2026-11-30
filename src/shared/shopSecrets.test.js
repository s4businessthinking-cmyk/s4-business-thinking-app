import test from "node:test";
import assert from "node:assert/strict";
import { mergeSecretsDoc, mergeShopSecrets, shopHasSecrets, splitShopSecrets, stripShopSecrets } from "./shopSecrets.js";
import { aspState } from "../tax/uaeEInvoiceAsp.js";
import { channelOptions, channelSettingsOf } from "../share/reminderChannels.js";

const owned = {
  companyName: "S4",
  taxSettings: { vatRate: 5, eInvoiceAsp: { provider: "custom", displayName: "ASP", apiBaseUrl: "https://asp.example", apiKey: "k1", clientSecret: "" } },
  overdueReminders: { enabled: true, channels: { sms: true }, smsProvider: { url: "https://sms.example", token: "t1" } },
};

test("split takes the secrets off the record and keeps the rest", () => {
  const { shop, secrets } = splitShopSecrets(owned);
  assert.ok(!JSON.stringify(shop).includes("k1") && !JSON.stringify(shop).includes("t1"));
  assert.equal(shop.taxSettings.vatRate, 5);
  assert.equal(shop.overdueReminders.channels.sms, true);
  assert.deepEqual(secrets.eInvoiceAsp, { apiKey: "k1", clientSecret: "" });
  assert.deepEqual(secrets.overdueReminders, { smsProvider: { url: "https://sms.example", token: "t1" } });
  assert.equal(shopHasSecrets(owned), true);
  assert.equal(shopHasSecrets(shop), false);
});

test("a record without the secret keys never touches stored secrets", () => {
  const { secrets } = splitShopSecrets(stripShopSecrets(owned));
  assert.deepEqual(secrets, {});
});

test("clearing the ASP clears its secrets", () => {
  const { secrets } = splitShopSecrets({ taxSettings: { eInvoiceAsp: null } });
  assert.deepEqual(secrets.eInvoiceAsp, { apiKey: "", clientSecret: "" });
});

test("owner view gets the secrets back; staff copy keeps the ASP state and sends by opening the app", () => {
  const { shop, secrets } = splitShopSecrets(owned);
  const doc = mergeSecretsDoc(null, secrets);
  const ownerView = mergeShopSecrets(shop, doc);
  assert.equal(ownerView.taxSettings.eInvoiceAsp.apiKey, "k1");
  assert.equal(ownerView.overdueReminders.smsProvider.token, "t1");
  assert.equal(aspState(shop.taxSettings.eInvoiceAsp), aspState(ownerView.taxSettings.eInvoiceAsp));

  const customer = { phone: "0501234567" };
  const staff = channelOptions(customer, channelSettingsOf(shop), { countryCode: "971" }).find((o) => o.channel === "sms");
  const owner = channelOptions(customer, channelSettingsOf(ownerView), { countryCode: "971" }).find((o) => o.channel === "sms");
  assert.equal(staff.via, "open");
  assert.equal(owner.via, "provider");
});

test("blank values in a later save clear a stored provider", () => {
  const doc = mergeSecretsDoc({ overdueReminders: { smsProvider: { url: "https://sms.example", token: "t1" } } }, { overdueReminders: { smsProvider: { url: "", token: "" } } });
  assert.deepEqual(doc.overdueReminders.smsProvider, { url: "", token: "" });
});
