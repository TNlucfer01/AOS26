// AOS26: small helpers for showing numbers people read.

/** 540 seconds -> "9:00"; 3725 -> "1:02:05". null -> "—". */
export function formatDuration(totalSeconds) {
  if (totalSeconds === null || totalSeconds === undefined) return '—';
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = String(totalSeconds % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** 92 -> "92%". Not worked out yet -> "—". */
export function formatPercent(value) {
  return value === null || value === undefined ? '—' : `${value}%`;
}

/** 16.5 out of 20 -> "16.5/20". No mark yet -> "—". No shared total (papers differ) -> "16.5". */
export function formatMark(score, outOf) {
  if (score === null || score === undefined) return '—';
  return outOf === null ? `${score}` : `${score}/${outOf}`;
}
