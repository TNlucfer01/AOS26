// AOS26: S-17 Competition page (M10).
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '../../components/ui/Button.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { StatCard } from '../../components/ui/StatCard.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { TextField } from '../../components/ui/TextField.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Checkbox } from '../../components/ui/Checkbox.jsx';
import { Icon } from '../../components/ui/Icon.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { ActionButton } from '../../components/ActionButton.jsx';
import { ConfirmDialog } from '../../components/FormDialog.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { api } from '../../api/client.js';
import { useAcademyNames } from '../../lib/useAcademyNames.js';
import { listFilters } from '../../lib/listAddress.js';
import { useAddressFilters } from '../../lib/useAddressFilters.js';
import { pageChanged } from '../../lib/pageChange.js';
import { usePageTitle } from '../../lib/usePageTitle.js';
import { useApi } from '../../lib/useApi.js';
import { useTypedFilter } from '../../lib/useTypedFilter.js';
import { formatDate, formatDateTime, formatTime } from '../../lib/dates.js';
import { formatDuration } from '../../lib/format.js';
import { formatPaise } from '../../lib/money.js';
import { LEVEL_OPTIONS, levelName } from '../../lib/levels.js';
import { COMP_STATUS_TONE } from './competitionStatus.js';
import { NotEnteredCard } from './NotEnteredCard.jsx';
import { tickAcademy, unpaidByAcademy } from './unpaidByAcademy.js';
import {
  ChangeExamTimeDialog,
  MarkRegistrationsPaidDialog,
  OpenRegistrationDialog,
  RegisterStudentDialog,
  ReleaseResultsDialog,
  StudentPaperDialog,
} from './CompetitionDialogs.jsx';

const pad = (n) => String(n).padStart(2, '0');
const slotLabel = (h) => `${pad(h)}:00–${pad(h + 1)}:00`;

/** The results' filters. Each is used at once, like on every other page. */
function ResultFilters({ values, academyOptions, onChange }) {
  const { level, minMarks, academyId } = values;
  const wrong = (marks) => !/^\d*$/.test(marks); // "-5", "7.5"
  const [marks, setMarks] = useTypedFilter(minMarks, (typed) => {
    if (!wrong(typed)) onChange({ minMarks: typed });
  });
  return (
    <>
      <Select
        prefix="Level"
        value={level}
        onChange={(e) => onChange({ level: e.target.value })}
        options={[{ value: '', label: 'All levels' }, ...LEVEL_OPTIONS]}
      />
      <TextField
        label="Marks at least"
        inputMode="numeric"
        value={marks}
        onChange={(e) => setMarks(e.target.value)}
        error={wrong(marks.trim()) ? 'Enter a whole number.' : undefined}
        className="w-36"
      />
      <Select
        prefix="Academy"
        value={academyId}
        onChange={(e) => onChange({ academyId: e.target.value })}
        options={academyOptions}
      />
    </>
  );
}

/** Loads the page again, and says how old what it shows is (U-15). */
function Refresh({ loadedAt }) {
  return (
    <div className="flex items-center gap-3">
      <Button variant="secondary" icon="refresh" onClick={pageChanged}>
        Refresh
      </Button>
      {loadedAt && <p className="text-sm text-secondary">Updated {formatTime(loadedAt)}</p>}
    </div>
  );
}

