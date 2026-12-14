// AOS26: Delete student (a hard delete, agreed with Aathi on 12 Dec: the
// student, their answers and results are removed for good). Before deleting,
// the dialog loads the student and says exactly what goes, with counts, so the
// owner isn't surprised. (Their history now lives on the portfolio page, S-14.)
import { useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { LoginShown } from '../../../components/LoginShown.jsx';
import { api } from '../../../api/client.js';
import { useApi } from '../../../lib/useApi.js';

export function StudentApprovedDialog({ student, login, onClose }) {
  return (
    <Dialog
      open
      title={`${student.name} is approved`}
      onClose={onClose}
      actions={<Button onClick={onClose}>Done</Button>}
    >
      <div className="flex flex-col gap-4">
        <Alert tone="success" title={`${student.name} is now active.`}>
          Their Student login is ready.
        </Alert>
        <LoginShown login={login} />
      </div>
    </Dialog>
  );
}

// "3 results", "1 result", or null when there are none.
function count(n, one, many) {
  if (!n) return null;
  return `${n} ${n === 1 ? one : many}`;
}

/** What a delete removes, as short phrases. Empty when only the login goes. */
function deleteParts(willDelete) {
  if (!willDelete) return [];
  return [
    count(willDelete.results, 'test result', 'test results'),
    count(willDelete.openAssessments, 'test not taken yet', 'tests not taken yet'),
    count(willDelete.competitionEntries, 'competition entry', 'competition entries'),
    count(willDelete.levelChanges, 'level change', 'level changes'),
  ].filter(Boolean);
}

export function DeleteStudentDialog({ student, onClose, onDeleted }) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState(null);
  // The counts are a help, not a must: if they don't load, the API still guards deletion.
  const { data } = useApi(`/api/owner/students/${student.id}`);
  const willDelete = data?.willDelete;
  const hasAttempts = (willDelete?.results ?? 0) + (willDelete?.openAssessments ?? 0) > 0;
  const hasRegistrations = (willDelete?.competitionEntries ?? 0) > 0;
  const blocked = hasAttempts || hasRegistrations;
  const parts = deleteParts(willDelete);

  async function remove() {
    setSaving(true);
    try {
      await api(`/api/owner/students/${student.id}`, { method: 'DELETE' });
      onDeleted(student);
    } catch (err) {
      setProblem(err.message);
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title={`Delete ${student.name}?`}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger-solid" busy={saving} disabled={blocked} onClick={remove}>
            Delete student
          </Button>
        </>
      }
    >
      {problem && <Alert tone="danger" title={problem} />}
      {blocked ? (
        <Alert
          tone="warning"
          title="This student cannot be deleted"
          message={`${student.name} has ${[
            hasAttempts && 'assessment attempts',
            hasRegistrations && 'competition registrations',
          ]
            .filter(Boolean)
            .join(' and ')}, so their record must be kept.`}
        />
      ) : (
        <p>
          This removes {student.name} and their login for good, freeing their academy seat. It can’t be
          undone.
        </p>
      )}
      {parts.length > 0 && !blocked && (
        <>
          <p className="mt-3">These go too:</p>
          <ul className="mt-1 list-disc pl-5">
            {parts.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-3">Messages already sent stay in the academy’s “Emails and history” tab.</p>
    </Dialog>
  );
}
