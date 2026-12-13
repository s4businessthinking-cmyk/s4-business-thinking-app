import React, { useEffect, useRef, useState } from "react";
import { PM_CSS, PM_MOBILE_QUERY } from "./pmStyles";
import ProductDetailsForm from "./ProductDetailsForm";
import ManufacturingBomPanel from "./ManufacturingBomPanel.jsx";
import PricingPanel from "./PricingPanel";
import SellingRatesPanel from "./SellingRatesPanel";
import ActionButtonsRow from "./ActionButtonsRow";
import ProductListGrid from "./ProductListGrid";
import NewLookupModal from "./modals/NewLookupModal";
import MoreBarcodesModal from "./modals/MoreBarcodesModal";
import OpeningStockModal from "./modals/OpeningStockModal";
import ReorderLevelModal from "./modals/ReorderLevelModal";
import RackModal from "./modals/RackModal";
import DefaultDiscountModal from "./modals/DefaultDiscountModal";
import SpecificationModal from "./modals/SpecificationModal";
import PhotoModal from "./modals/PhotoModal";
import BarcodePrintModal from "./modals/BarcodePrintModal";
import ImportModal from "./modals/ImportModal";
import GlobalSearchModal from "./modals/GlobalSearchModal";
import AdditionalBarcodeConfirmModal from "./modals/AdditionalBarcodeConfirmModal";
import ClearProductsModal from "./modals/ClearProductsModal";
import { offlineUpsert } from "../offline/offlineRepository";
import { capsSavedText } from "../utils/capsSavedText.js";
import { subscribeShopCollection } from "../offline/realtimeSync";

const DEFAULT_UNIT_RECORDS = [
  ["COUNT", "Number", "Number", "1", "Number"],
  ["COUNT", "Pieces", "Pcs", "1", "Number"],
  ["COUNT", "Set", "Set", "1", "Number"],
  ["COUNT", "Numbers", "Nos", "1", "Number"],
  ["WEIGHT", "Kilogram", "Kg", "1000", "Gram"],
  ["WEIGHT", "Gram", "Gram", "1000", "Milligram"],
  ["WEIGHT", "Milligram", "Milligram", "1", "Milligram"],
  ["VOLUME", "Litre", "Litre", "1000", "Millilitre"],
  ["VOLUME", "Litre", "Ltr", "1000", "Millilitre"],
  ["VOLUME", "Millilitre", "Millilitre", "1", "Millilitre"],
  ["COUNT", "Box", "Box", "1", "Number"],
  ["COUNT", "Pair", "Pair", "2", "Number"],
  ["LENGTH", "Centimetre", "Cm", "10", "Mm"],
  ["LENGTH", "Metre", "Mtr", "100", "Cm"],
  ["LENGTH", "Millimetre", "Mm", "1", "Mm"],
  ["LENGTH", "Feet", "Feet", "12", "Inch"],
  ["LENGTH", "Inch", "Inch", "1", "Inch"],
  ["AREA", "Square Feet", "Sq.Feet", "144", "Sq.Inch"],
  ["AREA", "Square Inch", "Sq.Inch", "1", "Sq.Inch"],
  ["AREA", "Square Metre", "Sq.Metre", "10000", "Sq.Cm"],
  ["AREA", "Square Centimetre", "Sq.Cm", "1", "Sq.Cm"],
  ["COUNT", "Dozen", "Dozen", "12", "Number"],
  ["WEIGHT", "Ton", "Ton", "1000", "Kg"],
].map(([category, name, symbol, factor, equalsUnit], index) => ({
  id: index + 1,
  category,
  name,
  symbol,
  alternateName: "",
  factor,
  equalsUnit,
  printNameInBill: false,
}));

const DEFAULT_CUSTOMER_TYPE_RECORDS = [
  { id: 1, name: "Customer" },
  { id: 2, name: "Wholesale" },
  { id: 3, name: "Retail" },
  { id: 4, name: "Dealer" },
];

