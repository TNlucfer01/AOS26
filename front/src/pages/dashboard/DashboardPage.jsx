// AOS26: Dashboard stand-in for M00. Until M03 builds the real dashboard, it
// shows whether the website can reach the API and the database, which is the
// first thing to check after a deploy.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../api/client.js';
import { Alert } from '../../components/ui/Alert.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Card } from '../../components/ui/Card.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';

function useApiHealth() {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let cancelled = false; // stops a late answer from updating a page you've left
    api('/api/health')
      .then((data) => !cancelled && setState({ loading: false, data }))
      .catch((error) => !cancelled && setState({ loading: false, error }));
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}

function StatusRow({ name, loading, ok, okText = 'Connected', badText }) {
  return (
    <div className="flex items-center justify-between border-t border-subtle py-3 first:border-t-0">
      <dt className="text-sm text-secondary">{name}</dt>
      <dd>
        {loading ? (
          <Badge>Checking…</Badge>
        ) : ok ? (
          <Badge tone="success" icon="check">
            {okText}
          </Badge>
        ) : (
          <Badge tone="danger" icon="alert">
            {badText}
          </Badge>
        )}
      </dd>
    </div>
  );
}

export function DashboardPage() {
  const health = useApiHealth();

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="What needs your attention today"
        actions={
          // There is no public sign-up page: the owner adds every academy.
          <Button icon="plus" disabled title="Comes with M04">
            Add academy
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="System check">
          <dl>
            <StatusRow name="API" loading={health.loading} ok={!health.error} badText="Not reachable" />
            <StatusRow
              name="Database"
              loading={health.loading}
              ok={health.data?.database === 'up'}
              badText="Not connected"
            />
          </dl>
          {health.error && (
            <div className="mt-4">
              <Alert tone="danger" title="The website can't reach the API">
                {health.error.message}
              </Alert>
            </div>
          )}
        </Card>

        <Card title="Coming next">
          <p className="text-sm text-secondary">
            The real dashboard (renewals, money this month) is built in M03. Every Figma component is on the{' '}
            <Link to="/components" className="font-semibold text-brand">
              components page
            </Link>
            .
          </p>
        </Card>
      </div>
    </>
  );
}
