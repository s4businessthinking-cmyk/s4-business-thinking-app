import { compressImage, dataUrlByteLength } from "../vouchers/chequeDocs.js";

/** Soft note only — PDFs are kept whole (every page). Images are compressed to this budget. */
export const MAX_PDF_BYTES = 1.5 * 1024 * 1024;

/** Target stored size for photos (~400 KB). */
export const DOC_TARGET_BYTES = 400 * 1024;

/** Prefix for multi-page image packs (legacy / fallback). Full PDFs stay as data:application/pdf. */
export const S4_PAGES_PREFIX = "s4pages:v1:";

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const rd = new FileReader();
    rd.onload = () => resolve(rd.result);
    rd.onerror = () => reject(new Error("read failed"));
    rd.readAsDataURL(file);
  });
}

function isPdfFile(file) {
  const type = String(file?.type || "");
  const name = String(file?.name || "").toLowerCase();
  return type === "application/pdf" || name.endsWith(".pdf");
}

export function encodePagesPack(pages, meta = {}) {
  const list = (pages || []).filter((p) => String(p || "").startsWith("data:image/"));
  if (!list.length) return "";
  return `${S4_PAGES_PREFIX}${JSON.stringify({ pages: list, ...meta })}`;
}

export function decodePagesPack(raw) {
  const s = String(raw || "");
  if (!s.startsWith(S4_PAGES_PREFIX)) return null;
  try {
    const data = JSON.parse(s.slice(S4_PAGES_PREFIX.length));
    const pages = Array.isArray(data?.pages) ? data.pages.filter((p) => String(p || "").startsWith("data:image/")) : [];
    return pages.length ? { ...data, pages } : null;
  } catch {
    return null;
  }
}

export function isDocPayload(raw) {
  const s = String(raw || "");
  return s.startsWith("data:application/pdf")
    || s.startsWith("data:image/")
    || !!decodePagesPack(s);
}

/**
 * Reads a picked photo or PDF as a stored payload string.
 * Images: JPEG-compressed under DOC_TARGET_BYTES.
 * PDF: kept as full PDF (every page). Never truncated to page 1.
 * `L(bn, en)` picks the error language.
 */
export async function readDocFile(file, L = (b, e) => e) {
  if (!file) return "";
  const type = String(file.type || "");
  if (type.startsWith("image/")) {
    return compressImage(file, { maxSide: 1400, quality: 0.68, maxBytes: DOC_TARGET_BYTES });
  }
  if (!isPdfFile(file)) {
    throw new Error(L("শুধু ছবি বা PDF দেওয়া যাবে", "Only images or PDF files"));
  }
  // Keep the whole PDF so every page remains available (View opens the full document).
  return readAsDataUrl(file);
}

/** Read many files; returns [{ file, fileName }, ...] in pick order. */
export async function readDocFiles(fileList, L = (b, e) => e) {
  const files = [...(fileList || [])].filter(Boolean);
  const out = [];
  for (const file of files) {
    const data = await readDocFile(file, L);
    if (data) out.push({ file: data, fileName: file.name || "" });
  }
  return out;
}

export const readProfilePhoto = (file) => compressImage(file, { maxSide: 360, quality: 0.7, maxBytes: 120 * 1024 });

function openPdfDataUrl(src, title) {
  const bin = atob(String(src).split(",")[1] || "");
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const w = window.open(URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), "_blank");
  if (w) try { w.document.title = title || "Document"; } catch { /* ignore */ }
}

function openImages(pages, title) {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.title = title || "Document";
  w.document.body.style.margin = "0";
  w.document.body.style.background = "#111";
  pages.forEach((src, i) => {
    const img = w.document.createElement("img");
    img.src = src;
    img.alt = `Page ${i + 1}`;
    img.style.cssText = "max-width:100%;display:block;margin:0 auto 12px;background:#fff";
    w.document.body.appendChild(img);
  });
}

/** Opens a stored document (PDF, image, or multi-page pack) in a new window. */
export function openDocFile(d) {
  const src = String(d?.file || "");
  const title = d?.label || "Document";
  const pack = decodePagesPack(src);
  if (pack?.pages?.length) {
    openImages(pack.pages, title);
    return;
  }
  if (src.startsWith("data:application/pdf")) {
    openPdfDataUrl(src, title);
    return;
  }
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(src)) return;
  openImages([src], title);
}

export { dataUrlByteLength };
