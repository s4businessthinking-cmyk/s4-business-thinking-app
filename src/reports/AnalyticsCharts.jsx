// Charts for the Sales / Purchase Graph views: a column chart of the period trend and two horizontal bar charts
// (top products, top customers / suppliers), drawn as plain SVG at the container's measured width so the text stays
// at reading size. One series each, so one hue and no legend; the title names the measure. Hover or keyboard focus on
// a column / bar shows its figures. Data: reports/chartData.js chartSeries.
import React, { useEffect, useRef, useState } from "react";
import { niceTicks } from "./chartData.js";

const SERIES = "#2a78d6";
const GRID = "#e4e2da";
const AXIS = "#8a8880";
const INK = "#1f1f1d";
const INK_2 = "#52514e";
const CHART_CSS = `
.ac-wrap { position: relative; background: #fcfcfb; border: 1px solid #d9d4c3; border-radius: 4px; padding: 8px 10px 6px; margin-bottom: 10px; }
.ac-title { font-size: 12px; font-weight: 700; color: ${INK}; margin-bottom: 2px; }
.ac-sub { font-size: 11px; color: ${INK_2}; margin-bottom: 4px; }
.ac-empty { font-size: 12px; color: ${INK_2}; padding: 18px 0; text-align: center; }
.ac-hit { cursor: default; outline: none; }
.ac-hit:focus-visible + .ac-mark, .ac-hit:hover + .ac-mark { opacity: 0.82; }
.ac-tip { position: absolute; pointer-events: none; background: #fff; border: 1px solid #c9c4b3; border-radius: 4px; box-shadow: 0 2px 8px rgba(0,0,0,0.12);
  padding: 5px 8px; font-size: 11.5px; color: ${INK}; white-space: nowrap; z-index: 3; }
.ac-tip b { display: block; font-weight: 700; margin-bottom: 1px; }
.ac-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
@media (max-width: 760px) { .ac-grid { grid-template-columns: 1fr; } }
`;

