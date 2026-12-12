// AOS26: what a page shows while its data loads, or when loading failed.
import { Alert } from './ui/Alert.jsx';
import { Button } from './ui/Button.jsx';

export function Loading({ what }) {
  return (
    <p className="text-sm text-secondary" role="status">
      Loading {what}…
    </p>
  );
}

export function LoadFailed({ what, error, onRetry }) {
  return (
    <Alert tone="danger" title={`Couldn't load ${what}.`}>
      <p>{error}</p>
      {onRetry && (
        <Button variant="tertiary" icon="refresh" onClick={onRetry} className="mt-2 -ml-4">
          Try again
        </Button>
      )}
    </Alert>
  );
}
