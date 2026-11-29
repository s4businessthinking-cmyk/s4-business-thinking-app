import React, { useEffect, useState } from "react";
import { answerBillHoldLeave, subscribeBillHoldAsk } from "../utils/billHoldLeave.js";

/** App-level Hold / Discard / Stay dialog for unfinished SI/PI. */
export default function BillHoldLeaveModal() {
  const [ask, setAsk] = useState(null);

  useEffect(() => subscribeBillHoldAsk(setAsk), []);

  if (!ask) return null;
  const bn = ask.lang === "bn";
  const kind = ask.kind || "sales";
  const title = bn
    ? (kind === "purchase" ? "ক্রয় বিল অসমাপ্ত"
      : kind === "quotation" ? "কোটেশন অসমাপ্ত"
      : kind === "delivery" ? "ডেলিভারি নোট অসমাপ্ত"
      : kind === "salesOrder" ? "সেলস অর্ডার অসমাপ্ত"
      : "বিক্রয় বিল অসমাপ্ত")
    : (kind === "purchase" ? "Unfinished purchase bill"
      : kind === "quotation" ? "Unfinished quotation"
      : kind === "delivery" ? "Unfinished delivery note"
      : kind === "salesOrder" ? "Unfinished sales order"
      : "Unfinished sales bill");
  const body = bn
    ? "কাস্টমার/অন্য কাজে যেতে Hold করুন — পরে ফিরে এসে চালিয়ে যাবেন। অথবা Discard করে মুছে ফেলুন।"
    : "Hold to leave and resume later (e.g. a walk-in sale). Or Discard to clear this bill.";

  const btn = (label, onClick, primary) => (
    <button
      type="button"
      onClick={onClick}
      style={{
        minHeight: 36,
        padding: "0 14px",
        borderRadius: 6,
        border: primary ? "1px solid #166534" : "1px solid #cbd5e1",
        background: primary ? "#166534" : "#fff",
        color: primary ? "#fff" : "#0f172a",
        fontWeight: 700,
        cursor: "pointer",
        fontSize: 13,
      }}
    >
      {label}
    </button>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10050,
        background: "rgba(15,23,42,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
      onClick={() => answerBillHoldLeave("stay")}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 420,
          background: "#fff",
          borderRadius: 10,
          border: "1px solid #e2e8f0",
          boxShadow: "0 12px 40px rgba(15,23,42,0.2)",
          padding: "16px 18px",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ fontWeight: 800, fontSize: 16, color: "#0f172a", marginBottom: 8 }}>{title}</div>
        <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.45, marginBottom: 16 }}>{body}</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end" }}>
          {btn(bn ? "থাকি" : "Stay", () => answerBillHoldLeave("stay"), false)}
          {btn(bn ? "Discard" : "Discard", () => answerBillHoldLeave("discard"), false)}
          {btn(bn ? "Hold করে যাই" : "Hold & leave", () => answerBillHoldLeave("hold"), true)}
        </div>
      </div>
    </div>
  );
}
