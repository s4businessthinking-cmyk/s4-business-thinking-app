// Date field: professional DD|MM|YYYY segment mask + side calendar button.
// Stored/returned value stays ISO YYYY-MM-DD (same contract as <input type="date">).
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  formatDateDmY,
  formatPartsDmY,
  isoDateOnly,
  nextSegment,
  parseDmYToIso,
  partsFromIso,
  partsToIso,
  prevSegment,
  segmentFromCaret,
  segmentRange,
  clampDay,
} from "./dateFieldFormat.js";

function emitIso(onChange, iso) {
  onChange?.({ target: { value: iso } });
}

function normalizeParts(parts) {
  const d = String(parts.d || "").replace(/\D/g, "").slice(0, 2);
  const m = String(parts.m || "").replace(/\D/g, "").slice(0, 2);
  const y = String(parts.y || "").replace(/\D/g, "").slice(0, 4);
  let day = d;
  if (d.length === 2 && m.length >= 1) {
    const mo = Number(m) || 1;
    const yr = y.length === 4 ? Number(y) : 2000;
    const clamped = clampDay(Number(d), mo, yr);
    if (clamped) day = String(clamped).padStart(2, "0");
  }
  return { d: day, m, y };
}

export default function DateField({
  value = "",
  onChange,
  className = "",
  style,
  disabled = false,
  readOnly = false,
  title,
  placeholder = "dd/mm/yyyy",
  min,
  max,
  required,
  name,
  id,
  onBlur,
  onClick,
  onFocus,
  ...rest
}) {
  const iso = isoDateOnly(value);
  const [parts, setParts] = useState(() => partsFromIso(iso));
  const [seg, setSeg] = useState("d");
  const inputRef = useRef(null);
  const nativeRef = useRef(null);
  const selectSegRef = useRef(true);

  useEffect(() => {
    setParts(partsFromIso(iso));
  }, [iso]);

  const text = formatPartsDmY(parts) || "";

  useLayoutEffect(() => {
    if (!selectSegRef.current || !inputRef.current || disabled || readOnly) return;
    if (!text) return;
    const [a, b] = segmentRange(seg);
    try {
      inputRef.current.setSelectionRange(a, b);
    } catch {
      /* ignore */
    }
    selectSegRef.current = false;
  }, [seg, text, parts, disabled, readOnly]);

  const openPicker = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (disabled || readOnly) return;
    const el = nativeRef.current;
    if (!el) return;
    try {
      if (typeof el.showPicker === "function") el.showPicker();
      else el.click();
    } catch {
      el.click();
    }
  };

  const commitParts = (nextParts, { emit = true } = {}) => {
    const normalized = normalizeParts(nextParts);
    setParts(normalized);
    const nextIso = partsToIso(normalized);
    if (emit && nextIso && nextIso !== iso) emitIso(onChange, nextIso);
    if (emit && !nextIso && !normalized.d && !normalized.m && !normalized.y && iso) {
      emitIso(onChange, "");
    }
    return normalized;
  };

  const focusSegment = (nextSeg) => {
    setSeg(nextSeg);
    selectSegRef.current = true;
  };

  const onDigit = (digit) => {
    const maxLen = seg === "y" ? 4 : 2;
    let cur = String(parts[seg] || "");
    // Overwrite when segment already full / selected.
    if (cur.length >= maxLen) cur = "";
    cur = (cur + digit).slice(0, maxLen);

    const next = { ...parts, [seg]: cur };
    if (seg === "d" && cur.length === 2 && next.m) {
      const mo = Number(next.m) || 1;
      const yr = next.y.length === 4 ? Number(next.y) : 2000;
      next.d = String(clampDay(Number(cur), mo, yr) || Number(cur)).padStart(2, "0");
    }
    if (seg === "m" && cur.length === 2) {
      const mo = Number(cur);
      if (mo > 12) next.m = "12";
      else if (mo === 0) next.m = "01";
      else next.m = String(mo).padStart(2, "0");
      if (next.d.length === 2) {
        const yr = next.y.length === 4 ? Number(next.y) : 2000;
        next.d = String(clampDay(Number(next.d), Number(next.m), yr)).padStart(2, "0");
      }
    }

    commitParts(next, { emit: next.d.length === 2 && next.m.length === 2 && next.y.length === 4 });

    if (cur.length >= maxLen) {
      if (seg !== "y") focusSegment(nextSegment(seg));
      else selectSegRef.current = true;
    } else {
      selectSegRef.current = true;
      setSeg(seg);
    }
  };

  const onBackspace = () => {
    const cur = String(parts[seg] || "");
    if (cur.length > 0) {
      const next = { ...parts, [seg]: cur.slice(0, -1) };
      commitParts(next, { emit: false });
      selectSegRef.current = true;
      return;
    }
    if (seg !== "d") {
      focusSegment(prevSegment(seg));
    }
  };

  const handleKeyDown = (e) => {
    if (disabled || readOnly) return;
    if (e.key === "Enter") {
      e.preventDefault();
      const n = commitParts(parts, { emit: true });
      const nextIso = partsToIso(n);
      if (nextIso) setParts(partsFromIso(nextIso));
      e.currentTarget.blur();
      return;
    }
    if (e.key === "Tab") return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      focusSegment(prevSegment(seg));
      return;
    }
    if (e.key === "ArrowRight" || e.key === "/" || e.key === "-" || e.key === ".") {
      e.preventDefault();
      focusSegment(nextSegment(seg));
      return;
    }
    if (e.key === "Backspace") {
      e.preventDefault();
      onBackspace();
      return;
    }
    if (e.key === "Delete") {
      e.preventDefault();
      commitParts({ ...parts, [seg]: "" }, { emit: false });
      selectSegRef.current = true;
      return;
    }
    if (/^\d$/.test(e.key)) {
      e.preventDefault();
      onDigit(e.key);
      return;
    }
    // Block free typing that breaks segments (letters, etc.).
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
    }
  };

  const syncSegFromEvent = (e) => {
    const pos = e.target.selectionStart ?? 0;
    const next = segmentFromCaret(pos);
    if (next !== seg) setSeg(next);
    selectSegRef.current = true;
  };

  const padRight = 28;
  const width = style?.width || "100%";

  return (
    <div style={{ position: "relative", display: "inline-block", width, minWidth: 0, verticalAlign: "top" }}>
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        readOnly={readOnly}
        title={title || "dd/mm/yyyy — type day, month, year or open calendar"}
        placeholder={placeholder}
        value={text}
        onChange={() => {
          /* Digits handled in onKeyDown so segments stay locked. */
        }}
        onBlur={(e) => {
          const n = commitParts(parts, { emit: true });
          const nextIso = partsToIso(n);
          if (nextIso) setParts(partsFromIso(nextIso));
          else if (!n.d && !n.m && !n.y) setParts({ d: "", m: "", y: "" });
          else setParts(partsFromIso(iso));
          onBlur?.(e);
        }}
        onClick={(e) => {
          syncSegFromEvent(e);
          onClick?.(e);
        }}
        onSelect={syncSegFromEvent}
        onFocus={(e) => {
          if (!text && iso) setParts(partsFromIso(iso));
          focusSegment(segmentFromCaret(e.target.selectionStart ?? 0));
          onFocus?.(e);
        }}
        onKeyDown={handleKeyDown}
        className={className}
        style={{
          width: "100%",
          boxSizing: "border-box",
          cursor: disabled || readOnly ? "default" : "text",
          fontVariantNumeric: "tabular-nums",
          ...(style || {}),
          ...(!readOnly && !disabled ? { paddingRight: Math.max(Number.parseFloat(style?.paddingRight) || 0, padRight) } : {}),
        }}
        {...rest}
      />
      {!readOnly && !disabled && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Open calendar"
          title="Calendar"
          onMouseDown={(e) => e.preventDefault()}
          onClick={openPicker}
          style={{
            position: "absolute",
            right: 2,
            top: "50%",
            transform: "translateY(-50%)",
            width: 24,
            height: 22,
            padding: 0,
            margin: 0,
            border: "none",
            background: "transparent",
            cursor: "pointer",
            lineHeight: 1,
            color: "#64748b",
            fontSize: 14,
          }}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <rect x="1.5" y="2.5" width="13" height="12" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M1.5 6h13M5 1v3M11 1v3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
      )}
      <input
        ref={nativeRef}
        type="date"
        lang="en-GB"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled || readOnly}
        value={iso}
        min={min}
        max={max}
        required={required}
        name={name}
        id={id}
        onChange={(e) => {
          const v = e.target.value || "";
          setParts(partsFromIso(v));
          onChange?.(e);
        }}
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          opacity: 0,
          pointerEvents: "none",
          border: 0,
          padding: 0,
          margin: 0,
          left: 0,
          bottom: 0,
        }}
      />
    </div>
  );
}

export { formatDateDmY, isoDateOnly, parseDmYToIso };