function productBarcodes(product) {
  return [
    product?.barcode,
    product?.ean,
    ...(Array.isArray(product?.moreBarcodes) ? product.moreBarcodes : []),
    ...(Array.isArray(product?.unitPrices) ? product.unitPrices.map((row) => row?.barcode) : []),
  ].map((entry) => String(entry || "").trim().toLowerCase()).filter(Boolean);
}

function loadMasterRecords(key, defaults, legacyValues, valueField, definitions = []) {
  let saved = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(parsed)) saved = parsed;
    if (!saved.length && key.includes("-default") === false) {
      const legacyKey = valueField === "symbol" ? "s4-product-master-units" : "s4-product-master-customer-types";
      const legacy = JSON.parse(localStorage.getItem(legacyKey) || "[]");
      if (Array.isArray(legacy)) saved = legacy;
    }
  } catch {
    saved = [];
  }
  const records = (saved.length ? saved : defaults).map((record) => ({ ...record }));
  const seen = new Set(records.map((record) => String(record[valueField] || "").toLowerCase()));
  let id = Math.max(0, ...records.map((record) => Number(record.id) || 0));
  definitions.forEach((definition) => {
    if (!definition || typeof definition !== "object") return;
    const value = String(definition[valueField] || "").trim();
    if (!value) return;
    const index = records.findIndex((record) => String(record[valueField] || "").toLowerCase() === value.toLowerCase());
    if (index >= 0) {
      records[index] = { ...records[index], ...definition, id: records[index].id };
      return;
    }
    id += 1;
    records.push({ ...definition, id });
    seen.add(value.toLowerCase());
  });
  const migrated = legacyValues
    .map((value) => String(value || "").trim())
    .filter((value) => value && !seen.has(value.toLowerCase()))
    .map((value) => {
      seen.add(value.toLowerCase());
      id += 1;
      return valueField === "symbol"
        ? { id, category: "OTHER", name: value, symbol: value, alternateName: "", factor: "1", equalsUnit: "Number", printNameInBill: false }
        : { id, name: value };
    });
  return [...records, ...migrated];
}

