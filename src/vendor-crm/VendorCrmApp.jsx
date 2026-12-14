import React, { useEffect, useMemo, useState } from "react";
import {
  createLead,
  deleteLead,
  fetchLicenseDryRun,
  fetchLicenseEvents,
  fetchShopDevices,
  issueLeadLicense,
  listLeads,
  readAdminToken,
  setLicenseStatus,
  updateLead,
  writeAdminToken,
} from "./api.js";
import {
  PAYMENTS,
  PLANS,
  STAGES,
  emptyLead,
  formatAed,
  formatDaysLeft,
  formatDevices,
  formatLicenseRef,
  formatPlanGiven,
  formatShortDate,
  paymentLabel,
  stageLabel,
} from "./constants.js";
import "./vendorCrm.css";

function toDateInput(iso) {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  return new Date(t).toISOString().slice(0, 10);
}

function fromDateInput(value) {
  if (!value) return "";
  return new Date(`${value}T09:00:00.000Z`).toISOString();
}

function Gate({ onUnlock }) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await listLeads(token.trim());
      writeAdminToken(token.trim());
      onUnlock(token.trim());
    } catch (err) {
      setError(err?.message || "Could not sign in with that admin token.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="vcr-gate">
      <form className="vcr-gate-inner" onSubmit={submit}>
        <p className="vcr-brand">S4 Business Thinking</p>
        <h1 className="vcr-title">Vendor desk</h1>
        <p className="vcr-sub">
          Internal pipeline for S4 sales. Operator token only — not the shop ERP login.
        </p>
        {error ? <p className="vcr-error">{error}</p> : null}
        <div className="vcr-field">
          <label htmlFor="vcr-token">Admin token</label>
          <input
            id="vcr-token"
            className="vcr-mono"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="From /etc/s4erp/admin-token.txt"
            required
          />
        </div>
        <button className="vcr-btn" type="submit" disabled={busy || !token.trim()}>
          {busy ? "Checking…" : "Open desk"}
        </button>
      </form>
    </div>
  );
}

