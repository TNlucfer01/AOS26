// AOS26: shared usage bar, rule U-11 (Figma: Components > Progress bar, 3:120).
//   Normal  under 80%  brand blue
//   Warning 80-99%     amber
//   Full    100%       red, number ends with "!"
//   Done    goal reached (pass `done`), green with "✓"
// The bar never relies on colour alone: the numbers are always shown too.

function levelFor(percent, done) {
  if (done) return 'done';
  if (percent >= 100) return 'full';
  if (percent >= 80) return 'warning';
  return 'normal';
}

const fills = {
  normal: 'bg-progress-normal',
  warning: 'bg-progress-warning',
  full: 'bg-progress-full',
  done: 'bg-progress-done',
};
const numbers = {
  normal: 'text-primary',
  warning: 'text-warning-strong',
  full: 'text-danger font-semibold',
  done: 'text-primary',
};

export function ProgressBar({ label, used, limit, done = false }) {
  // Rounded down, so 199 of 200 is still "nearly full", not full.
  const percent = limit > 0 ? Math.floor((used * 100) / limit) : 0;
  const level = levelFor(percent, done);
  const suffix = level === 'full' ? ' !' : level === 'done' ? ' ✓' : '';

  return (
    <div className="flex items-center gap-2">
      {label && <span className="min-w-24 text-sm text-secondary">{label}</span>}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={used}
        aria-valuemin={0}
        aria-valuemax={limit}
        className="h-2 w-30 overflow-hidden rounded-full bg-progress-track"
      >
        <div
          className={`h-full rounded-full ${fills[level]}`}
          style={{ width: `${Math.min(percent, 100)}%` }}
        />
      </div>
      <span className={`text-sm whitespace-nowrap ${numbers[level]}`}>
        {used}/{limit}
        {suffix}
      </span>
    </div>
  );
}