export function CompetitionDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  // Before the exam the list has the first four; the results have a mark instead of slot and payment.
  const { values, setFilters } = useAddressFilters(['academyId', 'level', 'slot', 'paid', 'minMarks']);
  const { academyId, level, slot, paid, minMarks } = values;
  const [selected, setSelected] = useState([]);
  const [dialog, setDialog] = useState(null);
  const [toast, setToast] = useState(null);

  const compRes = useApi(`/api/owner/competitions/${id}`);
  const { academies, options: academyOptions, failed: namesFailed } = useAcademyNames();

  const comp = compRes.data?.competition;
  const isPostExam = Boolean(comp?.afterExam);
  usePageTitle(comp?.name);

  const regParams = listFilters({ values: { academyId, level, slot, paid } });
  const resParams = listFilters({ values: { academyId, level, minMarks } });

  const regsRes = useApi(
    comp && !isPostExam ? `/api/owner/competitions/${id}/registrations?${regParams}` : null,
    { keepOld: true },
  );
  const resultsRes = useApi(
    comp && isPostExam ? `/api/owner/competitions/${id}/results?${resParams}` : null,
    {
      keepOld: true,
    },
  );

  const failed = compRes.error && (
    <LoadFailed what="the competition" error={compRes.error} onRetry={compRes.reload} />
  );
  if (!comp) return failed || <Loading what="the competition" />;

  // What may be done now is the server's answer, so nothing here offers what it would refuse.
  const { actions } = comp;

  const toggleSelect = (regId) => {
    setSelected((prev) => (prev.includes(regId) ? prev.filter((x) => x !== regId) : [...prev, regId]));
  };

  const registrations = regsRes.data?.registrations ?? [];
  // Only students still in the list: one a filter hides is not marked paid by surprise.
  const picked = registrations.filter((r) => !r.paid && selected.includes(r.id));
  const unpaid = unpaidByAcademy(registrations);
  const slotCounts = regsRes.data?.slotCounts ?? {};
  const results = resultsRes.data?.results ?? [];

  const regColumns = [
    {
      key: 'select',
      header:
        picked.length > 0 ? (
          <button
            type="button"
            onClick={() => setSelected([])}
            className="text-xs font-semibold text-brand hover:underline"
          >
            Clear
          </button>
        ) : actions.pay.ok && unpaid.length > 0 ? (
          <button
            type="button"
            aria-label="Select all unpaid"
            onClick={() => setSelected(unpaid.flatMap((a) => a.ids))}
            className="text-xs font-semibold text-brand hover:underline"
          >
            All
          </button>
        ) : (
          <span className="sr-only">Select</span>
        ),
      render: (r) =>
        !r.paid && actions.pay.ok ? (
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
          {actions.viewPapers.ok && (
            <Button
              variant="tertiary"
              aria-label={`Paper of ${r.studentName}`}
              onClick={() => setDialog({ kind: 'paper', regId: r.id })}
            >
              Paper
            </Button>
          )}
          {/* Stays after registration has closed, and says why not then. */}
          {!isPostExam && comp.slots.length > 1 && (
            <ActionButton
              action={actions.move}
              showReason={false}
              variant="tertiary"
              aria-label={`Change exam time of ${r.studentName}`}
              onClick={() => setDialog({ kind: 'move', reg: r })}
            >
              Change exam time
            </ActionButton>
          )}
          {!r.paid && actions.withdraw.ok && (
            <Button
              variant="tertiary"
              aria-label={`Withdraw ${r.studentName}`}
              onClick={() => setDialog({ kind: 'withdraw', reg: r })}
            >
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
      header: level !== '' ? `Rank in ${levelName(Number(level))}` : 'Rank in level',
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
    ...(level === ''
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
        <Button
          variant="tertiary"
          aria-label={`View paper of ${r.studentName}`}
          onClick={() => setDialog({ kind: 'paper', regId: r.registrationId })}
        >
          View paper
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/competitions"
        className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"
      >
        <Icon name="chevron-left" size={16} />
        Competitions
      </Link>
      {failed}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-primary">{comp.name}</h1>
            <Badge tone={COMP_STATUS_TONE[comp.status] ?? 'neutral'}>{comp.statusLine}</Badge>
          </div>
          <p className="text-sm text-secondary">
            Exam {formatDate(comp.examOpensAt)} {pad(comp.fromHour)}:00–{pad(comp.toHour)}:00 ·{' '}
            {comp.slots.length} slot{comp.slots.length === 1 ? '' : 's'} · {comp.timeLimitMinutes} min ·{' '}
            {comp.questionCount} Qs ·{' '}
            {comp.feePerStudentPaise === 0 ? 'Free' : formatPaise(comp.feePerStudentPaise)}
          </p>
          {!isPostExam && comp.resultsReleaseAt && (
            <p className="text-sm text-secondary">
              Results go out by themselves on {formatDateTime(comp.resultsReleaseAt)}.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {/* Still a draft: Open registration is its next step, or the reason why not yet. */}
          {actions.deleteDraft.ok && (
            <ActionButton
              action={actions.openRegistration}
              onClick={() => setDialog({ kind: 'openRegistration' })}
            >
              Open registration
            </ActionButton>
          )}
          {actions.edit.ok && (
            <Button variant="secondary" icon="edit" onClick={() => navigate(`/competitions/${id}/edit`)}>
              Edit
            </Button>
          )}
          {/* While registration is open; when the seats are full it says so. */}
          {actions.withdraw.ok && (
            <ActionButton
              action={actions.register}
              variant="secondary"
              icon="plus"
              onClick={() => setDialog({ kind: 'register' })}
            >
              Register student
            </ActionButton>
          )}
          {actions.releaseResults.ok && (
            <Button onClick={() => setDialog({ kind: 'release' })}>
              {comp.resultsReleaseAt ? 'Change release time' : 'Release results'}
            </Button>
          )}
        </div>
      </div>

      {comp.shortPapers > 0 && (
        <Alert
          tone="warning"
          title={`${comp.shortPapers} ${comp.shortPapers === 1 ? 'paper has' : 'papers have'} fewer than ${comp.questionCount} questions`}
        >
          The question bank ran short when the papers were drawn. These students are marked out of the
          questions they got.
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Seats" value={`${comp.seatsUsed} / ${comp.seats}`} />
        <StatCard label={isPostExam ? 'Sat' : 'Paid'} value={isPostExam ? comp.satCount : comp.paidCount} />
        <StatCard
          label={isPostExam ? 'Absent' : 'Unpaid'}
          value={isPostExam ? comp.absentCount : comp.unpaidCount}
        />
        <StatCard label="Received" value={formatPaise(comp.receivedPaise)} />
      </div>

      {namesFailed && <LoadFailed {...namesFailed} />}
      {actions.register.ok && <NotEnteredCard competitionId={id} say={setToast} />}

      {!isPostExam ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <Select
              prefix="Academy"
              value={academyId}
              onChange={(e) => setFilters({ academyId: e.target.value })}
              options={academyOptions}
            />
            <Select
              prefix="Level"
              value={level}
              onChange={(e) => setFilters({ level: e.target.value })}
              options={[{ value: '', label: 'All levels' }, ...LEVEL_OPTIONS]}
            />
            <Select
              prefix="Slot"
              value={slot}
              onChange={(e) => setFilters({ slot: e.target.value })}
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
              value={paid}
              onChange={(e) => setFilters({ paid: e.target.value })}
              options={[
                { value: '', label: 'All' },
                { value: 'true', label: 'Paid' },
                { value: 'false', label: 'Unpaid' },
              ]}
            />
            <Refresh loadedAt={regsRes.loadedAt} />
            {picked.length > 0 && (
              <Button onClick={() => setDialog({ kind: 'markPaid', regs: picked })}>
                Mark paid ({picked.length})
              </Button>
            )}
          </div>
          {actions.pay.ok && unpaid.length > 0 && (
            <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <legend className="mb-2 text-sm font-medium text-primary">Unpaid, by academy</legend>
              {unpaid.map((a) => (
                <Checkbox
                  key={a.academyId}
                  label={`${a.academyName} (${a.ids.length})`}
                  checked={a.ids.every((regId) => selected.includes(regId))}
                  onChange={() => setSelected(tickAcademy(selected, a.ids))}
                />
              ))}
            </fieldset>
          )}
          {regsRes.error && (
            <LoadFailed what="registrations" error={regsRes.error} onRetry={regsRes.reload} />
          )}
          {!regsRes.data && !regsRes.error && <Loading what="registrations" />}
          {regsRes.data && (
            <Table
              caption="Registered students"
              columns={regColumns}
              rows={registrations}
              loading={regsRes.loading}
              empty={
                String(regParams)
                  ? { icon: 'search', title: 'No students match these filters' }
                  : {
                      icon: 'users',
                      title: 'No students registered yet',
                      message:
                        'Academies register from the Academy app, or you can register a student above.',
                    }
              }
            />
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <ResultFilters values={values} academyOptions={academyOptions} onChange={setFilters} />
            <Refresh loadedAt={resultsRes.loadedAt} />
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
              loading={resultsRes.loading}
              rowKey="registrationId"
              empty={
                String(resParams)
                  ? { icon: 'search', title: 'No results match these filters' }
                  : { icon: 'trophy', title: 'No results yet' }
              }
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
            pageChanged();
            setToast('Registration is now open.');
          }}
        />
      )}
      {dialog?.kind === 'markPaid' && (
        <MarkRegistrationsPaidDialog
          competition={comp}
          registrations={dialog.regs}
          onClose={() => setDialog(null)}
          onSaved={(count) => {
            setDialog(null);
            setSelected([]);
            pageChanged();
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
            pageChanged();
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
            pageChanged();
            setToast(now ? 'Results released.' : 'Release time saved.');
          }}
        />
      )}
      {dialog?.kind === 'move' && (
        <ChangeExamTimeDialog
          competition={comp}
          registration={dialog.reg}
          onClose={() => setDialog(null)}
          onSaved={(slot) => {
            setDialog(null);
            pageChanged();
            setToast(`${dialog.reg.studentName}'s exam is at ${slotLabel(slot)} now.`);
          }}
        />
      )}
      {dialog?.kind === 'withdraw' && (
        <ConfirmDialog
          title={`Withdraw ${dialog.reg.studentName}?`}
          label="Withdraw"
          busyLabel="Withdrawing…"
          danger
          send={() =>
            api(`/api/owner/competitions/${id}/registrations/${dialog.reg.id}`, { method: 'DELETE' })
          }
          onDone={() => {
            setSelected((prev) => prev.filter((x) => x !== dialog.reg.id));
            setDialog(null);
            pageChanged();
            setToast(`${dialog.reg.studentName} withdrawn.`);
          }}
          onClose={() => setDialog(null)}
        >
          <p>
            Their unpaid registration is removed. They can be registered again while registration is open.
          </p>
        </ConfirmDialog>
      )}
      {dialog?.kind === 'paper' && (
        <StudentPaperDialog
          competitionId={id}
          registrationId={dialog.regId}
          onClose={() => setDialog(null)}
        />
      )}

      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  );
}
