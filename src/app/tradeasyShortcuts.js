/**
 * Tradeasy-style global menu shortcuts (source: Tradeasy-Menu-Full-List.md).
 * Only keys Tradeasy actually uses — do not invent F-keys for every S4 hub.
 *
 * Special actions:
 * - purchase / sales: open tab + request a new bill (same as legacy F3/F4)
 * - booksHub + booksMode: Day / Cash / Bank Book share one hub
 */

export const BOOKS_HUB_MODE_KEY = "s4_books_hub_mode";

/** Sidebar label next to the menu name (one primary shortcut per tab). */
export const TAB_SHORTCUT_KEYS = {
  products: "F2",
  purchase: "F3",
  sales: "F4",
  vouchers: "F5",
  settings: "F6",
  vendors: "Ctrl+O",
  customers: "Ctrl+U",
  globalLedger: "Ctrl+L",
  employeeExpense: "Ctrl+E",
  quotation: "Ctrl+Q",
  priceList: "Ctrl+P",
  booksHub: "Ctrl+D",
  stockHub: "Ctrl+F1",
  calculator: "Ctrl+F12",
};

/**
 * Full match table (includes Cash/Bank Book keys that open booksHub with a mode).
 * @type {{ id: string, tab: string, booksMode?: "day"|"cash"|"bank", newBill?: "purchase"|"sales", match: (e: KeyboardEvent) => boolean }[]}
 */
export const TRADEASY_MENU_SHORTCUTS = [
  { id: "products", tab: "products", match: (e) => bare(e, "F2") },
  { id: "purchase", tab: "purchase", newBill: "purchase", match: (e) => bare(e, "F3") },
  { id: "sales", tab: "sales", newBill: "sales", match: (e) => bare(e, "F4") },
  { id: "vouchers", tab: "vouchers", match: (e) => bare(e, "F5") },
  { id: "settings", tab: "settings", match: (e) => bare(e, "F6") },
  { id: "vendors", tab: "vendors", match: (e) => ctrl(e, "o") },
  { id: "customers", tab: "customers", match: (e) => ctrl(e, "u") },
  { id: "globalLedger", tab: "globalLedger", match: (e) => ctrl(e, "l") },
  { id: "employeeExpense", tab: "employeeExpense", match: (e) => ctrl(e, "e") },
  { id: "quotation", tab: "quotation", match: (e) => ctrl(e, "q") },
  { id: "priceList", tab: "priceList", match: (e) => ctrl(e, "p") },
  { id: "dayBook", tab: "booksHub", booksMode: "day", match: (e) => ctrl(e, "d") },
  { id: "cashBook", tab: "booksHub", booksMode: "cash", match: (e) => ctrl(e, "k") },
  { id: "bankBook", tab: "booksHub", booksMode: "bank", match: (e) => ctrl(e, "b") },
  { id: "stockHub", tab: "stockHub", match: (e) => ctrlFn(e, "F1") },
  { id: "stockHubDetail", tab: "stockHub", match: (e) => ctrlFn(e, "F2") },
  { id: "calculator", tab: "calculator", match: (e) => ctrlFn(e, "F12") },
  { id: "currency", tab: "calculator", match: (e) => shiftFn(e, "F12") },
];

function bare(e, key) {
  return e.key === key && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
}

function ctrl(e, letter) {
  return (
    (e.ctrlKey || e.metaKey) &&
    !e.altKey &&
    !e.shiftKey &&
    String(e.key).toLowerCase() === letter
  );
}

function ctrlFn(e, key) {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key === key;
}

function shiftFn(e, key) {
  return e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === key;
}

export function isImeComposing(event) {
  return event.isComposing || event.keyCode === 229;
}

/** Bill / voucher window open — do not steal print/edit/save-class shortcuts. */
export function isBillUiBlockingShortcuts() {
  return !!document.querySelector("[data-si-modal-open]");
}

/**
 * @param {KeyboardEvent} event
 * @returns {{ id: string, tab: string, booksMode?: string, newBill?: string } | null}
 */
export function matchTradeasyMenuShortcut(event) {
  if (isImeComposing(event)) return null;
  for (const row of TRADEASY_MENU_SHORTCUTS) {
    if (row.match(event)) {
      return { id: row.id, tab: row.tab, booksMode: row.booksMode, newBill: row.newBill };
    }
  }
  return null;
}

/** Keys Chrome/browser would otherwise steal — capture preventDefault in main.jsx. */
export function shouldPreventBrowserDefault(event) {
  if (isImeComposing(event)) return false;
  const hit = matchTradeasyMenuShortcut(event);
  if (!hit) return false;
  // When a bill window is open, leave Ctrl+P / Ctrl+E / Ctrl+S to the form.
  if (isBillUiBlockingShortcuts() && (hit.id === "priceList" || hit.id === "employeeExpense")) return false;
  return true;
}

export function readBooksHubMode() {
  try {
    const v = sessionStorage.getItem(BOOKS_HUB_MODE_KEY);
    if (v === "day" || v === "cash" || v === "bank") return v;
  } catch {
    /* ignore */
  }
  return "day";
}

export function writeBooksHubMode(mode) {
  try {
    sessionStorage.setItem(BOOKS_HUB_MODE_KEY, mode);
  } catch {
    /* ignore */
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("s4-books-hub-mode", { detail: { mode } }));
  }
}
