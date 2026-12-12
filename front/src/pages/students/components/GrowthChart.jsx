// AOS26: the growth graph on a student's portfolio (S-14). Two small line
// charts stacked, sharing the same tests along the bottom: accuracy (%) on
// top, time taken (minutes) below. Each line is named at its end (usability
// review U-13), so nobody has to match colours to a legend.
// Why two charts and not one with two scales: a % and a time don't share a
// unit, and two y-axes on one chart are easy to misread.
// Plain SVG, no chart library. The tests table under it has the same numbers.
import { useEffect, useRef, useState } from 'react';
import { formatDuration } from '../../../lib/format.js';

const HEIGHT = 140;
const PAD = { top: 12, right: 96, bottom: 24, left: 48 };

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    if (!ref.current) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(320, entry.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** "2026-12-05T…" -> "5 Dec" */
function shortDate(value) {
  return new Date(value).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

function LineChart({ width, points, max, colour, name, tickText, endText, showDates }) {
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  // One test sits in the middle; more spread from left edge to right edge.
  const x = (i) => PAD.left + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
  const y = (v) => PAD.top + plotH - (v / max) * plotH;
  const drawn = points.map((p, i) => ({ ...p, i })).filter((p) => p.value !== null);
  const path = drawn.map((p, k) => `${k ? 'L' : 'M'}${x(p.i)},${y(p.value)}`).join(' ');
  const last = drawn.at(-1);
  // Label dates on about every 80px so they don't crowd.
  const every = Math.max(1, Math.ceil(80 / (plotW / Math.max(1, points.length - 1))));

  return (
    <svg width={width} height={HEIGHT} role="img" aria-label={`${name} by test`}>
      {[0, max / 2, max].map((t) => (
        <g key={t}>
          <line
            x1={PAD.left}
            x2={PAD.left + plotW}
            y1={y(t)}
            y2={y(t)}
            stroke="var(--color-border-subtle)"
            strokeWidth={1}
          />
          <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill="var(--color-text-muted)">
            {tickText(t)}
          </text>
        </g>
      ))}
      {path && <path d={path} fill="none" stroke={colour} strokeWidth={2} strokeLinejoin="round" />}
      {drawn.map((p) => (
        <circle key={p.i} cx={x(p.i)} cy={y(p.value)} r={3.5} fill={colour}>
          <title>{`${p.label}: ${endText(p.value)}`}</title>
        </circle>
      ))}
      {last && (
        <text x={x(last.i) + 10} y={y(last.value) + 4} fontSize={12} fontWeight={600} fill={colour}>
          {name} {endText(last.value)}
        </text>
      )}
      {showDates &&
        points.map((p, i) =>
          i % every === 0 || i === points.length - 1 ? (
            <text
              key={p.label + i}
              x={x(i)}
              y={HEIGHT - 6}
              textAnchor="middle"
              fontSize={12}
              fill="var(--color-text-muted)"
            >
              {p.label}
            </text>
          ) : null,
        )}
    </svg>
  );
}

export function GrowthChart({ results }) {
  const [ref, width] = useWidth();
  if (!results.length) {
    return <p className="text-sm text-secondary">No tests yet. The graph starts after the first test.</p>;
  }
  const accuracy = results.map((r) => ({ label: shortDate(r.takenAt), value: r.accuracyPercent }));
  const minutes = results.map((r) => ({
    label: shortDate(r.takenAt),
    value: r.timeTakenSeconds === null ? null : r.timeTakenSeconds / 60,
  }));
  const maxMinutes = Math.max(1, ...minutes.map((m) => m.value ?? 0));
  // A round top for the time axis: the next whole 5 minutes.
  const timeTop = Math.ceil(maxMinutes / 5) * 5;

  return (
    <div ref={ref} className="flex flex-col gap-2">
      <LineChart
        width={width}
        points={accuracy}
        max={100}
        colour="var(--color-bg-brand)"
        name="Accuracy"
        tickText={(t) => `${t}%`}
        endText={(v) => `${Math.round(v)}%`}
        showDates={false}
      />
      <LineChart
        width={width}
        points={minutes}
        max={timeTop}
        colour="var(--color-bg-accent)"
        name="Time"
        tickText={(t) => `${t}m`}
        endText={(v) => formatDuration(Math.round(v * 60))}
        showDates
      />
    </div>
  );
}
