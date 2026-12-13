// AOS26: Dialogs for S-17 CompetitionDetailPage (Mark Paid, Register Student, Release Results, View Paper).
import { useEffect, useState } from 'react';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { TextField } from '../../components/ui/TextField.jsx';
import { Radio } from '../../components/ui/Radio.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { PaidFields } from '../../components/PaidFields.jsx';
import { api } from '../../api/client.js';
import { useFormSubmit } from '../../lib/useFormSubmit.js';
import { emptyPaid } from '../../lib/paid.js';
import { todayInIndia } from '../../lib/dates.js';
import { formatPaise } from '../../lib/money.js';
import { formatDuration, formatMark } from '../../lib/format.js';

function formatQuestion(type, numbers = []) {
  if (type === 'multiply') return numbers.join(' × ');
  if (type === 'divide') return numbers.join(' ÷ ');
  return numbers.map((n, i) => (i === 0 ? String(n) : n < 0 ? `− ${Math.abs(n)}` : `+ ${n}`)).join(' ');
}

export function MarkRegistrationsPaidDialog({ competition, registrationIds, onClose, onSaved }) {
  const [paid, setPaid] = useState(emptyPaid);
  const { errors, problem, saving, setSaving, submit } = useFormSubmit();

  async function save(e) {
    e.preventDefault();
    await submit(async () => {
      await api(`/api/owner/competitions/${competition.id}/registrations/mark-paid`, {
        method: 'POST',
        body: { registrationIds, ...paid },
      });
      onSaved(registrationIds.length);
    });
    setSaving(false);
  }

  return (
    <Dialog
      open
      title={`Mark ${registrationIds.length} registration${registrationIds.length === 1 ? '' : 's'} paid`}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="comp-mark-paid" busy={saving}>
            Mark paid ({formatPaise(competition.feePerStudentPaise * registrationIds.length)})
          </Button>
        </>
      }
    >
      <form id="comp-mark-paid" onSubmit={save} noValidate className="flex flex-col gap-4">
        {problem && <Alert tone="danger" title={problem} />}
        <PaidFields paid={paid} setPaid={setPaid} errors={errors} />
      </form>
    </Dialog>
  );
}

export function RegisterStudentDialog({ competition, academies, onClose, onSaved }) {
  const [academyId, setAcademyId] = useState(academies[0] ? String(academies[0].id) : '');
  const [students, setStudents] = useState([]);
  const [studentId, setStudentId] = useState('');
  const [slot, setSlot] = useState(competition.slots[0] ? String(competition.slots[0].hour) : '');
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!academyId) return;
    api(`/api/owner/students?academyId=${academyId}&status=active`)
      .then((d) => {
        setStudents(d.students);
        setStudentId(d.students[0] ? String(d.students[0].id) : '');
      })
      .catch((err) => setProblem(err.message));
  }, [academyId]);

  async function save(e) {
    e.preventDefault();
    setProblem(null);
    setSaving(true);
    try {
      await api(`/api/owner/competitions/${competition.id}/registrations`, {
        method: 'POST',
        body: { registrations: [{ studentId: Number(studentId), slot: Number(slot) }] },
      });
      onSaved();
    } catch (err) {
      setProblem(err.message);
    }
    setSaving(false);
  }

  return (
    <Dialog
      open
      title="Register student"
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="comp-register-student" busy={saving} disabled={!studentId}>
            Register
          </Button>
        </>
      }
    >
      <form id="comp-register-student" onSubmit={save} noValidate className="flex flex-col gap-4">
        {problem && <Alert tone="danger" title={problem} />}
        <Select
          label="Academy"
          value={academyId}
          onChange={(e) => setAcademyId(e.target.value)}
          options={academies.map((a) => ({ value: String(a.id), label: a.name }))}
        />
        <Select
          label="Student"
          value={studentId}
          onChange={(e) => setStudentId(e.target.value)}
          options={
            students.length
              ? students.map((s) => ({ value: String(s.id), label: `${s.name} (${s.rollNo})` }))
              : [{ value: '', label: 'No active students in this academy' }]
          }
        />
        <Select
          label="Exam slot"
          value={slot}
          onChange={(e) => setSlot(e.target.value)}
          options={competition.slots.map((s) => ({ value: String(s.hour), label: s.label }))}
        />
      </form>
    </Dialog>
  );
}

export function ReleaseResultsDialog({ competition, onClose, onSaved }) {
  const [when, setWhen] = useState(competition.resultsReleaseAt ? 'later' : 'now');
  const [day, setDay] = useState(() =>
    competition.resultsReleaseAt
      ? new Date(new Date(competition.resultsReleaseAt).getTime() + 5.5 * 3600 * 1000)
          .toISOString()
          .slice(0, 10)
      : todayInIndia(),
  );
  const [time, setTime] = useState(() =>
    competition.resultsReleaseAt
      ? new Date(new Date(competition.resultsReleaseAt).getTime() + 5.5 * 3600 * 1000)
          .toISOString()
          .slice(11, 16)
      : '18:00',
  );
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);

  async function save(e) {
    e.preventDefault();
    setProblem(null);
    const at = when === 'now' ? 'now' : new Date(`${day}T${time}:00+05:30`).toISOString();
    setSaving(true);
    try {
      await api(`/api/owner/competitions/${competition.id}/release`, { method: 'PUT', body: { at } });
      onSaved(when === 'now');
    } catch (err) {
      setProblem(err.message);
    }
    setSaving(false);
  }

  return (
    <Dialog
      open
      title={`Release results · ${competition.name}`}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="comp-release-form" busy={saving}>
            Save
          </Button>
        </>
      }
    >
      <form id="comp-release-form" onSubmit={save} noValidate className="flex flex-col gap-4">
        {problem && <Alert tone="danger" title={problem} />}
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
            />
            <TextField
              label="Time (IST)"
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </div>
        )}
        <Alert tone="warning" title={`Release results for ${competition.satCount} students?`}>
          Academies and students will see marks and ranks from then. This can&apos;t be undone.
        </Alert>
      </form>
    </Dialog>
  );
}

export function OpenRegistrationDialog({ competition, onClose, onOpened }) {
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);

  async function confirm() {
    setProblem(null);
    setSaving(true);
    try {
      await api(`/api/owner/competitions/${competition.id}/open`, { method: 'POST' });
      onOpened();
    } catch (err) {
      setProblem(err.message);
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title={`Open registration · ${competition.name}`}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={saving} busyLabel="Opening…" onClick={confirm}>
            Open registration
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {problem && <Alert tone="danger" title={problem} />}
        <p>
          Academies will be able to register students for {competition.name} ({competition.seats} seats across{' '}
          {competition.slots.length} slots).
        </p>
      </div>
    </Dialog>
  );
}

export function StudentPaperDialog({ competitionId, registrationId, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api(`/api/owner/competitions/${competitionId}/registrations/${registrationId}/paper`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [competitionId, registrationId]);

  const outOf = data?.questions.length ?? 0;
  const score = data?.registration.score;
  const accuracy =
    outOf > 0 && score !== null && score !== undefined ? `${Math.round((score / outOf) * 100)}%` : '—';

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
              <div className="font-semibold text-primary tabular-nums">{accuracy}</div>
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
