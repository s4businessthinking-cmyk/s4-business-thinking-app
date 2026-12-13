// Address Book: customers, suppliers, employees and the shop's own other contacts in one searchable list
// (rules in addressBook.js). Other contacts are added / changed here and saved on the shop record. Print and Excel.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { PM_CSS } from "../product-master/pmStyles";
import { SI_CSS, usePmFitHeight, usePmMobile } from "../sales-invoice/siSkin";
import { offlineList } from "../offline/offlineRepository";
import { rowsOf } from "../inventory/stockFromInvoices";
import { printWithSettings } from "../print/printSettings.js";
import { generateStatementHTML } from "../print/printDesign.js";
import { saveTextFile } from "../utils/saveTextFile.js";
import { saveShopRecord } from "../offline/shopService";
import { logAudit } from "../utils/auditLog.js";
import { CONTACT_KINDS, addressBookCounts, addressBookRows, addressBookTable, filterContacts, normalizeContacts, removeContact, upsertContact } from "./addressBook.js";

const csvCell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const EMPTY = { id: "", name: "", company: "", mobile: "", phone: "", email: "", address: "", note: "" };
const KIND_TEXT = { customer: ["কাস্টমার", "Customer"], vendor: ["সাপ্লায়ার", "Supplier"], employee: ["কর্মচারী", "Employee"], other: ["অন্যান্য", "Other"] };
const FIELDS = [["name", "নাম *", "Name *"], ["company", "প্রতিষ্ঠান / পরিচয়", "Company / role"], ["mobile", "মোবাইল", "Mobile"], ["phone", "ফোন", "Phone"],
  ["email", "ইমেইল", "Email"], ["address", "ঠিকানা", "Address"], ["note", "নোট", "Note"]];

