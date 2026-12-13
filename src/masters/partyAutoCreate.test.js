import test from "node:test";
import assert from "node:assert/strict";
import { newPartyRecord, typedPartyPlan } from "./partyAutoCreate.js";
import { shopOptionsOf } from "../settings/shopOptions.js";

const customers = [{ id: "c1", customerName: "Al Noor Garage" }, { id: "c2", customerName: "Old One", isDeleted: true }];

test("typed party name on a bill: new name is created, a name in the master is linked, walk-in names and picked parties are left alone", () => {
  assert.deepEqual(typedPartyPlan("customer", { id: "", name: "  Star   Motors " }, customers), { create: "Star Motors" });
  assert.equal(typedPartyPlan("customer", { name: "al noor  garage" }, customers).link.id, "c1");
  assert.deepEqual(typedPartyPlan("customer", { name: "Old One" }, customers), { create: "Old One" });
  for (const name of ["", "Walk-in", "walk in", "WALKIN", "Cash", "cash customer", "Counter sale", "-", "N/A"]) assert.equal(typedPartyPlan("customer", { name }, customers), null, name);
  assert.equal(typedPartyPlan("customer", { id: "c1", name: "Anything" }, customers), null);
  assert.equal(typedPartyPlan("vendor", { name: "gulf parts" }, [{ id: "v1", vendorName: "Gulf Parts" }]).link.id, "v1");
  // a name that only starts like a walk-in word is a real party
  assert.deepEqual(typedPartyPlan("customer", { name: "Cash & Carry LLC" }, customers), { create: "Cash & Carry LLC" });
});

test("the new master record carries what was typed on the bill; both switches are off by default", () => {
  const c = newPartyRecord("customer", { shopId: "s1", name: "Star Motors", code: "C-0002", mobile: " 0501 ", uid: "u1", now: "2026-12-13T00:00:00Z" });
  assert.deepEqual([c.customerName, c.customerCode, c.mobileNumber, c.status, c.paymentType, c.createdFrom], ["Star Motors", "C-0002", "0501", "active", "cash", "bill"]);
  const v = newPartyRecord("vendor", { shopId: "s1", name: "Gulf", code: "V-0003" });
  assert.deepEqual([v.vendorName, v.vendorCode, v.customerName], ["Gulf", "V-0003", undefined]);
  const o = shopOptionsOf({});
  assert.deepEqual([o.autoCreateCustomer, o.autoCreateVendor, o.mrpEditUpdatesMaster], [false, false, false]);
});
