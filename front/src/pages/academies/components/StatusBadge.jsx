// AOS26: an academy's standing as a Badge: always a word, never colour alone
// (Figma rule). The server sends the standing and its words; this only picks
// the colour. Used by the Academies table and the academy's own page.
import { Badge } from '../../../components/ui/Badge.jsx';

const TONES = { active: 'success', expired: 'danger', paused: 'warning', pending_payment: 'warning' };

export function StatusBadge({ academy }) {
  const tone = TONES[academy.standing] ?? 'warning';
  return (
    <Badge tone={tone} icon={academy.standing === 'pending_payment' ? 'circle' : undefined}>
      {academy.standingWords}
    </Badge>
  );
}
