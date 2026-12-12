// Area of a bill's party for the analytics hubs: the customer / supplier master's area, else its city, else its
// emirate / region. The bill links to the master by id (customerId / vendorId); a bill saved with a name and mobile only
// finds its party by mobile. Walk-in sales and parties with no area on the master fall under NO_AREA_KEY.
// Areas group without case, shown as first written on the master.

export const NO_AREA_KEY = "-";

const clean = (v) => String(v ?? "").trim();
const digits = (v) => String(v ?? "").replace(/\D/g, "");

/** The area text of one master record: area, else city, else emirate. */
export const areaText = (party) => clean(party?.area) || clean(party?.city) || clean(party?.emirate);

/**
 * parties: customers or vendors from the master. -> (id, mobile) => { key, name }; key is the lower-cased area or
 * NO_AREA_KEY, name the area as written ("" for no area).
 */
export function partyAreaLookup(parties) {
  const byId = new Map(), byMobile = new Map();
  (parties || []).forEach((p) => {
    if (!p || p.isDeleted || p.deleted) return;
    if (p.id) byId.set(p.id, p);
    [p.mobileNumber, p.phoneNumber, p.mobile].map(digits).filter((m) => m.length >= 6).forEach((m) => { if (!byMobile.has(m)) byMobile.set(m, p); });
  });
  return (id, mobile) => {
    const m = digits(mobile);
    const p = (id && byId.get(id)) || (m.length >= 6 ? byMobile.get(m) : null);
    const name = areaText(p);
    return { key: name ? name.toLowerCase() : NO_AREA_KEY, name };
  };
}