function ShopDevicesPanel({ shop, onClose, onPickDevice }) {
  if (!shop) return null;
  return (
    <div className="vcr-shop-overlay" role="dialog" aria-modal="true">
      <div className="vcr-shop-panel">
        <div className="vcr-shop-panel-head">
          <div>
            <p className="vcr-muted" style={{ margin: 0 }}>
              Shop device list
            </p>
            <h2 style={{ margin: "4px 0 0" }}>{shop.companyName || shop.shopId}</h2>
            <p className="vcr-muted" style={{ margin: "6px 0 0" }}>
              Shop ID: <span className="vcr-mono">{shop.shopId}</span>
              {shop.phone ? ` · Mobile: ${shop.phone}` : ""}
              {` · ${shop.deviceCount || 0} device(s)`}
            </p>
          </div>
          <button className="vcr-btn secondary" type="button" onClick={onClose}>
            Close
          </button>
        </div>
        {!shop.devices?.length ? (
          <div className="vcr-empty">Ei shop e ekhono PC/mobile sync hoy nai.</div>
        ) : (
          <div className="vcr-shop-device-table-wrap">
            <table className="vcr-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Type</th>
                  <th>Device ID</th>
                  <th>Fingerprint</th>
                  <th>License ID</th>
                  <th>Key</th>
                  <th>Plan / expires</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {shop.devices.map((d, idx) => (
                  <tr
                    key={`${d.deviceId}-${d.deviceFingerprint}-${idx}`}
                    onClick={() => onPickDevice?.(d)}
                    style={{ cursor: onPickDevice ? "pointer" : undefined }}
                  >
                    <td>{idx + 1}</td>
                    <td>
                      <span className="vcr-pill">{d.platformHint === "mobile" ? "Mobile" : "PC"}</span>
                    </td>
                    <td className="vcr-mono vcr-break">{d.deviceId || "—"}</td>
                    <td className="vcr-mono vcr-break">{d.deviceFingerprint || "—"}</td>
                    <td className="vcr-mono vcr-muted">{d.licenseId ? String(d.licenseId).slice(0, 18) : "—"}</td>
                    <td className="vcr-mono vcr-muted">
                      {d.licenseKey ? `${String(d.licenseKey).slice(0, 16)}…` : "—"}
                    </td>
                    <td>
                      <div>{d.plan || "—"}</div>
                      <div className="vcr-muted">{formatShortDate(d.expiresAt)}</div>
                    </td>
                    <td>
                      <span className={`vcr-pill ${d.kind === "trial" ? "" : "won"}`}>
                        {d.kind === "trial" ? "Trial" : d.status || "licensed"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="vcr-muted" style={{ marginTop: 12, fontSize: 12 }}>
          1 device = 1 alada key. Notun PC/mobile add korte oi device select kore lead window e Issue korun.
        </p>
      </div>
    </div>
  );
}

const LICENSE_STATUS_PILL = { active: "won", suspended: "partial", revoked: "lost" };

const LICENSE_ACTIONS = [
  { action: "suspend", label: "Suspend", allowedFrom: ["active"] },
  { action: "reactivate", label: "Reactivate", allowedFrom: ["suspended"] },
  { action: "revoke", label: "Revoke", allowedFrom: ["active", "suspended"], danger: true },
];

/** Server-side suspend / reactivate / revoke for one licenseId, with its audit trail. */
function LicenseControl({ token, licenseId, onChanged }) {
  const [status, setStatus] = useState("");
  const [events, setEvents] = useState([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setStatus("");
    setEvents([]);
    setError("");
    setReason("");
    if (!licenseId) return undefined;
    fetchLicenseEvents(token, licenseId)
      .then((res) => {
        if (cancelled) return;
        setStatus(res.licenseStatus || "active");
        setEvents(Array.isArray(res.events) ? res.events : []);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Could not load license status");
      });
    return () => {
      cancelled = true;
    };
  }, [token, licenseId]);

  const run = async ({ action, label, danger }) => {
    const why = reason.trim();
    if (!why) {
      setError("Write the reason first. It is saved in the license history.");
      return;
    }
    if (danger && !window.confirm(`${label} license ${licenseId}? This cannot be undone.`)) return;
    setBusy(true);
    setError("");
    try {
      const res = await setLicenseStatus(token, { licenseId, action, reason: why });
      setStatus(res.licenseStatus);
      setReason("");
      const fresh = await fetchLicenseEvents(token, licenseId);
      setEvents(Array.isArray(fresh.events) ? fresh.events : []);
      onChanged?.();
    } catch (err) {
      setError(err.message || `${label} failed`);
    } finally {
      setBusy(false);
    }
  };

  if (!licenseId) return null;
  return (
    <div className="vcr-license">
      <h3>License control</h3>
      <ul>
        <li>
          <span className="vcr-mono">{licenseId}</span>
          {status ? <span className={`vcr-pill ${LICENSE_STATUS_PILL[status] || ""}`}>{status}</span> : null}
        </li>
      </ul>
      {status && status !== "revoked" ? (
        <>
          <div className="vcr-field full" style={{ marginTop: 10 }}>
            <label>Reason (saved in history)</label>
            <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="vcr-top-actions" style={{ marginTop: 8 }}>
            {LICENSE_ACTIONS.filter((a) => a.allowedFrom.includes(status)).map((a) => (
              <button
                key={a.action}
                type="button"
                className={`vcr-btn ${a.danger ? "danger" : "secondary"}`}
                disabled={busy}
                onClick={() => run(a)}
              >
                {a.label}
              </button>
            ))}
          </div>
          <p className="vcr-muted" style={{ fontSize: 12 }}>
            Suspend or revoke stops server sync for this shop when license enforce is on. Offline use continues until the
            signed key expires.
          </p>
        </>
      ) : null}
      {status === "revoked" ? <p className="vcr-muted">Revoked licenses cannot be reactivated. Issue a new key.</p> : null}
      {error ? <p className="vcr-error">{error}</p> : null}
      {events.length ? (
        <ul style={{ marginTop: 10 }}>
          {events.map((e) => (
            <li key={e.id}>
              <span>
                {e.eventType}
                {e.detail?.reason ? <span className="vcr-muted"> {e.detail.reason}</span> : null}
              </span>
              <span className="vcr-muted">{formatShortDate(e.createdAt)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function LeadDetailWindow({
  open,
  draft,
  setDraft,
  onClose,
  onSave,
  onDelete,
  onIssue,
  onRenew,
  onOpenShopDevices,
  busy,
  isNew,
  signingConfigured,
  issuedKey,
  licenseShops,
  error,
  notice,
  token,
  onLicenseChanged,
}) {
  if (!open || !draft) return null;
  return (
    <div className="vcr-shop-overlay" role="dialog" aria-modal="true">
      <div className="vcr-lead-panel">
        <div className="vcr-shop-panel-head">
          <div>
            <p className="vcr-muted" style={{ margin: 0 }}>
              {isNew ? "New lead" : "Lead detail"}
            </p>
            <h2 style={{ margin: "4px 0 0" }}>{isNew ? "Create shop opportunity" : draft.companyName || "Lead"}</h2>
            <p className="vcr-muted" style={{ margin: "6px 0 0" }}>
              {isNew
                ? "Capture the shop before the first call."
                : `Updated ${formatShortDate(draft.updatedAt)}`}
            </p>
          </div>
          <div className="vcr-top-actions">
            {!isNew && draft.shopId ? (
              <button className="vcr-btn secondary" type="button" disabled={busy} onClick={onOpenShopDevices}>
                Shop device list
              </button>
            ) : null}
            <button className="vcr-btn secondary" type="button" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        {error ? <p className="vcr-error">{error}</p> : null}
        {notice ? <p className="vcr-notice">{notice}</p> : null}
        <LeadEditor
          draft={draft}
          setDraft={setDraft}
          onSave={onSave}
          onDelete={onDelete}
          onIssue={onIssue}
          onRenew={onRenew}
          busy={busy}
          isNew={isNew}
          signingConfigured={signingConfigured}
          issuedKey={issuedKey}
        />
        <div className="vcr-license">
          <h3>Live shop entitlement</h3>
          {!licenseShops?.length ? (
            <p className="vcr-muted">No shop entitlement snapshot yet.</p>
          ) : (
            <ul>
              {licenseShops.map((shop) => (
                <li key={shop.shopId}>
                  <span>{shop.companyName || shop.shopId}</span>
                  <span className={`vcr-pill ${shop.category === "entitled" ? "won" : "unpaid"}`}>
                    {shop.category}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {!isNew && draft.licenseId ? (
          <LicenseControl token={token} licenseId={draft.licenseId} onChanged={onLicenseChanged} />
        ) : null}
      </div>
    </div>
  );
}

function LeadEditor({
  draft,
  setDraft,
  onSave,
  onDelete,
  onIssue,
  onRenew,
  busy,
  isNew,
  signingConfigured,
  issuedKey,
}) {
  const set = (key, value) => setDraft((prev) => ({ ...prev, [key]: value }));
  const hasKey = Boolean(draft.licenseKey && draft.licenseId);
  const held = draft.licenseStatus === "suspended" || draft.licenseStatus === "revoked";
  const canRenew = hasKey && !held && draft.licenseStatus !== "lifetime";

  return (
    <>
      <div className="vcr-side-grid">
        <div className="vcr-field full">
          <label>Company</label>
          <input value={draft.companyName || ""} onChange={(e) => set("companyName", e.target.value)} />
        </div>
        <div className="vcr-field">
          <label>Contact</label>
          <input value={draft.contactName || ""} onChange={(e) => set("contactName", e.target.value)} />
        </div>
        <div className="vcr-field">
          <label>Mobile (required for key)</label>
          <input value={draft.phone || ""} onChange={(e) => set("phone", e.target.value)} />
        </div>
        <div className="vcr-field">
          <label>Email</label>
          <input value={draft.email || ""} onChange={(e) => set("email", e.target.value)} />
        </div>
        <div className="vcr-field">
          <label>Source</label>
          <input value={draft.source || ""} onChange={(e) => set("source", e.target.value)} placeholder="WhatsApp / visit / referral" />
        </div>
        <div className="vcr-field">
          <label>Stage</label>
          <select value={draft.stage || "inquiry"} onChange={(e) => set("stage", e.target.value)}>
            {STAGES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className="vcr-field">
          <label>Payment</label>
          <select value={draft.paymentStatus || "unpaid"} onChange={(e) => set("paymentStatus", e.target.value)}>
            {PAYMENTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className="vcr-field">
          <label>Plan interest</label>
          <select value={draft.planInterest || "UNDECIDED"} onChange={(e) => set("planInterest", e.target.value)}>
            {PLANS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className="vcr-field">
          <label>Amount (AED)</label>
          <input
            type="number"
            min="0"
            step="1"
            value={draft.amountAed ?? ""}
            onChange={(e) => set("amountAed", e.target.value)}
          />
        </div>
        <div className="vcr-field">
          <label>Next follow-up</label>
          <input
            type="date"
            value={toDateInput(draft.nextFollowUpAt)}
            onChange={(e) => set("nextFollowUpAt", fromDateInput(e.target.value))}
          />
        </div>
        <div className="vcr-field">
          <label>Shop ID (optional — sync hole ashe; manual key e lagbe na)</label>
          <input className="vcr-mono" value={draft.shopId || ""} onChange={(e) => set("shopId", e.target.value)} />
        </div>
        <div className="vcr-field full vcr-device-bind">
          <label>Device ID (required — 1 PC/mobile = 1 key)</label>
          <textarea
            className="vcr-mono vcr-break"
            rows={2}
            value={draft.deviceId || ""}
            onChange={(e) => set("deviceId", e.target.value)}
            placeholder="Empty = device not synced yet"
          />
        </div>
        <div className="vcr-field full vcr-device-bind">
          <label>Device fingerprint (required)</label>
          <textarea
            className="vcr-mono vcr-break"
            rows={3}
            value={draft.deviceFingerprint || ""}
            onChange={(e) => set("deviceFingerprint", e.target.value)}
            placeholder="Empty = device not synced yet"
          />
        </div>
        <div className="vcr-field">
          <label>License ID</label>
          <input className="vcr-mono" value={draft.licenseId || ""} onChange={(e) => set("licenseId", e.target.value)} />
        </div>
        <div className="vcr-field">
          <label>Plan given</label>
          <input readOnly value={formatPlanGiven(draft)} />
        </div>
        <div className="vcr-field">
          <label>Days left</label>
          <input readOnly value={formatDaysLeft(draft)} />
        </div>
        <div className="vcr-field">
          <label>Devices on this shop</label>
          <input readOnly value={formatDevices(draft)} />
        </div>
        <div className="vcr-field">
          <label>{hasKey ? "License expires (from the key — use Renew to change)" : "License expires"}</label>
          <input
            type="date"
            readOnly={hasKey}
            value={toDateInput(draft.licenseExpiresAt)}
            onChange={(e) => (hasKey ? undefined : set("licenseExpiresAt", fromDateInput(e.target.value)))}
          />
        </div>
        <div className="vcr-field">
          <label>Server status</label>
          <input
            readOnly
            value={
              draft.serverEntitlement
                ? `${draft.serverEntitlement}${draft.serverState ? ` / ${draft.serverState}` : ""}`
                : "—"
            }
          />
        </div>
        <div className="vcr-field full">
          <label>Saved license key (searchable)</label>
          <textarea
            className="vcr-mono vcr-break"
            value={draft.licenseKey || issuedKey || ""}
            onChange={(e) => set("licenseKey", e.target.value)}
            style={{ minHeight: 90 }}
            placeholder="S4-LIC-v1.... — key paste kore Save = device active + date auto"
          />
          <p className="vcr-muted" style={{ margin: "6px 0 0", fontSize: 12, lineHeight: 1.45 }}>
            Key jei diner jonno banano, Save click e expiry date auto set hobe. Sei device server e
            active hobe (customer online thakle pull kore nibe).
          </p>
        </div>
        {(draft.devices || []).length ? (
          <div className="vcr-field full">
            <label>Live devices on this shop / license</label>
            <div className="vcr-device-list">
              {(draft.devices || []).map((d) => (
                <div key={`${d.kind}-${d.deviceId}-${d.deviceFingerprint || ""}`} className="vcr-device-row vcr-device-row-detail">
                  <div>
                    <span className="vcr-pill">{d.kind === "trial" ? "Trial" : "Licensed"}</span>
                    <span className="vcr-muted"> {formatShortDate(d.lastSeenAt || d.activatedAt)}</span>
                  </div>
                  <div className="vcr-mono">Device: {d.deviceId || "—"}</div>
                  <div className="vcr-mono vcr-muted">FP: {d.deviceFingerprint || "—"}</div>
                  {d.licenseId ? <div className="vcr-mono vcr-muted">License: {d.licenseId}</div> : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <div className="vcr-field full">
          <label>Notes</label>
          <textarea value={draft.notes || ""} onChange={(e) => set("notes", e.target.value)} />
        </div>
      </div>
      <div className="vcr-side-actions">
        <button className="vcr-btn" type="button" disabled={busy} onClick={onSave}>
          {busy ? "Saving…" : isNew ? "Create lead" : "Save changes"}
        </button>
        {!isNew ? (
          <button
            className="vcr-btn secondary"
            type="button"
            disabled={busy || !signingConfigured}
            onClick={onIssue}
            title={signingConfigured ? "Issue signed S4-LIC key" : "Signing key not configured on server"}
          >
            {hasKey ? "Issue new key" : "Issue key"}
          </button>
        ) : null}
        {!isNew ? (
          <button
            className="vcr-btn"
            type="button"
            disabled={busy || !signingConfigured || !canRenew}
            onClick={onRenew}
            title={
              canRenew
                ? "Add days to this licence. The customer keeps the days still left."
                : held
                  ? "Suspended: reactivate first. Revoked: issue a new key."
                  : "No licence on this device yet — issue a key first"
            }
          >
            Renew / add days
          </button>
        ) : null}
        {!isNew ? (
          <p className="vcr-muted" style={{ margin: "0 4px", fontSize: 12, lineHeight: 1.45 }}>
            Renew = add days to the licence of this device (expired: counted from today; still running: added after
            the current end date). Issue new key = a fresh period from today, for a first licence, a new device or
            after a revoke. Both ask the days and a reason, and both are written in the licence history. 6 months =
            180 days.
          </p>
        ) : null}
        {!isNew && (draft.licenseKey || issuedKey) ? (
          <button
            className="vcr-btn secondary"
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(draft.licenseKey || issuedKey || "");
              } catch {
                // ignore
              }
            }}
          >
            Copy key
          </button>
        ) : null}
        {!isNew ? (
          <button className="vcr-btn danger" type="button" disabled={busy} onClick={onDelete}>
            Delete
          </button>
        ) : null}
      </div>
      {!signingConfigured ? (
        <p className="vcr-muted" style={{ marginTop: 10 }}>
          License signing is not configured on the server yet.
        </p>
      ) : null}
    </>
  );
}

export default function VendorCrmApp() {
  const [token, setToken] = useState(() => readAdminToken());
  const [stage, setStage] = useState("");
  const [q, setQ] = useState("");
  const [leads, setLeads] = useState([]);
  const [summary, setSummary] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(emptyLead());
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [licenseShops, setLicenseShops] = useState([]);
  const [signingConfigured, setSigningConfigured] = useState(false);
  const [issuedKey, setIssuedKey] = useState("");
  const [notice, setNotice] = useState("");
  const [shopPanel, setShopPanel] = useState(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const selected = useMemo(() => leads.find((l) => l.id === selectedId) || null, [leads, selectedId]);

  const openShopDevices = async (lead, event) => {
    event?.stopPropagation?.();
    if (!lead?.shopId) {
      setError("Ei lead e Shop ID nai — age Shop ID save korun, tarpor shop device list dekhte parben.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = await fetchShopDevices(token, lead.shopId);
      setShopPanel({
        ...data,
        companyName: data.companyName || lead.companyName,
        phone: data.phone || lead.phone,
      });
    } catch (err) {
      setError(err?.message || "Shop device list load failed");
    } finally {
      setBusy(false);
    }
  };

  const reload = async (activeToken = token) => {
    const data = await listLeads(activeToken, { stage: stage || undefined, q: q || undefined });
    setLeads(data.leads || []);
    setSummary(data.summary || null);
    setSigningConfigured(Boolean(data.signingConfigured));
    return data;
  };

  const loadLicenseShops = async () => {
    try {
      const dry = await fetchLicenseDryRun(token);
      setLicenseShops(dry.shops || []);
    } catch (err) {
      setError(err?.message || "Shop entitlement refresh failed");
    }
  };

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        setError("");
        await reload(token);
        if (cancelled) return;
        const dry = await fetchLicenseDryRun(token);
        if (!cancelled) setLicenseShops(dry.shops || []);
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || "Failed to load vendor desk");
          if (err?.status === 401 || err?.status === 403) {
            writeAdminToken("");
            setToken("");
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, stage]);

  useEffect(() => {
    if (!editorOpen || creating || !selected) return;
    setDraft(selected);
  }, [selected, creating, editorOpen]);

  if (!token) {
    return (
      <div className="vcr">
        <Gate onUnlock={setToken} />
      </div>
    );
  }

  const closeEditor = () => {
    setEditorOpen(false);
    setCreating(false);
    setIssuedKey("");
    setError("");
    setNotice("");
  };

  const CUSTOMER_STEP =
    "The key is copied. The customer opens the app online and presses \"Check for my license\" (or pastes the key).";

  const onRenew = async () => {
    if (!draft?.id) return;
    const daysAnswer = window.prompt("Renew: how many days to add?\n\n30 / 90 / 180 / 365", "365");
    if (daysAnswer == null) return;
    const days = Math.floor(Number(String(daysAnswer).trim()));
    if (!Number.isFinite(days) || days < 1) {
      setError("Write the days as a number, for example 30, 90, 180 or 365.");
      return;
    }
    const reason = String(window.prompt("Reason (invoice no / payment) — saved in the licence history", "") || "").trim();
    if (!reason) {
      setError("Renew needs a reason. It is saved in the licence history.");
      return;
    }
    if (!window.confirm(`Renew ${draft.companyName}?\nDevice: ${draft.deviceId}\nNow: ${formatDaysLeft(draft)}\nAdd: ${days} days\nReason: ${reason}`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    setIssuedKey("");
    try {
      const res = await issueLeadLicense(token, { id: draft.id, extend: true, validDays: days, reason });
      setIssuedKey(res.licenseKey || "");
      setDraft(res.lead);
      setSelectedId(res.lead.id);
      await reload();
      await loadLicenseShops();
      try {
        await navigator.clipboard.writeText(res.licenseKey || "");
      } catch {
        // clipboard may be blocked
      }
      setNotice(`Renewed: ${formatDaysLeft(res.lead)}, ends ${formatShortDate(res.lead.licenseExpiresAt)}. ${CUSTOMER_STEP}`);
    } catch (err) {
      setError(err?.message || "Renew failed");
    } finally {
      setBusy(false);
    }
  };

  const openCreate = () => {
    setCreating(true);
    setSelectedId(null);
    setIssuedKey("");
    setError("");
    setDraft(emptyLead());
    setEditorOpen(true);
  };

  const openLead = (lead, event) => {
    event?.stopPropagation?.();
    setCreating(false);
    setSelectedId(lead.id);
    setIssuedKey("");
    setError("");
    setNotice("");
    setDraft(lead);
    setEditorOpen(true);
  };

  const onSave = async () => {
    setBusy(true);
    setError("");
    try {
      const payload = {
        ...draft,
        amountAed: draft.amountAed === "" ? null : draft.amountAed,
        nextFollowUpAt: draft.nextFollowUpAt || null,
      };
      const res = creating ? await createLead(token, payload) : await updateLead(token, payload);
      await reload();
      setCreating(false);
      setSelectedId(res.lead.id);
      setDraft(res.lead);
      setEditorOpen(true);
    } catch (err) {
      setError(err?.message || "Save failed");
    } finally {
      setBusy(false);
    }
  };

  const onDelete = async () => {
    if (!draft?.id) return;
    if (!window.confirm(`Delete lead for ${draft.companyName}?`)) return;
    setBusy(true);
    setError("");
    try {
      await deleteLead(token, draft.id);
      setCreating(false);
      setSelectedId(null);
      setIssuedKey("");
      setDraft(emptyLead());
      setEditorOpen(false);
      await reload();
    } catch (err) {
      setError(err?.message || "Delete failed");
    } finally {
      setBusy(false);
    }
  };

  const onIssue = async () => {
    if (!draft?.id) return;
    if (!String(draft.companyName || "").trim()) {
      setError("Shop name (company) required.");
      return;
    }
    if (!String(draft.phone || "").replace(/\D/g, "") || String(draft.phone || "").replace(/\D/g, "").length < 8) {
      setError("Mobile number required.");
      return;
    }
    if (!draft.deviceId || !draft.deviceFingerprint) {
      setError("Device ID and fingerprint required (install/trial sync or paste).");
      return;
    }

    const hasActiveKey = Boolean(draft.licenseKey && draft.licenseId);
    if (hasActiveKey && draft.licenseStatus === "suspended") {
      setError("This licence is suspended. Reactivate it (License control below), or revoke it before issuing a new key.");
      return;
    }
    const stillActive = hasActiveKey && (draft.licenseStatus === "active" || draft.licenseStatus === "lifetime");

    let forceReplace = false;
    if (stillActive) {
      const replace = window.confirm(
        `This device already has a running key (${formatDaysLeft(draft)}).\n\nTo add days use "Renew / add days" — the days left are kept.\n\nCancel = keep the key.\nOK = replace it with a NEW key that starts today (days left are lost).`
      );
      if (!replace) {
        setNotice("The running key is unchanged.");
        return;
      }
      forceReplace = true;
    }

    const defaultDays =
      String(draft.planInterest || "").toUpperCase() === "MONTHLY"
        ? "30"
        : String(draft.planInterest || "").toUpperCase() === "LIFETIME"
          ? "lifetime"
          : String(draft.planInterest || "").toUpperCase() === "CUSTOM" && draft.planTermDays
            ? String(draft.planTermDays)
            : "365";
    const daysAnswer = window.prompt(
      "New key: how many days?\n\n30 / 90 / 180 / 365 / lifetime\n(6 months = 180)",
      defaultDays
    );
    if (daysAnswer == null) return;
    const daysText = String(daysAnswer).trim().toLowerCase();
    let validDays = null;
    let plan = "CUSTOM";
    if (daysText === "lifetime" || daysText === "life" || daysText === "0") {
      plan = "LIFETIME";
      validDays = null;
    } else {
      const n = Math.floor(Number(daysText));
      if (!Number.isFinite(n) || n < 1) {
        setError("Write the days as a number, for example 30, 90, 180, 365, or lifetime.");
        return;
      }
      validDays = n;
      plan = n <= 45 ? "MONTHLY" : n >= 300 && n <= 400 ? "YEARLY" : "CUSTOM";
    }

    if (
      !window.confirm(
        `Issue 1 key?\nShop: ${draft.companyName}\nDevice: ${draft.deviceId}\nDuration: ${
          plan === "LIFETIME" ? "Lifetime" : `${validDays} days`
        }${forceReplace ? "\n(REPLACE existing key)" : ""}`
      )
    ) {
      return;
    }
    const reason = String(window.prompt("Reason (invoice no / payment) — saved in the licence history", "") || "").trim();
    setBusy(true);
    setError("");
    setNotice("");
    setIssuedKey("");
    try {
      // Save shop/device fields only — do not send licenseKey here (avoids re-activate + key churn).
      await updateLead(token, {
        id: draft.id,
        companyName: draft.companyName,
        contactName: draft.contactName,
        phone: draft.phone,
        email: draft.email,
        stage: draft.stage,
        paymentStatus: draft.paymentStatus,
        planInterest: plan,
        amountAed: draft.amountAed === "" ? null : draft.amountAed,
        nextFollowUpAt: draft.nextFollowUpAt || null,
        notes: draft.notes,
        shopId: draft.shopId,
        deviceId: draft.deviceId,
        deviceFingerprint: draft.deviceFingerprint,
      });
      const res = await issueLeadLicense(token, {
        id: draft.id,
        plan,
        validDays: plan === "LIFETIME" ? undefined : validDays,
        forceReplace,
        reason,
        companyName: draft.companyName,
        shopId: draft.shopId,
        phone: draft.phone,
        deviceId: draft.deviceId,
        deviceFingerprint: draft.deviceFingerprint,
      });
      setIssuedKey(res.licenseKey || "");
      setDraft(res.lead);
      setSelectedId(res.lead.id);
      await reload();
      await loadLicenseShops();
      try {
        await navigator.clipboard.writeText(res.licenseKey || "");
      } catch {
        // clipboard may be blocked
      }
      setNotice(`Key issued: ${formatDaysLeft(res.lead)}${res.lead.licenseExpiresAt ? `, ends ${formatShortDate(res.lead.licenseExpiresAt)}` : ""}. ${CUSTOMER_STEP}`);
    } catch (err) {
      setError(err?.message || "Issue failed");
    } finally {
      setBusy(false);
    }
  };

  const onSearch = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await reload();
    } catch (err) {
      setError(err?.message || "Search failed");
    } finally {
      setBusy(false);
    }
  };

  const signOut = () => {
    writeAdminToken("");
    setToken("");
  };

  const openCount =
    (summary?.byStage?.inquiry || 0) +
    (summary?.byStage?.qualified || 0) +
    (summary?.byStage?.demo || 0) +
    (summary?.byStage?.proposal || 0);

  return (
    <div className="vcr">
      <div className="vcr-shell">
        <header className="vcr-top">
          <div>
            <p className="vcr-brand" style={{ marginBottom: 4 }}>
              S4 Business Thinking
            </p>
            <h1>Vendor desk</h1>
            <p>Sales pipeline for licensing S4 — separate from shop ERP.</p>
          </div>
          <div className="vcr-top-actions">
            <button className="vcr-btn secondary" type="button" onClick={openCreate}>
              New lead
            </button>
            <button className="vcr-btn secondary" type="button" onClick={signOut}>
              Lock desk
            </button>
          </div>
        </header>

        <section className="vcr-metrics">
          <div className="vcr-metric">
            <span>Open pipeline</span>
            <strong>{openCount}</strong>
          </div>
          <div className="vcr-metric">
            <span>Won</span>
            <strong>{summary?.byStage?.won || 0}</strong>
          </div>
          <div className="vcr-metric">
            <span>Open value</span>
            <strong>{formatAed(summary?.openValueAed || 0)}</strong>
          </div>
          <div className="vcr-metric">
            <span>Won value</span>
            <strong>{formatAed(summary?.wonValueAed || 0)}</strong>
          </div>
        </section>

        <div className="vcr-body">
          <section className="vcr-main">
            <form className="vcr-toolbar" onSubmit={onSearch}>
              <input
                type="search"
                placeholder="Search company, phone, license key, shop id…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <button className="vcr-btn secondary" type="submit" disabled={busy}>
                Search
              </button>
            </form>

            <div className="vcr-stages">
              <button
                type="button"
                className={`vcr-stage ${stage === "" ? "active" : ""}`}
                onClick={() => setStage("")}
              >
                All
              </button>
              {STAGES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`vcr-stage ${stage === s.id ? "active" : ""}`}
                  onClick={() => setStage(s.id)}
                >
                  {s.label}
                  {summary?.byStage?.[s.id] != null ? ` (${summary.byStage[s.id]})` : ""}
                </button>
              ))}
            </div>

            <div className="vcr-table-wrap">
              {error ? <p className="vcr-error" style={{ padding: "12px 16px" }}>{error}</p> : null}
              {!leads.length ? (
                <div className="vcr-empty">No leads in this view. Create the first shop opportunity.</div>
              ) : (
                <table className="vcr-table">
                  <thead>
                    <tr>
                      <th>Company</th>
                      <th>Paid</th>
                      <th>Plan / left</th>
                      <th>Devices</th>
                      <th>License</th>
                      <th>Server</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leads.map((lead) => (
                      <tr
                        key={lead.id}
                        className={editorOpen && !creating && selectedId === lead.id ? "selected" : ""}
                      >
                        <td>
                          <button
                            type="button"
                            className="vcr-company-link"
                            onClick={(e) => openLead(lead, e)}
                            title="Open lead detail"
                          >
                            {lead.companyName}
                          </button>
                          <div className="vcr-muted">
                            {[lead.contactName, lead.phone].filter(Boolean).join(" · ") || "No contact yet"}
                            {" · "}
                            {stageLabel(lead.stage)}
                          </div>
                        </td>
                        <td>
                          <div>{formatAed(lead.amountAed)}</div>
                          <div className="vcr-muted">{paymentLabel(lead.paymentStatus)}</div>
                        </td>
                        <td>
                          <div className="vcr-muted">{formatPlanGiven(lead)}</div>
                          <span
                            className={`vcr-pill ${
                              ["expired", "trial_expired", "suspended", "revoked"].includes(lead.licenseStatus)
                                ? "lost"
                                : lead.licenseStatus === "active" ||
                                    lead.licenseStatus === "lifetime" ||
                                    lead.licenseStatus === "trial"
                                  ? "won"
                                  : ""
                            }`}
                          >
                            {formatDaysLeft(lead)}
                          </span>
                          <div className="vcr-muted">{formatShortDate(lead.licenseExpiresAt || lead.trialEndsAt)}</div>
                        </td>
                        <td>{formatDevices(lead)}</td>
                        <td>
                          <div className="vcr-mono" title={lead.licenseId || lead.licenseKey || ""}>
                            {formatLicenseRef(lead)}
                          </div>
                        </td>
                        <td>
                          <span className={`vcr-pill ${lead.serverEntitlement === "entitled" ? "won" : "unpaid"}`}>
                            {lead.serverEntitlement || "—"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>
      </div>

      <LeadDetailWindow
        open={editorOpen}
        draft={draft}
        setDraft={setDraft}
        onClose={closeEditor}
        onSave={onSave}
        onDelete={onDelete}
        onIssue={onIssue}
        onRenew={onRenew}
        notice={notice}
        onOpenShopDevices={() => openShopDevices(draft)}
        busy={busy}
        isNew={creating || !draft?.id}
        signingConfigured={signingConfigured}
        issuedKey={issuedKey}
        licenseShops={licenseShops}
        error={error}
        token={token}
        onLicenseChanged={loadLicenseShops}
      />

      <ShopDevicesPanel
        shop={shopPanel}
        onClose={() => setShopPanel(null)}
        onPickDevice={(d) => {
          setDraft((prev) => ({
            ...prev,
            deviceId: d.deviceId || prev.deviceId,
            deviceFingerprint: d.deviceFingerprint || prev.deviceFingerprint,
            licenseId: d.licenseId || prev.licenseId,
            licenseKey: d.licenseKey || prev.licenseKey,
            licenseExpiresAt: d.expiresAt || prev.licenseExpiresAt,
            planInterest: d.plan || prev.planInterest,
            shopId: d.shopId || prev.shopId,
          }));
          setShopPanel(null);
          setEditorOpen(true);
        }}
      />
    </div>
  );
}
