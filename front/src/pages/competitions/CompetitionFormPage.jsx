// AOS26: S-16 Create / edit competition (M10).
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '../../components/ui/Button.jsx';
import { Card } from '../../components/ui/Card.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Icon } from '../../components/ui/Icon.jsx';
import { Radio } from '../../components/ui/Radio.jsx';
import { TextField } from '../../components/ui/TextField.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { ConfirmDialog, FormDialog } from '../../components/FormDialog.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { useLeaveGuard } from '../../components/useLeaveGuard.jsx';
import { api } from '../../api/client.js';
import { usePageTitle } from '../../lib/usePageTitle.js';
import { useApi, useFillOnce } from '../../lib/useApi.js';
import { useFormSubmit } from '../../lib/useFormSubmit.js';
import { useShowRefusal } from '../../lib/useShowRefusal.js';
import { dayAfter, formatDate, toDayBox, todayInIndia, tomorrowInIndia, toTimeBox } from '../../lib/dates.js';
import { paiseToInput } from '../../lib/money.js';
import { OpenRegistrationWords } from './CompetitionDialogs.jsx';
import { competitionToBody } from './competitionForm.js';

const pad = (n) => String(n).padStart(2, '0');
const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${pad(h)}:00` }));

function emptyForm() {
  return {
    name: '',
    description: '',
    questionCount: '100',
    examDay: tomorrowInIndia(), // today at 9 is refused once it is past 9
    fromHour: '9',
    toHour: '21',
    timeLimitMinutes: '15',
    seats: '200',
    feeRupees: '0',
    release: 'later', // the owner decides after the exam
    releaseDay: '',
    releaseTime: '10:00',
  };
}

function fromCompetition(c) {
  return {
    name: c.name,
    description: c.description ?? '',
    questionCount: String(c.questionCount),
    examDay: c.examDay,
    fromHour: String(c.fromHour),
    toHour: String(c.toHour),
    timeLimitMinutes: String(c.timeLimitMinutes),
    seats: String(c.seats),
    feeRupees: paiseToInput(c.feePerStudentPaise),
    release: c.resultsReleaseAt ? 'timed' : 'later',
    releaseDay: toDayBox(c.resultsReleaseAt),
    releaseTime: toTimeBox(c.resultsReleaseAt) || '10:00',
  };
}

export function CompetitionFormPage() {
  // `submit` below is this page's own save, so the hook's is named `send`.
  const {
    errors,
    setErrors,
    problem,
    setProblem,
    saving,
    setSaving,
    submit: send,
  } = useFormSubmit({ mapField: (field) => (field === 'resultsReleaseAt' ? 'releaseDay' : field) });
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const guard = useLeaveGuard();
  const formRef = useRef(null);
  const pressed = useShowRefusal(formRef, saving);

  const [form, setForm] = useState(emptyForm);
  // A new competition that was saved, but couldn't be opened: saved again, not twice.
  const [draftId, setDraftId] = useState(null);
  const [deleting, setDeleting] = useState(false); // asked to delete the draft
  const [opening, setOpening] = useState(false); // asked to open registration
  const { data, error: loadError, reload } = useApi(isEdit ? `/api/owner/competitions/${id}` : null);
  const comp = data?.competition ?? null;
  useFillOnce(data, () => setForm(fromCompetition(comp)));
  const title = isEdit ? comp && `Edit ${comp.name}` : 'New competition';
  usePageTitle(title);

  if (isEdit && !comp) {
    if (!loadError) return <Loading what="the competition" />;
    return <LoadFailed what="the competition" error={loadError} onRetry={reload} />;
  }
  if (comp && !comp.actions.edit.ok) return <Alert tone="warning" title={comp.actions.edit.reason} />;

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const fromH = Number(form.fromHour);
  const toH = Number(form.toHour);
  const slotCount = Number.isInteger(fromH) && Number.isInteger(toH) && toH > fromH ? toH - fromH : 0;
  // A new competition has no answers from the server yet: everything is open.
  const isDraft = !comp || comp.actions.deleteDraft.ok;
  const timed = form.release === 'timed' && form.releaseDay && form.releaseTime;
  const fee = comp ? comp.actions.changeFee : { ok: true };

  /** The boxes as the API takes them, or null with the mistakes shown. */
  function checked() {
    pressed();
    const [body, found] = competitionToBody(form);
    setErrors(found);
    setProblem(null);
    return Object.keys(found).length ? null : body;
  }

  async function submit(openNow) {
    const body = checked();
    if (!body) return;
    await send(async () => {
      const savedId = id ?? draftId;
      const saved = savedId
        ? await api(`/api/owner/competitions/${savedId}`, { method: 'PUT', body })
        : await api('/api/owner/competitions', { method: 'POST', body });
      const compId = saved.competition.id;
      setDraftId(compId);
      guard.saved();
      if (openNow && saved.competition.actions.deleteDraft.ok) {
        await api(`/api/owner/competitions/${compId}/open`, { method: 'POST' });
      }
      navigate(`/competitions/${compId}`);
    });
    setSaving(false);
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <Link
        to={isEdit ? `/competitions/${id}` : '/competitions'}
        className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"
      >
        <Icon name="chevron-left" size={16} />
        {isEdit ? comp.name : 'Competitions'}
      </Link>

      <h1 className="text-xl font-semibold text-primary">{title}</h1>

      <Card>
        <form
          ref={formRef}
          onInput={guard.changed}
          onSubmit={(e) => {
            e.preventDefault();
            submit(false);
          }}
          noValidate
          className="flex flex-col gap-4"
        >
          {problem && (
            <div data-refusal>
              <Alert tone="danger" title={problem} />
            </div>
          )}
          {draftId && !saving && (
            <Alert tone="info" title="It is saved as a draft. Registration isn’t open yet." />
          )}
          <TextField
            label="Name"
            value={form.name}
            onChange={set('name')}
            error={errors.name}
            maxLength={120}
          />
          <TextField
            label="Description (optional)"
            value={form.description}
            onChange={set('description')}
            error={errors.description}
            maxLength={1000}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Questions per level"
              type="number"
              min={1}
              max={500}
              value={form.questionCount}
              onChange={set('questionCount')}
              error={errors.questionCount}
              hint="All levels: Pre-level to Level 8"
            />
            <TextField
              label="Time limit (minutes)"
              type="number"
              min={1}
              max={60}
              value={form.timeLimitMinutes}
              onChange={set('timeLimitMinutes')}
              error={errors.timeLimitMinutes}
              hint="Max 60 minutes per student"
            />
            <TextField
              label="Exam day"
              type="date"
              min={todayInIndia()}
              value={form.examDay}
              onChange={set('examDay')}
              error={errors.examDay}
            />
            <div className="grid grid-cols-2 gap-2">
              <Select
                label="From"
                value={form.fromHour}
                onChange={set('fromHour')}
                options={HOURS.slice(0, 23)}
                error={errors.fromHour}
              />
              <Select
                label="To"
                value={form.toHour}
                onChange={set('toHour')}
                options={HOURS.slice(1)}
                error={errors.toHour}
              />
            </div>
            <TextField
              label="Total seats (any slot)"
              type="number"
              min={1}
              value={form.seats}
              onChange={set('seats')}
              error={errors.seats}
            />
            <TextField
              label="Fee per student (₹)"
              inputMode="decimal"
              value={form.feeRupees}
              onChange={set('feeRupees')}
              disabled={!fee.ok}
              error={errors.feePerStudentPaise}
              hint={fee.ok ? 'Enter 0 for a free competition.' : fee.reason}
            />
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium text-primary">Results</legend>
            <Radio
              name="release"
              label="I release them after the exam"
              checked={form.release === 'later'}
              onChange={() => setForm({ ...form, release: 'later' })}
            />
            <Radio
              name="release"
              label="They go out by themselves at a set time"
              checked={form.release === 'timed'}
              // The morning after the exam, until another is picked.
              onChange={() =>
                setForm({ ...form, release: 'timed', releaseDay: form.releaseDay || dayAfter(form.examDay) })
              }
            />
            {form.release === 'timed' && (
              <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
                <TextField
                  label="Date"
                  type="date"
                  min={form.examDay || todayInIndia()}
                  value={form.releaseDay}
                  onChange={set('releaseDay')}
                  error={errors.releaseDay}
                />
                <TextField
                  label="Time (IST)"
                  type="time"
                  value={form.releaseTime}
                  onChange={set('releaseTime')}
                  error={errors.releaseTime}
                />
              </div>
            )}
          </fieldset>

          {slotCount > 0 && form.examDay && (
            <Alert tone="info" title={`${pad(fromH)}:00 to ${pad(toH)}:00 → ${slotCount} one-hour slots`}>
              Registration + payment until {formatDate(form.examDay)} {pad(fromH)}:00 → Exam{' '}
              {formatDate(form.examDay)} {pad(fromH)}:00–{pad(toH)}:00 → Results:{' '}
              {timed ? `${formatDate(form.releaseDay)} ${form.releaseTime}` : 'you decide later'}
            </Alert>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div>
              {isEdit && isDraft && (
                <Button type="button" variant="danger" onClick={() => setDeleting(true)} disabled={saving}>
                  Delete draft
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="secondary" busy={saving}>
                {isDraft ? 'Save draft' : 'Save changes'}
              </Button>
              {isDraft && (
                <Button type="button" busy={saving} onClick={() => checked() && setOpening(true)}>
                  Open registration
                </Button>
              )}
            </div>
          </div>
        </form>
      </Card>

      {opening && (
        <FormDialog
          title={`Open registration · ${form.name.trim()}`}
          label="Open registration"
          // A refusal belongs to the boxes, so the question goes first.
          onSubmit={() => {
            setOpening(false);
            submit(true);
          }}
          onClose={() => setOpening(false)}
        >
          <OpenRegistrationWords name={form.name.trim()} seats={Number(form.seats)} slots={slotCount} />
        </FormDialog>
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${comp.name}?`}
          label="Delete draft"
          busyLabel="Deleting…"
          danger
          send={() => api(`/api/owner/competitions/${id}`, { method: 'DELETE' })}
          onDone={() => {
            guard.saved(); // nothing left to save
            navigate('/competitions');
          }}
          onClose={() => setDeleting(false)}
        >
          <p>The draft is removed for good. Nobody is registered yet.</p>
        </ConfirmDialog>
      )}
      {guard.question}
    </div>
  );
}
