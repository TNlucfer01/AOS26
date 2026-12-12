// AOS26: "1–25 of 120" with Previous / Next, under a long table.
import { Button } from './ui/Button.jsx';

export function Pagination({ page, pageSize, total, onPage }) {
  if (total <= pageSize) return null;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-end gap-3 text-sm text-secondary">
      <span className="tabular-nums">
        {first}–{last} of {total}
      </span>
      <Button variant="secondary" icon="chevron-left" disabled={page === 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <Button variant="secondary" disabled={last >= total} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </nav>
  );
}
