// AOS26: revenue chart on the Payments page (Figma S-09).
// Money received (paid payments) per day, or per month for long ranges.
// Ranges: 7 days, 30 days (default), 3 months, 12 months, or custom dates.
// It follows the page's Academy filter.
//
// How it's drawn: plain SVG, no chart library (nothing extra to install).
// One series, so one colour (the brand blue) and no legend. Hovering or
// tapping a bar shows its date and amount. "Show as table" gives the same
// numbers as a table, for screen readers and for copying.
import { useEffect, useRef, useState } from 'react';
import { Card } from '../../../components/ui/Card.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { TextField } from '../../../components/ui/TextField.jsx';
import { Table } from '../../../components/ui/Table.jsx';
import { LoadFailed } from '../../../components/LoadState.jsx';
import { useApi } from '../../../lib/useApi.js';
import { formatPaise } from '../../../lib/money.js';

const RANGES = [
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: '3m', label: '3 months' },
  { id: '12m', label: '12 months' },
  { id: 'custom', label: 'Custom' },
];

// Long and low (owner's ask, 12 Dec): the chart stretches across the row
// but is only 96px tall, so the payments table stays near the top.
const HEIGHT = 96;
const PAD = { top: 8, right: 8, bottom: 22, left: 56 };

/** "2026-12-05" -> "5 Dec" (days) or "Dec 2026" (months). */
function bucketLabel(start, bucket, long = false) {
  const d = new Date(`${start}T00:00:00Z`);
  return bucket === 'month'
    ? d.toLocaleDateString('en-IN', { month: long ? 'long' : 'short', year: 'numeric', timeZone: 'UTC' })
    : d.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        ...(long ? { year: 'numeric' } : {}),
        timeZone: 'UTC',
      });
}

/** A round top for the axis: 0, 1, 2, 2.5 or 5 times a power of 10. */
function niceMax(value) {
  if (value <= 0) return 100;
  const p = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= value);
}

/** Short rupees for axis labels: ₹1.5L, ₹20K. */
function shortRupees(paise) {
  const r = paise / 100;
  if (r >= 100000) return `₹${+(r / 100000).toFixed(1)}L`;
  if (r >= 1000) return `₹${+(r / 1000).toFixed(1)}K`;
  return `₹${r}`;
}

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    if (!ref.current) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function Bars({ data }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const points = data.points;
  const max = niceMax(Math.max(...points.map((p) => p.paise)));
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const slot = plotW / points.length;
  // Thin bars: at most 24px wide, with at least a 2px gap between them.
  const barW = Math.max(2, Math.min(24, slot * 0.7, slot - 2));
  const y = (paise) => PAD.top + plotH - (paise / max) * plotH;
  const ticks = [0, 1].map((f) => f * max); // only 0 and the top: there is no room for more
  // Label only some days so the words never crowd: about every 70px.
  const every = Math.max(1, Math.ceil(70 / slot));
  const shown = hover === null ? null : points[hover];

  return (
    <div ref={ref} className="relative">
      <svg width={width} height={HEIGHT} role="img" aria-label="Money received over time">
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={y(t)}
              y2={y(t)}
              stroke="var(--color-border-subtle)"
              strokeWidth={1}
            />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill="var(--color-text-muted)">
              {shortRupees(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const x = PAD.left + i * slot + (slot - barW) / 2;
          const h = Math.max(0, PAD.top + plotH - y(p.paise));
          const r = Math.min(4, barW / 2, h);
          const base = PAD.top + plotH;
          return (
            <g key={p.start}>
              {h > 0 && (
                // A bar with 4px round corners on top only, sitting on the baseline.
                <path
                  d={`M${x},${base} V${base - h + r} Q${x},${base - h} ${x + r},${base - h} H${x + barW - r}
                      Q${x + barW},${base - h} ${x + barW},${base - h + r} V${base} Z`}
                  fill="var(--color-bg-brand)"
                  opacity={hover === null || hover === i ? 1 : 0.55}
                />
              )}
              {i % every === 0 && (
                <text
                  x={PAD.left + i * slot + slot / 2}
                  y={HEIGHT - 6}
                  textAnchor="middle"
                  fontSize={12}
                  fill="var(--color-text-muted)"
                >
                  {bucketLabel(p.start, data.bucket)}
                </text>
              )}
              {/* The hover area is the whole column, bigger than the bar. */}
              <rect
                x={PAD.left + i * slot}
                y={PAD.top}
                width={slot}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onClick={() => setHover(i)}
              />
            </g>
          );
        })}
      </svg>
      {shown && (
        <div
          className="pointer-events-none absolute top-0 rounded-md border border-subtle bg-surface px-3 py-2 text-xs shadow-card"
          style={{
            left: Math.min(width - 160, Math.max(0, PAD.left + hover * slot + slot / 2 - 80)),
            width: 160,
          }}
        >
          <p className="text-secondary">{bucketLabel(shown.start, data.bucket, true)}</p>
          <p className="text-sm font-semibold text-primary">{formatPaise(shown.paise)}</p>
          <p className="text-muted">
            {shown.count} payment{shown.count === 1 ? '' : 's'}
          </p>
        </div>
      )}
    </div>
  );
}

