// Month grid for the Sales / Purchase Calendar views: one cell per day with its amount, bill count and returns, the
// cell tinted by the day's amount (one hue, darker = more). Days outside the screen's dates are dimmed and cannot be
// picked; a picked day lists its bills under the grid (the hub does that). Data: reports/calendar.js monthGrid.
import React from "react";

const CAL_CSS = `
.acal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 3px; }
.acal-head { font-size: 11px; font-weight: 700; color: #52514e; text-align: center; padding: 2px 0; }
.acal-cell { position: relative; min-height: 64px; border: 1px solid #d9d4c3; border-radius: 4px; padding: 3px 5px; text-align: left; font: inherit; color: #1f1f1d;
  display: flex; flex-direction: column; gap: 1px; cursor: pointer; min-width: 0; }
.acal-cell:hover { border-color: #2a78d6; }
.acal-cell:focus-visible { outline: 2px solid #2a78d6; outline-offset: 1px; }
.acal-cell.is-picked { border: 2px solid #2a78d6; padding: 2px 4px; }
.acal-cell.is-out { background: #f4f3ef; color: #a3a29c; cursor: default; border-style: dashed; }
.acal-cell.is-out:hover { border-color: #d9d4c3; }
.acal-blank { min-height: 64px; }
.acal-date { font-size: 11px; color: #52514e; }
.acal-cell.is-today .acal-date { font-weight: 700; color: #1f1f1d; text-decoration: underline; }
.acal-amt { font-size: 12.5px; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.acal-sub { font-size: 10.5px; color: #52514e; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.acal-ret { font-size: 10.5px; color: #b91c1c; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
@media (max-width: 760px) {
  .acal { gap: 2px; }
  .acal-cell, .acal-blank { min-height: 48px; }
  .acal-cell { padding: 2px 3px; }
  .acal-amt { font-size: 10.5px; }
  .acal-sub { display: none; }
}
`;

/**
 * grid: monthGrid result. weekdays: seven labels from the grid's first weekday. picked: "YYYY-MM-DD" or "".
 * onPick(day): a day in range was clicked (the same day again clears it). fmt(v): an amount. billsText(count), returnsText(v).
 */
export default function AnalyticsCalendar({ grid, weekdays, picked, onPick, fmt, billsText, returnsText, cellLabel }) {
  return (
    <div>
      <style>{CAL_CSS}</style>
      <div className="acal" role="grid" aria-label={grid.month}>
        {weekdays.map((w) => <div key={w} className="acal-head" role="columnheader">{w}</div>)}
        {grid.weeks.flat().map((c, i) => {
          if (!c) return <div key={`b${i}`} className="acal-blank" />;
          const busy = c.count > 0 || c.returns > 0;
          // one hue: the day's share of the month's biggest day, mixed with white (solid, so the panel colour does not show through)
          const tint = c.inRange && grid.max > 0 && c.amount > 0 ? 0.08 + 0.3 * (c.amount / grid.max) : 0;
          const mix = (v) => Math.round(255 + (v - 255) * tint);
          return (
            <button key={c.day} type="button" role="gridcell" disabled={!c.inRange}
              className={["acal-cell", !c.inRange ? "is-out" : "", c.isToday ? "is-today" : "", picked === c.day ? "is-picked" : ""].filter(Boolean).join(" ")}
              style={c.inRange ? { background: tint ? `rgb(${mix(42)}, ${mix(120)}, ${mix(214)})` : "#fff" } : undefined}
              aria-pressed={picked === c.day} aria-label={cellLabel(c)} title={cellLabel(c)}
              onClick={() => onPick(picked === c.day ? "" : c.day)}>
              <span className="acal-date">{c.date}</span>
              {c.inRange && busy && <span className="acal-amt">{fmt(c.amount)}</span>}
              {c.inRange && c.count > 0 && <span className="acal-sub">{billsText(c.count)}</span>}
              {c.inRange && c.returns > 0 && <span className="acal-ret">{returnsText(c.returns)}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
