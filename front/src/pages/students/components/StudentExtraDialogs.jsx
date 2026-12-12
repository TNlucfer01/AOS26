// AOS26: Delete student (a hard delete, agreed with Aathi on 12 Dec: the
// student, their answers and results are removed for good) and the student's
// History (level changes and messages sent).
import { useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { Table } from '../../../components/ui/Table.jsx';
import { Loading, LoadFailed } from '../../../components/LoadState.jsx';
import { api } from '../../../api/client.js';
import { useApi } from '../../../lib/useApi.js';
import { formatDate } from '../../../lib/dates.js';
import { levelName } from '../../../lib/levels.js';
import { MessagesTable } from './MessagesTable.jsx';

export function DeleteStudentDialog({ student, onClose, onDeleted }) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState(null);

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
          <Button variant="danger-solid" busy={saving} onClick={remove}>
            Delete student
          </Button>
        </>
      }
    >
      {problem && <Alert tone="danger" title={problem} />}
      <p>
        This removes {student.name}, their login, answers and results for good. It can’t be undone. Credits
        already used are not given back.
      </p>
    </Dialog>
  );
}

export function StudentHistoryDialog({ student, onClose }) {
  const { data, error, reload } = useApi(`/api/owner/students/${student.id}`);
  return (
    <Dialog
      open
      title={`${student.name}: history`}
      onClose={onClose}
      actions={<Button onClick={onClose}>Close</Button>}
    >
      {error && <LoadFailed what="the history" error={error} onRetry={reload} />}
      {!data && !error && <Loading what="the history" />}
      {data && (
        <div className="flex flex-col gap-6">
          <Table
            caption="Level changes"
            columns={[
              { key: 'date', header: 'Date', render: (h) => formatDate(h.createdAt) },
              {
                key: 'change',
                header: 'Change',
                render: (h) =>
                  h.fromLevel === null
                    ? `Started at ${levelName(h.toLevel)}`
                    : `${levelName(h.fromLevel)} → ${levelName(h.toLevel)}`,
              },
              { key: 'note', header: 'Note', render: (h) => h.note || '—' },
            ]}
            rows={data.levelHistory}
            empty={{ icon: 'clock', title: 'No level changes yet' }}
          />
          <MessagesTable messages={data.messages} showStudent={false} />
        </div>
      )}
    </Dialog>
  );
}