export function RevenueChart({ academyId, refreshKey }) {
  const [range, setRange] = useState('30d');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [asTable, setAsTable] = useState(false);
  const q = new URLSearchParams({ range });
  if (range === 'custom') {
    q.set('from', custom.from);
    q.set('to', custom.to);
  }
  if (academyId) q.set('academyId', academyId);
  const customReady = range !== 'custom' || (custom.from && custom.to);
  const { data, error, reload } = useApi(customReady ? `/api/owner/payments/revenue?${q}` : null);

  // The page's Refresh button reloads the chart too.
  useEffect(() => {
    if (refreshKey) reload();
  }, [refreshKey, reload]);

  return (
    <Card
      title="Revenue"
      actions={
        <div className="flex flex-wrap items-center gap-1">
          <div role="group" aria-label="Time range" className="flex flex-wrap gap-1">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={range === r.id}
                onClick={() => setRange(r.id)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                  range === r.id ? 'bg-brand-subtle text-brand' : 'text-secondary hover:text-primary'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          {data && (
            <Button variant="tertiary" onClick={() => setAsTable((t) => !t)}>
              {asTable ? 'Show as chart' : 'Show as table'}
            </Button>
          )}
        </div>
      }
    >
      {range === 'custom' && (
        <div className="mb-4 flex flex-wrap gap-3">
          <TextField
            label="From"
            type="date"
            value={custom.from}
            onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
          />
          <TextField
            label="To"
            type="date"
            value={custom.to}
            onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
          />
        </div>
      )}
      {!customReady && <p className="text-sm text-secondary">Choose both dates to see the chart.</p>}
      {error && <LoadFailed what="the revenue chart" error={error} onRetry={reload} />}
      {customReady && !data && !error && <p className="text-sm text-secondary">Loading…</p>}
      {data && (
        <>
          <div className="mb-2 flex flex-wrap items-baseline gap-x-3">
            <p className="text-xl font-semibold text-primary">{formatPaise(data.totalPaise)}</p>
            <p className="text-sm text-secondary">
              from {data.count} payment{data.count === 1 ? '' : 's'}, {bucketLabel(data.from, 'day', true)} to{' '}
              {bucketLabel(data.to, 'day', true)}
            </p>
          </div>
          {asTable ? (
            <Table
              caption="Money received"
              rowKey="start"
              columns={[
                {
                  key: 'start',
                  header: data.bucket === 'month' ? 'Month' : 'Day',
                  render: (p) => bucketLabel(p.start, data.bucket, true),
                },
                { key: 'paise', header: 'Received', align: 'right', render: (p) => formatPaise(p.paise) },
                { key: 'count', header: 'Payments', align: 'right' },
              ]}
              rows={data.points}
            />
          ) : (
            <Bars data={data} />
          )}
        </>
      )}
    </Card>
  );
}
