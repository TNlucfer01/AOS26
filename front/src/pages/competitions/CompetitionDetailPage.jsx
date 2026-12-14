// AOS26: S-17 Competition page (M10).
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '../../components/ui/Button.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { StatCard } from '../../components/ui/StatCard.jsx';
import { SearchField } from '../../components/ui/SearchField.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { TextField } from '../../components/ui/TextField.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Checkbox } from '../../components/ui/Checkbox.jsx';
import { Icon } from '../../components/ui/Icon.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { api } from '../../api/client.js';
import { useApi } from '../../lib/useApi.js';
import { formatDate, formatDateTime } from '../../lib/dates.js';
import { formatDuration } from '../../lib/format.js';
import { formatPaise } from '../../lib/money.js';
import { LEVEL_OPTIONS, levelName } from '../../lib/levels.js';
import { COMP_STATUS_TONE } from './competitionStatus.js';
import {
  MarkRegistrationsPaidDialog,
  OpenRegistrationDialog,
  RegisterStudentDialog,
  ReleaseResultsDialog,
  StudentPaperDialog,
} from './CompetitionDialogs.jsx';

const pad = (n) => String(n).padStart(2, '0');
const slotLabel = (h) => `${pad(h)}:00–${pad(h + 1)}:00`;

// S-17 status text: richer than the list badge for live and post-exam states.
function detailStatusLabel(comp, fallback) {
  if (comp.status === 'exam_live') {
    if (comp.liveSlotHour === null) return 'Exam live';
    return `Exam live · slot ${pad(comp.liveSlotHour)}:00 · ${comp.insideCount} still inside`;
  }
  if (comp.status === 'marked') {
    return comp.resultsReleaseAt
      ? `Results out on ${formatDateTime(comp.resultsReleaseAt)}`
      : 'Marked · results not released';
  }
  if (comp.status === 'results_released') return 'Results out ✓';
  return fallback;
}

