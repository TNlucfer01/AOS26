// AOS26: what a page shows while its data loads, or when loading failed.
import { noOtherProps } from '../lib/wrongInput.js';
import { Alert } from './ui/Alert.jsx';
import { Button } from './ui/Button.jsx';

export function Loading({ what }) {
  return (
    <p className="text-sm text-secondary" role="status">
      Loading {what}…
    </p>
  );
}

/**
 * `error` is the error that was caught, or its words. When only a reload failed,
 * useApi still has the data: draw this above it and don't return it alone, or an
 * open dialog and what is typed in it are gone.
 *   const failed = error && <LoadFailed … />;
 *   if (!data) return failed || <Loading … />;
 */
export function LoadFailed({ what, error, onRetry, ...rest }) {
  noOtherProps('LoadFailed', rest);
  return (
    <Alert tone="danger" title={`Couldn't load ${what}.`}>
      <p>{typeof error === 'string' ? error : error?.message}</p>
      {onRetry && (
        <Button variant="tertiary" icon="refresh" onClick={onRetry} className="mt-2 -ml-4">
          Try again
        </Button>
      )}
    </Alert>
  );
}
