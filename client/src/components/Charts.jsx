import { useRef, useState } from 'react';
import { BarChart3, Table2 } from 'lucide-react';
import { Card, cx } from './ui';

// Charts follow one rule set: a single blue for single-series bars (never the brand accent), thin
// marks with rounded data ends, values at the bar tip, hover/focus details, and a table view.

export function StatTile({ label, value, note, tone, icon: Icon, href }) {
  const Tag = href ? 'a' : 'div';
  return (
    <Tag className={cx('stat', tone && `stat-${tone}`, href && 'stat-link')} href={href}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {Icon && <span className="stat-icon"><Icon size={16} /></span>}
      </div>
      <strong className="stat-value">{value}</strong>
      {note && <span className="stat-note">{note}</span>}
    </Tag>
  );
}

function useTip() {
  const box = useRef(null);
  const [tip, setTip] = useState(null);
  const show = (event, lines) => {
    const frame = box.current?.getBoundingClientRect();
    const mark = event.currentTarget.getBoundingClientRect();
    if (!frame) return;
    setTip({ lines, x: Math.min(Math.max(mark.left + mark.width / 2 - frame.left, 70), frame.width - 70), y: mark.top - frame.top });
  };
  const hide = () => setTip(null);
  const node = tip && (
    <div className="chart-tip" style={{ left: tip.x, top: tip.y }} role="tooltip">
      {tip.lines.map((line, index) => (index === 0 ? <strong key={index}>{line}</strong> : <span key={index}>{line}</span>))}
    </div>
  );
  return { box, show, hide, node };
}

// Ranked horizontal bars: label · bar · value at the tip.
export function BarList({ rows, emptyText = 'Nothing to show yet.', label }) {
  const tip = useTip();
  const max = Math.max(...rows.map((row) => row.value), 0);
  if (!rows.length || max <= 0) return <p className="chart-empty">{emptyText}</p>;
  // Room kept at the end of every track so the longest value label fits beside the longest bar.
  const reserve = Math.ceil(Math.max(...rows.map((row) => String(row.valueLabel ?? '').length)) * 7.2 + 14);
  return (
    <div className="barlist" ref={tip.box} role="list" aria-label={label} style={{ '--reserve': `${reserve}px` }}>
      {rows.map((row) => (
        <div key={row.key} className="barlist-row" role="listitem" tabIndex={0}
          onMouseEnter={(event) => tip.show(event, [row.valueLabel, row.label, ...(row.detail || [])])} onMouseLeave={tip.hide}
          onFocus={(event) => tip.show(event, [row.valueLabel, row.label, ...(row.detail || [])])} onBlur={tip.hide}>
          <span className="barlist-label">
            {row.swatch && <i style={{ background: row.swatch }} aria-hidden="true" />}
            <span>{row.label}</span>
          </span>
          <span className="barlist-track">
            <span className="barlist-bar" style={{ '--ratio': Math.max(row.value / max, row.value > 0 ? 0.015 : 0) }} />
            <b className="barlist-value">{row.valueLabel}</b>
          </span>
        </div>
      ))}
      {tip.node}
    </div>
  );
}

function niceTicks(max, integer) {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const normal = rough / magnitude;
  let step = (normal <= 1 ? 1 : normal <= 2 ? 2 : normal <= 2.5 ? 2.5 : normal <= 5 ? 5 : 10) * magnitude;
  if (integer) step = Math.max(1, Math.ceil(step));
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, index) => Math.round(index * step * 100) / 100);
}

