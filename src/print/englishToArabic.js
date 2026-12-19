// English shop name and address to Arabic for the invoice header.
// Known UAE places and spare-parts words are translated; any other Latin word is written in Arabic letters.
// Text that already has Arabic letters is left as it is. Numbers, plot codes and phone digits stay.

const PHRASES = [
  ["UNITED ARAB EMIRATES", "الإمارات العربية المتحدة"],
  ["RAS AL KHAIMAH", "رأس الخيمة"],
  ["UMM AL QUWAIN", "أم القيوين"],
  ["AUTO SPARE PARTS", "لقطع غيار السيارات"],
  ["SPARE PARTS", "قطع الغيار"],
  ["AUTO PARTS", "قطع غيار السيارات"],
  ["CAR SPARE PARTS", "قطع غيار السيارات"],
  ["GENERAL TRADING", "للتجارة العامة"],
  ["INDUSTRIAL AREA", "المنطقة الصناعية"],
  ["ABU DHABI", "أبوظبي"],
  ["AL AIN", "العين"],
  ["L.L.C.", "ذ.م.م"],
  ["L.L.C", "ذ.م.م"],
  ["LLC", "ذ.م.م"],
  ["W.L.L.", "ذ.م.م"],
  ["WLL", "ذ.م.م"],
  ["FZCO", "ش.م.ح"],
  ["FZE", "م.م.ح"],
  ["EST.", "مؤسسة"],
  ["U.A.E.", "الإمارات"],
  ["U.A.E", "الإمارات"],
  ["UAE", "الإمارات"],
];

const WORDS = {
  musaffah: "مصفح", mussafah: "مصفح", mussafha: "مصفح",
  sharjah: "الشارقة", dubai: "دبي", ajman: "عجمان", fujairah: "الفجيرة",
  "abu-dhabi": "أبوظبي", abudhabi: "أبوظبي",
  trading: "للتجارة", motors: "موتورز", garage: "كراج", workshop: "ورشة",
  services: "للخدمات", service: "للخدمات", company: "شركة", establishment: "مؤسسة",
  building: "مبنى", street: "شارع", road: "طريق", area: "منطقة", city: "مدينة",
  plot: "قطعة", shop: "محل", store: "متجر",
  and: "و", the: "", al: "ال", el: "ال",
  golden: "جولدن", link: "لينك", auto: "أوتو", spare: "سبير", parts: "بارتس",
};

const DIGRAPHS = [
  ["sch", "ش"], ["sh", "ش"], ["ch", "تش"], ["th", "ث"], ["kh", "خ"], ["gh", "غ"], ["ph", "ف"],
  ["dh", "ذ"], ["ck", "ك"], ["qu", "كو"], ["ee", "ي"], ["oo", "و"], ["ou", "و"], ["ai", "اي"], ["ay", "اي"],
];

const LETTER = {
  b: "ب", c: "ك", d: "د", f: "ف", g: "ج", h: "ه", j: "ج", k: "ك", l: "ل", m: "م", n: "ن",
  p: "ب", q: "ق", r: "ر", s: "س", t: "ت", v: "ف", w: "و", x: "كس", y: "ي", z: "ز",
};

const VOWEL = { a: "ا", e: "ي", i: "ي", o: "و", u: "و" };
const LEAD_VOWEL = { a: "أ", e: "إي", i: "إي", o: "أو", u: "أو" };

export function hasArabicScript(text) {
  return /[\u0600-\u06FF]/.test(String(text || ""));
}

function escapeReg(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function transliterateWord(word) {
  const key = word.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(WORDS, key)) return WORDS[key];
  if (/\d/.test(word)) return word;
  let rest = key.replace(/[^a-z]/g, "");
  if (!rest) return word;
  let out = "";
  let lead = true;
  while (rest) {
    const pair = DIGRAPHS.find(([en]) => rest.startsWith(en));
    if (pair) {
      out += pair[1];
      rest = rest.slice(pair[0].length);
      lead = false;
      continue;
    }
    const ch = rest[0];
    rest = rest.slice(1);
    if (VOWEL[ch]) {
      if (lead) out += LEAD_VOWEL[ch];
      else if (ch === "e" && rest.length <= 1) out += "";
      else out += VOWEL[ch];
      lead = false;
      continue;
    }
    out += LETTER[ch] || "";
    lead = false;
  }
  return out || word;
}

/** English (or mixed Latin) header text as Arabic. Already-Arabic text is returned unchanged. */
export function englishToArabic(text) {
  const raw = String(text || "").replace(/\s+/g, " ").trim();
  if (!raw || hasArabicScript(raw)) return raw;
  let s = ` ${raw} `;
  const phrases = [...PHRASES].sort((a, b) => b[0].length - a[0].length);
  for (const [en, ar] of phrases) {
    s = s.replace(new RegExp(`(^|[^A-Za-z])${escapeReg(en)}(?=$|[^A-Za-z])`, "gi"), `$1${ar}`);
  }
  s = s.replace(/[A-Za-z][A-Za-z0-9'’-]*/g, (word) => (/\d/.test(word) ? word : transliterateWord(word)));
  s = s.replace(/\s*&\s*/g, " و ");
  s = s.replace(/,/g, "،").replace(/ال /g, "ال");
  return s.replace(/\s+/g, " ").replace(/\s+([،.;:])/g, "$1").trim();
}
