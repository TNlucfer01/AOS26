// AOS26: number card for the dashboard and competition page (Figma: Stat card, 5:23).
// Figma rule: the big number is the first thing the eye sees. When it has a
// helper link, the whole card is clickable.
import { Link } from 'react-router';

export function StatCard({ label, value, helper, to, className = '' }) {
  const body = (
    <>
      <span className="text-xs font-semibold tracking-overline text-secondary uppercase">{label}</span>
      <span className="text-2xl font-semibold text-primary">{value}</span>
      {helper && <span className="text-xs text-brand">{helper}</span>}
    </>
  );
  const box = `flex flex-col gap-2 rounded-lg border border-subtle bg-surface p-4 shadow-card ${className}`;

  return to ? (
    <Link to={to} className={`${box} no-underline transition-shadow hover:shadow-raised`}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}
