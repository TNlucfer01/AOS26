// AOS26: shown for an address that doesn't exist.
import { Link } from 'react-router';
import { Card } from '../components/ui/Card.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';

export function NotFoundPage() {
  return (
    <Card>
      <EmptyState
        icon="alert"
        title="Page not found"
        message="This address doesn't match any page."
        action={
          <Link to="/" className="text-sm font-semibold text-brand">
            Go to the dashboard
          </Link>
        }
      />
    </Card>
  );
}
