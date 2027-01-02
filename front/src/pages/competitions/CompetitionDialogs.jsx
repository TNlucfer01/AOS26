// AOS26: Dialogs for S-17 CompetitionDetailPage (Mark Paid, Register Student, Change Exam Time, Release Results, View Paper).
import { useState } from 'react';
import { ConfirmDialog, FormDialog } from '../../components/FormDialog.jsx';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { TextField } from '../../components/ui/TextField.jsx';
import { SearchField } from '../../components/ui/SearchField.jsx';
import { Radio } from '../../components/ui/Radio.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { PaidFields } from '../../components/PaidFields.jsx';
import { api } from '../../api/client.js';
import { useApi } from '../../lib/useApi.js';
import { useDebounced } from '../../lib/useDebounced.js';
import { useFormSubmit } from '../../lib/useFormSubmit.js';
import { emptyPaid, paidToBody } from '../../lib/paid.js';
import { fromBoxes, toDayBox, todayInIndia, toTimeBox } from '../../lib/dates.js';
import { formatPaise } from '../../lib/money.js';
import { formatDuration, formatMark, formatPercent } from '../../lib/format.js';

function formatQuestion(type, numbers = []) {
  if (type === 'multiply') return numbers.join(' × ');
  if (type === 'divide') return numbers.join(' ÷ ');
  return numbers.map((n, i) => (i === 0 ? String(n) : n < 0 ? `− ${Math.abs(n)}` : `+ ${n}`)).join(' ');
}

/** `registrations`: the ones to mark paid, each { id, studentName, academyName }. */
export function MarkRegistrationsPaidDialog({ competition, registrations, onClose, onSaved }) {
  const count = registrations.length;
  const [paid, setPaid] = useState(emptyPaid);
  const { errors, setErrors, problem, saving, submit } = useFormSubmit();

  async function save() {
    const [paidBody, found] = paidToBody(paid);
    setErrors(found);
    if (Object.keys(found).length) return;
    await submit(async () => {
      const { paidCount } = await api(`/api/owner/competitions/${competition.id}/registrations/mark-paid`, {
        method: 'POST',
        body: { registrationIds: registrations.map((r) => r.id), ...paidBody },
      });
      onSaved(paidCount); // one may have been paid or withdrawn meanwhile
    });
  }

  return (
    <FormDialog
      title={`Mark ${count} registration${count === 1 ? '' : 's'} paid`}
      onClose={onClose}
      label={`Mark paid (${formatPaise(competition.feePerStudentPaise * count)})`}
      saving={saving}
      problem={problem}
      onSubmit={save}
    >
      <ul
        aria-label="Students to mark paid"
        // A long list scrolls by itself, so the boxes below stay in reach.
        tabIndex={0}
        className="max-h-40 overflow-y-auto rounded-md border border-subtle bg-subtle px-3 py-2 text-sm"
      >
        {registrations.map((r) => (
          <li key={r.id} className="py-0.5">
            <span className="font-medium text-primary">{r.studentName}</span> · {r.academyName}
          </li>
        ))}
      </ul>
      <PaidFields paid={paid} setPaid={setPaid} errors={errors} />
    </FormDialog>
  );
}

