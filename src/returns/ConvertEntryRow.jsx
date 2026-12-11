import React, { useEffect, useRef, useState } from "react";
import { ProductNameLookup, ProductCodeLookup } from "../sales-invoice/ProductLookupInputs.jsx";
import { btn, inp, lbl } from "../sales-invoice/SalesInvoiceDesktopForm.jsx";
import { docEntryGrid, docEntryRow, docProductStrip } from "../sales-invoice/docDesktopLayout.js";
import { findExactProductMatch } from "../utils/productSearch.js";
import GlobalSearchModal from "../product-master/modals/GlobalSearchModal";
import { PM_CSS } from "../product-master/pmStyles";

const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const fq = (v) => String(parseFloat(n2(v).toFixed(4)));
const fm = (v) => n2(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const idCode = (p) => p?.code || p?.barcode || p?.ean || "";

// One product entry row for the Loosening / Bundling window: Product Name, Code / Barcode and Qty are separate boxes
// (the same boxes Sales and Purchase use), then Add. A scanned barcode or a picked name fills the others in.
export default function ConvertEntryRow({ products, qtyLabel, qtyDefault = "", suggestQty, addLabel, stockOf, onCommit, onError, onProbe, showCost = false, autoFocus = false, lang = "en" }) {
  const bn = lang === "bn";
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [qty, setQty] = useState(qtyDefault);
  const [product, setProduct] = useState(null);
  const [choices, setChoices] = useState(null);
  const [codeOpen, setCodeOpen] = useState(0);
  const [searchSeed, setSearchSeed] = useState(null); // null = F10 search closed; {} = open blank; else seeded fields
  const nameRef = useRef(null);
  const codeRef = useRef(null);
  const qtyRef = useRef(null);
  useEffect(() => { if (autoFocus) nameRef.current?.focus(); }, [autoFocus]);

  const reset = () => { setName(""); setCode(""); setQty(qtyDefault); setProduct(null); setChoices(null); };
  const choose = (p) => {
    setProduct(p); setName(p.name || ""); setCode(idCode(p)); setChoices(null);
    setQty(suggestQty ? String(suggestQty(p) ?? qtyDefault) : qtyDefault);
    setTimeout(() => qtyRef.current?.focus(), 0);
  };
  const pickName = (_name, items) => {
    if (items.length === 1) { choose(items[0]); return; }
    setProduct(null); setChoices(items); setCode(""); setCodeOpen((s) => s + 1);
    setTimeout(() => codeRef.current?.focus(), 0);
  };
  const exactLookup = () => {
    const p = findExactProductMatch(products, { code });
    if (!p) return false;
    choose(p);
    return true;
  };
  const commit = () => {
    if (!product) { onError?.(bn ? "আগে একটা পণ্য বাছুন (নাম বা কোড/বারকোড)" : "Pick a product first (name or code / barcode)"); return; }
    onCommit(product, String(qty ?? "").trim());
    reset();
    setTimeout(() => nameRef.current?.focus(), 0);
  };
  // Tells the screen which product is being looked at so its stock gets loaded for the strip below.
  useEffect(() => { onProbe?.(product?.id || ""); }, [product?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // F10: the same Search Product window Sales and Purchase open, seeded with what is typed so far.
  const openSearch = () => {
    const seed = {};
    if (!product && name.trim()) seed.productName = name.trim();
    if (!product && code.trim()) seed.productCode = code.trim();
    setSearchSeed(seed);
  };
  const stock = product && stockOf ? stockOf(product.id) : undefined;

  return (
    <div style={docEntryRow} onKeyDown={(e) => { if (e.key === "F10") { e.preventDefault(); openSearch(); } }}>
      <div style={docEntryGrid("minmax(180px,2fr) minmax(150px,1.4fr) 90px 80px 100px 100px auto")}>
        <div>
          <div style={lbl}>{bn ? "পণ্যের নাম" : "Product Name"}{" "}
            <button type="button" onClick={openSearch} title={bn ? "প্রোডাক্ট সার্চ" : "Search Product"}
              style={{ background: "none", border: "none", padding: 0, color: "#1d4ed8", fontWeight: 700, fontSize: 12, cursor: "pointer", textDecoration: "underline", fontFamily: "inherit" }}>(F10)</button>
          </div>
          <ProductNameLookup products={products} value={name} inputRef={nameRef} style={inp({ fontWeight: 700 })}
            onChange={(v) => { setChoices(null); setProduct(null); setName(v); }}
            onPickName={pickName}
            onEnterClosed={() => (product ? qtyRef : codeRef).current?.focus()} />
        </div>
        <div>
          <div style={lbl}>Code / Barcode</div>
          <ProductCodeLookup products={products} value={code} inputRef={codeRef} openSignal={codeOpen} choices={choices}
            placeholder={bn ? "স্ক্যান করুন + Enter" : "Scan + Enter"} style={inp()} selectedProduct={product}
            onChange={(v) => { setCode(v); if (product && v !== idCode(product)) setProduct(null); }}
            onPick={choose} onExactLookup={exactLookup}
            onEnterEmpty={() => (product ? qtyRef : nameRef).current?.focus()}
            onNotFound={() => onError?.(bn ? "এই Code/Barcode-এর কোনো পণ্য পাওয়া যায়নি" : "No product found for this code/barcode")} />
        </div>
        <div>
          <div style={lbl}>{qtyLabel}</div>
          <input ref={qtyRef} style={inp({ textAlign: "right", fontWeight: 700 })} inputMode="decimal" value={qty}
            onChange={(e) => setQty(e.target.value)} onFocus={(e) => e.target.select()}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }} />
        </div>
        <div>
          <div style={lbl}>{bn ? "একক" : "Unit"}</div>
          <input readOnly tabIndex={-1} style={inp({ background: "#eef2f7" })} value={product?.unit || ""} title={bn ? "পণ্যের নিজের একক" : "The product's own unit"} />
        </div>
        <div>
          <div style={lbl}>{bn ? "রেট" : "Rate"} <span style={{ color: "#1d4ed8" }}>[Incl]</span></div>
          <input readOnly tabIndex={-1} style={inp({ textAlign: "right", background: "#eef2f7" })} value={product ? fm(product.vatInclusive) : ""} />
        </div>
        <div>
          <div style={lbl}>MRP</div>
          <input readOnly tabIndex={-1} style={inp({ textAlign: "right", background: "#eef2f7" })} value={product ? fm(product.mrp) : ""} />
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          <button type="button" onClick={commit} style={btn("#2c5aa0", "#fff", { height: 26 })}>{addLabel}</button>
        </div>
      </div>
      <div style={docProductStrip}>
        {product ? (
          <>
            <span>{bn ? "স্টক" : "Stock"}: <span style={{ color: "#1e3a8a" }}>{stock == null ? "…" : `${fq(stock)} ${product.unit || ""}`}</span></span>
            {product.brand && <span>{bn ? "ব্র্যান্ড" : "Brand"}: {product.brand}</span>}
          </>
        ) : (
          <span style={{ color: "#4b5f86", fontWeight: 600 }}>
            {bn ? "নাম লিখুন বা বারকোড স্ক্যান করুন - পণ্য বাছলে স্টক ও দাম এখানে দেখাবে" : "Type a name or scan a barcode - stock and prices show here"}
          </span>
        )}
      </div>
      {searchSeed !== null && (
        <div data-si-modal-open="">
          <style>{PM_CSS}</style>
          <GlobalSearchModal products={products} showCost={showCost}
            initialFields={Object.keys(searchSeed).length ? searchSeed : null}
            rowTitle={bn ? "Double-click বা Enter চাপলে বেছে নেওয়া হবে" : "Double-click or press Enter to select"}
            onSelect={(p) => choose(p)}
            onClose={() => { setSearchSeed(null); setTimeout(() => { if (document.activeElement === document.body) nameRef.current?.focus(); }, 120); }} />
        </div>
      )}
    </div>
  );
}
