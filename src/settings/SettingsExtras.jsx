// Settings pages added for the Tradeasy utilities that had no screen of their own: keyboard shortcuts + help topics,
// Report settings, Change tax and the dashboard background picture. Rules in helpContent.js, reportSettings.js,
// changeTax.js and wallpaper.js.
import { useMemo, useState } from "react";
import { HELP_TOPICS, SHORTCUT_GROUPS, searchHelp } from "./helpContent.js";
import { PERIOD_KIND, PERIOD_LABEL, REPORT_HUBS, REPORT_PERIODS, reportPeriodOf } from "./reportSettings.js";
import { TAX_SIDES, vatChangePlan } from "./changeTax.js";
import { loadWallpaper, saveWallpaper } from "./wallpaper.js";
import { imageFileToDataUrl } from "../print/printDesign.js";

const inputStyle = (th) => ({ padding: "6px 8px", borderRadius: 6, border: `1px solid ${th.borderMid}`, background: th.bgInp, color: th.txtPrimary, fontSize: 13 });
const head = (th) => ({ display: "block", fontSize: 14, fontWeight: 700, color: th.txtPrimary });
const note = { display: "block", fontSize: 12, color: "#71717a", marginTop: 4, lineHeight: 1.5 };
const kbd = (th) => ({ display: "inline-block", minWidth: 74, padding: "2px 8px", borderRadius: 5, border: `1px solid ${th.borderMid}`, background: th.bgInp, color: th.txtPrimary, fontFamily: "monospace", fontSize: 12, fontWeight: 700, textAlign: "center" });

