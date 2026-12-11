import { useEffect, useState } from "react";
import { SHOP_OPTION_DEFAULTS, shopOptionsOf } from "./shopOptions.js";

// Settings -> Options (owner only): the shop's on / off switches from shopOptions.js, each saved on the shop record.
const OPTION_ROWS = [
  {
    key: "warnBelowCost",
    bn: "কেনা দামের নিচে বিক্রি হলে সতর্ক করুন",
    en: "Warn when selling below cost",
    noteBn: "সেলস ইনভয়েস, কোটেশন আর সেলস অর্ডার সেভ করার সময় কোনো আইটেমের দাম (VAT ছাড়া, বিলের ডিসকাউন্ট সহ, প্রতি বেস ইউনিট) কেনা দামের নিচে হলে জানাবে। মালিক আর 'কেনা দামের নিচে বিক্রি' অনুমতি থাকা স্টাফ নিশ্চিত করে সেভ করতে পারবে; বাকিরা পারবে না। কেনা দাম দেখার অনুমতি না থাকলে দাম দেখাবে না, শুধু আইটেমের নাম।",
    noteEn: "When a sales invoice, quotation or sales order is saved, warns if an item's price (without VAT, bill discount included, per base unit) is below its cost. The owner and staff with the 'Sell below cost' permission can confirm and save; others are stopped. Users who may not see cost see only the item names, not the figures.",
  },
];

export default function ShopOptionsPanel({ lang = "bn", th, s, shop, onSave, toast }) {
  const L = (bn, en) => (lang === "bn" ? bn : en);
  const saved = shopOptionsOf(shop);
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const savedKey = JSON.stringify(saved);
  useEffect(() => { setDraft(JSON.parse(savedKey)); }, [savedKey]);
  const dirty = JSON.stringify(draft) !== savedKey;

  const save = async () => {
    setBusy(true);
    try {
      await onSave(draft);
      toast?.(L("অপশন সেভ হয়েছে", "Options saved"));
    } catch (e) {
      toast?.(e?.message || String(e), "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {OPTION_ROWS.map((row) => (
        <div key={row.key} style={{ ...s.card, marginBottom: 12 }}>
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer" }}>
            <input type="checkbox" checked={!!draft[row.key]} onChange={(e) => setDraft((d) => ({ ...d, [row.key]: e.target.checked }))} style={{ marginTop: 3, width: 18, height: 18 }} />
            <span>
              <span style={{ display: "block", fontSize: 14, fontWeight: 700, color: th.txtPrimary }}>{L(row.bn, row.en)}</span>
              <span style={{ display: "block", fontSize: 12, color: "#71717a", marginTop: 4, lineHeight: 1.5 }}>{L(row.noteBn, row.noteEn)}</span>
              <span style={{ display: "block", fontSize: 11, color: "#71717a", marginTop: 4 }}>
                {L("আগের মতো (ডিফল্ট)", "As before (default)")}: {SHOP_OPTION_DEFAULTS[row.key] ? L("চালু", "On") : L("বন্ধ", "Off")}
              </span>
            </span>
          </label>
        </div>
      ))}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" style={{ ...s.sendBtn, opacity: busy || !dirty ? 0.6 : 1 }} disabled={busy || !dirty} onClick={save}>{busy ? L("সেভ হচ্ছে…", "Saving…") : L("সেভ করুন", "Save")}</button>
        {dirty && <button type="button" style={s.addCoBtn} disabled={busy} onClick={() => setDraft(saved)}>{L("বাতিল", "Discard")}</button>}
      </div>
    </div>
  );
}
