import { nameSuggestions } from "./nameSuggestions.js";
import React, { useMemo, useState } from "react";
import { specsInline } from "./productSpecs";

const BASE_UNITS = ["Number", "Pcs", "Set", "Nos", "Kg", "Litre", "Ltr", "Box", "Pair", "Cm", "Mtr"];

export default function ProductDetailsForm({
  form,
  upd,
  products,
  companies,
  masterUnits,
  onOpenMoreBarcodes,
  onOpenNewUnit,
  onPickSuggestion,
  selectedId = "",
  onValidateIdentityCode,
  onOpenSpecification,
  onOpenPhoto,
}) {
  const [lang, setLang] = useState("EN");
  const [photoOpen, setPhotoOpen] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const distinct = (values) => [...new Set(values.filter(Boolean).map(String))].sort();
  const productGroups = useMemo(() => distinct(products.map((p) => p.productGroup)), [products]);
  const companyOptions = useMemo(
    () => distinct([...companies.map((c) => c.name), ...products.map((p) => p.company || p.brand)]),
    [products, companies]
  );
  const categories = useMemo(() => distinct(products.map((p) => p.category)), [products]);
  const subCategories = useMemo(
    () => distinct(products.filter((p) => !form.category || p.category === form.category).map((p) => p.subcategory)),
    [products, form.category]
  );
  const units = useMemo(
    () => distinct([...(masterUnits?.length ? masterUnits : BASE_UNITS), ...(form.customUnits || [])]),
    [masterUnits, form.customUnits]
  );

  // Products already in the list with this text in their name (nameSuggestions.js) - never the one open in the form
  const suggestions = useMemo(() => nameSuggestions(products, form.name, selectedId), [products, form.name, selectedId]);

  const selectOptions = (id, values) => (
    <datalist id={id}>{values.map((v) => <option key={v} value={v} />)}</datalist>
  );

  return (
    <fieldset className="pm-panel pm-details-panel">
      <legend className="pm-panel-legend">Product Details</legend>
      <div className="pm-details-body">
        <div className="pm-form-row" style={{ position: "relative" }}>
          <label className="pm-label">Product Name</label>
          <input
            className="pm-input pm-nav-control"
            enterKeyHint="next"
            value={form.name || ""}
            onChange={(e) => { upd("name", e.target.value); setShowSuggestions(true); }}
            onFocus={() => setShowSuggestions(true)}
            onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
          />
        </div>
        {/* A strip under the name, in the flow of the form: it never lies over the Code box, so a click meant for
            Code cannot open another product by accident. */}
        {showSuggestions && suggestions.length > 0 && (
          <div className="pm-suggest" role="listbox" aria-label="Products already in the list">
            <div className="pm-suggest-head">Already in the list - click one to open it, or keep typing for a new product:</div>
            {suggestions.map((p) => (
              <button key={p.id} type="button" role="option" aria-selected="false" title={`Open ${p.name}`}
                onMouseDown={() => { onPickSuggestion(p); setShowSuggestions(false); }}>
                {p.name}{p.code ? ` (${p.code})` : ""}
              </button>
            ))}
          </div>
        )}

        <div className="pm-form-row">
          <label className="pm-label">Code / Model</label>
          <input className="pm-input pm-nav-control" enterKeyHint="next" value={form.code || ""} onChange={(e) => upd("code", e.target.value)} />
        </div>

        <div className="pm-form-row pm-barcode-row">
          <label className="pm-label">Barcode</label>
          <input
            className="pm-input pm-nav-control"
            enterKeyHint="next"
            value={form.barcode || ""}
            onChange={(e) => upd("barcode", e.target.value)}
            onBlur={() => onValidateIdentityCode("barcode", form.barcode)}
          />
          <div className="pm-barcode-checks">
            <label className="pm-check">
              <input type="checkbox" checked={!!form.weightBarcode} onChange={(e) => upd("weightBarcode", e.target.checked)} />
              Weight Barcode
            </label>
            <label className="pm-check">
              <input type="checkbox" checked={!!form.rateBarcode} onChange={(e) => upd("rateBarcode", e.target.checked)} />
              Rate Barcode
            </label>
            <label className="pm-check" title="Bills ask for one serial / IMEI per unit when the owner requires it (Serial / IMEI page)">
              <input type="checkbox" checked={!!form.trackSerial} onChange={(e) => upd("trackSerial", e.target.checked)} />
              Serial / IMEI
            </label>
          </div>
        </div>

        <div className="pm-form-row pm-ean-row">
          <label className="pm-label">EAN Code</label>
          <input
            className="pm-input pm-nav-control"
            enterKeyHint="next"
            value={form.ean || ""}
            onChange={(e) => upd("ean", e.target.value)}
            onBlur={() => onValidateIdentityCode("ean", form.ean)}
          />
          <button type="button" className="pm-btn-secondary" onClick={onOpenMoreBarcodes}>
            More Barcodes...
          </button>
        </div>

        <div className="pm-form-row">
          <label className="pm-label">Product Group</label>
          <input
            className="pm-input pm-nav-control"
            enterKeyHint="next"
            list="pm-group-options"
            value={form.productGroup || ""}
            onChange={(e) => upd("productGroup", e.target.value)}
          />
          {selectOptions("pm-group-options", productGroups)}
        </div>

        <div className="pm-form-row">
          <label className="pm-label">Company</label>
          <input
            className="pm-input pm-nav-control"
            enterKeyHint="next"
            list="pm-company-options"
            value={form.company || form.brand || ""}
            onChange={(e) => { upd("company", e.target.value); upd("brand", e.target.value); }}
          />
          {selectOptions("pm-company-options", companyOptions)}
        </div>

        <div className="pm-form-row">
          <label className="pm-label">Category</label>
          <input className="pm-input pm-nav-control" enterKeyHint="next" list="pm-category-options" value={form.category || ""}
            onChange={(e) => { upd("category", e.target.value); upd("subcategory", ""); }} />
          {selectOptions("pm-category-options", categories)}
        </div>

        <div className="pm-form-row">
          <label className="pm-label">Sub Category</label>
          <input className="pm-input pm-nav-control" enterKeyHint="next" list="pm-subcategory-options" value={form.subcategory || ""}
            onChange={(e) => upd("subcategory", e.target.value)} />
          {selectOptions("pm-subcategory-options", subCategories)}
        </div>

        <div className="pm-form-row">
          <label className="pm-label">Commodity<br />Code</label>
          <input className="pm-input pm-nav-control" enterKeyHint="next" value={form.commodityCode || ""} onChange={(e) => upd("commodityCode", e.target.value)} />
        </div>

        <div className="pm-form-row">
          <label className="pm-label">Description</label>
          <input className="pm-input pm-nav-control" enterKeyHint="next" value={form.description || ""} onChange={(e) => upd("description", e.target.value)} />
        </div>

        <div className="pm-form-row pm-unit-row">
          <label className="pm-label">Specification</label>
          <input
            className="pm-input"
            readOnly
            value={specsInline(form)}
            title={specsInline(form)}
            placeholder="No specification — click to add"
            onClick={onOpenSpecification}
            style={{ cursor: "pointer", color: "#0b3a7a", fontWeight: 600 }}
          />
          <label className="pm-check" title="Show this specification in Sales when the product is selected">
            <input type="checkbox" checked={!!form.specShowInSales} onChange={(e) => upd("specShowInSales", e.target.checked)} />
            Show in Sales
          </label>
        </div>

        <div className="pm-form-row pm-unit-row">
          <label className="pm-label">Photo</label>
          <div className="pm-photo-thumb">
            {form.photoUrl ? (
              <img src={form.photoUrl} alt={form.name || "Product"} title="Click to enlarge" onClick={() => setPhotoOpen(true)} />
            ) : (
              <span onClick={onOpenPhoto}>No photo — click to add</span>
            )}
          </div>
          <button type="button" className="pm-btn-secondary" onClick={onOpenPhoto}>{form.photoUrl ? "Change Photo" : "Add Photo"}</button>
        </div>
        {photoOpen && form.photoUrl && (
          <div className="pm-photo-viewer" onMouseDown={() => setPhotoOpen(false)}>
            <img src={form.photoUrl} alt={form.name || "Product"} />
            <span>{form.name} — click anywhere to close</span>
          </div>
        )}

        <div className="pm-form-row pm-unit-row">
          <label className="pm-label">Base Unit</label>
          <select className="pm-input pm-nav-control" value={form.unit || "Pcs"} onChange={(e) => upd("unit", e.target.value)}>
            {units.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
          <button type="button" className="pm-btn-secondary" onClick={onOpenNewUnit}>Create New Unit</button>
        </div>

        <div className="pm-form-row">
          <label className="pm-label">Product Type</label>
          <select className="pm-input pm-nav-control" value={form.productType || "Goods"} onChange={(e) => upd("productType", e.target.value)}>
            <option value="Goods">Goods</option>
            <option value="Service">Service</option>
          </select>
        </div>

        <div className="pm-form-row pm-arabic-row">
          <label className="pm-label">Arabic Name</label>
          <input
            className="pm-input pm-nav-control"
            enterKeyHint="done"
            dir={lang === "AR" ? "rtl" : "ltr"}
            value={form.arabicName || ""}
            onChange={(e) => upd("arabicName", e.target.value)}
          />
          <button type="button" className="pm-lang-btn" onClick={() => setLang(lang === "EN" ? "AR" : "EN")}>
            {lang}
          </button>
        </div>
      </div>
    </fieldset>
  );
}