export function RegisterStudentDialog({ competition, academies, onClose, onSaved }) {
  const [academyId, setAcademyId] = useState('');
  const [picked, setPicked] = useState('');
  const [slot, setSlot] = useState(competition.slots[0] ? String(competition.slots[0].hour) : '');
  const { problem, saving, submit } = useFormSubmit({ mapField: () => null }); // every refusal on top

  const [search, setSearch] = useState('');
  const find = useDebounced(search.trim(), 300);

  const query = new URLSearchParams({ academyId, status: 'active', pageSize: '100' });
  if (find) query.set('search', find);
  const { data, error, loading } = useApi(academyId ? `/api/owner/students?${query}` : null);
  const students = data?.students ?? [];
  // Only what the owner picked, and only while the list still shows it.
  const studentId = students.some((s) => String(s.id) === picked) ? picked : '';
  let choose = 'Choose…';
  if (!academyId) choose = 'Choose the academy first';
  else if (!students.length) {
    if (loading) choose = 'Loading…';
    else choose = find ? 'No active student found' : 'No active students in this academy';
  }

  const save = () =>
    submit(async () => {
      await api(`/api/owner/competitions/${competition.id}/registrations`, {
        method: 'POST',
        body: { registrations: [{ studentId: Number(studentId), slot: Number(slot) }] },
      });
      onSaved();
    });

  return (
    <FormDialog
      title="Register student"
      onClose={onClose}
      label="Register"
      saving={saving}
      disabled={!studentId}
      problem={problem || error}
      onSubmit={save}
    >
      <Select
        label="Academy"
        value={academyId}
        onChange={(e) => setAcademyId(e.target.value)}
        options={[
          { value: '', label: 'Choose…' },
          ...academies.map((a) => ({ value: String(a.id), label: a.name })),
        ]}
      />
      <SearchField
        label="Find a student"
        placeholder="Name, roll number or phone"
        className="w-full"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        // Enter here must not register the student picked below.
        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
      />
      <Select
        label="Student"
        value={studentId}
        onChange={(e) => setPicked(e.target.value)}
        options={[
          { value: '', label: choose },
          ...students.map((s) => ({ value: String(s.id), label: `${s.name} (${s.rollNo})` })),
        ]}
        hint={
          data && data.total > students.length
            ? `The first ${students.length} of ${data.total}. Search to find the others.`
            : undefined
        }
      />
      <Select
        label="Exam slot"
        value={slot}
        onChange={(e) => setSlot(e.target.value)}
        options={competition.slots.map((s) => ({ value: String(s.hour), label: s.label }))}
      />
    </FormDialog>
  );
}

/** Another exam time for one student (D-105). `registration`: { id, studentName, slot, paid }. */
export function ChangeExamTimeDialog({ competition, registration, onClose, onSaved }) {
  const [slot, setSlot] = useState(String(registration.slot));
  const { problem, saving, submit } = useFormSubmit({ mapField: () => null }); // every refusal on top

  const save = () =>
    submit(async () => {
      await api(`/api/owner/competitions/${competition.id}/registrations`, {
        method: 'PUT',
        body: { registrationIds: [registration.id], slot: Number(slot) },
      });
      onSaved(Number(slot));
    });

  return (
    <FormDialog
      title={`Change exam time · ${registration.studentName}`}
      onClose={onClose}
      label="Change exam time"
      saving={saving}
      disabled={Number(slot) === registration.slot}
      problem={problem}
      onSubmit={save}
    >
      <Select
        label="Exam slot"
        value={slot}
        onChange={(e) => setSlot(e.target.value)}
        options={competition.slots.map((s) => ({ value: String(s.hour), label: s.label }))}
        hint={
          registration.paid
            ? 'The family gets the new time in the Student app.'
            : 'Not paid yet: the family is told the time once it is paid.'
        }
      />
    </FormDialog>
  );
}

export function ReleaseResultsDialog({ competition, onClose, onSaved }) {
  const [when, setWhen] = useState(competition.resultsReleaseAt ? 'later' : 'now');
  const [day, setDay] = useState(() =>
    competition.resultsReleaseAt ? toDayBox(competition.resultsReleaseAt) : todayInIndia(),
  );
  const [time, setTime] = useState(() =>
    competition.resultsReleaseAt ? toTimeBox(competition.resultsReleaseAt) : '18:00',
  );
  const { problem, saving, submit } = useFormSubmit({ mapField: () => null }); // every refusal on top

  const [errors, setErrors] = useState({});

  function save() {
    const found = {};
    if (when === 'later' && !day) found.day = 'Enter the date.';
    if (when === 'later' && !time) found.time = 'Enter the time.';
    setErrors(found);
    if (Object.keys(found).length) return;
    submit(async () => {
      const at = when === 'now' ? 'now' : fromBoxes(day, time);
      await api(`/api/owner/competitions/${competition.id}/release`, { method: 'PUT', body: { at } });
      onSaved(when === 'now');
    });
  }

  return (
    <FormDialog
      title={`Release results · ${competition.name}`}
      onClose={onClose}
      label={when === 'now' ? 'Release now' : 'Save time'}
      busyLabel={when === 'now' ? 'Releasing…' : undefined}
      saving={saving}
      problem={problem}
      onSubmit={save}
    >
      <div className="flex flex-col gap-2">
        <Radio name="release-when" label="Now" checked={when === 'now'} onChange={() => setWhen('now')} />
        <Radio
          name="release-when"
          label="At a set time"
          checked={when === 'later'}
          onChange={() => setWhen('later')}
        />
      </div>
      {when === 'later' && (
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label="Date"
            type="date"
            min={todayInIndia()}
            value={day}
            onChange={(e) => setDay(e.target.value)}
            error={errors.day}
          />
          <TextField
            label="Time (IST)"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            error={errors.time}
          />
        </div>
      )}
      <Alert
        tone="warning"
        title={`Release results for ${competition.satCount} ${competition.satCount === 1 ? 'student' : 'students'}?`}
      >
        Academies and students will see marks and ranks from then. This can&apos;t be undone.
      </Alert>
    </FormDialog>
  );
}

