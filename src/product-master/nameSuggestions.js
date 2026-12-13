// Product Master - "already in the list" hints while a name is typed.
// The hints used to drop down over the Code box, so a click meant for Code opened the old product and the save went
// into it (a new "Oil" replaced "Oil Filter"). They are now a strip under the name that pushes the form down, and
// only products other than the one being edited are offered.

const norm = (v) => String(v ?? "").trim().toLowerCase();

/**
 * products: the master list; name: what is typed; selfId: the product open in the form ("" for a new one).
 * -> up to `limit` live products whose name contains the typed text, exact name first, then names starting with it.
 */
export function nameSuggestions(products, name, selfId = "", limit = 8) {
  const q = norm(name);
  if (!q) return [];
  const rank = (p) => { const n = norm(p.name); return n === q ? 0 : n.startsWith(q) ? 1 : 2; };
  return (products || [])
    .filter((p) => p && p.id && p.id !== selfId && !p.isDeleted && norm(p.name).includes(q))
    .sort((a, b) => rank(a) - rank(b) || norm(a.name).localeCompare(norm(b.name)))
    .slice(0, limit);
}

/** A live product other than `selfId` with exactly this name (any letter case), or null. */
export function sameNameProduct(products, name, selfId = "") {
  const q = norm(name);
  if (!q) return null;
  return (products || []).find((p) => p && p.id && p.id !== selfId && !p.isDeleted && norm(p.name) === q) || null;
}
