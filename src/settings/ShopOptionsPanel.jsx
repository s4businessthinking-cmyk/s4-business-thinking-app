import { useEffect, useState } from "react";
import { SHOP_OPTION_DEFAULTS, shopOptionsOf } from "./shopOptions.js";

// Settings -> Options (owner only): the shop's on / off switches from shopOptions.js, each saved on the shop record.
const OPTION_ROWS = [
  {
    key: "warnAboveMrp",
    bn: "MRP-র বেশি দামে বিক্রি হলে সতর্ক করুন",
    en: "Warn when the price is above the MRP",
    noteBn: "সেলস ইনভয়েস, কোটেশন আর সেলস অর্ডার সেভ করার সময় কোনো আইটেমের দাম (লাইনের ডিসকাউন্টের পর, প্রতি বেস ইউনিট) প্রোডাক্টের MRP-র বেশি হলে জিজ্ঞেস করে। প্রোডাক্টে 'VAT on MRP' টিক থাকলে VAT ছাড়া দাম, না থাকলে VAT সহ দাম মেলানো হয়। MRP না দেওয়া প্রোডাক্ট ধরা হয় না।",
    noteEn: "When a sales invoice, quotation or sales order is saved, asks if an item's price (after the line discount, per base unit) is above the product's MRP. With 'VAT on MRP' ticked on the product the price without VAT is compared, otherwise the price with VAT. Products with no MRP are not checked.",
  },
  {
    key: "warnBelowReorder",
    bn: "বিল করার সময় স্টক রি-অর্ডার লেভেলের নিচে নামলে সতর্ক করুন",
    en: "Warn when billing takes stock below the reorder level",
    noteBn: "সেলস ইনভয়েস বা ডেলিভারি নোট সেভ করার সময়, এই বিলের পর কোনো প্রোডাক্টের স্টক তার রি-অর্ডার লেভেলের (প্রোডাক্টের Reorder Level / Min) নিচে নামলে জানায়। লেভেল না দেওয়া প্রোডাক্ট ধরা হয় না।",
    noteEn: "When a sales invoice or delivery note is saved, tells you if a product's stock after this bill is below its reorder level (the product's Reorder Level / Min). Products with no level are not checked.",
  },
  {
    key: "warnNegativeStock",
    bn: "স্টকের চেয়ে বেশি বিক্রি হলে সতর্ক করুন",
    en: "Warn when selling more than the stock on hand",
    noteBn: "লাইন যোগ করার সময় 'স্টক কম' বার্তা আর সেভ করার সময় 'স্টকের চেয়ে বেশি বিক্রি হচ্ছে' প্রশ্ন (গোডাউনের ঘাটতিও)। বন্ধ করলে স্টক না থাকলেও কিছু না জিজ্ঞেস করে বিল সেভ হয় - স্টক মাইনাসে যেতে পারে।",
    noteEn: "The 'Low stock' message when a line is added and the 'Selling more than what's in stock' question on save (a godown shortfall too). Switched off, a bill is saved without asking even with no stock - stock can go negative.",
  },
  {
    key: "warnCreditLimit",
    bn: "ক্রেডিট লিমিট পার হলে সতর্ক করুন / আটকান",
    en: "Warn / stop when the credit limit is exceeded",
    noteBn: "বাকির বিল কাস্টমারের ক্রেডিট লিমিট ছাড়ালে মালিক ও অনুমতি থাকা স্টাফকে জিজ্ঞেস করে, অন্যদের আটকায়। বন্ধ করলে লিমিট আর দেখা হয় না। মেয়াদ পেরোনো বাকি বিলের সতর্কতা আর শুধু-নগদ কাস্টমারের প্রশ্ন আগের মতোই থাকে।",
    noteEn: "A credit bill over the customer's credit limit asks the owner and staff allowed to override, and stops everyone else. Switched off, the limit is no longer checked. The overdue-bills warning and the cash-only customer question stay as they are.",
  },
  {
    key: "warnDuplicateLine",
    bn: "এক বিলে একই প্রোডাক্ট দুবার থাকলে সতর্ক করুন",
    en: "Warn when the same product is on a bill twice",
    noteBn: "সেলস ইনভয়েস, কোটেশন, সেলস অর্ডার আর ডেলিভারি নোট সেভ করার সময় একই প্রোডাক্ট দুই লাইনে থাকলে জিজ্ঞেস করে। ফ্রি লাইন আর আলাদা ব্যাচের লাইন ধরা হয় না।",
    noteEn: "When a sales invoice, quotation, sales order or delivery note is saved, asks if one product is on two lines. A free line and lines from different batches do not count.",
  },
  {
    key: "blockDuplicateCode",
    bn: "একই Code / Model দুই প্রোডাক্টে দিতে দেবেন না",
    en: "Do not allow the same Code / Model on two products",
    noteBn: "প্রোডাক্ট সেভ করার সময় অন্য প্রোডাক্টে একই Code / Model থাকলে সেভ হয় না। Barcode / EAN সবসময়ই আলাদা হতে হয় - এই সুইচ শুধু Code-এর জন্য। বন্ধ থাকলে (আগের মতো) ভিন্ন ব্র্যান্ডের প্রোডাক্টে একই Code রাখা যায়। আগে সেভ করা প্রোডাক্ট বদলায় না।",
    noteEn: "A product is not saved when another product already has the same Code / Model. Barcode / EAN must always be unique - this switch is for the Code only. Off (as before), products of different brands can share a code. Products already saved are not changed.",
  },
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
