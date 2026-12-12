// AOS26: an academy's state as a Badge: always a word, never colour alone
// (Figma rule). Used by the Academies table and the academy's own page.
import { Badge } from '../../../components/ui/Badge.jsx';

export function StatusBadge({ status, paused = false }) {
  if (paused) return <Badge tone="warning">Login paused</Badge>;
  if (status === 'active') return <Badge tone="success">Active</Badge>;
  if (status === 'expired') return <Badge tone="danger">Expired</Badge>;
  return (
    <Badge tone="warning" icon="circle">
      Not paid yet
    </Badge>
  );
}
