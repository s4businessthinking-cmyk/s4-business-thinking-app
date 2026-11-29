// Date field: type DD/MM/YYYY by hand, or open native date-only calendar via the side button.
// Stored/returned value stays ISO YYYY-MM-DD (same contract as <input type="date">).
// Visible box always shows day/month/year — never month/day and never time.
import React, { useEffect, useRef, useState } from "react";
import { formatDateDmY, isoDateOnly, parseDmYToIso } from "./dateFieldFormat.js";

function emitIso(onChange, iso) {
  onChange?.({ target: { value: iso } });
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
  const [text, setText] = useState(() => formatDateDmY(iso));
  const nativeRef = useRef(null);

  useEffect(() => {
    setText(formatDateDmY(iso));
  }, [iso]);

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

  const applyTyped = (raw) => {
    if (disabled || readOnly) return;
    const trimmed = String(raw || "").trim();
    if (!trimmed) {
      if (iso) emitIso(onChange, "");
      return;
    }
    const next = parseDmYToIso(raw);
    if (next && next !== iso) emitIso(onChange, next);
  };

  const commitText = () => {
    if (disabled || readOnly) return;
    const trimmed = String(text || "").trim();
    if (!trimmed) {
      setText("");
      if (iso) emitIso(onChange, "");
      return;
    }
    const next = parseDmYToIso(text);
    if (!next) {
      setText(formatDateDmY(iso));
      return;
    }
    setText(formatDateDmY(next));
    if (next !== iso) emitIso(onChange, next);
  };

  const padRight = 28;
  const width = style?.width || "100%";

  return (
    <div style={{ position: "relative", display: "inline-block", width, minWidth: 0, verticalAlign: "top" }}>
      <input
        type="text"
        inputMode="text"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        readOnly={readOnly}
        title={title || "dd/mm/yyyy — type or open calendar"}
        placeholder={placeholder}
        value={text}
        onChange={(e) => {
          if (disabled || readOnly) return;
          const raw = e.target.value;
          setText(raw);
          applyTyped(raw);
        }}
        onBlur={(e) => {
          commitText();
          onBlur?.(e);
        }}
        onClick={onClick}
        onFocus={onFocus}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commitText();
            e.currentTarget.blur();
          }
        }}
        className={className}
        style={{
          width: "100%",
          boxSizing: "border-box",
          cursor: disabled || readOnly ? "default" : "text",
          ...(style || {}),
          // Keep room for the calendar button even when caller sets padding.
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
          setText(formatDateDmY(v));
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