export default function ProductMasterScreen({
  shopId,
  products,
  filteredProducts,
  productsLoading,
  companies,
  form,
  upd,
  selectedId,
  canDelete,
  canEdit = true,
  canSeeCost = false,
  saving,
  onNew,
  onSave,
  onDelete,
  onClose,
  onSelectProduct,
  onExport,
  onImportRecords,
  onClearAll,
  onRemoveBlank,
  clearingProducts,
  replacementActive,
  onFinishReplacement,
  productMaintenanceActive,
  onGenerateWeighingFile,
  onPrintBarcodes,
  notify,
  search = "",
  onSearchChange,
  lang = "en",
  vendors = [],
  shop = null,
}) {
  const [activeModal, setActiveModal] = useState(null);
  const mobileQuery = PM_MOBILE_QUERY;
  const [isMobile, setIsMobile] = useState(() => !!window.matchMedia?.(mobileQuery).matches);
  const embeddedSearchRef = useRef(null);
  const formGridRef = useRef(null);
  useEffect(() => {
    const mq = window.matchMedia?.(mobileQuery);
    if (!mq) return undefined;
    const onChange = () => setIsMobile(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  // Mobile shows one section at a time inside a fixed full-screen frame; Search swaps into the same frame.
  const [mobileTab, setMobileTab] = useState("details");
  const openSearch = () => {
    if (!isMobile) {
      setActiveModal("search");
      return;
    }
    setMobileTab("search");
    setTimeout(() => embeddedSearchRef.current?.querySelector("input")?.focus(), 50);
  };
  const selectFromEmbeddedSearch = (product) => {
    onSelectProduct(product);
    setMobileTab("details");
    formGridRef.current?.scrollTo?.(0, 0);
  };
  const startNew = () => {
    onNew();
    if (isMobile) setMobileTab("details");
  };
  const [unitRecords, setUnitRecords] = useState(() => loadMasterRecords(
    `s4-product-master-units-${shopId || "default"}`,
    DEFAULT_UNIT_RECORDS,
    [...(form.customUnits || []), ...products.flatMap((product) => product.customUnits || [])],
    "symbol",
    [...(form.unitDefinitions || []), ...products.flatMap((product) => product.unitDefinitions || [])]
  ));
  const [customerTypeRecords, setCustomerTypeRecords] = useState(() => loadMasterRecords(
    `s4-product-master-customer-types-${shopId || "default"}`,
    DEFAULT_CUSTOMER_TYPE_RECORDS,
    [...(form.customerTypes || []), ...products.flatMap((product) => product.customerTypes || [])],
    "name"
  ));
  const saveRef = useRef(onSave);
  const closeRef = useRef(onClose);
  const modalRef = useRef(activeModal);
  const screenRef = useRef(null);

  const openSearchRef = useRef(openSearch);
  useEffect(() => { openSearchRef.current = openSearch; });
  const canEditRef = useRef(canEdit);
  useEffect(() => { canEditRef.current = canEdit; }, [canEdit]);
  useEffect(() => { saveRef.current = onSave; }, [onSave]);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => { modalRef.current = activeModal; }, [activeModal]);
  useEffect(() => {
    localStorage.setItem(`s4-product-master-units-${shopId || "default"}`, JSON.stringify(unitRecords));
  }, [shopId, unitRecords]);
  useEffect(() => {
    localStorage.setItem(`s4-product-master-customer-types-${shopId || "default"}`, JSON.stringify(customerTypeRecords));
  }, [shopId, customerTypeRecords]);

  // Shop-wide copies of the Unit / Customer Type lists; the newest edit from any device wins.
  const masterStampRef = useRef({ units: 0, customerTypes: 0 });
  useEffect(() => {
    if (!shopId) return undefined;
    const unsub = subscribeShopCollection({
      collectionName: "masterLists",
      shopId,
      onRows: (rows) => (rows || []).forEach((row) => {
        if (!Array.isArray(row?.records) || !row.records.length) return;
        if (row.kind !== "units" && row.kind !== "customerTypes") return;
        const stamp = Date.parse(row.updatedAt) || 0;
        if (stamp <= masterStampRef.current[row.kind]) return;
        masterStampRef.current[row.kind] = stamp;
        const records = row.records.map((record) => ({ ...record }));
        if (row.kind === "units") setUnitRecords(records);
        else setCustomerTypeRecords(records);
      }),
    });
    return () => { try { unsub?.(); } catch { /* ignore */ } };
  }, [shopId]);
  const pushMasterList = (kind, records) => {
    if (!shopId || !canEdit) return;
    const updatedAt = new Date().toISOString();
    masterStampRef.current[kind] = Date.parse(updatedAt);
    offlineUpsert("masterLists", `${shopId}_${kind}`, { shopId, kind, records, updatedAt })
      .then(() => { if (navigator.onLine) window.S4Offline?.syncNow?.().catch(() => {}); })
      .catch((err) => console.warn(`[S4 Master] ${kind} sync failed`, err));
  };

  useEffect(() => {
    const onKey = (e) => {
      const tag = String(e.target?.tagName || "").toLowerCase();
      const typing = tag === "input" || tag === "textarea" || tag === "select" || e.target?.isContentEditable;
      if (e.key === "Escape" && !modalRef.current) {
        e.preventDefault();
        // First Escape only leaves the field, so a stray key press cannot discard unsaved input.
        if (typing) {
          e.target.blur();
          return;
        }
        closeRef.current();
        return;
      }
      if (e.key === "F10") {
        e.preventDefault();
        openSearchRef.current();
        return;
      }
      if (!modalRef.current && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (canEditRef.current) saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const close = () => setActiveModal(null);

  function showDuplicateBarcode(message) {
    notify(`Duplicate Barcode / EAN: ${message}`, "err");
  }

  function validateIdentityCode(field, rawValue) {
    const value = String(rawValue || "").trim();
    if (!value) return true;
    const normalized = value.toLowerCase();
    const otherCurrentValues = [
      ...(field === "barcode" ? [] : [form.barcode]),
      ...(field === "ean" ? [] : [form.ean]),
      ...(Array.isArray(form.moreBarcodes) ? form.moreBarcodes : []),
      ...(Array.isArray(form.unitPrices) ? form.unitPrices.map((row) => row.barcode) : []),
    ].map((entry) => String(entry || "").trim().toLowerCase()).filter(Boolean);

    if (otherCurrentValues.includes(normalized)) {
      showDuplicateBarcode(`The number "${value}" is already entered in this product. The same number cannot be used in Barcode, EAN Code, More Barcodes, or an alternate unit barcode.`);
      return false;
    }

    const owner = products.find((product) => product.id !== selectedId && productBarcodes(product).includes(normalized));
    if (owner) {
      showDuplicateBarcode(`The number "${value}" already belongs to product "${owner.name}".`);
      return false;
    }
    return true;
  }

  function validateSellingRateBarcode(rawValue) {
    const value = String(rawValue || "").trim();
    if (!value) return true;
    const normalized = value.toLowerCase();
    const currentValues = [
      form.barcode,
      form.ean,
      ...(Array.isArray(form.moreBarcodes) ? form.moreBarcodes : []),
      ...(Array.isArray(form.unitPrices) ? form.unitPrices.map((row) => row.barcode) : []),
    ].map((entry) => String(entry || "").trim().toLowerCase()).filter(Boolean);
    if (currentValues.includes(normalized)) {
      showDuplicateBarcode(`The number "${value}" is already entered in this product. The same number cannot be used again as an alternate unit barcode.`);
      return false;
    }
    const owner = products.find((product) => product.id !== selectedId && productBarcodes(product).includes(normalized));
    if (owner) {
      showDuplicateBarcode(`The number "${value}" already belongs to product "${owner.name}".`);
      return false;
    }
    return true;
  }

  function printAlternateUnitBarcodes() {
    const rows = (Array.isArray(form.unitPrices) ? form.unitPrices : [])
      .filter((row) => String(row.barcode || "").trim())
      .map((row) => ({
        id: row.id,
        name: [form.name, row.unit, row.customerType].filter(Boolean).join(" / "),
        barcode: row.barcode,
        mrp: row.mrp || row.vatInclusive || form.mrp || form.vatInclusive || "",
      }));
    if (!rows.length) {
      notify("No alternate unit barcode found to print", "err");
      return;
    }
    onPrintBarcodes(rows);
  }

  // One label per opening-stock unit, capped so a typo like 50000 cannot freeze the print window.
  function printOpeningStockBarcodes() {
    const MAX_LABELS = 1000;
    const labels = [];
    for (const product of filteredProducts) {
      const qty = Math.floor(parseFloat(product.openingStock || 0));
      for (let i = 0; i < qty && labels.length < MAX_LABELS; i += 1) labels.push(product);
      if (labels.length >= MAX_LABELS) break;
    }
    if (!labels.length) {
      notify("No product has an opening stock quantity", "err");
      return;
    }
    if (labels.length >= MAX_LABELS) notify(`Only the first ${MAX_LABELS} labels will be printed`, "err");
    onPrintBarcodes(labels);
  }

  async function clearAndOpenImport() {
    const result = await onClearAll?.();
    if (result?.ok) setActiveModal("import");
  }

  async function closeImport() {
    if (replacementActive) await onFinishReplacement?.();
    close();
  }

  function moveToNextField(event) {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.nativeEvent?.isComposing ||
      !event.target.matches(".pm-nav-control")
    ) return;

    event.preventDefault();
    const controls = [...screenRef.current.querySelectorAll(".pm-nav-control:not(:disabled)")];
    const next = controls[controls.indexOf(event.target) + 1];
    if (!next) {
      event.target.blur();
      return;
    }
    next.focus();
    if (window.matchMedia?.("(pointer: coarse)").matches) {
      next.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  return (
    <div ref={screenRef} className={`pm-root${isMobile ? " pm-mobile-merged" : ""}`} onKeyDown={moveToNextField}>
      <style>{PM_CSS}</style>

      <div className="pm-reference-title">
        <strong>PRODUCT MASTER</strong>
        <span>
          {products.length} products
          {productMaintenanceActive ? " · Replacement lock active" : ""}
          {!canEdit ? " · View only" : ""}
        </span>
      </div>

      <div className="pm-quick-bar">
        <button type="button" className="pm-btn" onClick={startNew} disabled={!canEdit}>New</button>
        <button type="button" className="pm-btn" onClick={onSave} disabled={!canEdit || saving || productMaintenanceActive}>{saving ? "Saving..." : "Save"}</button>
        <button type="button" className={`pm-btn-secondary${mobileTab === "search" ? " is-active" : ""}`} onClick={openSearch}>Search</button>
        <button type="button" className="pm-btn-secondary" onClick={onClose}>Close</button>
      </div>

      {isMobile && mobileTab !== "search" && (
        <div className="pm-mtabs" role="tablist">
          {[["details", "Details"], ["price", "Price"], ["rates", "Unit Rates"], ["options", "More"]].map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={mobileTab === key}
              className={mobileTab === key ? "is-active" : ""} onClick={() => setMobileTab(key)}>
              {label}
            </button>
          ))}
        </div>
      )}

      {isMobile && (
        <div ref={embeddedSearchRef} className="pm-embedded-search-slot" hidden={mobileTab !== "search"}>
          <GlobalSearchModal
            embedded
            active={mobileTab === "search"}
            products={products}
            selectedProductId={selectedId}
            onSelect={selectFromEmbeddedSearch}
            onClose={() => setMobileTab("details")}
          />
        </div>
      )}

      <div ref={formGridRef} className={`pm-reference-grid${isMobile ? ` pm-mtab-${mobileTab}` : ""}`}>
        <div className="pm-reference-left">
          <fieldset className="pm-readonly-wrap" disabled={!canEdit}>
          <ProductDetailsForm
            selectedId={selectedId || ""}
            form={form}
            upd={upd}
            products={products}
            companies={companies}
            masterUnits={unitRecords.map((record) => record.symbol)}
            onOpenMoreBarcodes={() => setActiveModal("confirmMoreBarcodes")}
            onOpenNewUnit={() => setActiveModal("newUnit")}
            onPickSuggestion={onSelectProduct}
            onValidateIdentityCode={validateIdentityCode}
            onOpenSpecification={() => setActiveModal("specification")}
            onOpenPhoto={() => setActiveModal("photo")}
          />
          <ManufacturingBomPanel
            form={form}
            upd={upd}
            products={products}
            finishedProductId={selectedId || ""}
            lang={lang}
            disabled={!canEdit}
          />
          </fieldset>
        </div>

        <div className="pm-reference-middle">
          <fieldset className="pm-readonly-wrap" disabled={!canEdit}>
          <PricingPanel form={form} upd={upd} showCost={canSeeCost} />
          {isMobile && (
            <label className="pm-check pm-mobile-rate-check">
              <input type="checkbox" checked={!!form.multiCustomerRatesEnabled}
                onChange={(e) => {
                  upd("multiCustomerRatesEnabled", e.target.checked);
                  upd("multiCustomerRatesChosen", true);
                }} />
              Enable Selling rate settings for multiple customer types
            </label>
          )}
          <SellingRatesPanel
            form={form}
            upd={upd}
            notify={notify}
            masterUnits={unitRecords.map((record) => record.symbol)}
            masterCustomerTypes={customerTypeRecords.map((record) => record.name)}
            onOpenNewUnit={() => setActiveModal("newUnit")}
            onOpenNewCustomerType={() => setActiveModal("newCustomerType")}
            onPrintAlternateBarcode={onPrintBarcodes ? printAlternateUnitBarcodes : undefined}
            validateBarcode={validateSellingRateBarcode}
            enabled={!!form.multiCustomerRatesEnabled}
          />
          </fieldset>
        </div>

        <div className="pm-reference-right">
          <ProductListGrid
            search={search}
            onSearchChange={onSearchChange}
            rows={filteredProducts}
            selectedId={selectedId}
            onSelect={onSelectProduct}
            loading={productsLoading}
          />
        </div>

        <ActionButtonsRow
          form={form}
          upd={upd}
          canDelete={canDelete}
          canEdit={canEdit}
          hasProduct={!!selectedId}
          busy={saving}
          productMaintenanceActive={productMaintenanceActive}
          onNew={startNew}
          onSave={onSave}
          onDelete={onDelete}
          onClose={onClose}
          onPrintBarcode={onPrintBarcodes ? () => setActiveModal("printBarcode") : undefined}
          onSearch={openSearch}
          onDefaultDiscount={() => setActiveModal("defaultDiscount")}
          onSetReorderLevel={() => setActiveModal("reorderLevel")}
          onSetRack={() => setActiveModal("rack")}
          onImport={() => setActiveModal("import")}
          onExport={onExport}
          onClearAndImport={() => setActiveModal("clearProducts")}
          canClearAll={canDelete}
          onRemoveBlank={onRemoveBlank}
          onSpecification={() => setActiveModal("specification")}
          onPhotoSetting={() => setActiveModal("photo")}
          onOpeningStockEntry={() => setActiveModal("openingStock")}
          onPrintOpeningStockBarcodes={onPrintBarcodes ? printOpeningStockBarcodes : undefined}
          onGenerateWeighingFile={onGenerateWeighingFile}
        />
      </div>

      {activeModal === "newUnit" && (
        <NewLookupModal
          isUnit
          records={unitRecords}
          notify={notify}
          onClose={close}
          onRecordsChange={(records) => {
            const capped = capsSavedText(records);
            setUnitRecords(capped);
            pushMasterList("units", capped);
            upd("customUnits", capped.map((record) => record.symbol));
            upd("unitDefinitions", capped);
          }}
        />
      )}
      {activeModal === "newCustomerType" && (
        <NewLookupModal
          records={customerTypeRecords}
          notify={notify}
          onClose={close}
          onRecordsChange={(records) => {
            const capped = capsSavedText(records);
            setCustomerTypeRecords(capped);
            pushMasterList("customerTypes", capped);
            upd("customerTypes", capped.map((record) => record.name));
          }}
        />
      )}
      {activeModal === "confirmMoreBarcodes" && (
        <AdditionalBarcodeConfirmModal
          onClose={close}
          onYes={() => setActiveModal("moreBarcodes")}
        />
      )}
      {activeModal === "moreBarcodes" && (
        <MoreBarcodesModal
          form={form}
          products={products}
          currentProductId={selectedId}
          upd={upd}
          notify={notify}
          onDuplicate={showDuplicateBarcode}
          onClose={close}
        />
      )}
      {activeModal === "openingStock" && <OpeningStockModal form={form} upd={upd} notify={notify} onClose={close} />}
      {activeModal === "reorderLevel" && <ReorderLevelModal form={form} upd={upd} notify={notify} onClose={close} lang={lang} vendors={vendors} shop={shop} />}
      {activeModal === "rack" && <RackModal form={form} upd={upd} notify={notify} onClose={close} />}
      {activeModal === "defaultDiscount" && <DefaultDiscountModal form={form} upd={upd} notify={notify} onClose={close} />}
      {activeModal === "specification" && <SpecificationModal form={form} upd={upd} notify={notify} onClose={close} />}
      {activeModal === "photo" && <PhotoModal form={form} upd={upd} notify={notify} onClose={close} />}
      {activeModal === "printBarcode" && (
        <BarcodePrintModal
          productName={form.name}
          barcode={form.barcode || form.ean || form.code || ""}
          mrp={form.mrp || form.vatInclusive || ""}
          notify={notify}
          onClose={close}
        />
      )}
      {activeModal === "clearProducts" && (
        <ClearProductsModal
          productCount={products.length}
          busy={clearingProducts}
          onClear={clearAndOpenImport}
          onClose={close}
        />
      )}
      {activeModal === "import" && (
        <ImportModal
          onImport={onImportRecords}
          notify={notify}
          replacementMode={replacementActive}
          products={products}
          onClose={closeImport}
        />
      )}
      {activeModal === "search" && !isMobile && (
        <GlobalSearchModal
          products={products}
          showCost={canSeeCost}
          onSelect={onSelectProduct}
          onClose={close}
        />
      )}
    </div>
  );
}