export function HelpShortcutsPanel({ lang = "en", th, s, onOpenTab }) {
  const L = (bn, en) => (lang === "bn" ? bn : en);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState("");
  const found = useMemo(() => searchHelp(query), [query]);
  return (
    <>
      <div style={{ ...s.card, marginBottom: 12 }}>
        <span style={head(th)}>{L("শর্টকাট কী ও সাহায্যের বিষয়", "Shortcut keys and help topics")}</span>
        <span style={note}>{L("সব কীবোর্ড শর্টকাট এক পাতায়, আর সাধারণ কাজগুলো কীভাবে করবেন তার ধাপ। খুঁজতে নিচে লিখুন।", "Every keyboard shortcut on one page, and the steps for the everyday jobs. Type below to search.")}</span>
        <input aria-label="Search help" style={{ ...inputStyle(th), width: "100%", marginTop: 8 }} value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder={L("খুঁজুন: বিল, রিটার্ন, VAT, F4 ...", "Search: bill, return, VAT, F4 ...")} />
      </div>
      <div style={{ ...s.card, marginBottom: 12 }}>
        <span style={head(th)}>{L("সাহায্যের বিষয়", "Help topics")} ({found.topics.length})</span>
        <div style={{ marginTop: 8, display: "grid", gap: 6 }}>
          {found.topics.map((t) => (
            <div key={t.id} style={{ border: `1px solid ${th.border}`, borderRadius: 8, padding: "8px 10px" }}>
              <button type="button" aria-expanded={openId === t.id} onClick={() => setOpenId(openId === t.id ? "" : t.id)}
                style={{ background: "none", border: "none", padding: 0, cursor: "pointer", font: "inherit", fontSize: 13, fontWeight: 700, color: th.txtPrimary, textAlign: "left", width: "100%" }}>
                {openId === t.id ? "- " : "+ "}{L(t.bn, t.en)}
              </button>
              {openId === t.id && (
                <>
                  <ol style={{ margin: "6px 0 6px 20px", padding: 0, fontSize: 13, color: th.txtPrimary, lineHeight: 1.6 }}>
                    {(lang === "bn" ? t.stepsBn : t.stepsEn).map((step, i) => <li key={i}>{step}</li>)}
                  </ol>
                  {onOpenTab && t.tab !== "settings" && <button type="button" style={s.addCoBtn} onClick={() => onOpenTab(t.tab)}>{L("এই স্ক্রিন খুলুন", "Open this screen")}</button>}
                </>
              )}
            </div>
          ))}
          {!found.topics.length && <span style={note}>{L("কিছু মেলেনি", "Nothing matches")}</span>}
        </div>
      </div>
      <div style={{ ...s.card, marginBottom: 12 }}>
        <span style={head(th)}>{L("শর্টকাট কী", "Shortcut keys")} ({found.shortcuts.length})</span>
        {Object.keys(SHORTCUT_GROUPS).map((g) => {
          const rows = found.shortcuts.filter((x) => x.group === g);
          if (!rows.length) return null;
          return (
            <div key={g} style={{ marginTop: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#92400e", marginBottom: 4 }}>{L(...SHORTCUT_GROUPS[g])}</div>
              <div style={{ display: "grid", gap: 4 }}>
                {rows.map((x) => (
                  <div key={`${g}-${x.keys}-${x.en}`} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13, color: th.txtPrimary }}>
                    <span style={kbd(th)}>{x.keys}</span><span>{L(x.bn, x.en)}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

export function ReportSettingsPanel({ lang = "en", th, s, shop, isOwner = false, visibleTabs = null, onSavePeriod, onOpenTab, onOpenPrintSettings, toast }) {
  const L = (bn, en) => (lang === "bn" ? bn : en);
  const [busy, setBusy] = useState(false);
  const period = reportPeriodOf(shop);
  const hubs = REPORT_HUBS.filter((h) => !visibleTabs || visibleTabs.has(h.tab));
  const savePeriod = async (next) => {
    if (!isOwner || busy || next === period) return;
    setBusy(true);
    try { await onSavePeriod(next); toast?.(L("সেভ হয়েছে", "Saved")); } catch (e) { toast?.(e?.message || String(e), "err"); } finally { setBusy(false); }
  };
  const outText = (out) => out.map((o) => (o === "print" ? L("প্রিন্ট", "Print") : "Excel")).join(" + ");
  return (
    <>
      <div style={{ ...s.card, marginBottom: 12 }}>
        <span style={head(th)}>{L("রিপোর্ট সেটিংস", "Report settings")}</span>
        <span style={note}>{L("সব রিপোর্ট এক জায়গা থেকে: প্রতিটা হাব কী দেখায়, কোন সময় ধরে, আর কী বের করা যায় (প্রিন্ট / Excel)। রিপোর্টের ভেতরের ফিল্টার সেই রিপোর্টেই থাকে।",
          "Every report from one place: what each hub shows, how it is dated and what it can produce (print / Excel). A report's own filters stay inside that report.")}</span>
        <div style={{ marginTop: 10, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: th.txtPrimary }}>{L("রিপোর্ট খুললে ডিফল্ট সময়:", "Default period when a report opens:")}</span>
          <select aria-label="Default report period" style={inputStyle(th)} value={period} disabled={!isOwner || busy} onChange={(e) => savePeriod(e.target.value)}>
            {REPORT_PERIODS.map((p) => <option key={p} value={p}>{L(...PERIOD_LABEL[p])}{p === "month" ? ` (${L("আগের মতো", "as before")})` : ""}</option>)}
          </select>
          {onOpenPrintSettings && <button type="button" style={s.addCoBtn} onClick={onOpenPrintSettings}>{L("প্রিন্ট সেটিংস", "Print settings")}</button>}
        </div>
        <span style={note}>{L("খাটে: Sales Analytics, Purchase Analytics, Statistics। অন্য রিপোর্ট নিজের সময় ধরে খোলে (নিচে লেখা)। শুধু মালিক বদলাতে পারেন।",
          "Applies to Sales Analytics, Purchase Analytics and Statistics. The other reports open on their own period (named below). Only the owner can change it.")}</span>
      </div>
      {hubs.map((h) => (
        <div key={h.tab} style={{ ...s.card, marginBottom: 8, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 320px", minWidth: 0 }}>
            <span style={head(th)}>{L(h.bn, h.en)}</span>
            <span style={note}>{L(h.noteBn, h.noteEn)}</span>
            <span style={{ ...note, marginTop: 2 }}>{L("সময়", "Period")}: {L(...PERIOD_KIND[h.period])} · {L("বের করা যায়", "Output")}: {outText(h.out)}</span>
          </div>
          {onOpenTab && <button type="button" style={s.addCoBtn} onClick={() => onOpenTab(h.tab)}>{L("খুলুন", "Open")}</button>}
        </div>
      ))}
    </>
  );
}

export function ChangeTaxPanel({ lang = "en", th, s, products = [], onApply, toast }) {
  const L = (bn, en) => (lang === "bn" ? bn : en);
  const [to, setTo] = useState("");
  const [from, setFrom] = useState("");
  const [side, setSide] = useState("both");
  const [busy, setBusy] = useState(false);
  const plan = useMemo(() => vatChangePlan(products, { to, from, side }), [products, to, from, side]);
  const count = plan.changes?.length || 0;
  const sideText = { both: L("বিক্রয় ও ক্রয় VAT", "Sales and purchase VAT"), sales: L("শুধু বিক্রয় VAT", "Sales VAT only"), purchase: L("শুধু ক্রয় VAT", "Purchase VAT only") };
  const apply = async () => {
    if (!count || busy) return;
    if (!window.confirm(L(`${count}টি প্রোডাক্টের ${sideText[side]} ${Number(to)}% করবেন? ${from !== "" ? `(এখন ${Number(from)}% যেগুলো) ` : ""}VAT ছাড়া দাম একই থাকবে, VAT সহ দাম নতুন করে হিসাব হবে। আগের বিল বদলাবে না।`,
      `Set ${sideText[side]} of ${count} product(s) to ${Number(to)}%? ${from !== "" ? `(those now at ${Number(from)}%) ` : ""}The price without VAT stays; the price with VAT is worked out again. Saved bills do not change.`))) return;
    setBusy(true);
    try {
      const done = await onApply(plan.changes, { to: Number(to), from, side });
      toast?.(L(`${done}টি প্রোডাক্ট বদলানো হয়েছে`, `${done} product(s) changed`));
      setTo(""); setFrom("");
    } catch (e) { toast?.(e?.message || String(e), "err"); } finally { setBusy(false); }
  };
  return (
    <div style={{ ...s.card, marginBottom: 12 }}>
      <span style={head(th)}>{L("ট্যাক্স বদলান (সব প্রোডাক্ট এক ধাপে)", "Change tax (all products in one step)")}</span>
      <span style={note}>{L("সব চালু প্রোডাক্টের ডিফল্ট VAT % একবারে বদলায়। VAT ছাড়া দাম একই থাকে; VAT সহ দাম নতুন করে হিসাব হয়; MRP বদলায় না। বন্ধ করা আর মুছে ফেলা প্রোডাক্ট বাদ। আগের বিল বদলায় না। Audit Log-এ থাকে।",
        "Changes the default VAT % of every active product at once. The price without VAT stays; the price with VAT is worked out again; MRP is not touched. Deactivated and deleted products are left out. Saved bills do not change. Written to the Audit Log.")}</span>
      <div style={{ marginTop: 10, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <input aria-label="New VAT percent" inputMode="decimal" style={{ ...inputStyle(th), width: 120, textAlign: "right" }} value={to} onChange={(e) => setTo(e.target.value)} placeholder={L("নতুন VAT %", "New VAT %")} />
        <input aria-label="Only products now at percent" inputMode="decimal" style={{ ...inputStyle(th), width: 190, textAlign: "right" }} value={from} onChange={(e) => setFrom(e.target.value)} placeholder={L("শুধু এখন যেগুলো ... % (খালি = সব)", "Only those now at ... % (empty = all)")} />
        <select aria-label="Which VAT" style={inputStyle(th)} value={side} onChange={(e) => setSide(e.target.value)}>
          {TAX_SIDES.map((k) => <option key={k} value={k}>{sideText[k]}</option>)}
        </select>
        <button type="button" style={{ ...s.sendBtn, width: "auto", padding: "8px 16px", opacity: !count || busy ? 0.6 : 1 }} disabled={!count || busy} onClick={apply}>
          {busy ? L("বদলানো হচ্ছে…", "Changing…") : L(`${count}টি প্রোডাক্ট বদলান`, `Change ${count} product(s)`)}
        </button>
      </div>
      <span style={{ ...note, color: plan.error ? "#b91c1c" : "#71717a" }}>
        {plan.error === "to" ? (to === "" ? L("নতুন VAT % লিখুন (০ থেকে ১০০)", "Type the new VAT % (0 to 100)") : L("VAT % ০ থেকে ১০০-র মধ্যে দিন", "VAT % must be between 0 and 100"))
          : plan.error === "from" ? L("'শুধু এখন যেগুলো' ঘরে ০ থেকে ১০০-র সংখ্যা দিন বা খালি রাখুন", "'Only those now at' takes a number from 0 to 100, or leave it empty")
          : L(`${count}টি বদলাবে, ${plan.skipped}টি আগে থেকেই ঠিক আছে`, `${count} will change, ${plan.skipped} already there`)}
      </span>
    </div>
  );
}

export function WallpaperCard({ lang = "en", th, s, shopId, isOwner = false, onChanged, toast }) {
  const L = (bn, en) => (lang === "bn" ? bn : en);
  const [url, setUrl] = useState(() => loadWallpaper(shopId));
  const [busy, setBusy] = useState(false);
  const pick = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const dataUrl = await imageFileToDataUrl(file, { maxW: 1600, type: "image/jpeg", quality: 0.72 });
      const res = saveWallpaper(shopId, dataUrl);
      if (!res.ok) { toast?.(res.why === "size" ? L("ছবিটা খুব বড় - ছোট ছবি দিন", "The picture is too large - use a smaller one") : L("ছবিটা রাখা গেল না", "The picture could not be kept"), "err"); return; }
      setUrl(dataUrl); onChanged?.(); toast?.(L("ড্যাশবোর্ডের ছবি বসানো হয়েছে", "Dashboard picture set"));
    } catch { toast?.(L("এটা ছবির ফাইল নয়", "That is not a picture file"), "err"); } finally { setBusy(false); }
  };
  const clear = () => { saveWallpaper(shopId, ""); setUrl(""); onChanged?.(); toast?.(L("ছবি সরানো হয়েছে", "Picture removed")); };
  return (
    <div style={{ ...s.card, marginTop: 12 }}>
      <span style={head(th)}>{L("ড্যাশবোর্ডের পেছনের ছবি", "Dashboard background picture")}</span>
      <span style={note}>{L("ড্যাশবোর্ডের পেছনে নিজের ছবি (দোকানের ছবি / লোগো)। লাইট ও ডার্ক দুই থিমেই খাটে, লেখা পড়া যায় এমন হালকা করে বসে। শুধু এই ডিভাইসে থাকে; বিল বা রিপোর্টের স্ক্রিনে দেখায় না।",
        "Your own picture (the shop, a logo) behind the dashboard. Works in light and dark, washed out so the tiles stay readable. Kept on this device only; not shown on bill or report screens.")}</span>
      {url && <div aria-label="Current picture" style={{ marginTop: 8, height: 90, borderRadius: 8, border: `1px solid ${th.border}`, backgroundImage: `url("${url}")`, backgroundSize: "cover", backgroundPosition: "center" }} />}
      {isOwner ? (
        <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <label style={{ ...s.addCoBtn, cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1 }}>
            {busy ? L("নেওয়া হচ্ছে…", "Loading…") : url ? L("অন্য ছবি বাছুন", "Pick another picture") : L("ছবি বাছুন", "Pick a picture")}
            <input type="file" accept="image/*" aria-label="Dashboard picture file" disabled={busy} style={{ display: "none" }} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {url && <button type="button" style={s.addCoBtn} disabled={busy} onClick={clear}>{L("ছবি সরান", "Remove picture")}</button>}
        </div>
      ) : <span style={note}>{L("শুধু মালিক বদলাতে পারেন।", "Only the owner can change it.")}</span>}
    </div>
  );
}

export { HELP_TOPICS };