/** What opening registration means, for the two places that ask. `seats` and `slots` are numbers. */
export function OpenRegistrationWords({ name, seats, slots }) {
  return (
    <p>
      Academies will be able to register students for {name} ({seats} seat{seats === 1 ? '' : 's'} across{' '}
      {slots} slot{slots === 1 ? '' : 's'}).
    </p>
  );
}

export function OpenRegistrationDialog({ competition, onClose, onOpened }) {
  return (
    <ConfirmDialog
      title={`Open registration · ${competition.name}`}
      label="Open registration"
      busyLabel="Opening…"
      send={() => api(`/api/owner/competitions/${competition.id}/open`, { method: 'POST' })}
      onDone={onOpened}
      onClose={onClose}
    >
      <OpenRegistrationWords
        name={competition.name}
        seats={competition.seats}
        slots={competition.slots.length}
      />
    </ConfirmDialog>
  );
}

export function StudentPaperDialog({ competitionId, registrationId, onClose }) {
  const { data, error } = useApi(
    `/api/owner/competitions/${competitionId}/registrations/${registrationId}/paper`,
  );

  const outOf = data?.questions.length ?? 0;
  const score = data?.registration.score;

  return (
    <Dialog
      open
      title={data ? `${data.registration.studentName} · Paper` : 'Student paper'}
      onClose={onClose}
      actions={<Button onClick={onClose}>Close</Button>}
    >
      {error && <Alert tone="danger" title={error} />}
      {!data && !error && <p className="text-sm text-secondary">Loading paper…</p>}
      {data && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-2 rounded-md border border-subtle bg-subtle px-3 py-2 text-sm">
            <div>
              <div className="text-xs text-secondary">Total score</div>
              <div className="font-semibold text-primary tabular-nums">{formatMark(score, outOf)}</div>
            </div>
            <div>
              <div className="text-xs text-secondary">Accuracy</div>
              <div className="font-semibold text-primary tabular-nums">
                {formatPercent(data?.accuracyPercent)}
              </div>
            </div>
            <div>
              <div className="text-xs text-secondary">Time taken</div>
              <div className="font-semibold text-primary tabular-nums">
                {formatDuration(data.registration.timeTakenSeconds)}
              </div>
            </div>
          </div>
          <div className="flex max-h-96 flex-col gap-2 overflow-y-auto pr-1">
            {data.questions.length === 0 ? (
              <p className="text-sm text-secondary">
                Paper has not been drawn yet (registration is still open).
              </p>
            ) : (
              data.questions.map((q) => (
                <div
                  key={q.id}
                  className="flex items-center justify-between rounded-md border border-subtle px-3 py-2 text-sm"
                >
                  <span className="tabular-nums">
                    <span className="mr-2 text-secondary">#{q.position}</span>
                    {formatQuestion(q.type, q.numbers)} = <strong>{q.answer}</strong>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums text-secondary">
                      Given: {q.answerGiven === null ? '—' : q.answerGiven}
                    </span>
                    {q.isCorrect === true && <Badge tone="success">✓</Badge>}
                    {q.isCorrect === false && <Badge tone="danger">✗</Badge>}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