// Vertical columns over time, one series. The latest and the highest column carry their value.
export function ColumnChart({ data, formatTick = (value) => value, integer = true, label, height = 168 }) {
  const tip = useTip();
  const max = Math.max(...data.map((item) => item.value), 0);
  const ticks = niceTicks(max, integer);
  const top = ticks.at(-1) || 1;
  const maxIndex = data.reduce((best, item, index) => (item.value > data[best].value ? index : best), 0);
  return (
    <div className="columns" ref={tip.box} role="img" aria-label={label}>
      <div className="columns-plot" style={{ height }}>
        <div className="columns-grid" aria-hidden="true">
          {[...ticks].reverse().map((tick) => <div key={tick} className="columns-gridline"><span>{formatTick(tick)}</span></div>)}
        </div>
        <div className="columns-bars">
          {data.map((item, index) => {
            const share = top ? (item.value / top) * 100 : 0;
            const labelled = item.value > 0 && (index === data.length - 1 || index === maxIndex);
            return (
              <div key={item.key} className="columns-slot" tabIndex={0}
                onMouseEnter={(event) => tip.show(event, [item.valueLabel, item.label, ...(item.detail || [])])} onMouseLeave={tip.hide}
                onFocus={(event) => tip.show(event, [item.valueLabel, item.label, ...(item.detail || [])])} onBlur={tip.hide}>
                <div className="columns-bar" style={{ height: `${share}%` }}>
                  {labelled && <b className="columns-cap">{item.valueLabel}</b>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="columns-axis" aria-hidden="true">
        {data.map((item) => <span key={item.key}>{item.short || item.label}</span>)}
      </div>
      {tip.node}
    </div>
  );
}

// Two or three series side by side in each period, on one count axis (never a second
// axis). Series colours come from tokens (--series-1, --series-2), so dark mode has its own
// steps. Only every few period names are written when there are many.
export function GroupedColumns({ data, series, label, height = 200, formatTick = (value) => value }) {
  const tip = useTip();
  const max = Math.max(0, ...data.flatMap((item) => item.values));
  const ticks = niceTicks(max, true);
  const top = ticks.at(-1) || 1;
  const every = Math.max(1, Math.ceil(data.length / 12));
  const lines = (item) => [item.label, ...series.map((entry, index) => `${entry.label}: ${entry.format ? entry.format(item.values[index]) : item.values[index]}`), ...(item.detail || [])];
  return (
    <div className="columns gcols" ref={tip.box} role="img" aria-label={label}>
      <div className="columns-plot" style={{ height }}>
        <div className="columns-grid" aria-hidden="true">
          {[...ticks].reverse().map((tick) => <div key={tick} className="columns-gridline"><span>{formatTick(tick)}</span></div>)}
        </div>
        <div className="columns-bars">
          {data.map((item) => (
            <div key={item.key} className="columns-slot gcols-slot" tabIndex={0}
              onMouseEnter={(event) => tip.show(event, lines(item))} onMouseLeave={tip.hide}
              onFocus={(event) => tip.show(event, lines(item))} onBlur={tip.hide}>
              {series.map((entry, index) => (
                <span key={entry.key} className="gcols-bar" style={{ height: `${(item.values[index] / top) * 100}%`, background: entry.color }} />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="columns-axis" aria-hidden="true">
        {data.map((item, index) => <span key={item.key}>{index % every === 0 || index === data.length - 1 ? item.short || item.label : ''}</span>)}
      </div>
      {tip.node}
    </div>
  );
}

// The key for a chart with more than one series: a swatch and the name, in text colours.
export function ChartLegend({ series }) {
  return (
    <ul className="chart-legend">
      {series.map((entry) => (
        <li key={entry.key}><i style={{ background: entry.color }} aria-hidden="true" />{entry.label}{entry.total !== undefined && <b>{entry.total}</b>}</li>
      ))}
    </ul>
  );
}

// A card that can swap its chart for the same numbers as a table.
export function ChartCard({ title, subtitle, table, children, actions, className }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Card title={title} subtitle={subtitle} className={cx('chart-card', className)}
      actions={(
        <>
          {actions}
          {table && (
            <button type="button" className="view-switch" onClick={() => setAsTable((value) => !value)} aria-pressed={asTable}>
              {asTable ? <><BarChart3 size={14} />Chart</> : <><Table2 size={14} />Table</>}
            </button>
          )}
        </>
      )}>
      {asTable && table ? (
        <div className="table-scroll">
          <table className="data-table compact">
            <thead><tr>{table.columns.map((column) => <th key={column} className={cx(column !== table.columns[0] && 'num')}>{column}</th>)}</tr></thead>
            <tbody>
              {table.rows.map((row, index) => (
                <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex} className={cx(cellIndex > 0 && 'num')}>{cell}</td>)}</tr>
              ))}
              {!table.rows.length && <tr><td colSpan={table.columns.length} className="muted">No data yet.</td></tr>}
            </tbody>
          </table>
        </div>
      ) : children}
    </Card>
  );
}
