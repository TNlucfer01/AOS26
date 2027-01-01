// AOS26: S-14 Student portfolio (M09, US-16). One student on one page:
// details, a growth graph (accuracy and time per test), every test they took,
// and their level history (the Messages sent card was taken off in the owner's
// review, 15 Dec: students get no messages from us). The owner can also send
// a new login, edit or delete the student from here.
// Opened by clicking a student's name (Students page, or an academy's
// Students tab).
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ActionButton } from '../../components/ActionButton.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Card } from '../../components/ui/Card.jsx';
import { Icon } from '../../components/ui/Icon.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { usePageTitle } from '../../lib/usePageTitle.js';
import { useApi } from '../../lib/useApi.js';
import { formatDate } from '../../lib/dates.js';
import { formatDuration, formatMark, formatPercent } from '../../lib/format.js';
import { levelName } from '../../lib/levels.js';
import { GrowthChart } from './components/GrowthChart.jsx';
import { useStudentActions } from './components/useStudentActions.jsx';
import { archiveButton, archivedOnWords } from './components/archiveActions.js';

const testColumns = [
  {
    key: 'date',
    header: 'Date',
    sortValue: (r) => r.takenAt,
    render: (r) => <span className="tabular-nums">{formatDate(r.takenAt)}</span>,
  },
  {
    key: 'name',
    header: 'Test name',
    sortValue: (r) => r.name,
    render: (r) => (
      <span className="flex flex-col">
        <span className="font-semibold text-primary">{r.name}</span>
        {r.autoSubmitted && <span className="text-xs text-secondary">Time ran out</span>}
      </span>
    ),
  },
  {
    key: 'level', // the one they sat, not every level the test was sent to
    header: 'Level',
    sortValue: (r) => r.level,
    render: (r) => levelName(r.level),
  },
  {
    key: 'marks',
    header: 'Marks',
    sortValue: (r) => r.score,
    align: 'right',
    render: (r) => <span className="tabular-nums">{formatMark(r.score, r.outOf)}</span>,
  },
  {
    key: 'accuracy',
    header: 'Accuracy',
    sortValue: (r) => r.accuracyPercent,
    align: 'right',
    render: (r) => <span className="tabular-nums">{formatPercent(r.accuracyPercent)}</span>,
  },
  {
    key: 'time',
    header: 'Time',
    sortValue: (r) => r.timeTakenSeconds,
    align: 'right',
    render: (r) => <span className="tabular-nums">{formatDuration(r.timeTakenSeconds)}</span>,
  },
];

// Every Level change: the Academy's promotions and the Owner's own edits (D-86, D-97).
const levelColumns = [
  {
    key: 'date',
    header: 'Date',
    sortValue: (h) => h.createdAt,
    render: (h) => <span className="tabular-nums">{formatDate(h.createdAt)}</span>,
  },
  {
    key: 'change',
    header: 'Change',
    sortValue: (h) => h.toLevel,
    render: (h) => `${levelName(h.fromLevel)} → ${levelName(h.toLevel)}`,
  },
  { key: 'note', header: 'Note', sortValue: (h) => h.note, render: (h) => h.note || '—' },
];

// "Father's name: …" style line; nothing shows when the value is empty.
function Fact({ label, value }) {
  if (!value) return null;
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-secondary">{label}</dt>
      <dd className="text-sm text-primary">{value}</dd>
    </div>
  );
}

export function StudentPortfolioPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, error, reload } = useApi(`/api/owner/students/${id}`);
  usePageTitle(data?.student.name);
  const [toast, setToast] = useState(null);
  // Archive or Unarchive (#95): the server's decisions, the same as the Academy app's.
  const archive = data && archiveButton(data.student, data.canArchive, data.canUnarchive);
  const { start, dialogs } = useStudentActions({
    say: setToast,
    archive,
    onDeleted: () => navigate('/students', { replace: true }),
  });

  const failed = error && <LoadFailed what="the student" error={error} onRetry={reload} />;
  if (!data) return failed || <Loading what="the student" />;

  const s = data.student;
  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/students"
        className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"
      >
        <Icon name="chevron-left" size={16} />
        Students
      </Link>
      {failed}

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-primary">{s.name}</h1>
            <Badge tone="neutral">{levelName(s.level)}</Badge>
            {s.status === 'waiting_approval' && <Badge tone="warning">{s.statusWords}</Badge>}
            {s.status === 'archived' && (
              <Badge tone="neutral">{archivedOnWords(s.archivedAt, formatDate)}</Badge>
            )}
          </div>
          <p className="text-sm text-secondary">
            <Link to={`/academies/${s.academyId}?tab=students`} className="text-brand hover:underline">
              {s.academyName}
            </Link>
            {s.username && ` · Login: ${s.username}`}
            {` · Added ${formatDate(s.createdAt)}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {s.status === 'waiting_approval' && (
            <ActionButton action={data.canApprove} variant="secondary" onClick={() => start('approve', s)}>
              Approve
            </ActionButton>
          )}
          <ActionButton
            action={s.canSendLogin}
            variant="secondary"
            icon="lock"
            onClick={() => start('login', s)}
          >
            Send login
          </ActionButton>
          <Button variant="secondary" icon="edit" onClick={() => start('edit', s)}>
            Edit
          </Button>
          {archive && (
            <Button variant="secondary" onClick={() => start('archive', s)}>
              {archive.label}
            </Button>
          )}
          <Button variant="danger" icon="trash" onClick={() => start('delete', s)}>
            Delete
          </Button>
        </div>
      </div>

      <Card title="Details">
        <dl className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4">
          <Fact label="Father's name" value={s.fatherName} />
          <Fact label="Mother's name" value={s.motherName} />
          <Fact label="Parent contact" value={s.parentPhone} />
          <Fact label="WhatsApp" value={s.whatsapp} />
          <Fact label="Email" value={s.email} />
          <Fact label="Roll no." value={s.rollNo} />
        </dl>
      </Card>

      <Card title="Growth">
        <GrowthChart results={data.results} />
      </Card>

      <Card title={`Tests taken (${data.results.length})`}>
        <Table
          caption="Tests taken"
          columns={testColumns}
          // Newest first in the table; the graph reads oldest to newest.
          rows={[...data.results].reverse()}
          empty={{ icon: 'book', title: 'No tests yet' }}
        />
      </Card>

      <Card title="Level history">
        <Table
          caption="Level history"
          columns={levelColumns}
          rows={data.levelHistory} // newest first, as the API sends it
          empty={{ icon: 'clock', title: 'No level changes yet' }}
        />
      </Card>

      {dialogs}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
