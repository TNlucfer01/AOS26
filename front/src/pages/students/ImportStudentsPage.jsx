// AOS26: Import from Excel (D-90): many students into one academy from an
// Excel file. The server reads the file and says what it would add; nothing is
// saved until the owner presses one of the two buttons. Opened from Students
// and from an academy's Students tab (?academyId=).
import { useId, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { LoadFailed } from '../../components/LoadState.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Card } from '../../components/ui/Card.jsx';
import { Icon } from '../../components/ui/Icon.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { StatCard } from '../../components/ui/StatCard.jsx';
import { FieldMessage } from '../../components/ui/TextField.jsx';
import { useRunningGuard } from '../../components/useLeaveGuard.jsx';
import { api, download } from '../../api/client.js';
import { useAcademyNames } from '../../lib/useAcademyNames.js';
import { useFormSubmit } from '../../lib/useFormSubmit.js';
import { ImportRowsTable } from './import/ImportRowsTable.jsx';
import { SendLoginsCard } from './import/SendLoginsCard.jsx';
import { MAX_FILE_BYTES, importRows } from './import/importRows.js';
import { useSendLogins } from './import/useSendLogins.js';

const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/** A file as base64, the way the server takes it. */
function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1] ?? '');
    reader.onerror = () => reject(new Error("This file can't be opened. Choose another one."));
    reader.readAsDataURL(file);
  });
}

export function ImportStudentsPage() {
  const [params] = useSearchParams();
  const { academies, failed: namesFailed } = useAcademyNames();
  const [academyId, setAcademyId] = useState(params.get('academyId') ?? '');
  const [file, setFile] = useState(null); // { name, content }
  const [found, setFound] = useState(null); // what the server found in it
  const [result, setResult] = useState(null); // { added, toFix, skipped, withLogins }
  const checking = useFormSubmit();
  const adding = useFormSubmit({ mapField: () => null }); // every refusal on top
  const logins = useSendLogins();
  const leaveQuestion = useRunningGuard(logins.running, {
    title: 'Stop sending logins?',
    text: 'Logins are still going out, a few at a time. If you leave now, the students not reached yet stay Waiting approval.',
    stay: 'Stay here',
    leave: 'Stop and leave',
  });

  const academy = academies.find((a) => String(a.id) === academyId);
  const canAdd = academy?.actions.addStudent;
  const backTo = academyId ? `/academies/${academyId}?tab=students` : '/students';

  function chooseAcademy(e) {
    setAcademyId(e.target.value);
    startAgain();
  }

  function startAgain() {
    setFile(null);
    setFound(null);
    setResult(null);
    checking.setErrors({});
    checking.setProblem(null);
    adding.setProblem(null);
  }

  async function check(chosen) {
    adding.setProblem(null);
    const { ok, value } = await checking.submit(() =>
      api('/api/owner/students/import/check', {
        method: 'POST',
        body: { academyId: Number(academyId), file: chosen.content },
      }),
    );
    checking.setSaving(false);
    setFound(ok ? value : null);
  }

  async function chooseFile(picked) {
    startAgain();
    if (picked.size > MAX_FILE_BYTES) {
      return checking.setErrors({ file: 'Choose a file smaller than 1 MB.' });
    }
    try {
      const chosen = { name: picked.name, content: await readFile(picked) };
      setFile(chosen);
      await check(chosen);
    } catch (err) {
      checking.setErrors({ file: err.message });
    }
  }

  async function add(withLogins) {
    const { ok, value } = await adding.submit(() =>
      api('/api/owner/students/import', {
        method: 'POST',
        body: { academyId: Number(academyId), file: file.content },
      }),
    );
    adding.setSaving(false);
    if (!ok) return;
    setResult({ ...value, withLogins: withLogins && value.added.length > 0 });
    if (withLogins && value.added.length) logins.start(Number(academyId), value.added);
  }

  return (
    <div className="flex flex-col gap-4">
      <Link
        to={backTo}
        className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"
      >
        <Icon name="chevron-left" size={16} /> Students
      </Link>
      <PageHeader
        title="Import from Excel"
        subtitle="Add many students to an academy at once"
        actions={
          result &&
          !logins.running && (
            <Button variant="secondary" icon="upload" onClick={startAgain}>
              Import another file
            </Button>
          )
        }
      />

      {namesFailed && <LoadFailed {...namesFailed} />}
      {!result && (
        <ChooseFile
          academies={academies}
          academyId={academyId}
          onAcademy={chooseAcademy}
          canAdd={canAdd}
          file={file}
          onFile={chooseFile}
          onAgain={() => check(file)}
          checking={checking}
          busy={checking.saving || adding.saving}
        />
      )}
      {found && !result && (
        <Found
          found={found}
          problem={adding.problem}
          saving={adding.saving}
          busy={checking.saving}
          onAdd={add}
          onAgain={() => check(file)}
        />
      )}
      {result && <Result result={result} academyName={academy?.name} logins={logins} />}
      {leaveQuestion}
    </div>
  );
}

