// AOS26: an assessment's state in the server's words (D-74), never colour alone (Figma rule).
import { Badge } from '../../../components/ui/Badge.jsx';

/** @param {{ assessment: { status: string, statusWords: string } }} props */
export function AssessmentStatusBadge({ assessment }) {
  return <Badge tone={assessment.status === 'sent' ? 'brand' : 'neutral'}>{assessment.statusWords}</Badge>;
}
