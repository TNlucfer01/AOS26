// AOS26: "Remind all" above a list of academies (D-103): the same as pressing Remind on
// every row, asked once with the names. Not there for one academy: its row has Remind.
import { useState } from 'react';
import { api } from '../api/client.js';
import { pageChanged } from '../lib/pageChange.js';
import { sendToAll, sentToAllToast } from '../lib/sendToAll.js';
import { ConfirmDialog } from './FormDialog.jsx';
import { Button } from './ui/Button.jsx';

/** The names a message goes to. A long list scrolls by itself, so the buttons stay in reach. */
export function AcademyNames({ academies }) {
  return (
    <ul
      aria-label="Academies"
      tabIndex={0}
      className="max-h-40 overflow-y-auto rounded-md border border-subtle bg-subtle px-3 py-2 text-sm"
    >
      {academies.map((a) => (
        <li key={a.id} className="py-0.5 font-medium text-primary">
          {a.name}
        </li>
      ))}
    </ul>
  );
}

/**
 * @param {object} props
 * @param {{ academyId: number, academyName: string }[]} props.rows the list's rows
 * @param {(academyId: number) => string} props.path what Remind on a row calls
 * @param {string} props.about what it says, for the question, e.g. "that their plan is ending"
 * @param {(toast: string | Error) => void} props.say
 */
export function RemindAll({ rows, path, about, say }) {
  const [asking, setAsking] = useState(false);
  if (rows.length < 2) return null;
  const academies = rows.map((r) => ({ id: r.academyId, name: r.academyName }));
  return (
    <>
      <Button variant="secondary" onClick={() => setAsking(true)}>
        Remind all ({rows.length})
      </Button>
      {asking && (
        <ConfirmDialog
          title={`Remind ${academies.length} academies?`}
          label="Remind all"
          busyLabel="Sending…"
          send={() =>
            sendToAll(academies, async (a) => (await api(path(a.id), { method: 'POST', body: {} })).sent)
          }
          onDone={(results) => {
            setAsking(false);
            say(sentToAllToast(results));
            pageChanged();
          }}
          onClose={() => setAsking(false)}
        >
          <p>Each one is told {about}, by email and Phone alert.</p>
          <AcademyNames academies={academies} />
        </ConfirmDialog>
      )}
    </>
  );
}
