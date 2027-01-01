// AOS26: one level of the question bank (M08). The form on top adds a
// question ("Save & next" keeps the form open for the next one). Addition is
// in columns: 2 to 20 numbers, a minus number subtracts. Multiply and divide
// are always 2 numbers. The owner types the answer (D-37); the API checks it
// against the sum so a typing mistake can't reach a student.
// The list below has one tab per type (owner review, D-78): addition shows
// each number in its own column, top to bottom like the sum on paper;
// multiply and divide show the two numbers and the answer.
import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Icon } from '../../components/ui/Icon.jsx';
import { Radio } from '../../components/ui/Radio.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Tabs } from '../../components/ui/Tabs.jsx';
import { TextField } from '../../components/ui/TextField.jsx';
import { ConfirmDialog } from '../../components/FormDialog.jsx';
import { useLeaveGuard } from '../../components/useLeaveGuard.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { api } from '../../api/client.js';
import { pageChanged } from '../../lib/pageChange.js';
import { useApi } from '../../lib/useApi.js';
import { useShowRefusal } from '../../lib/useShowRefusal.js';
import { isTypedBox } from '../../lib/typedBox.js';
import { useFormSubmit } from '../../lib/useFormSubmit.js';
import { LEVELS, levelName } from '../../lib/levels.js';
import { QuestionsToCheck } from './QuestionsToCheck.jsx';
import { questionText, TYPE_OPTIONS } from './questionText.js';

/** `boxes`: how many numbers, so the next sum can be as long as the last one. */
function emptyForm(type = 'add_sub', boxes = 2) {
  return { type, numbers: Array(boxes).fill(''), answer: '' };
}

function fromQuestion(q) {
  return { type: q.type, numbers: q.numbers.map(String), answer: String(q.answer) };
}

const typeLabel = (type) => TYPE_OPTIONS.find((o) => o.value === type)?.label ?? '';

const isWhole = (v) => /^-?\d{1,9}$/.test(v.trim());
const isDecimal = (v) => /^-?\d{1,7}(\.\d{1,2})?$/.test(v.trim());

