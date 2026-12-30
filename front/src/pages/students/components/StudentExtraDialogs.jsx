// AOS26: Delete student (a hard delete, agreed with Aathi on 12 Dec: the
// student, their answers and results are removed for good). Before deleting,
// the dialog loads the student and says exactly what goes, with counts, so the
// owner isn't surprised. (Their history now lives on the portfolio page, S-14.)
import { ConfirmDialog } from '../../../components/FormDialog.jsx';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { LoginShown } from '../../../components/LoginShown.jsx';
import { api } from '../../../api/client.js';
import { useApi } from '../../../lib/useApi.js';
import { ARCHIVE_EXPLAIN } from './archiveActions.js';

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
  // The counts are a help, not a must: if they don't load, the API still guards deletion.
  const { data } = useApi(`/api/owner/students/${student.id}`);
  // The server decides whether this student may be deleted and says why not (D-72).
  const blocked = data?.canDelete?.ok === false;
  const parts = deleteParts(data?.willDelete);

  return (
    <ConfirmDialog
      title={`Delete ${student.name}?`}
      label="Delete student"
      danger
      disabled={blocked}
      send={() => api(`/api/owner/students/${student.id}`, { method: 'DELETE' })}
      onDone={() => onDeleted(student)}
      onClose={onClose}
    >
      {blocked ? (
        <Alert tone="warning" title="This student cannot be deleted">
          {data.canDelete.reason}
        </Alert>
      ) : (
        <p>
          This removes {student.name} and their login for good, freeing their academy seat. It can’t be
          undone.
        </p>
      )}
      {parts.length > 0 && !blocked && (
        <div>
          <p>These go too:</p>
          <ul className="mt-1 list-disc pl-5">
            {parts.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      <p>Messages already sent stay in the academy’s “Emails and history” tab.</p>
    </ConfirmDialog>
  );
}

/**
 * Archive or Unarchive a student (Academy app #95, AD-21). When the server
 * has already said no (button.blockedReason), the dialog shows its reason and
 * nothing to press; otherwise it asks first, then calls the Owner route. A
 * refusal from the route shows its reason as it is.
 */
export function ArchiveStudentDialog({ student, button, onClose, onDone }) {
  if (button.blockedReason) {
    return (
      <Dialog
        open
        title={`Can't ${button.label.toLowerCase()} ${student.name} yet`}
        onClose={onClose}
        actions={<Button onClick={onClose}>OK</Button>}
      >
        <p>{button.blockedReason}</p>
      </Dialog>
    );
  }
  return (
    <ConfirmDialog
      title={`${button.label} ${student.name}?`}
      label={button.label}
      send={() => api(`/api/owner/students/${student.id}/${button.action}`, { method: 'POST' })}
      onDone={(d) => onDone(d.student)}
      onClose={onClose}
    >
      <p>
        {button.action === 'archive'
          ? ARCHIVE_EXPLAIN
          : `${student.name} can log in again and takes a student place.`}
      </p>
    </ConfirmDialog>
  );
}
