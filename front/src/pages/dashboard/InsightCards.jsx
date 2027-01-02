// AOS26: the Dashboard's cards for what could become a problem (D-94): renewals
// kept and lost, academies that have gone quiet, and messages that didn't
// arrive. They load on their own, so a slow answer never holds up the rest.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/Button.jsx';
import { Card } from '../../components/ui/Card.jsx';
import { StatCard } from '../../components/ui/StatCard.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { RemindAll } from '../../components/RemindAll.jsx';
import { pageChanged } from '../../lib/pageChange.js';
import { useApi } from '../../lib/useApi.js';
import { useSend } from '../../lib/useSend.js';
import { sentToast } from '../../lib/sentToast.js';
import { daysFromNow, formatDate, formatDateTime } from '../../lib/dates.js';
import { formatCount, formatPaise } from '../../lib/money.js';
import { ResendMessageDialog } from '../academies/detail/ResendMessageDialog.jsx';

/** In the address of "See messages" (services/owner.today.js on the server). */
const NOT_ARRIVED = 'not-arrived';

const academyColumn = {
  key: 'academy',
  header: 'Academy',
  sortValue: (r) => r.academyName,
  render: (r) =>
    r.academyId ? (
      <Link to={`/academies/${r.academyId}`} className="font-semibold text-brand hover:underline">
        {r.academyName}
      </Link>
    ) : (
      '—'
    ),
};

function Renewals({ renewals }) {
  const ended = renewals.kept + renewals.lost;
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard
        label="Renewed, last 3 months"
        value={formatCount(renewals.kept)}
        helper={ended ? `${formatCount(renewals.kept)} of ${formatCount(ended)} stayed` : 'No plan ended'}
      />
      <StatCard
        label="Not renewed, last 3 months"
        value={formatCount(renewals.lost)}
        helper="See expired academies"
        to="/academies?status=expired"
      />
      <StatCard
        label="Expected in the next 30 days"
        value={formatPaise(renewals.expectedPaise)}
        helper={`If ${formatCount(renewals.endingSoon)} ${renewals.endingSoon === 1 ? 'academy renews' : 'academies renew'} the same plan`}
      />
    </div>
  );
}

function QuietAcademies({ academies, say }) {
  const { busyId, send } = useSend(say);
  const columns = [
    academyColumn,
    {
      key: 'lastTest',
      header: 'Last assessment',
      sortValue: (r) => r.lastTestAt,
      render: (r) =>
        r.lastTestAt ? (
          <span className="flex flex-col tabular-nums">
            {formatDate(r.lastTestAt)}
            <span className="text-xs text-secondary">{daysFromNow(r.lastTestAt)}</span>
          </span>
        ) : (
          'Never sent one'
        ),
    },
    {
      key: 'credits',
      header: 'Credits left',
      align: 'right',
      sortValue: (r) => r.creditsLeft,
      render: (r) => <span className="tabular-nums">{formatCount(r.creditsLeft)}</span>,
    },
    {
      key: 'ends',
      header: 'Plan ends',
      sortValue: (r) => r.planEndsAt,
      render: (r) => <span className="tabular-nums">{formatDate(r.planEndsAt)}</span>,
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
          onClick={() =>
            send(r.academyId, `/api/owner/academies/${r.academyId}/quiet-reminder`, `${r.academyName}: `)
          }
        >
          Remind
        </Button>
      ),
    },
  ];
  return (
    <Card
      title="Academies that have gone quiet"
      actions={
        <RemindAll
          rows={academies}
          path={(id) => `/api/owner/academies/${id}/quiet-reminder`}
          about="that their test credits are waiting"
          say={say}
        />
      }
    >
      <Table
        caption="Academies that have gone quiet"
        columns={columns}
        rows={academies}
        rowKey="academyId"
        empty={{
          icon: 'check',
          title: 'Every academy is active',
          message: 'Each one with a running plan sent an assessment in the last 30 days.',
        }}
      />
    </Card>
  );
}

function FailedMessages({ messages, say }) {
  const { busyId, send } = useSend(say);
  const [editing, setEditing] = useState(null);

  // The morning email leads here, before this card is there to jump to.
  useEffect(() => {
    if (window.location.hash === `#${NOT_ARRIVED}`) document.getElementById(NOT_ARRIVED)?.scrollIntoView();
  }, []);

  // An email can go to a corrected address; the others go where they went before.
  async function resend(message) {
    if (message.channel === 'email') setEditing(message);
    else await send(message.id, `/api/owner/messages/${message.id}/resend`);
  }

  const columns = [
    academyColumn,
    {
      key: 'message',
      header: 'Message',
      sortValue: (r) => r.triggerWords,
      render: (r) => (
        <span className="flex flex-col">
          {r.triggerWords}
          <span className="text-xs break-all text-secondary">
            {r.channelWords}
            {r.recipient && ` to ${r.studentName ?? r.recipient}`}
          </span>
        </span>
      ),
    },
    { key: 'error', header: 'Why', sortValue: (r) => r.error, render: (r) => r.error ?? 'No reason given' },
    {
      key: 'when',
      header: 'When',
      sortValue: (r) => r.createdAt,
      render: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt)}</span>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (r) =>
        r.canResend && (
          <Button
            variant="tertiary"
            busy={busyId === r.id}
            busyLabel="Sending…"
            aria-label={`Resend ${r.triggerWords} to ${r.studentName ?? r.recipient ?? r.academyName}`}
            onClick={() => resend(r)}
          >
            Resend
          </Button>
        ),
    },
  ];
  return (
    <Card id={NOT_ARRIVED} title="Messages that didn't arrive, last 7 days">
      <Table
        caption="Messages that didn't arrive"
        columns={columns}
        rows={messages}
        empty={{ icon: 'check', title: 'Every message arrived', message: 'None failed in the last 7 days.' }}
      />
      {editing && (
        <ResendMessageDialog
          message={editing}
          onClose={() => setEditing(null)}
          onDone={(sent) => {
            setEditing(null);
            say(sentToast([sent]));
            pageChanged();
          }}
        />
      )}
    </Card>
  );
}

export function InsightCards({ say }) {
  const { data, error, reload } = useApi('/api/owner/dashboard/insights');
  const failed = error && (
    <LoadFailed what="the renewals and quiet academies" error={error} onRetry={reload} />
  );
  if (!data) return failed || <Loading what="the renewals and quiet academies" />;
  return (
    <>
      {failed}
      <Renewals renewals={data.renewals} />
      <QuietAcademies academies={data.quietAcademies} say={say} />
      <FailedMessages messages={data.failedMessages} say={say} />
    </>
  );
}
