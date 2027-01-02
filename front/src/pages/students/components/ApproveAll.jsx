// AOS26: "Approve all" on Students while it shows the ones Waiting approval (D-103):
// every one the filters give, on every page of the list. The server makes each
// password slowly, so they go a few at a time and the card shows how far it is.
import { useEffect, useState } from 'react';
import { api } from '../../../api/client.js';
import { ConfirmDialog } from '../../../components/FormDialog.jsx';
import { useRunningGuard } from '../../../components/useLeaveGuard.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { pageChanged } from '../../../lib/pageChange.js';
import { SendLoginsCard } from '../import/SendLoginsCard.jsx';
import { STOP_SENDING, useSendLogins } from '../import/useSendLogins.js';

const PAGE_SIZE = 100;

/** Every student the list's filters give, in order of their academy. */
async function everyStudent(filters) {
  const students = [];
  for (let page = 1; ; page += 1) {
    const list = await api(`/api/owner/students?${filters}&page=${page}&pageSize=${PAGE_SIZE}`);
    students.push(...list.students);
    if (list.students.length === 0 || page * PAGE_SIZE >= list.total) break;
  }
  return students.sort((a, b) => a.academyId - b.academyId);
}

const count = (n) => (n === 1 ? '1 student' : `${n} students`);

/**
 * @param {object} props
 * @param {string} props.filters the list's filters, as in its address
 * @param {boolean} props.shown the list shows the ones Waiting approval. Keep this on the page
 *   also when it doesn't: what has started goes on
 * @param {number} props.total how many wait
 * @param {(student: object) => { ok: boolean } | undefined} props.canApprove the server's
 *   answer for their academy
 * @param {(toast: string | Error) => void} props.say
 */
export function ApproveAll({ shown, filters, total, canApprove, say }) {
  const logins = useSendLogins();
  const leaveQuestion = useRunningGuard(logins.running, STOP_SENDING);
  const [found, setFound] = useState(null); // { ready, later }: what the question is about
  const [looking, setLooking] = useState(false);
  const started = logins.students.length > 0;
  const finished = started && !logins.running;

  // The list and the numbers on the page are old once it ends.
  useEffect(() => {
    if (finished) pageChanged();
  }, [finished]);

  async function look() {
    setLooking(true);
    try {
      const students = await everyStudent(filters);
      const ready = students.filter((s) => canApprove(s)?.ok);
      if (ready.length === 0) say(new Error('Nobody here can be approved now: the plans have ended.'));
      else setFound({ ready, later: students.length - ready.length });
    } catch (err) {
      say(err);
    }
    setLooking(false);
  }

  return (
    <>
      {shown && total > 1 && !logins.running && (
        <div>
          <Button busy={looking} busyLabel="Looking…" onClick={look}>
            Approve all ({total})
          </Button>
        </div>
      )}
      {started && (shown || logins.running) && <SendLoginsCard logins={logins} />}
      {leaveQuestion}
      {found && (
        <ConfirmDialog
          title={`Approve ${count(found.ready.length)}?`}
          label="Approve all"
          send={async () => found.ready}
          onDone={(students) => {
            setFound(null);
            logins.start(null, students);
          }}
          onClose={() => setFound(null)}
        >
          <p>Each one gets a login, sent to the parents.</p>
          {found.later > 0 && (
            <p>{count(found.later)} can&apos;t be approved until their academy renews its plan.</p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
