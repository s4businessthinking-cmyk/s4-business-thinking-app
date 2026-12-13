import { ownPayMode, pickOwnMode } from "./optionRules.js";

// The shop's own payment modes (Settings -> Options) as a small picker beside a screen's built-in pay methods.
// Picking one sets the screen's method to the way that mode's money moves and remembers the name; nothing is shown
// for a shop with no modes of its own.
export default function OwnPayModeSelect({ modes = [], surface = "voucher", name = "", method = "cash", onPick, disabled = false, lang = "en", className = "pm-input", style }) {
  const current = String(name || "").trim();
  const known = ownPayMode(current, modes);
  if (!modes.length && !current) return null;
  return (
    <select className={className} style={style} disabled={disabled} aria-label="Own payment mode" value={known ? known.name : current}
      title={lang === "bn" ? "নিজের পেমেন্ট মোড (Settings > Options)" : "Your own payment mode (Settings > Options)"}
      onChange={(e) => onPick?.(pickOwnMode(e.target.value, modes, surface, method))}>
      <option value="">{lang === "bn" ? "- নিজের মোড নেই -" : "- no own mode -"}</option>
      {modes.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
      {current && !known && <option value={current}>{current}</option>}
    </select>
  );
}
