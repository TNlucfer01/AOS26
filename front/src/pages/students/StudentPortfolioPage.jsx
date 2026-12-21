// AOS26: S-14 Student portfolio (M09, US-16). One student on one page:
// details, a growth graph (accuracy and time per test), every test they took,
// and their level history (the Messages sent card was taken off in the owner's
// review, 15 Dec: students get no messages from us). The owner can also send
// a new login, edit or delete the student from here.
// Opened by clicking a student's name (Students page, or an academy's
// Students tab).
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '../../components/ui/Button.jsx';
import { Card } from '../../components/ui/Card.jsx';
import { Icon } from '../../components/ui/Icon.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { SendLoginDialog } from '../../components/SendLoginDialog.jsx';
import { api } from '../../api/client.js';
import { useApi } from '../../lib/useApi.js';
import { formatDate } from '../../lib/dates.js';
import { formatDuration, formatMark } from '../../lib/format.js';
import { levelName } from '../../lib/levels.js';
import { GrowthChart } from './components/GrowthChart.jsx';
import { StudentDialog } from './components/StudentDialog.jsx';
import {
  ArchiveStudentDialog,
  DeleteStudentDialog,
  StudentApprovedDialog,
} from './components/StudentExtraDialogs.jsx';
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
    key: 'levels',
    header: 'Levels',
    sortValue: (r) => (r.levels ?? [])[0],
    render: (r) => (r.levels ?? []).map(levelName).join(', ') || '—',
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
    render: (r) => (
      <span className="tabular-nums">{r.accuracyPercent === null ? '—' : `${r.accuracyPercent}%`}</span>
    ),
  },
  {
    key: 'time',
    header: 'Time',
    sortValue: (r) => r.timeTakenSeconds,
    align: 'right',
    render: (r) => <span className="tabular-nums">{formatDuration(r.timeTakenSeconds)}</span>,
  },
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
  const [dialog, setDialog] = useState(null); // 'login' | 'edit' | 'delete' | 'archive' | { kind: 'approved', student, login }
  const [toast, setToast] = useState(null);

  if (error) return <LoadFailed what="the student" error={error} onRetry={reload} />;
  if (!data) return <Loading what="the student" />;

  const s = data.student;
  const close = () => setDialog(null);
  // Archive or Unarchive (#95): the server's decisions, the same as the Academy app's.
  const archive = archiveButton(s, data.canArchive, data.canUnarchive);

  async function approveStudent() {
    try {
      const d = await api(`/api/owner/students/${s.id}/approve`, { method: 'POST' });
      reload();
      setDialog({ kind: 'approved', student: d.student, login: d.login });
    } catch (err) {
      setToast(err.message);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/students"
        className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"
      >
        <Icon name="chevron-left" size={16} />
        Students
      </Link>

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
            <Button variant="secondary" onClick={approveStudent}>
              Approve
            </Button>
          )}
          <Button variant="secondary" icon="lock" onClick={() => setDialog('login')}>
            Send login
          </Button>
          <Button variant="secondary" icon="edit" onClick={() => setDialog('edit')}>
            Edit
          </Button>
          {archive && (
            <Button variant="secondary" onClick={() => setDialog('archive')}>
              {archive.label}
            </Button>
          )}
          <Button variant="danger" icon="trash" onClick={() => setDialog('delete')}>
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

      {dialog === 'login' && (
        <SendLoginDialog name={s.name} path={`/api/owner/students/${s.id}/new-login`} onClose={close} />
      )}
      {dialog === 'edit' && (
        <StudentDialog
          student={s}
          academyId={s.academyId}
          onClose={close}
          onSaved={(saved, opts) => {
            reload();
            if (!opts?.keepOpen) {
              close();
              setToast(`${saved.name} saved.`);
            }
          }}
        />
      )}
      {dialog === 'delete' && (
        <DeleteStudentDialog
          student={s}
          onClose={close}
          onDeleted={() => navigate('/students', { replace: true })}
        />
      )}
      {dialog === 'archive' && archive && (
        <ArchiveStudentDialog
          student={s}
          button={archive}
          onClose={close}
          onDone={(saved) => {
            close();
            reload();
            setToast(saved.status === 'archived' ? `${saved.name} is archived.` : `${saved.name} is back.`);
          }}
        />
      )}
      {dialog?.kind === 'approved' && (
        <StudentApprovedDialog student={dialog.student} login={dialog.login} onClose={close} />
      )}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
