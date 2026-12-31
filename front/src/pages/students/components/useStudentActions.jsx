// AOS26: add, edit, approve, send login, archive and delete a student, the same
// on the Students page, an academy's Students tab and the student's own page
// (card 28).
//
//   const { start, dialogs } = useStudentActions({ reload, say: setToast });
//   <StudentsTable students={data.students} onAction={start} /> … {dialogs}
import { useRef, useState } from 'react';
import { SendLoginDialog } from '../../../components/SendLoginDialog.jsx';
import { api } from '../../../api/client.js';
import { StudentDialog } from './StudentDialog.jsx';
import { ArchiveStudentDialog, DeleteStudentDialog, StudentApprovedDialog } from './StudentExtraDialogs.jsx';
import { studentDone } from './studentActions.js';

/**
 * @param {object} options
 * @param {() => void} options.reload loads the page's students again
 * @param {(message: string) => void} options.say shows the page's toast
 * @param {object[]} [options.academies] the academies a new student can join
 * @param {number} [options.academyId] or the one academy they join
 * @param {() => void} [options.onDeleted] instead of the message and the reload:
 *   the page was about that student
 * @param {object} [options.archive] the button of archiveActions.js, for 'archive'
 * @returns {{ start: (kind: string, student?: object) => void, dialogs: import('react').ReactNode }}
 *   kind: 'add', 'edit', 'approve', 'login', 'archive' or 'delete'
 */
export function useStudentActions({ reload, say, academies, academyId, onDeleted, archive }) {
  const [open, setOpen] = useState(null); // { kind, student, login }
  const close = () => setOpen(null);
  const done = (kind) => (student) => {
    close();
    say(studentDone(kind, student));
    reload();
  };
  const student = open?.student;

  /** Approving asks nothing first: it makes the login and shows it. */
  const approving = useRef(false);
  async function approve(waiting) {
    if (approving.current) return; // pressed twice
    approving.current = true;
    say(`Approving ${waiting.name}…`); // making and sending a login takes a while
    try {
      const d = await api(`/api/owner/students/${waiting.id}/approve`, { method: 'POST' });
      reload();
      setOpen({ kind: 'approved', student: d.student, login: d.login });
    } catch (err) {
      say(err);
    } finally {
      approving.current = false;
    }
  }

  return {
    start: (kind, of = null) => (kind === 'approve' ? approve(of) : setOpen({ kind, student: of })),
    dialogs: (
      <>
        {(open?.kind === 'add' || open?.kind === 'edit') && (
          <StudentDialog
            student={student}
            academies={academies}
            academyId={academyId}
            onClose={close}
            onSaved={done('saved')}
          />
        )}
        {open?.kind === 'approved' && (
          <StudentApprovedDialog student={student} login={open.login} onClose={close} />
        )}
        {open?.kind === 'login' && (
          <SendLoginDialog
            name={student.name}
            path={`/api/owner/students/${student.id}/new-login`}
            onClose={close}
          />
        )}
        {open?.kind === 'archive' && archive && (
          <ArchiveStudentDialog student={student} button={archive} onClose={close} onDone={done('archive')} />
        )}
        {open?.kind === 'delete' && (
          <DeleteStudentDialog student={student} onClose={close} onDeleted={onDeleted ?? done('deleted')} />
        )}
      </>
    ),
  };
}
