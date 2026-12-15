// AOS26: an academy's standing as a Badge: always a word, never colour alone
// (Figma rule). The server sends the standing and its words; this only picks
// the colour. Used by the Academies table and the academy's own page.
import { Badge } from '../../../components/ui/Badge.jsx';

const TONES = { active: 'success', expired: 'danger', paused: 'warning', pending_payment: 'warning' };

export function StatusBadge({ academy }) {
  const tone = TONES[academy.standing] ?? 'warning';
  const standing = (
    <Badge tone={tone} icon={academy.standing === 'pending_payment' ? 'circle' : undefined}>
      {academy.standingWords}
    </Badge>
  );
  if (!academy.archivedAt) return standing;
  // D-77: archived only moves it in the list, so its standing still shows.
  return (
    <span className="inline-flex flex-wrap gap-1">
      {standing}
      <Badge tone="neutral">Archived</Badge>
    </span>
  );
}
