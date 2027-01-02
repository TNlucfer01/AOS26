// AOS26: S-12 Students (M09). Every student in every academy, in a data table.
// The owner can add, edit, send a new login, open a student's portfolio, and
// delete a student for good (agreed with Aathi on 12 Dec: hard delete).
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { download } from '../../api/client.js';
import { useAcademyNames } from '../../lib/useAcademyNames.js';
import { useListQuery } from '../../lib/useListQuery.js';
import { LEVEL_OPTIONS } from '../../lib/levels.js';
import { ApproveAll } from './components/ApproveAll.jsx';
import { StudentsTable } from './components/StudentsTable.jsx';
import { useStudentActions } from './components/useStudentActions.jsx';
import { STUDENT_STATUS_CHOICES } from '../../lib/statusChoices.js';

export function StudentsPage() {
  const { data, error, reload, values, filters, setFilter, table } = useListQuery('/api/owner/students', {
    filters: ['academyId', 'level', 'status'],
  });
  const { academyId, level, status } = values;
  const [toast, setToast] = useState(null);
  const navigate = useNavigate();

  const { academies, options: academyOptions, failed: namesFailed } = useAcademyNames();
  // Students can only be added to an academy whose plan is running.
  // The server says which academies can take a new Student right now.
  const canAddTo = academies.filter((a) => a.actions.addStudent.ok);
  const canApprove = (s) => academies.find((a) => a.id === s.academyId)?.actions.approveStudent;

  const { start, dialogs } = useStudentActions({ say: setToast, academies: canAddTo });

  async function exportCsv() {
    try {
      await download(`/api/owner/students/export.csv?${filters}`, 'aos26-students.csv');
    } catch (err) {
      setToast(err);
    }
  }

  return (
    <>
      <PageHeader
        title="Students"
        subtitle="Every student in every academy"
        actions={
          <>
            <Button variant="secondary" icon="download" onClick={exportCsv}>
              Export CSV
            </Button>
            <Button
              variant="secondary"
              icon="upload"
              onClick={() => navigate(`/students/import${academyId ? `?academyId=${academyId}` : ''}`)}
            >
              Import from Excel
            </Button>
            <Button icon="plus" onClick={() => start('add')}>
              Add student
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-4">
        {namesFailed && <LoadFailed {...namesFailed} />}
        <div className="flex flex-wrap items-end gap-3">
          <Select
            prefix="Academy"
            value={academyId}
            onChange={(e) => setFilter('academyId', e.target.value)}
            options={academyOptions}
          />
          <Select
            prefix="Level"
            value={level}
            onChange={(e) => setFilter('level', e.target.value)}
            options={[{ value: '', label: 'All levels' }, ...LEVEL_OPTIONS]}
          />
          <Select
            prefix="Status"
            value={status}
            onChange={(e) => setFilter('status', e.target.value)}
            options={STUDENT_STATUS_CHOICES}
          />
        </div>
        <ApproveAll
          shown={status === 'waiting_approval'}
          filters={filters}
          total={data?.total ?? 0}
          canApprove={canApprove}
          say={setToast}
        />
        {error && <LoadFailed what="students" error={error} onRetry={reload} />}
        {!data && !error && <Loading what="students" />}
        {data && (
          <StudentsTable
            students={data.students}
            {...table}
            onAction={start}
            canApprove={canApprove}
            empty={{
              icon: 'users',
              title: 'No students found',
              message: 'Add a student, or try other filters.',
            }}
          />
        )}
      </div>
      {dialogs}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </>
  );
}