/** The add / edit form. `editing` is the question being edited, or null; `guard` is the page's leave guard. */
function QuestionForm({ level, editing, startType, guard, onSaved, onCancelEdit }) {
  const [form, setForm] = useState(() => (editing ? fromQuestion(editing) : emptyForm(startType)));
  const { errors, setErrors, problem, setProblem, saving, setSaving, submit } = useFormSubmit({
    mapField: (field) => (field === 'numbers' || field === 'answer' ? field : null),
  });
  const allowDecimal = level === 8 && form.type === 'add_sub';
  const formRef = useRef(null);
  const firstNumber = useRef(null);
  const pressed = useShowRefusal(formRef, saving);

  // Edit is pressed in the list below, often far down: come up here.
  useEffect(() => {
    if (!editing) return;
    formRef.current.scrollIntoView({ block: 'start' });
    firstNumber.current.focus({ preventScroll: true });
  }, [editing]);

  function setType(type) {
    // Multiply and divide take exactly 2 numbers.
    setForm({ ...form, type, numbers: type === 'add_sub' ? form.numbers : form.numbers.slice(0, 2) });
  }
  function setNumber(i, value) {
    setForm({ ...form, numbers: form.numbers.map((n, j) => (j === i ? value : n)) });
  }

  async function save(e) {
    e.preventDefault();
    pressed();
    const found = {};
    const validNum = allowDecimal ? isDecimal : isWhole;
    if (!form.numbers.every(validNum)) {
      found.numbers = allowDecimal
        ? 'Every box needs a number (up to 2 decimal places).'
        : 'Every box needs a whole number.';
      found.wrongBox = form.numbers.findIndex((n) => !validNum(n));
    }
    if (form.type === 'divide' && form.numbers[1]?.trim() === '0') {
      found.numbers = "You can't divide by 0.";
      found.wrongBox = 1;
    }
    if (!form.answer.trim()) found.answer = 'Enter the answer.';
    else if (Number.isNaN(Number(form.answer))) found.answer = 'Use digits only, like 1234 or 12.5.';
    setErrors(found);
    setProblem(null);
    if (Object.keys(found).length) return;
    const body = { level, type: form.type, numbers: form.numbers.map(Number), answer: Number(form.answer) };
    const { ok, value } = await submit(() =>
      editing
        ? api(`/api/owner/questions/${editing.id}`, { method: 'PUT', body })
        : api('/api/owner/questions', { method: 'POST', body }),
    );
    if (!ok) return;
    setSaving(false);
    guard.saved();
    onSaved(value.question, Boolean(editing));
    // Save & next: keep the type and the number of boxes, and start at the first one.
    if (!editing) {
      setForm(emptyForm(form.type, form.numbers.length));
      firstNumber.current?.focus();
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={save}
      onInput={(e) => {
        if (isTypedBox(e.target)) guard.changed();
      }}
      noValidate
      className="flex flex-col gap-4 rounded-lg border border-subtle bg-surface p-6"
    >
      <h2 className="text-lg font-semibold text-primary">{editing ? 'Edit question' : 'Add a question'}</h2>
      {problem && (
        <div data-refusal>
          <Alert tone="danger" title={problem} />
        </div>
      )}
      <fieldset className="flex flex-wrap gap-6">
        <legend className="mb-2 text-sm font-medium text-primary">Type</legend>
        {TYPE_OPTIONS.map((o) => (
          <Radio
            key={o.value}
            name="type"
            label={o.label}
            checked={form.type === o.value}
            onChange={() => setType(o.value)}
          />
        ))}
      </fieldset>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-primary">
          {form.type === 'add_sub' ? 'Numbers (top to bottom, use − for minus)' : 'Numbers'}
        </span>
        {/* Addition: one number under another, like a sum on paper. × and ÷ stay in a row. */}
        <div
          className={
            form.type === 'add_sub' ? 'flex flex-col items-start gap-2' : 'flex flex-wrap items-center gap-2'
          }
        >
          {form.numbers.map((n, i) => (
            <div key={i} className="flex items-center gap-1">
              {i > 0 && form.type !== 'add_sub' && (
                <span className="px-1 text-lg text-secondary">{form.type === 'multiply' ? '×' : '÷'}</span>
              )}
              <input
                ref={i === 0 ? firstNumber : undefined}
                aria-label={`Number ${i + 1}`}
                aria-invalid={errors.numbers && i === (errors.wrongBox ?? 0) ? true : undefined}
                aria-describedby={errors.numbers ? 'numbers-message' : undefined}
                inputMode={allowDecimal ? 'decimal' : 'numeric'}
                value={n}
                onChange={(e) => setNumber(i, e.target.value)}
                className="h-10 w-28 rounded-md border border-input bg-surface px-3 text-right text-sm tabular-nums text-primary"
              />
              {form.type === 'add_sub' && form.numbers.length > 2 && (
                <Button
                  variant="tertiary"
                  icon="x"
                  aria-label={`Remove number ${i + 1}`}
                  onClick={() => setForm({ ...form, numbers: form.numbers.filter((_, j) => j !== i) })}
                />
              )}
            </div>
          ))}
          {form.type === 'add_sub' && form.numbers.length < 20 && (
            <Button
              variant="tertiary"
              icon="plus"
              onClick={() => setForm({ ...form, numbers: [...form.numbers, ''] })}
            >
              Add number
            </Button>
          )}
        </div>
        {errors.numbers && (
          <p id="numbers-message" className="text-sm text-danger-strong">
            {errors.numbers}
          </p>
        )}
      </div>
      <TextField
        label="Answer"
        inputMode="decimal"
        className="max-w-48"
        value={form.answer}
        onChange={(e) => setForm({ ...form, answer: e.target.value })}
        error={errors.answer}
      />
      <div className="flex gap-2">
        <Button type="submit" busy={saving}>
          {editing ? 'Save changes' : 'Save & next'}
        </Button>
        {editing && (
          <Button variant="secondary" onClick={onCancelEdit}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

export function QuestionLevelPage() {
  const level = Number(useParams().level);
  const [params, setParams] = useSearchParams();
  const type = TYPE_OPTIONS.some((o) => o.value === params.get('type')) ? params.get('type') : 'add_sub';
  const [editing, setEditing] = useState(null);
  const guard = useLeaveGuard();
  const [toast, setToast] = useState(null); // { message, undo? }
  const [problem, setProblem] = useState(null);
  const [deleting, setDeleting] = useState(null); // the question asked about

  const filters = new URLSearchParams({ level: String(level) });
  filters.set('type', type);
  const valid = LEVELS.includes(level);
  const { data, error, reload } = useApi(valid ? `/api/owner/questions?${filters}` : null);

  if (!valid) return <Alert tone="danger" title="No such level." />;

  function edit(q) {
    // Already in the form: only go up to it, with what is typed.
    if (q.id === editing?.id) setEditing({ ...editing });
    else guard.ask(() => setEditing(q));
  }
  async function undo(q) {
    setToast(null);
    setProblem(null);
    try {
      await api('/api/owner/questions', {
        method: 'POST',
        body: { level: q.level, type: q.type, numbers: q.numbers, answer: q.answer },
      });
      pageChanged();
    } catch (err) {
      setProblem(err.message);
    }
  }

  const signed = (n) => (n < 0 ? `−${-n}` : String(n));
  const number = (key, header, pick) => ({
    key,
    header,
    align: 'right',
    sortValue: pick,
    render: (q) => <span className="font-mono tabular-nums">{pick(q) == null ? '' : signed(pick(q))}</span>,
  });
  // Addition: as many number columns as the longest sum in the list.
  const most = Math.max(2, ...(data?.questions ?? []).map((q) => q.numbers.length));
  const numberColumns =
    type === 'add_sub'
      ? Array.from({ length: most }, (_, i) => number(`n${i}`, `No. ${i + 1}`, (q) => q.numbers[i]))
      : [
          number('first', 'First number', (q) => q.numbers[0]),
          number('second', type === 'multiply' ? '× Second number' : '÷ Second number', (q) => q.numbers[1]),
        ];

  const columns = [
    {
      key: 'n',
      header: '#',
      sortable: false, // row number, not data
      render: (q, i) => <span className="tabular-nums text-secondary">{(i ?? 0) + 1}</span>,
    },
    ...numberColumns,
    {
      key: 'answer',
      header: 'Answer',
      sortValue: (r) => r.answer,
      align: 'right',
      render: (q) => <span className="font-mono font-semibold tabular-nums">{q.answer}</span>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (q) => (
        <div className="flex justify-end gap-1">
          <Button
            variant="tertiary"
            icon="edit"
            aria-label={`Edit question ${questionText(q)}`}
            onClick={() => edit(q)}
          />
          <Button
            variant="danger-quiet"
            icon="trash"
            className="ml-3"
            aria-label={`Delete question ${questionText(q)}`}
            onClick={() => setDeleting(q)}
          />
        </div>
      ),
    },
  ];

  return (
    <>
      <Link
        to="/questions"
        className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"
      >
        <Icon name="chevron-left" size={16} />
        Question bank
      </Link>
      <PageHeader
        title={levelName(level)}
        subtitle={
          data
            ? `${data.questions.length} ${typeLabel(type).toLowerCase()} question${data.questions.length === 1 ? '' : 's'}`
            : ''
        }
      />
      {/* Before the form, so the cursor goes to the form when it closes. */}
      {guard.question}
      <div className="flex flex-col gap-6">
        <QuestionForm
          key={editing?.id ?? 'new'}
          level={level}
          editing={editing}
          startType={type}
          guard={guard}
          onCancelEdit={() => guard.ask(() => setEditing(null))}
          onSaved={(q, wasEdit) => {
            pageChanged();
            if (wasEdit) setEditing(null);
            setToast({ message: wasEdit ? 'Question saved.' : 'Question added.' });
          }}
        />
        {problem && <Alert tone="danger" title={problem} />}
        <QuestionsToCheck level={level} onEdit={edit} />
        <Tabs
          label="Question types"
          tabs={TYPE_OPTIONS.map((o) => ({ id: o.value, label: o.label }))}
          value={type}
          onChange={(next) => setParams(next === 'add_sub' ? {} : { type: next }, { replace: true })}
        />
        {error && <LoadFailed what="questions" error={error} onRetry={reload} />}
        {!data && !error && <Loading what="questions" />}
        {data && (
          <Table
            caption={`${levelName(level)} ${typeLabel(type).toLowerCase()} questions`}
            columns={columns}
            rows={data.questions}
            empty={{ icon: 'book', title: 'No questions here yet', message: 'Add the first one above.' }}
          />
        )}
      </div>
      {deleting && (
        <ConfirmDialog
          title="Delete this question?"
          label="Delete"
          busyLabel="Deleting…"
          danger
          send={() => api(`/api/owner/questions/${deleting.id}`, { method: 'DELETE' })}
          onDone={({ question }) => {
            setDeleting(null);
            pageChanged();
            setToast({ message: 'Question deleted.', undo: question });
          }}
          onClose={() => setDeleting(null)}
        >
          <p className="font-mono text-base text-primary tabular-nums">
            {questionText(deleting)} = {deleting.answer}
          </p>
          <p>It won&apos;t be used in new tests. You can undo this straight after.</p>
        </ConfirmDialog>
      )}
      {toast && (
        <Toast
          message={toast.message}
          actionLabel={toast.undo ? 'Undo' : undefined}
          onAction={toast.undo ? () => undo(toast.undo) : undefined}
          onClose={() => setToast(null)}
        />
      )}
    </>
  );
}