export default function AddressBookScreen({
  lang = "en", shopId, shop, user, profile, customers = [], vendors = [], showVendors = false, showEmployees = false,
  canEdit = false, canPrint = false, shopName = "", toast, onShopUpdated,
}) {
  const bn = lang === "bn";
  const L = (b, e) => (bn ? b : e);
  const [employees, setEmployees] = useState([]);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const mobile = usePmMobile();
  const rootRef = useRef(null);
  const fitH = usePmFitHeight(rootRef, mobile);

  useEffect(() => {
    if (!showEmployees) { setEmployees([]); return undefined; }
    let cancelled = false;
    offlineList("employees").then((res) => { if (!cancelled) setEmployees(rowsOf(res)); }).catch((err) => console.warn("[S4 Address Book] employees load failed", err));
    return () => { cancelled = true; };
  }, [shopId, showEmployees]);

  const contacts = useMemo(() => normalizeContacts(shop?.addressBook), [shop?.addressBook]);
  const rows = useMemo(
    () => addressBookRows({ customers, vendors: showVendors ? vendors : null, employees: showEmployees ? employees : null, contacts, shopId }),
    [customers, vendors, employees, contacts, shopId, showVendors, showEmployees],
  );
  const counts = useMemo(() => addressBookCounts(rows), [rows]);
  const shown = useMemo(() => filterContacts(rows, query, kind), [rows, query, kind]);
  const kinds = CONTACT_KINDS.filter((k) => (k !== "vendor" || showVendors) && (k !== "employee" || showEmployees));
  const kindText = (k) => L(KIND_TEXT[k][0], KIND_TEXT[k][1]);
  const filterLine = [kind ? KIND_TEXT[kind][1] : "All contacts", query.trim() ? `search: ${query.trim()}` : ""].filter(Boolean).join(" - ");

  const saveList = async (list, note) => {
    setBusy(true);
    try {
      const updated = await saveShopRecord(shopId, { addressBook: list }, { ownerUid: shop?.ownerUid || user?.uid, profile, user });
      onShopUpdated?.(updated || { addressBook: list });
      logAudit({ shopId, user, profile, action: "edit", collection: "shops", docId: shopId, docNo: "Address Book", note });
      return true;
    } catch (e) {
      toast?.(e?.message || String(e), "err");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const saveContact = async () => {
    const res = upsertContact(contacts, form);
    if (res.error) { toast?.(res.error === "full" ? L("আর যোগ করা যাবে না (সর্বোচ্চ ৫০০)", "No more can be added (500 at most)") : L("নাম দিন", "Enter the name"), "err"); return; }
    if (await saveList(res.list, `${form.id ? "Contact changed" : "Contact added"}: ${String(form.name).trim()}`)) { setForm(null); toast?.(L("সেভ হয়েছে", "Saved")); }
  };
  const deleteContact = async () => {
    if (!form?.id || !window.confirm(L(`"${form.name}" ঠিকানা বই থেকে মুছবেন?`, `Remove "${form.name}" from the address book?`))) return;
    if (await saveList(removeContact(contacts, form.id), `Contact removed: ${form.name}`)) { setForm(null); toast?.(L("মুছে ফেলা হয়েছে", "Removed")); }
  };

  const print = () => {
    const [cols, ...body] = addressBookTable(shown);
    printWithSettings(generateStatementHTML({ shopName, title: "ADDRESS BOOK", subtitle: filterLine, cols: cols.map((label) => ({ label })), rows: body,
      foot: ["", `${body.length} contact(s)`, "", "", "", "", "", "", "", ""] }), { lang });
  };
  const exportCsv = async () => {
    const text = "﻿" + [["ADDRESS BOOK", filterLine], [], ...addressBookTable(shown)].map((r) => r.map(csvCell).join(",")).join("\r\n");
    try { await saveTextFile("address-book.csv", text); } catch (e) { toast?.(e.message || String(e), "err"); }
  };

  return (
    <div ref={rootRef} className="si-root" style={fitH ? { height: fitH } : undefined}>
      <style>{PM_CSS}</style>
      <style>{SI_CSS}</style>
      <div className="pm-reference-title">
        <strong>{L("ঠিকানা বই", "Address Book")}</strong>
        <span>{shown.length} / {rows.length}</span>
      </div>
      <div className="si-toolbar">
        {canEdit && <button type="button" className="pm-btn pm-btn--primary" onClick={() => setForm({ ...EMPTY })}>+ {L("নতুন কন্টাক্ট", "New contact")}</button>}
        {canPrint && <button type="button" className="pm-btn-secondary" onClick={print} disabled={!shown.length}>{L("প্রিন্ট", "Print")}</button>}
        {canPrint && <button type="button" className="pm-btn-secondary" onClick={exportCsv} disabled={!shown.length}>Excel</button>}
        <span className="si-toolbar-gap" />
        <div className="si-pills">
          <button type="button" className={`pm-btn-secondary${kind === "" ? " is-active" : ""}`} onClick={() => setKind("")}>{L("সব", "All")} ({rows.length})</button>
          {kinds.map((k) => <button key={k} type="button" className={`pm-btn-secondary${kind === k ? " is-active" : ""}`} onClick={() => setKind(k)}>{kindText(k)} ({counts[k]})</button>)}
        </div>
      </div>
      <div className="si-toolbar">
        <input className="pm-input" style={{ flex: 1, minWidth: 200 }} value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search contacts"
          placeholder={L("খুঁজুন: নাম, কোড, মোবাইল, ইমেইল, ঠিকানা...", "Search: name, code, mobile, email, address...")} />
      </div>
      <div className="si-hint" style={{ margin: "0 0 4px" }}>
        {L("কাস্টমার, সাপ্লায়ার আর কর্মচারীর তথ্য তাদের নিজ নিজ মাস্টার থেকে আসে - বদলাতে হলে সেখানে বদলান। 'অন্যান্য' কন্টাক্ট এখানে যোগ / বদল করা যায়।",
          "Customers, suppliers and employees come from their own masters - change them there. 'Other' contacts are added and changed here.")}
      </div>
      <div style={{ overflow: "auto", flex: 1, minHeight: 0 }}>
        <table className="pm-table">
          <thead><tr>
            <th>{L("ধরন", "Type")}</th><th>{L("নাম", "Name")}</th><th>{L("কোড", "Code")}</th><th>{L("প্রতিষ্ঠান / যোগাযোগ", "Company / contact")}</th>
            <th>{L("মোবাইল", "Mobile")}</th><th>{L("ফোন", "Phone")}</th><th>{L("ইমেইল", "Email")}</th><th>{L("ঠিকানা", "Address")}</th><th>{L("নোট", "Note")}</th>
          </tr></thead>
          <tbody>
            {shown.map((r) => {
              const mine = r.kind === "other" && canEdit;
              return (
                <tr key={`${r.kind}:${r.id}`} onClick={mine ? () => setForm({ ...EMPTY, ...contacts.find((c) => c.id === r.id) }) : undefined}
                  style={{ cursor: mine ? "pointer" : "default" }} title={mine ? L("বদলাতে ক্লিক করুন", "Click to change") : undefined}>
                  <td>{kindText(r.kind)}</td><td style={{ fontWeight: 700 }}>{r.name}</td><td>{r.code}</td><td>{r.company}</td>
                  <td>{r.mobile}</td><td>{r.phone}</td><td>{r.email}</td><td style={{ whiteSpace: "normal" }}>{r.address}</td><td style={{ whiteSpace: "normal" }}>{r.note}</td>
                </tr>
              );
            })}
            {!shown.length && <tr><td colSpan={9} className="si-empty">{rows.length ? L("কিছু মেলেনি", "Nothing matches") : L("এখনো কোনো কন্টাক্ট নেই", "No contacts yet")}</td></tr>}
          </tbody>
        </table>
      </div>

      {form && (
        <div className="pm-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setForm(null); }}>
          <div className="pm-window" style={{ maxWidth: mobile ? undefined : 520 }}>
            <div className="pm-window-title">
              <span>{form.id ? L("কন্টাক্ট বদলান", "Change contact") : L("নতুন কন্টাক্ট", "New contact")}</span>
              <button type="button" className="pm-window-close" onClick={() => !busy && setForm(null)}>x</button>
            </div>
            <div className="pm-window-body">
              {FIELDS.map(([key, b, e], i) => (
                <div key={key} className="pm-form-row">
                  <label className="pm-label">{L(b, e)}</label>
                  <input className="pm-input" aria-label={e} autoFocus={i === 0} value={form[key] || ""} disabled={busy}
                    inputMode={key === "mobile" || key === "phone" ? "tel" : key === "email" ? "email" : undefined}
                    onChange={(ev) => setForm((f) => ({ ...f, [key]: ev.target.value }))}
                    onKeyDown={(ev) => { if (ev.key === "Enter" && key === "note") saveContact(); }} />
                </div>
              ))}
            </div>
            <div className="si-actions si-sticky-actions" style={{ background: "transparent" }}>
              {form.id && <button type="button" className="pm-btn-secondary pm-btn--danger" disabled={busy} onClick={deleteContact}>{L("মুছুন", "Remove")}</button>}
              <span className="si-toolbar-gap" />
              <button type="button" className="pm-btn-secondary" disabled={busy} onClick={() => setForm(null)}>{L("বন্ধ", "Close")}</button>
              <button type="button" className="pm-btn pm-btn--primary" disabled={busy} onClick={saveContact}>{busy ? L("সেভ হচ্ছে…", "Saving…") : L("সেভ", "Save")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
