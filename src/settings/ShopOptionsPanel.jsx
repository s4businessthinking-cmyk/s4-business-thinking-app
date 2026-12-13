import { useEffect, useState } from "react";
import { SHOP_OPTION_DEFAULTS, shopOptionsOf } from "./shopOptions.js";
import { MAX_PAY_MODES, PAY_MODE_BASES, ROUND_MODES, ROUND_STEPS, normalizePaymentModes } from "./optionRules.js";

// Settings -> Options (owner only): the shop's on / off switches from shopOptions.js, each saved on the shop record.
const OPTION_ROWS = [
  {
    key: "salePriceVatInclusive",
    bn: "বিক্রয় মূল্য VAT সহ লেখা হবে",
    en: "Selling price is entered VAT inclusive",
    noteBn: "চালু করলে সেলস ইনভয়েস / কোটেশন / সেলস অর্ডারের (ট্যাক্স ইনভয়েস) Rate ঘরে VAT সহ দাম দেখায় ও লেখা যায় ('Rate [Incl]')। লাইনে VAT ছাড়া রেটই সেভ হয়, তাই মোট, প্রিন্ট আর VAT রিপোর্ট বদলায় না - ১০.০০ লিখলে কাস্টমার ১০.০০-ই দেয়। বন্ধ থাকলে (আগের মতো) Rate ঘর VAT ছাড়া দাম। ডেস্কটপ বিল ফর্মে খাটে।",
    noteEn: "On: the Rate box of a sales invoice / quotation / sales order (tax invoice) shows and takes the price with VAT ('Rate [Incl]'). The line still saves the rate without VAT, so totals, print and the VAT reports do not change - type 10.00 and the customer pays 10.00. Off (as before): the Rate box is the price without VAT. Applies to the desktop bill form.",
  },
  {
    key: "purchaseUpdatesSalePrice",
    bn: "ক্রয় বিলে লেখা Sale Price দিয়ে প্রোডাক্টের বিক্রয় মূল্য বদলাবে",
    en: "A purchase can update the product's selling price",
    noteBn: "চালু থাকলে (আগের মতো) পারচেজ বিলের লাইনে Sale Price লিখলে সেভের পর প্রোডাক্টের বিক্রয় মূল্য সেটা হয়ে যায়। বন্ধ করলে ক্রয় বিলের Sale Price ঘর বন্ধ থাকে আর প্রোডাক্টের দাম শুধু প্রোডাক্ট মাস্টার থেকে বদলায়। খরচ (Landing / Last cost) আগের মতোই আপডেট হয়।",
    noteEn: "On (as before): a Sale Price typed on a purchase line becomes the product's selling price when the bill is saved. Off: the Sale Price box on the purchase bill is disabled and the price changes only in Product Master. The cost (landing / last cost) is still updated.",
  },
  {
    key: "freightToCost",
    bn: "ভাড়া / খরচ ক্রয়মূল্যে যোগ হবে",
    en: "Add freight and expenses to the purchase cost",
    noteBn: "চালু করলে পারচেজ বিলের 'Adj.' ঘরে যোগ করা অঙ্ক (ভাড়া, লোডিং ...) লাইনগুলোর মধ্যে তাদের মূল্য অনুযায়ী ভাগ হয়ে প্রোডাক্টের খরচে ধরা হয়: Landing / Last cost, গড় খরচ, FIFO, স্টকের মূল্য আর বিক্রয়ের খরচ। শুধু যোগ করা অঙ্ক ধরা হয় (বিয়োগ নয়), ফ্রি লাইন ভাগ পায় না। শুধু এই সুইচ চালু অবস্থায় সেভ করা বিলে খাটে - আগের বিল বদলায় না।",
    noteEn: "On: an amount added in the purchase bill's 'Adj.' box (freight, loading ...) is shared over the lines by their value and counted in the product cost: landing / last cost, average cost, FIFO, stock value and cost of sales. Only an added amount counts (not a deduction); free lines take no share. It applies to bills saved while the switch is on - earlier bills do not change.",
  },
  {
    key: "roundOffStep", type: "choice", choices: ROUND_STEPS,
    bn: "রাউন্ড অফ: কত-তে মিলবে",
    en: "Round off: round the total to",
    noteBn: "সেলস বিলের Round ঘরের 'Auto' বোতাম মোটকে এই ধাপে মেলায় (১ = পূর্ণ সংখ্যা, ০.২৫ = ২৫ ফিলস ...)। ডিফল্ট ১, আগের মতো। হাতে লেখা রাউন্ড অফ বদলায় না।",
    noteEn: "The 'Auto' button of the sales bill's Round box rounds the total to this step (1 = whole number, 0.25 = 25 fils ...). Default 1, as before. A round-off typed by hand is not changed.",
  },
  {
    key: "roundOffMode", type: "choice", choices: ROUND_MODES, choiceBn: { nearest: "নিকটতম", up: "সবসময় উপরে", down: "সবসময় নিচে" }, choiceEn: { nearest: "Nearest", up: "Always up", down: "Always down" },
    bn: "রাউন্ড অফ: কোন দিকে",
    en: "Round off: direction",
    noteBn: "'Auto' বোতাম নিকটতম ধাপে, সবসময় উপরে, না সবসময় নিচে মেলাবে। ডিফল্ট নিকটতম, আগের মতো।",
    noteEn: "Whether 'Auto' rounds to the nearest step, always up or always down. Default nearest, as before.",
  },
  {
    key: "paymentModes", type: "payModes",
    bn: "নিজের পেমেন্ট মোড",
    en: "Your own payment modes",
    noteBn: "সেলস বিলের Pay Mode তালিকায় নিজের নাম যোগ করুন (যেমন Tabby, bKash, Careem Pay)। প্রতিটার জন্য বলুন টাকা কীভাবে আসে: নগদ, ব্যাংক না কার্ড - হিসাবে সেটা সেই খাতেই যায়, বিলে আর প্রিন্টে আপনার দেওয়া নাম দেখায়। সর্বোচ্চ ১২টা। মোড মুছলে আগের বিলে নাম থেকে যায়।",
    noteEn: "Add your own names to the sales bill's Pay Mode list (e.g. Tabby, bKash, Careem Pay). For each say how the money arrives: cash, bank or card - the books post it there, and the bill and its print show your name. At most 12. Removing a mode leaves the name on earlier bills.",
  },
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
      // blank, repeated and built-in names are dropped before saving
      await onSave({ ...draft, paymentModes: normalizePaymentModes(draft.paymentModes) });
      toast?.(L("অপশন সেভ হয়েছে", "Options saved"));
    } catch (e) {
      toast?.(e?.message || String(e), "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {OPTION_ROWS.map((row) => (row.type ? (
        <div key={row.key} style={{ ...s.card, marginBottom: 12 }}>
          <span style={{ display: "block", fontSize: 14, fontWeight: 700, color: th.txtPrimary }}>{L(row.bn, row.en)}</span>
          <span style={{ display: "block", fontSize: 12, color: "#71717a", marginTop: 4, lineHeight: 1.5 }}>{L(row.noteBn, row.noteEn)}</span>
          {row.type === "choice" && (
            <select aria-label={row.en} value={draft[row.key]} onChange={(e) => setDraft((d) => ({ ...d, [row.key]: e.target.value }))}
              style={{ marginTop: 8, padding: "6px 8px", borderRadius: 6, border: `1px solid ${th.borderMid}`, background: th.bgInp, color: th.txtPrimary, fontSize: 13 }}>
              {row.choices.map((c) => <option key={c} value={c}>{row.choiceEn ? L(row.choiceBn[c], row.choiceEn[c]) : c}{c === SHOP_OPTION_DEFAULTS[row.key] ? ` (${L("আগের মতো", "as before")})` : ""}</option>)}
            </select>
          )}
          {row.type === "payModes" && (
            <div style={{ marginTop: 8, display: "grid", gap: 6 }}>
              {draft.paymentModes.map((m, i) => (
                <div key={i} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <input aria-label={L("মোডের নাম", "Mode name")} value={m.name} maxLength={30} placeholder={L("নাম, যেমন Tabby", "Name, e.g. Tabby")}
                    onChange={(e) => setDraft((d) => ({ ...d, paymentModes: d.paymentModes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) }))}
                    style={{ flex: "1 1 160px", padding: "6px 8px", borderRadius: 6, border: `1px solid ${th.borderMid}`, background: th.bgInp, color: th.txtPrimary, fontSize: 13 }} />
                  <select aria-label={L("টাকা কীভাবে আসে", "How the money arrives")} value={m.as}
                    onChange={(e) => setDraft((d) => ({ ...d, paymentModes: d.paymentModes.map((x, j) => (j === i ? { ...x, as: e.target.value } : x)) }))}
                    style={{ padding: "6px 8px", borderRadius: 6, border: `1px solid ${th.borderMid}`, background: th.bgInp, color: th.txtPrimary, fontSize: 13 }}>
                    {PAY_MODE_BASES.map((b) => <option key={b} value={b}>{{ cash: L("নগদ হিসেবে", "As cash"), bank: L("ব্যাংক হিসেবে", "As bank transfer"), card: L("কার্ড হিসেবে", "As card") }[b]}</option>)}
                  </select>
                  <button type="button" style={s.addCoBtn} onClick={() => setDraft((d) => ({ ...d, paymentModes: d.paymentModes.filter((_, j) => j !== i) }))}>{L("মুছুন", "Remove")}</button>
                </div>
              ))}
              {draft.paymentModes.length < MAX_PAY_MODES && (
                <div><button type="button" style={s.addCoBtn} onClick={() => setDraft((d) => ({ ...d, paymentModes: [...d.paymentModes, { name: "", as: "bank" }] }))}>+ {L("মোড যোগ করুন", "Add a mode")}</button></div>
              )}
            </div>
          )}
        </div>
      ) : (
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
      )))}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" style={{ ...s.sendBtn, opacity: busy || !dirty ? 0.6 : 1 }} disabled={busy || !dirty} onClick={save}>{busy ? L("সেভ হচ্ছে…", "Saving…") : L("সেভ করুন", "Save")}</button>
        {dirty && <button type="button" style={s.addCoBtn} disabled={busy} onClick={() => setDraft(saved)}>{L("বাতিল", "Discard")}</button>}
      </div>
    </div>
  );
}
