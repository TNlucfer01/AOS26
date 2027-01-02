// AOS26: while registration is open, the academies that could still enter
// students and have entered none (D-94), with Remind on each and on all.
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/Button.jsx';
import { Card } from '../../components/ui/Card.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { RemindAll } from '../../components/RemindAll.jsx';
import { useApi } from '../../lib/useApi.js';
import { useSend } from '../../lib/useSend.js';
import { formatCount } from '../../lib/money.js';

export function NotEnteredCard({ competitionId, say }) {
  const path = `/api/owner/competitions/${competitionId}/not-entered`;
  const { data, error, reload } = useApi(path);
  const { busyId, send } = useSend(say);
  const [shown, setShown] = useState(false);

  const failed = error && <LoadFailed what="the academies not entered yet" error={error} onRetry={reload} />;
  if (!data) return failed || <Loading what="the academies not entered yet" />;
  if (!data.open || data.academies.length === 0) return failed || null;

  const count = data.academies.length;
  const columns = [
    {
      key: 'academy',
      header: 'Academy',
      sortValue: (r) => r.academyName,
      render: (r) => (
        <Link to={`/academies/${r.academyId}`} className="font-semibold text-brand hover:underline">
          {r.academyName}
        </Link>
      ),
    },
    {
      key: 'students',
      header: 'Active students',
      align: 'right',
      sortValue: (r) => r.students,
      render: (r) => <span className="tabular-nums">{formatCount(r.students)}</span>,
    },
    {
      key: 'phone',
      header: 'Phone',
      sortValue: (r) => r.phone,
      render: (r) => <span className="tabular-nums">{r.phone}</span>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (r) => (
        <Button
          variant="tertiary"
          busy={busyId === r.academyId}
          busyLabel="Sending…"
          aria-label={`Remind ${r.academyName}`}
          onClick={() => send(r.academyId, `${path}/${r.academyId}/remind`, `${r.academyName}: `)}
        >
          Remind
        </Button>
      ),
    },
  ];

  return (
    <Card
      title={`${formatCount(count)} ${count === 1 ? 'academy has' : 'academies have'} not entered yet · ${formatCount(data.seatsLeft)} ${data.seatsLeft === 1 ? 'seat' : 'seats'} left`}
      actions={
        <>
          <RemindAll
            rows={data.academies}
            path={(academyId) => `${path}/${academyId}/remind`}
            about="that registration is open and how many seats are left"
            say={say}
          />
          <Button variant="secondary" aria-expanded={shown} onClick={() => setShown(!shown)}>
            {shown ? 'Hide' : 'Show'}
          </Button>
        </>
      }
    >
      {failed}
      {shown && (
        <Table
          caption="Academies not entered yet"
          columns={columns}
          rows={data.academies}
          rowKey="academyId"
        />
      )}
    </Card>
  );
}
