// AOS26: an assessment's state in words (never colour alone, Figma rule).
// "sent" in the database means students can take it now, so it reads "Open".
import { Badge } from '../../../components/ui/Badge.jsx';

export function AssessmentStatusBadge({ status }) {
  return status === 'sent' ? <Badge tone="brand">Open</Badge> : <Badge tone="neutral">Closed</Badge>;
}
