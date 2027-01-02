// AOS26: "3 things need you" on top of the Dashboard (D-102): what waits for the owner,
// each with the one button that leads to it. The server makes the list and its words
// (services/owner.today.js); the morning email says the same.
import { Link } from 'react-router';
import { Alert } from '../../components/ui/Alert.jsx';
import { LoadFailed } from '../../components/LoadState.jsx';
import { useApi } from '../../lib/useApi.js';

const linkLook =
  'inline-flex h-9 items-center rounded-md border border-input bg-surface px-3 text-sm font-semibold whitespace-nowrap text-primary hover:bg-subtle';

/** On this page a plain link jumps to the card; to another page the router's does. */
function Go({ path, label, children }) {
  return path.startsWith('/#') ? (
    <a href={path.slice(1)} aria-label={label} className={linkLook}>
      {children}
    </a>
  ) : (
    <Link to={path} aria-label={label} className={linkLook}>
      {children}
    </Link>
  );
}

export function NeedsYou() {
  const { data, error, reload } = useApi('/api/owner/dashboard/needs-you');
  if (!data) return error ? <LoadFailed what="what needs you" error={error} onRetry={reload} /> : null;
  const { items } = data;
  if (items.length === 0) return <Alert tone="success" title="Nothing needs you right now" />;
  return (
    <Alert
      tone="warning"
      title={items.length === 1 ? '1 thing needs you' : `${items.length} things need you`}
    >
      <ul className="mt-2 flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.kind} className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-primary">{item.words}</span>
            <Go path={item.path} label={`${item.button}: ${item.words}`}>
              {item.button}
            </Go>
          </li>
        ))}
      </ul>
    </Alert>
  );
}