/** The academy, the template and the file. */
function ChooseFile({ academies, academyId, onAcademy, canAdd, file, onFile, onAgain, checking, busy }) {
  const input = useRef(null);
  const messageId = useId();
  const [templateProblem, setTemplateProblem] = useState(null);
  const { errors, problem, saving } = checking;

  async function getTemplate() {
    setTemplateProblem(null);
    try {
      await download('/api/public/student-import-template.xlsx', 'Abacus Online students.xlsx');
    } catch (err) {
      setTemplateProblem(err.message);
    }
  }

  function pick(e) {
    const picked = e.target.files?.[0];
    e.target.value = ''; // so the same file can be chosen again once it is fixed
    if (picked) onFile(picked);
  }

  return (
    <Card>
      <div className="flex flex-col gap-4">
        <Select
          label="Academy"
          className="max-w-md"
          value={academyId}
          onChange={onAcademy}
          disabled={busy}
          error={errors.academyId ?? (canAdd && !canAdd.ok ? canAdd.reason : undefined)}
          options={[
            { value: '', label: 'Choose…' },
            // The server says which academies can take a student now, and why not.
            ...academies.map((a) => ({
              value: String(a.id),
              label: a.actions.addStudent.ok ? a.name : `${a.name} (${a.actions.addStudent.reason})`,
              disabled: !a.actions.addStudent.ok,
            })),
          ]}
        />
        <p className="text-sm text-secondary">
          Fill in the template, one student on each row, up to 500. WhatsApp may be empty when it is the same
          as the parent phone.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" icon="download" onClick={getTemplate}>
            Download the template
          </Button>
          <input
            ref={input}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            aria-label="Excel file"
            aria-describedby={messageId}
            className="hidden"
            onChange={pick}
          />
          <Button
            icon="upload"
            variant={file ? 'secondary' : 'primary'}
            busy={saving}
            busyLabel="Reading…"
            disabled={busy || !canAdd?.ok}
            onClick={() => input.current?.click()}
          >
            {file ? 'Choose another file' : 'Choose a file'}
          </Button>
          {file && <span className="text-sm text-secondary">{file.name}</span>}
        </div>
        <FieldMessage
          id={messageId}
          error={errors.file ?? templateProblem}
          hint="An Excel .xlsx file up to 1 MB. You see what is in it before anything is saved."
        />
        {problem && (
          <Alert tone="danger" title={problem}>
            <Button variant="tertiary" icon="refresh" onClick={onAgain} disabled={busy} className="-ml-3">
              Try again
            </Button>
          </Alert>
        )}
      </div>
    </Card>
  );
}

/** What the file holds, and the two ways to add its good rows. */
function Found({ found, problem, saving, busy, onAdd, onAgain }) {
  const { ready, toFix, skipped, refusal } = found;
  const refused = refusal?.message ?? problem;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Ready" value={ready.length} />
        <StatCard label="To fix" value={toFix.length} />
        <StatCard label="Already added" value={skipped.length} />
      </div>
      {ready.length === 0 && <Alert title="There is no new student to add in this file." />}
      {ready.length > 0 && refused && (
        <Alert tone="warning" title={refused}>
          <Button variant="tertiary" icon="refresh" onClick={onAgain} disabled={busy} className="-ml-3">
            Check this file again
          </Button>
        </Alert>
      )}
      {ready.length > 0 && !refused && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-3">
            <Button busy={saving} disabled={busy} onClick={() => onAdd(true)}>
              Add {ready.length} and send logins
            </Button>
            <Button variant="secondary" disabled={saving || busy} onClick={() => onAdd(false)}>
              Save {ready.length} for later
            </Button>
          </div>
          <p className="text-xs text-secondary">
            {toFix.length > 0 &&
              'Only the ready students are added. Fix the others and import the file again. '}
            Students saved for later wait for approval, and still use a student place.
          </p>
        </div>
      )}
      <ImportRowsTable rows={importRows(found)} />
    </>
  );
}

/** What was added, and the rows that were not. */
function Result({ result, academyName, logins }) {
  const added = result.added.length;
  const leftOut = importRows(result);
  return (
    <>
      {result.withLogins ? (
        <SendLoginsCard logins={logins} />
      ) : (
        <Alert
          tone="success"
          title={
            added
              ? `${count(added, 'student')} added to ${academyName ?? 'the academy'}, waiting approval.`
              : 'These students were already added.'
          }
        />
      )}
      {leftOut.length > 0 && (
        <>
          <h2 className="text-base font-semibold text-primary">{count(leftOut.length, 'row')} not added</h2>
          <ImportRowsTable rows={leftOut} />
        </>
      )}
    </>
  );
}
