// AOS26: shown in place of a page that broke while it was drawn, so the owner
// sees words and a way on instead of the router's "Unexpected Application
// Error!". Inside the shell the menu stays (App.jsx).
import { Button } from '../components/ui/Button.jsx';
import { Card } from '../components/ui/Card.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';

export function PageError() {
  return (
    <Card>
      <EmptyState
        icon="alert"
        title="Something went wrong on this page"
        message="What you saved is safe. Try again, or open another page."
        action={<Button onClick={() => window.location.reload()}>Try again</Button>}
      />
    </Card>
  );
}
