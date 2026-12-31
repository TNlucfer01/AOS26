// AOS26: a payment's state and method as words (never colour alone).
import { Badge } from '../../../components/ui/Badge.jsx';

export function PaymentStatusBadge({ status, cancelled = false, needsLook = null }) {
  if (needsLook !== null)
    return (
      <Badge tone="warning" icon="alert">
        Needs a look
      </Badge>
    );
  if (status === 'paid') return <Badge tone="success">Paid</Badge>;
  if (cancelled) return <Badge tone="neutral">Cancelled</Badge>;
  if (status === 'failed') return <Badge tone="danger">Failed</Badge>;
  return (
    <Badge tone="warning" icon="clock">
      Waiting
    </Badge>
  );
}