export function CompetitionDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [academyId, setAcademyId] = useState('');
  const [level, setLevel] = useState('');
  const [slot, setSlot] = useState('');
  const [paidFilter, setPaidFilter] = useState('');
  const [minMarks, setMinMarks] = useState('');
  const [appliedResultFilters, setAppliedResultFilters] = useState({
    search: '',
    level: '',
    minMarks: '',
    academyId: '',
  });
  const [selected, setSelected] = useState([]);
  const [dialog, setDialog] = useState(null);
  const [toast, setToast] = useState(null);

  const compRes = useApi(`/api/owner/competitions/${id}`);
  const namesRes = useApi('/api/owner/academies/names');

  const comp = compRes.data?.competition;
  const isPostExam = comp && (comp.status === 'marked' || comp.status === 'results_released');

  const regParams = new URLSearchParams();
  if (search.trim()) regParams.set('search', search.trim());
  if (academyId) regParams.set('academyId', academyId);
  if (level !== '') regParams.set('level', level);
  if (slot !== '') regParams.set('slot', slot);
  if (paidFilter !== '') regParams.set('paid', paidFilter);

  const resParams = new URLSearchParams();
  if (appliedResultFilters.search) resParams.set('search', appliedResultFilters.search);
  if (appliedResultFilters.academyId) resParams.set('academyId', appliedResultFilters.academyId);
  if (appliedResultFilters.level !== '') resParams.set('level', appliedResultFilters.level);
  if (appliedResultFilters.minMarks !== '') resParams.set('minMarks', appliedResultFilters.minMarks);

  const regsRes = useApi(
    comp && !isPostExam ? `/api/owner/competitions/${id}/registrations?${regParams}` : null,
  );
  const resultsRes = useApi(comp && isPostExam ? `/api/owner/competitions/${id}/results?${resParams}` : null);

  if (compRes.error)
    return <LoadFailed what="the competition" error={compRes.error} onRetry={compRes.reload} />;
  if (!comp) return <Loading what="the competition" />;

  const academies = namesRes.data?.academies ?? [];
  const badge = { tone: COMP_STATUS_TONE[comp.status] ?? 'neutral', label: comp.statusWords };
  const canEdit = comp.status === 'draft' || comp.status === 'registration_open';

  function refreshAll() {
    compRes.reload();
    if (isPostExam) resultsRes.reload();
    else regsRes.reload();
  }

  async function withdrawReg(reg) {
    if (!window.confirm(`Withdraw unpaid registration for ${reg.studentName}?`)) return;
    try {
      await api(`/api/owner/competitions/${id}/registrations/${reg.id}`, { method: 'DELETE' });
      setSelected((prev) => prev.filter((x) => x !== reg.id));
      refreshAll();
      setToast(`${reg.studentName} withdrawn.`);
    } catch (err) {
      setToast(err.message);
    }
  }

  const toggleSelect = (regId) => {
    setSelected((prev) => (prev.includes(regId) ? prev.filter((x) => x !== regId) : [...prev, regId]));
  };

  const registrations = regsRes.data?.registrations ?? [];
  const slotCounts = regsRes.data?.slotCounts ?? {};
  const results = resultsRes.data?.results ?? [];
  const markedResults = results.filter((r) => !r.absent);

  const regColumns = [
    {
      key: 'select',
      header:
        selected.length > 0 ? (
          <button
            type="button"
            onClick={() => setSelected([])}
            className="text-xs font-semibold text-brand hover:underline"
          >
            Clear
          </button>
        ) : (
          <span className="sr-only">Select</span>
        ),
      render: (r) =>
        !r.paid && comp.status === 'registration_open' ? (
          <Checkbox
            aria-label={`Select ${r.studentName}`}
            checked={selected.includes(r.id)}
            onChange={() => toggleSelect(r.id)}
          />
        ) : null,
    },
    {
      key: 'name',
      header: 'Name',
      sortValue: (r) => r.studentName,
      render: (r) => (
        <Link to={`/students/${r.studentId}`} className="font-semibold text-brand hover:underline">
          {r.studentName}
        </Link>
      ),
    },
    {
      key: 'academy',
      header: 'Academy',
      sortValue: (r) => r.academyName,
      render: (r) => (
        <Link to={`/academies/${r.academyId}`} className="text-brand hover:underline">
          {r.academyName}
        </Link>
      ),
    },
    { key: 'level', header: 'Level', sortValue: (r) => r.level, render: (r) => levelName(r.level) },
    {
      key: 'slot',
      header: 'Slot',
      sortValue: (r) => r.slot,
      render: (r) => <span className="tabular-nums">{slotLabel(r.slot)}</span>,
    },
    {
      key: 'paid',
      header: 'Payment',
      sortValue: (r) => r.paid,
      render: (r) => <Badge tone={r.paid ? 'success' : 'neutral'}>{r.paid ? '✓ Paid' : '○ Unpaid'}</Badge>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1">
          {comp.status === 'exam_live' && (
            <Button variant="tertiary" onClick={() => setDialog({ kind: 'paper', regId: r.id })}>
              Paper
            </Button>
          )}
          {!r.paid && canEdit && (
            <Button variant="tertiary" onClick={() => withdrawReg(r)}>
              Withdraw
            </Button>
          )}
        </div>
      ),
    },
  ];

  const resultColumns = [
    {
      key: 'rank',
      header:
        appliedResultFilters.level !== ''
          ? `Rank in ${levelName(Number(appliedResultFilters.level))}`
          : 'Rank in level',
      sortValue: (r) => (r.absent ? null : r.rankInLevel),
      render: (r) =>
        r.absent ? (
          <Badge tone="neutral">Absent</Badge>
        ) : (
          <span className="font-semibold tabular-nums">{r.rankInLevel ?? '—'}</span>
        ),
    },
    {
      key: 'name',
      header: 'Name',
      sortValue: (r) => r.studentName,
      render: (r) => (
        <Link to={`/students/${r.studentId}`} className="font-semibold text-brand hover:underline">
          {r.studentName}
        </Link>
      ),
    },
    {
      key: 'academy',
      header: 'Academy',
      sortValue: (r) => r.academyName,
      render: (r) => (
        <Link to={`/academies/${r.academyId}`} className="text-brand hover:underline">
          {r.academyName}
        </Link>
      ),
    },
    ...(appliedResultFilters.level === ''
      ? [{ key: 'level', header: 'Level', sortValue: (r) => r.level, render: (r) => levelName(r.level) }]
      : []),
    {
      key: 'marks',
      header: 'Marks',
      sortValue: (r) => (r.absent ? null : r.score),
      align: 'right',
      render: (r) => <span className="tabular-nums">{r.absent ? '—' : `${r.score ?? 0}/${r.outOf}`}</span>,
    },
    {
      key: 'time',
      header: 'Time',
      sortValue: (r) => (r.absent ? null : r.timeTakenSeconds),
      align: 'right',
      render: (r) => (
        <span className="tabular-nums">{r.absent ? '—' : formatDuration(r.timeTakenSeconds)}</span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Paper</span>,
      align: 'right',
      render: (r) => (
        <Button variant="tertiary" onClick={() => setDialog({ kind: 'paper', regId: r.registrationId })}>
          View paper
        </Button>
      ),
    },
  ];

  function applyResultFilters(e) {
    e?.preventDefault();
    setAppliedResultFilters({
      search: search.trim(),
      level,
      minMarks,
      academyId,
    });
  }

  function openCertificates() {
    const p = new URLSearchParams();
    if (appliedResultFilters.level !== '') p.set('level', appliedResultFilters.level);
    if (appliedResultFilters.minMarks !== '') p.set('minMarks', appliedResultFilters.minMarks);
    if (appliedResultFilters.academyId) p.set('academyId', appliedResultFilters.academyId);
    window.open(`/competitions/${id}/certificates?${p}`, '_blank', 'noopener');
  }

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/competitions"
        className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"
      >
        <Icon name="chevron-left" size={16} />
        Competitions
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-primary">{comp.name}</h1>
            <Badge tone={badge.tone}>{detailStatusLabel(comp, badge.label)}</Badge>
          </div>
          <p className="text-sm text-secondary">
            Exam {formatDate(comp.examOpensAt)} {pad(comp.fromHour)}:00–{pad(comp.toHour)}:00 ·{' '}
            {comp.slots.length} slots · {comp.timeLimitMinutes} min · {comp.questionCount} Qs ·{' '}
            {comp.feePerStudentPaise === 0 ? 'Free' : formatPaise(comp.feePerStudentPaise)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {comp.status === 'draft' && (
            <Button onClick={() => setDialog({ kind: 'openRegistration' })}>Open registration</Button>
          )}
          {canEdit && (
            <Button variant="secondary" icon="edit" onClick={() => navigate(`/competitions/${id}/edit`)}>
              Edit
            </Button>
          )}
          {comp.status === 'registration_open' && (
            <Button variant="secondary" icon="plus" onClick={() => setDialog({ kind: 'register' })}>
              Register student
            </Button>
          )}
          {comp.status === 'marked' && (
            <Button onClick={() => setDialog({ kind: 'release' })}>
              {comp.resultsReleaseAt ? 'Change' : 'Release results'}
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Seats" value={`${comp.seatsUsed} / ${comp.seats}`} />
        <StatCard label={isPostExam ? 'Sat' : 'Paid'} value={isPostExam ? comp.satCount : comp.paidCount} />
        <StatCard
          label={isPostExam ? 'Absent' : 'Unpaid'}
          value={isPostExam ? comp.absentCount : comp.unpaidCount}
        />
        <StatCard label="Received" value={formatPaise(comp.receivedPaise)} />
      </div>

      {!isPostExam ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <SearchField
              label="Search students"
              placeholder="Student, roll no., academy…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-w-56 flex-1"
            />
            <Select
              prefix="Academy"
              value={academyId}
              onChange={(e) => setAcademyId(e.target.value)}
              options={[
                { value: '', label: 'All academies' },
                ...academies.map((a) => ({ value: String(a.id), label: a.name })),
              ]}
            />
            <Select
              prefix="Level"
              value={level}
              onChange={(e) => setLevel(e.target.value)}
              options={[{ value: '', label: 'All levels' }, ...LEVEL_OPTIONS]}
            />
            <Select
              prefix="Slot"
              value={slot}
              onChange={(e) => setSlot(e.target.value)}
              options={[
                { value: '', label: 'All slots' },
                ...comp.slots.map((s) => ({
                  value: String(s.hour),
                  label: `${s.label} (${slotCounts[s.hour] ?? 0})`,
                })),
              ]}
            />
            <Select
              prefix="Payment"
              value={paidFilter}
              onChange={(e) => setPaidFilter(e.target.value)}
              options={[
                { value: '', label: 'All' },
                { value: 'true', label: 'Paid' },
                { value: 'false', label: 'Unpaid' },
              ]}
            />
            <Button variant="secondary" icon="refresh" onClick={refreshAll}>
              Refresh
            </Button>
            {selected.length > 0 && (
              <Button onClick={() => setDialog({ kind: 'markPaid', regIds: selected })}>
                Mark paid ({selected.length})
              </Button>
            )}
          </div>
          {regsRes.error && (
            <LoadFailed what="registrations" error={regsRes.error} onRetry={regsRes.reload} />
          )}
          {!regsRes.data && !regsRes.error && <Loading what="registrations" />}
          {regsRes.data && (
            <Table
              caption="Registered students"
              columns={regColumns}
              rows={registrations}
              empty={{
                icon: 'users',
                title: 'No students registered yet',
                message: 'Academies register from the Academy app, or you can register a student above.',
              }}
            />
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <form onSubmit={applyResultFilters} className="flex flex-wrap items-end gap-3">
              <SearchField
                label="Search students"
                placeholder="Student or roll no.…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="min-w-56 flex-1"
              />
              <Select
                prefix="Level"
                value={level}
                onChange={(e) => setLevel(e.target.value)}
                options={[{ value: '', label: 'All levels' }, ...LEVEL_OPTIONS]}
              />
              <TextField
                label="Marks >="
                type="number"
                min={0}
                value={minMarks}
                onChange={(e) => setMinMarks(e.target.value)}
                className="w-28"
              />
              <Select
                prefix="Academy"
                value={academyId}
                onChange={(e) => setAcademyId(e.target.value)}
                options={[
                  { value: '', label: 'All academies' },
                  ...academies.map((a) => ({ value: String(a.id), label: a.name })),
                ]}
              />
              <Button type="submit" variant="secondary" icon="search">
                Search
              </Button>
              <Button variant="secondary" icon="refresh" onClick={refreshAll}>
                Refresh
              </Button>
            </form>
            <Button
              icon="printer"
              disabled={markedResults.length === 0}
              onClick={openCertificates}
              title={markedResults.length === 0 ? 'No results to print' : undefined}
            >
              {markedResults.length === 0
                ? 'No results to print'
                : `Print certificates (${markedResults.length})`}
            </Button>
          </div>
          {resultsRes.error && (
            <LoadFailed what="results" error={resultsRes.error} onRetry={resultsRes.reload} />
          )}
          {!resultsRes.data && !resultsRes.error && <Loading what="results" />}
          {resultsRes.data && (
            <Table
              caption="Competition results"
              columns={resultColumns}
              rows={results}
              empty={{ icon: 'trophy', title: 'No results yet' }}
            />
          )}
        </div>
      )}

      {dialog?.kind === 'openRegistration' && (
        <OpenRegistrationDialog
          competition={comp}
          onClose={() => setDialog(null)}
          onOpened={() => {
            setDialog(null);
            refreshAll();
            setToast('Registration is now open.');
          }}
        />
      )}
      {dialog?.kind === 'markPaid' && (
        <MarkRegistrationsPaidDialog
          competition={comp}
          registrationIds={dialog.regIds}
          onClose={() => setDialog(null)}
          onSaved={(count) => {
            setDialog(null);
            setSelected([]);
            refreshAll();
            setToast(`Marked ${count} registration${count === 1 ? '' : 's'} paid.`);
          }}
        />
      )}
      {dialog?.kind === 'register' && (
        <RegisterStudentDialog
          competition={comp}
          academies={academies}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            refreshAll();
            setToast('Student registered.');
          }}
        />
      )}
      {dialog?.kind === 'release' && (
        <ReleaseResultsDialog
          competition={comp}
          onClose={() => setDialog(null)}
          onSaved={(now) => {
            setDialog(null);
            refreshAll();
            setToast(now ? 'Results released.' : 'Release time saved.');
          }}
        />
      )}
      {dialog?.kind === 'paper' && (
        <StudentPaperDialog
          competitionId={id}
          registrationId={dialog.regId}
          onClose={() => setDialog(null)}
        />
      )}

      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
