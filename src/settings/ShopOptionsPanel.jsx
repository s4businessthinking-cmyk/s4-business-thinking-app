import { useEffect, useState } from "react";
import { SHOP_OPTION_DEFAULTS, shopOptionsOf } from "./shopOptions.js";
import { MAX_PAY_MODES, PAY_MODE_BASES, ROUND_MODES, ROUND_STEPS, START_NUMBER_KINDS, VOUCHER_FORMATS, nextNumberOf, normalizePaymentModes, startNumberPatch } from "./optionRules.js";
import { offlineList } from "../offline/offlineRepository";
import DateField from "../components/DateField.jsx";
import { onWorkingDayChange, setWorkingDay, workingDay } from "../utils/workingDate.js";
import { localIsoDate } from "../utils/localIsoDate.js";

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
    key: "voucherEntryFormat", type: "choice", choices: VOUCHER_FORMATS, choiceBn: { drcr: "Debit / Credit (Dr / Cr)", toby: "To / By" }, choiceEn: { drcr: "Debit / Credit (Dr / Cr)", toby: "To / By" },
    bn: "ভাউচার এন্ট্রির ধরন: Cr / Dr না To / By",
    en: "Voucher entry format: Cr / Dr or To / By",
    noteBn: "জার্নাল ভাউচারের এন্ট্রি টেবিল আর প্রিন্টে কলামের নাম। To / By বাছলে প্রতিটা লাইনের পাশে By (ডেবিট) বা To (ক্রেডিট) দেখায় আর কলাম হয় 'By (Debit)' / 'To (Credit)'। হিসাব একই থাকে, শুধু দেখানোর ধরন বদলায়।",
    noteEn: "Column names of the journal voucher entry table and its print. With To / By every line shows By (debit) or To (credit) beside it and the columns read 'By (Debit)' / 'To (Credit)'. The posting is the same; only the wording changes.",
  },
  {
    key: "hideCostInSales",
    bn: "সেলস বিলে Landing / Average cost লুকানো থাকবে",
    en: "Hide landing / average cost on the sales bill",
    noteBn: "চালু করলে সেলস বিলের প্রোডাক্ট তথ্যের লাইনে Lnd. Cost আর Avg. Cost কাউকেই দেখায় না (মালিকসহ) - কাস্টমারের সামনে স্ক্রিন থাকলে কাজে লাগে। বন্ধ থাকলে (আগের মতো) খরচ দেখার অনুমতি থাকা ইউজার দেখে। ডেস্কটপ বিল ফর্মে খাটে।",
    noteEn: "On: the product info line of the sales bill shows Lnd. Cost and Avg. Cost to nobody (the owner included) - useful when the customer can see the screen. Off (as before): users allowed to see cost see them. Applies to the desktop bill form.",
  },
  {
    key: "showMrpInSales",
    bn: "সেলস বিলে MRP দেখাবে",
    en: "Show MRP on the sales bill screen",
    noteBn: "চালু থাকলে (আগের মতো) সেলস বিলের প্রোডাক্ট তথ্যে আর লাইনের টেবিলে MRP দেখায়। বন্ধ করলে দুটোই লুকায় (নিচের 'MRP বদলানো' চালু থাকলে কলামটা থাকে)।",
    noteEn: "On (as before): the sales bill shows MRP in the product info line and in the lines table. Off: both are hidden (the column stays when 'MRP edit' below is on).",
  },
  {
    key: "allowMrpEdit",
    bn: "সেলস বিলে লাইনের MRP বদলানো যাবে",
    en: "Allow MRP edit on a sales bill line",
    noteBn: "চালু করলে লাইনের টেবিলের MRP ঘরে লেখা যায়। লেখা MRP শুধু ওই বিলের লাইনে সেভ হয় - প্রোডাক্ট মাস্টার বদলায় না; 'MRP-র বেশি দাম' সতর্কতা আর প্রিন্ট ওই MRP ধরে।",
    noteEn: "On: the MRP cell of the lines table can be typed in. The typed MRP is saved on that bill line only - Product Master is not changed; the 'price above MRP' warning and the print use it.",
  },
  {
    key: "mrpEditUpdatesMaster",
    bn: "বিলে লেখা MRP প্রোডাক্ট মাস্টারেও বসবে",
    en: "MRP typed on a bill also updates Product Master",
    noteBn: "'সেলস বিলে লাইনের MRP বদলানো যাবে' চালু থাকলে খাটে। চালু করলে সেলস ইনভয়েস সেভের পর লাইনে লেখা MRP ওই প্রোডাক্টের মাস্টার MRP হয়ে যায় (শুধু মূল ইউনিটে বিক্রি করা লাইন; ফ্রি আর কম্বোর লাইন বাদ)। বদল Audit Log-এ থাকে। বন্ধ থাকলে (আগের মতো) MRP শুধু ওই বিলে থাকে।",
    noteEn: "Works with 'Allow MRP edit on a sales bill line'. On: when a sales invoice is saved, the MRP typed on a line becomes that product's MRP in Product Master (lines sold in the base unit only; free and combo lines are left out). The change is written to the Audit Log. Off (as before): the MRP stays on that bill only.",
  },
  {
    key: "printMrpOnBill",
    bn: "বিলের প্রিন্টে MRP ছাপা হবে",
    en: "Print MRP on the sales bill",
    noteBn: "চালু করলে সেভের সময় লাইনে MRP রাখা হয় আর প্রিন্টে আইটেমের নামের নিচে 'MRP: ...' ছাপা হয়। সুইচ চালু অবস্থায় সেভ করা বিলে খাটে।",
    noteEn: "On: the MRP is kept on the line when the bill is saved and printed under the item name as 'MRP: ...'. Applies to bills saved while the switch is on.",
  },
  {
    key: "printSpecOnBill",
    bn: "বিলের প্রিন্টে প্রোডাক্ট স্পেসিফিকেশন ছাপা হবে",
    en: "Print the product specification on the bill",
    noteBn: "বন্ধ থাকলে (আগের মতো) স্পেসিফিকেশন বিলে ছাপা হয় না। চালু করলে প্রোডাক্ট মাস্টারে 'Show in Sales' টিক দেওয়া প্রোডাক্টের স্পেসিফিকেশন সেভের সময় লাইনে রাখা হয় আর নামের নিচে ছাপা হয়। আবার বন্ধ করলে পুরোনো বিলেও ছাপা বন্ধ হয়।",
    noteEn: "Off (as before): the specification is not printed on the bill. On: for products ticked 'Show in Sales' in Product Master the specification is kept on the line at save and printed under the name. Switching it off again stops the print on old bills too.",
  },
  {
    key: "printDnNoOnLines",
    bn: "বিলের লাইনে ডেলিভারি নোট নম্বর ছাপা হবে",
    en: "Print delivery note numbers on bill lines",
    noteBn: "চালু করলে ডেলিভারি নোট থেকে বানানো সেলস ইনভয়েসের প্রিন্টে প্রতিটা আইটেমের নিচে 'DN: নম্বর' ছাপা হয়। বন্ধ থাকলে (আগের মতো) নম্বরটা শুধু বিলের উপরের তথ্যে থাকে।",
    noteEn: "On: a sales invoice made from a delivery note prints 'DN: number' under every item. Off (as before): the number shows only in the bill's header details.",
  },
  {
    key: "printBillBarcode",
    bn: "বিল নম্বর বারকোড হিসেবে ছাপা হবে",
    en: "Print the bill number as a barcode",
    noteBn: "চালু করলে সেলস বিলের প্রিন্টে (স্ট্যান্ডার্ড ডিজাইন) কাস্টমার তথ্যের উপরে বিল নম্বরের Code 128 বারকোড ছাপা হয় - স্ক্যান করে বিল খোঁজা যায়। নিজের বানানো প্রিন্ট লেআউটে ছাপা হয় না।",
    noteEn: "On: the sales bill print carries the bill number as a Code 128 barcode - above the customer box on the standard design, in the first free place of a custom print layout. Scan it to find the bill.",
  },
  {
    key: "manualVoucherNo",
    bn: "ভাউচার নম্বর নিজে লেখা যাবে",
    en: "Voucher number can be typed",
    noteBn: "চালু করলে নতুন রিসিট / পেমেন্ট ভাউচারে Voucher No. ঘরে নিজের নম্বর লেখা যায়। ঘর খালি রাখলে আগের মতো স্বয়ংক্রিয় নম্বর বসে। আগে ব্যবহার হওয়া নম্বর নেওয়া হয় না।",
    noteEn: "On: a new receipt / payment voucher takes a number typed in its Voucher No. box. An empty box gets the automatic number as before. A number already used is refused.",
  },
  {
    key: "autoCreateCustomer",
    bn: "বিলে লেখা নতুন কাস্টমারের নাম মাস্টারে যোগ হবে",
    en: "A new customer name typed on a bill is added to Customer Master",
    noteBn: "চালু করলে সেলস বিল / কোটেশন / অর্ডার সেভ করার সময় হাতে লেখা নাম কাস্টমার মাস্টারে না থাকলে নতুন কাস্টমার তৈরি হয় (কোড, মোবাইল, ঠিকানা সহ); একই নাম থাকলে তার সাথে জুড়ে যায়। 'Walk-in', 'Cash' জাতীয় নাম বাদ। ড্রাফটে হয় না। কাস্টমার যোগ করার অনুমতি লাগে। বন্ধ থাকলে (আগের মতো) নাম শুধু বিলে থাকে।",
    noteEn: "On: when a sales bill / quotation / order is saved with a typed name that is not in Customer Master, a customer is created (code, mobile, address as typed); a name already there is linked instead. Names like 'Walk-in' or 'Cash' are left out. Not for drafts. Needs the permission to add customers. Off (as before): the name stays on the bill only.",
  },
  {
    key: "autoCreateVendor",
    bn: "বিলে লেখা নতুন সাপ্লায়ারের নাম মাস্টারে যোগ হবে",
    en: "A new supplier name typed on a bill is added to Vendor Master",
    noteBn: "চালু করলে পারচেজ বিল সেভ করার সময় হাতে লেখা সাপ্লায়ারের নাম ভেন্ডর মাস্টারে না থাকলে নতুন সাপ্লায়ার তৈরি হয়; একই নাম থাকলে জুড়ে যায়। ড্রাফটে হয় না। বন্ধ থাকলে (আগের মতো) নাম শুধু বিলে থাকে।",
    noteEn: "On: when a purchase bill is saved with a typed supplier name that is not in Vendor Master, a supplier is created; a name already there is linked instead. Not for drafts. Off (as before): the name stays on the bill only.",
  },
  {
    key: "customerCodeIsCardNo",
    bn: "কাস্টমার কোডই কার্ড (সদস্য) নম্বর",
    en: "Customer code is the same as the card number",
    noteBn: "চালু করলে লয়্যালটি সদস্যের 'সদস্য নং' আলাদা লিখতে হয় না - কাস্টমার সেভ করলে তার কাস্টমার কোডই কার্ড / সদস্য নম্বর হয়ে যায় (কাউন্টারে কোড দিয়ে সদস্য খোঁজা যায়)। আগের সদস্যদের নম্বর বদলায় শুধু তাদের আবার সেভ করলে। বন্ধ থাকলে (আগের মতো) সদস্য নং হাতে লিখতে হয়।",
    noteEn: "On: a loyalty member needs no separate 'Member No.' - when the customer is saved the customer code becomes the card / member number (find the member by the code at the counter). Existing members change only when they are saved again. Off (as before): the member number is typed by hand.",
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

const fmtDay = (day) => (day ? `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}` : "");

// Working date: this session's default date for new entries (utils/workingDate.js). Not saved on the shop record.
function WorkingDateCard({ L, th, s, shopId, onWorkingDateChanged, toast }) {
  const [day, setDay] = useState(workingDay);
  const [pick, setPick] = useState(() => workingDay() || localIsoDate());
  useEffect(() => onWorkingDayChange(setDay), []);
  const apply = (next) => {
    const before = workingDay();
    const res = setWorkingDay(next, { shopId });
    if (!res.ok) { toast?.(L("তারিখ ঠিক নয়", "That is not a valid date"), "err"); return; }
    if (res.day === before) return;
    onWorkingDateChanged?.(res.day, before);
    setPick(res.day || localIsoDate());
    toast?.(res.day ? L(`কাজের তারিখ ${fmtDay(res.day)}`, `Working date ${fmtDay(res.day)}`) : L("কাজের তারিখ আবার আজ", "Working date is today again"));
  };
  return (
    <div style={{ ...s.card, marginBottom: 12 }}>
      <span style={{ display: "block", fontSize: 14, fontWeight: 700, color: th.txtPrimary }}>{L("কাজের তারিখ বদলান", "Change working date")}</span>
      <span style={{ display: "block", fontSize: 12, color: "#71717a", marginTop: 4, lineHeight: 1.5 }}>
        {L("পুরোনো কাগজ এন্ট্রির সময়: নতুন সেলস / পারচেজ বিল, রিসিট, পেমেন্ট, ভাউচার, খরচ আর রিটার্ন এই তারিখ নিয়ে খোলে (তারিখ ঘরে তবুও বদলানো যায়)। শুধু মালিকের এই ডিভাইসের এই সেশনে খাটে - অ্যাপ বন্ধ করলে বা 'আজ' চাপলে আবার আজ। রিপোর্ট, রিমাইন্ডার আর পিরিয়ড লক আসল তারিখই ধরে। বদল Audit Log-এ থাকে; উপরে হলুদ চিহ্ন দেখায়।",
          "For entering old papers: new sales / purchase bills, receipts, payments, vouchers, expenses and returns open with this date (the date box can still be changed). It holds for the owner's session on this device only - closing the app or pressing 'Today' goes back to today. Reports, reminders and the period lock keep the real date. The change is written to the Audit Log; a yellow mark shows in the header.")}
      </span>
      <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ width: 170 }}><DateField className="pm-input" value={pick} onChange={(e) => setPick(e.target.value)} /></span>
        <button type="button" style={s.addCoBtn} onClick={() => apply(pick)}>{L("এই তারিখ চালু করুন", "Use this date")}</button>
        <button type="button" style={{ ...s.addCoBtn, opacity: day ? 1 : 0.6 }} disabled={!day} onClick={() => apply("")}>{L("আজ", "Today")}</button>
        <span style={{ fontSize: 12, fontWeight: 700, color: day ? "#92400e" : "#71717a" }}>{day ? L(`এখন চালু: ${fmtDay(day)}`, `In force: ${fmtDay(day)}`) : L("এখন: আজ (আগের মতো)", "Now: today (as before)")}</span>
      </div>
    </div>
  );
}

