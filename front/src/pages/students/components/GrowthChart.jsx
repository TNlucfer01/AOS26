// AOS26: interactive growth bar chart on a student's portfolio (S-14).
// Shows per-test Accuracy (%) and Time taken (minutes) side by side.
// Clicking any bar selects that test and pins an annotation callout with its
// test name, date, Level, score (score/outOf), accuracy %, and time taken.
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../../components/ui/Icon.jsx';
import { buildBarSeries, computeChartScale, togglePinnedIndex } from './growthChartModel.js';

// The dark gold: the button gold is too light to see well on white (2.6:1).
const TIME_COLOR = 'var(--color-text-accent)';

const HEIGHT = 180;
const PAD = { top: 14, right: 44, bottom: 26, left: 44 };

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

/** SVG path for a bar with rounded top corners sitting on the baseline. */
function barPath(x, base, width, height) {
  const r = Math.min(4, width / 2, height);
  return `M${x},${base} V${base - height + r} Q${x},${base - height} ${x + r},${base - height} H${x + width - r} Q${x + width},${base - height} ${x + width},${base - height + r} V${base} Z`;
}

export function GrowthChart({ results }) {
  const [ref, width] = useWidth();
  const [selectedIndex, setSelectedIndex] = useState(null);
  const items = buildBarSeries(results);

  if (!items.length) {
    return <p className="text-sm text-secondary">No tests yet. The graph starts after the first test.</p>;
  }

  const { accuracyMax, timeMax } = computeChartScale(items);
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const base = PAD.top + plotH;
  const slot = plotW / items.length;
  const groupW = Math.min(44, Math.max(8, slot * 0.72));
  const gap = Math.min(4, Math.max(1, groupW * 0.12));
  const barW = Math.max(2, (groupW - gap) / 2);
  const every = Math.max(1, Math.ceil(70 / slot));

  const yAccuracy = (v) => PAD.top + plotH - (v / accuracyMax) * plotH;
  const yTime = (v) => PAD.top + plotH - (v / timeMax) * plotH;
  const pinned = selectedIndex !== null && selectedIndex < items.length ? items[selectedIndex] : null;

  const handleToggle = (index) => setSelectedIndex((cur) => togglePinnedIndex(cur, index));

  return (
    <div ref={ref} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-secondary">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-brand" aria-hidden="true" />
            Accuracy (%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: TIME_COLOR }}
              aria-hidden="true"
            />
            Time (min)
          </span>
        </div>
        <span className="text-muted">Click a bar to pin test details</span>
      </div>

      <svg width={width} height={HEIGHT} role="img" aria-label="Student growth bar chart by test">
        {[0, 0.5, 1].map((fraction) => {
          const y = PAD.top + plotH * (1 - fraction);
          return (
            <g key={fraction}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y}
                y2={y}
                stroke="var(--color-border-subtle)"
                strokeWidth={1}
              />
              <text x={PAD.left - 8} y={y + 4} textAnchor="end" fontSize={12} fill="var(--color-text-muted)">
                {`${Math.round(fraction * accuracyMax)}%`}
              </text>
              <text
                x={width - PAD.right + 8}
                y={y + 4}
                textAnchor="start"
                fontSize={12}
                fill="var(--color-text-muted)"
              >
                {`${+(fraction * timeMax).toFixed(1)}m`}
              </text>
            </g>
          );
        })}

        {items.map((item, i) => {
          const slotX = PAD.left + i * slot;
          const groupX = slotX + (slot - groupW) / 2;
          const isSelected = pinned?.index === i;
          const dimmed = pinned !== null && !isSelected;
          const opacity = dimmed ? 0.45 : 1;

          const accH =
            item.accuracyPercent === null
              ? 0
              : Math.max(0, base - yAccuracy(Math.min(accuracyMax, item.accuracyPercent)));
          const timeH =
            item.timeMinutes === null ? 0 : Math.max(0, base - yTime(Math.min(timeMax, item.timeMinutes)));

          return (
            <g key={`${item.name}-${i}`}>
              {isSelected && (
                <rect
                  x={groupX - 4}
                  y={PAD.top}
                  width={groupW + 8}
                  height={plotH}
                  rx={6}
                  fill="var(--color-bg-brand-subtle)"
                />
              )}
              {accH > 0 && (
                <path d={barPath(groupX, base, barW, accH)} fill="var(--color-bg-brand)" opacity={opacity} />
              )}
              {timeH > 0 && (
                <path
                  d={barPath(groupX + barW + gap, base, barW, timeH)}
                  fill={TIME_COLOR}
                  opacity={opacity}
                />
              )}
              {(i % every === 0 || i === items.length - 1) && (
                <text
                  x={slotX + slot / 2}
                  y={HEIGHT - 6}
                  textAnchor="middle"
                  fontSize={12}
                  fill={isSelected ? 'var(--color-text-primary)' : 'var(--color-text-muted)'}
                  fontWeight={isSelected ? 600 : 400}
                >
                  {item.shortDateLabel}
                </text>
              )}
              <rect
                x={slotX}
                y={PAD.top}
                width={slot}
                height={plotH}
                fill="transparent"
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={`${item.name}, ${item.fullDateLabel}, Accuracy ${item.accuracyLabel}, Time ${item.timeLabel}`}
                onClick={() => handleToggle(i)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleToggle(i);
                  }
                }}
              >
                <title>{`${item.name} (${item.fullDateLabel}) — Accuracy: ${item.accuracyLabel}, Time: ${item.timeLabel}`}</title>
              </rect>
            </g>
          );
        })}
      </svg>

      {pinned && (
        <div
          role="region"
          aria-label="Pinned test annotation"
          className="flex flex-col gap-3 rounded-md border border-brand bg-brand-subtle px-4 py-3 text-sm"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col">
              <span className="font-semibold text-primary">
                {pinned.name}
                {pinned.autoSubmitted && (
                  <span className="ml-2 text-xs font-normal text-secondary">(Time ran out)</span>
                )}
              </span>
              <span className="text-xs text-secondary">{pinned.fullDateLabel}</span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedIndex(null)}
              aria-label="Close annotation"
              className="rounded-sm p-1 text-secondary hover:bg-surface hover:text-primary"
            >
              <Icon name="x" size={16} />
            </button>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-secondary">Level</dt>
              <dd className="font-medium text-primary">{pinned.levelLabel}</dd>
            </div>
            <div>
              <dt className="text-xs text-secondary">Score</dt>
              <dd className="font-medium tabular-nums text-primary">{pinned.scoreLabel}</dd>
            </div>
            <div>
              <dt className="text-xs text-secondary">Accuracy</dt>
              <dd className="font-medium tabular-nums text-primary">{pinned.accuracyLabel}</dd>
            </div>
            <div>
              <dt className="text-xs text-secondary">Time taken</dt>
              <dd className="font-medium tabular-nums text-primary">{pinned.timeLabel}</dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}