function useWidth(ref) {
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => setW(Math.round(el.clientWidth));
    read();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/** Bar path with a rounded data end and a square baseline; vertical when horizontal is false. */
function barPath(x, y, w, h, { horizontal = false, negative = false } = {}) {
  const r = Math.max(0, Math.min(4, (horizontal ? h : w) / 2, horizontal ? w : h));
  if (horizontal) {
    // grows right from x; rounded on the right end
    return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
  }
  if (negative) return `M${x},${y}H${x + w}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x + r}Q${x},${y + h} ${x},${y + h - r}Z`;
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function Tip({ tip }) {
  if (!tip) return null;
  return (
    <div className="ac-tip" style={{ left: tip.x, top: tip.y, transform: `translate(${tip.right ? "-100%" : "0"}, ${tip.below ? "10px" : "-100%"})` }}>
      <b>{tip.title}</b>
      {tip.lines.map((l) => <div key={l}>{l}</div>)}
    </div>
  );
}

/** Columns over time. rows: [{ key, label, value, lines: [tooltip lines] }]. */
export function ColumnChart({ title, sub, rows, fmt, empty }) {
  const ref = useRef(null);
  const svgRef = useRef(null);
  const width = useWidth(ref);
  const [tip, setTip] = useState(null);
  const H = 220, top = 10, bottom = 26, left = 58, right = 8;
  const plotW = Math.max(0, width - left - right), plotH = H - top - bottom;
  const values = rows.map((r) => r.value);
  const axis = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const y = (v) => top + plotH - ((v - axis.min) / (axis.max - axis.min)) * plotH;
  const band = rows.length ? plotW / rows.length : 0;
  const barW = Math.max(2, Math.min(24, band * 0.7));
  // every k-th period label, so labels never collide
  const every = Math.max(1, Math.ceil(rows.length * 58 / Math.max(1, plotW)));
  // the tip sits above the column, or below its top when there is no room above (the tallest columns)
  const show = (r, i) => {
    const box = ref.current?.getBoundingClientRect();
    const svgTop = svgRef.current?.getBoundingClientRect().top - (box?.top || 0) || 0;
    const cx = left + band * i + band / 2;
    const ty = svgTop + Math.min(y(r.value), y(0));
    setTip({ x: cx + 10, y: ty, below: ty < 70, right: box ? cx > box.width * 0.6 : false, title: r.label, lines: [fmt(r.value), ...(r.lines || [])] });
  };
  return (
    <div className="ac-wrap" ref={ref}>
      <div className="ac-title">{title}</div>
      {sub && <div className="ac-sub">{sub}</div>}
      {!rows.length || !width ? <div className="ac-empty">{rows.length ? "" : empty}</div> : (
        <svg ref={svgRef} width={width - 20} height={H} role="img" aria-label={title} style={{ display: "block" }} onMouseLeave={() => setTip(null)}>
          {axis.ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={left + plotW} y1={y(t)} y2={y(t)} stroke={t === 0 ? AXIS : GRID} strokeWidth={1} />
              <text x={left - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill={INK_2}>{fmt(t, true)}</text>
            </g>
          ))}
          {rows.map((r, i) => {
            const x = left + band * i + (band - barW) / 2;
            const y0 = y(0), y1 = y(r.value);
            const h = Math.abs(y0 - y1);
            return (
              <g key={r.key}>
                <rect className="ac-hit" x={left + band * i} y={top} width={band} height={plotH} fill="transparent" tabIndex={0} aria-label={`${r.label}: ${fmt(r.value)}`}
                  onMouseEnter={() => show(r, i)} onFocus={() => show(r, i)} onBlur={() => setTip(null)} />
                {h > 0 && <path className="ac-mark" d={barPath(x, Math.min(y0, y1), barW, h, { negative: r.value < 0 })} fill={SERIES} pointerEvents="none" />}
                {i % every === 0 && <text x={left + band * i + band / 2} y={H - 8} textAnchor="middle" fontSize="11" fill={INK_2}>{r.short || r.label}</text>}
              </g>
            );
          })}
        </svg>
      )}
      <Tip tip={tip} />
    </div>
  );
}

/** Ranked horizontal bars. rows: [{ key, label, value, lines }], largest first. */
export function BarChart({ title, sub, rows, fmt, empty }) {
  const ref = useRef(null);
  const width = useWidth(ref);
  const [tip, setTip] = useState(null);
  const rowH = 26, thick = 14, top = 4;
  const inner = Math.max(0, width - 20);
  const labelW = Math.min(170, Math.round(inner * 0.36)), valueW = 74;
  const plotW = Math.max(0, inner - labelW - valueW - 8);
  const max = Math.max(0, ...rows.map((r) => r.value));
  const axis = niceTicks(0, max);
  const x = (v) => labelW + (Math.max(0, v) / axis.max) * plotW;
  const H = top + rows.length * rowH + 4;
  const clip = (s) => { const chars = Math.max(6, Math.floor(labelW / 6.6)); return s.length > chars ? `${s.slice(0, chars - 1)}…` : s; };
  const show = (r, i) => setTip({ x: Math.min(x(r.value) + 14, inner - 40), y: top + i * rowH + 2, right: x(r.value) > inner * 0.6, title: r.label, lines: [fmt(r.value), ...(r.lines || [])] });
  return (
    <div className="ac-wrap" ref={ref}>
      <div className="ac-title">{title}</div>
      {sub && <div className="ac-sub">{sub}</div>}
      {!rows.length || !width ? <div className="ac-empty">{rows.length ? "" : empty}</div> : (
        <svg width={inner} height={H} role="img" aria-label={title} style={{ display: "block" }} onMouseLeave={() => setTip(null)}>
          <line x1={labelW} x2={labelW} y1={top - 2} y2={H - 2} stroke={AXIS} strokeWidth={1} />
          {rows.map((r, i) => {
            const yy = top + i * rowH;
            const w = Math.max(0, x(r.value) - labelW);
            return (
              <g key={r.key}>
                <rect className="ac-hit" x={0} y={yy} width={inner} height={rowH} fill="transparent" tabIndex={0} aria-label={`${r.label}: ${fmt(r.value)}`}
                  onMouseEnter={() => show(r, i)} onFocus={() => show(r, i)} onBlur={() => setTip(null)} />
                {w > 0 && <path className="ac-mark" d={barPath(labelW, yy + (rowH - thick) / 2, w, thick, { horizontal: true })} fill={SERIES} pointerEvents="none" />}
                <text x={labelW - 6} y={yy + rowH / 2 + 4} textAnchor="end" fontSize="11.5" fill={INK} pointerEvents="none">{clip(r.label)}</text>
                <text x={labelW + w + 6} y={yy + rowH / 2 + 4} fontSize="11.5" fill={INK_2} pointerEvents="none">{fmt(r.value)}</text>
              </g>
            );
          })}
        </svg>
      )}
      <Tip tip={tip} />
    </div>
  );
}

/** The three charts of a Graph view. */
export default function AnalyticsCharts({ trend, products, parties }) {
  return (
    <div>
      <style>{CHART_CSS}</style>
      <ColumnChart {...trend} />
      <div className="ac-grid">
        <BarChart {...products} />
        <BarChart {...parties} />
      </div>
    </div>
  );
}