// Starting numbers: each kind's next number, changeable only while the shop has no document of that kind.
function StartNumbersCard({ L, th, s, shop, shopId, onSaveStartNumbers, toast }) {
  const [counts, setCounts] = useState(null);
  const [typed, setTyped] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      const out = {};
      for (const k of START_NUMBER_KINDS) {
        const res = await offlineList(k.collection).catch(() => null);
        out[k.key] = (res?.records || []).filter((r) => !shopId || !r?.data?.shopId || r.data.shopId === shopId).length;
      }
      if (live) setCounts(out);
    })();
    return () => { live = false; };
  }, [shopId]);
  const result = counts ? startNumberPatch(typed, counts, shop) : { patch: {}, refused: [] };
  const changes = Object.keys(result.patch).length;
  const save = async () => {
    if (!changes || result.refused.length) return;
    setBusy(true);
    try {
      await onSaveStartNumbers(result.patch);
      setTyped({});
      toast?.(L("শুরুর নম্বর সেভ হয়েছে", "Starting numbers saved"));
    } catch (e) {
      toast?.(e?.message || String(e), "err");
    } finally {
      setBusy(false);
    }
  };
  const box = { width: 110, padding: "6px 8px", borderRadius: 6, border: `1px solid ${th.borderMid}`, background: th.bgInp, color: th.txtPrimary, fontSize: 13, textAlign: "right" };
  return (
    <div style={{ ...s.card, marginBottom: 12 }}>
      <span style={{ display: "block", fontSize: 14, fontWeight: 700, color: th.txtPrimary }}>{L("ভাউচার / বিলের শুরুর নম্বর", "Starting voucher numbers")}</span>
      <span style={{ display: "block", fontSize: 12, color: "#71717a", marginTop: 4, lineHeight: 1.5 }}>
        {L("প্রতিটা ধরনের প্রথম ডকুমেন্ট কোন নম্বর থেকে শুরু হবে। শুধু সেই ধরনের কোনো ডকুমেন্ট বানানোর আগে বদলানো যায়; একটা হয়ে গেলে ঘরটা বন্ধ হয়ে যায়। ডিফল্ট ১, আগের মতো।",
          "The number the first document of each kind starts from. It can be changed only before any document of that kind exists; after the first one the box is closed. Default 1, as before.")}
      </span>
      <div style={{ marginTop: 8, display: "grid", gap: 6 }}>
        {START_NUMBER_KINDS.map((k) => {
          const used = counts ? counts[k.key] : null;
          const bad = result.refused.find((r) => r.key === k.key);
          return (
            <div key={k.key} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ flex: "0 0 170px", fontSize: 13, color: th.txtPrimary }}>{L(k.bn, k.en)} ({k.prefix})</span>
              <input aria-label={`${k.en} starting number`} inputMode="numeric" style={box} disabled={busy || used == null || used > 0}
                placeholder={String(nextNumberOf(shop, k))} value={typed[k.key] ?? ""} onChange={(e) => setTyped((t) => ({ ...t, [k.key]: e.target.value }))} />
              <span style={{ fontSize: 11, color: bad ? "#b91c1c" : "#71717a" }}>
                {used == null ? "…" : used > 0 ? L(`${used}টি ডকুমেন্ট আছে - বদলানো যাবে না; পরের নম্বর ${nextNumberOf(shop, k)}`, `${used} document(s) exist - cannot be changed; next number ${nextNumberOf(shop, k)}`)
                  : bad ? L("১ থেকে ৯৯৯৯৯৯৯-এর মধ্যে পূর্ণ সংখ্যা দিন", "Enter a whole number from 1 to 9999999")
                  : L(`পরের নম্বর ${nextNumberOf(shop, k)}`, `Next number ${nextNumberOf(shop, k)}`)}
              </span>
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 8 }}>
        <button type="button" style={{ ...s.addCoBtn, opacity: busy || !changes || result.refused.length ? 0.6 : 1 }} disabled={busy || !changes || result.refused.length > 0} onClick={save}>
          {busy ? L("সেভ হচ্ছে…", "Saving…") : L("শুরুর নম্বর সেভ করুন", "Save starting numbers")}
        </button>
      </div>
    </div>
  );
}

export default function ShopOptionsPanel({ lang = "bn", th, s, shop, shopId, onSave, onSaveStartNumbers, onWorkingDateChanged, toast }) {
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
      {onWorkingDateChanged && <WorkingDateCard L={L} th={th} s={s} shopId={shopId} onWorkingDateChanged={onWorkingDateChanged} toast={toast} />}
      {onSaveStartNumbers && <StartNumbersCard L={L} th={th} s={s} shop={shop} shopId={shopId} onSaveStartNumbers={onSaveStartNumbers} toast={toast} />}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" style={{ ...s.sendBtn, opacity: busy || !dirty ? 0.6 : 1 }} disabled={busy || !dirty} onClick={save}>{busy ? L("সেভ হচ্ছে…", "Saving…") : L("সেভ করুন", "Save")}</button>
        {dirty && <button type="button" style={s.addCoBtn} disabled={busy} onClick={() => setDraft(saved)}>{L("বাতিল", "Discard")}</button>}
      </div>
    </div>
  );
}
