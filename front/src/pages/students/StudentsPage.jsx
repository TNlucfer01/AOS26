// AOS26: S-12 Students (M09). Every student in every academy, in a data table.
// The owner can add, edit, send a new login, open a student's portfolio, and
// delete a student for good (agreed with Aathi on 12 Dec: hard delete).
import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { SearchField } from '../../components/ui/SearchField.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { Pagination } from '../../components/Pagination.jsx';
import { SendLoginDialog } from '../../components/SendLoginDialog.jsx';
import { api, download } from '../../api/client.js';
import { useApi } from '../../lib/useApi.js';
import { useListQuery } from '../../lib/useListQuery.js';
import { LEVEL_OPTIONS } from '../../lib/levels.js';
import { StudentsTable } from './components/StudentsTable.jsx';
import { StudentDialog } from './components/StudentDialog.jsx';
import { DeleteStudentDialog, StudentApprovedDialog } from './components/StudentExtraDialogs.jsx';

export function StudentsPage() {
  const { data, error, reload, search, setSearch, values, filters, setFilter, setPage } = useListQuery(
    '/api/owner/students',
    { filters: ['academyId', 'level', 'status'] },
  );
  const { academyId, level, status } = values;
  const [dialog, setDialog] = useState(null); // { kind, student }
  const [toast, setToast] = useState(null);
  const names = useApi('/api/owner/academies/names');

  const close = () => setDialog(null);
  const academies = names.data?.academies ?? [];
  // Students can only be added to an academy whose plan is running.
  const canAddTo = academies.filter((a) => a.status === 'active');

  async function changeStatus(student, action, label) {
    try {
      await api(`/api/owner/students/${student.id}/${action}`, { method: 'POST' });
      reload();
      setToast(`${student.name} ${label}.`);
    } catch (err) {
      setToast(err.message);
    }
  }

  async function approveStudent(student) {
    try {
      const d = await api(`/api/owner/students/${student.id}/approve`, { method: 'POST' });
      reload();
      setDialog({ kind: 'approved', student: d.student, login: d.login });
    } catch (err) {
      setToast(err.message);
    }
  }

  return (
    <>
      <PageHeader
        title="Students"
        subtitle="Every student in every academy"
        actions={
          <>
            <Button
              variant="secondary"
              icon="download"
              onClick={() => download(`/api/owner/students/export.csv?${filters}`, 'aos26-students.csv')}
            >
              Export CSV
            </Button>
            <Button icon="plus" onClick={() => setDialog({ kind: 'add' })}>
              Add student
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <SearchField
            label="Search students"
            placeholder="Name, parent, phone, email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-w-64 flex-1"
          />
          <Select
            prefix="Academy"
            value={academyId}
            onChange={(e) => setFilter('academyId', e.target.value)}
            options={[
              { value: '', label: 'All academies' },
              ...academies.map((a) => ({ value: String(a.id), label: a.name })),
            ]}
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
            options={[
              { value: '', label: 'All statuses' },
              { value: 'active', label: 'Active' },
              { value: 'waiting_approval', label: 'Waiting approval' },
              { value: 'archived', label: 'Archived' },
            ]}
          />
        </div>
        {error && <LoadFailed what="students" error={error} onRetry={reload} />}
        {!data && !error && <Loading what="students" />}
        {data && (
          <>
            <StudentsTable
              students={data.students}
              onLogin={(s) => setDialog({ kind: 'login', student: s })}
              onEdit={(s) => setDialog({ kind: 'edit', student: s })}
              onDelete={(s) => setDialog({ kind: 'delete', student: s })}
              onApprove={approveStudent}
              onArchive={(s) => changeStatus(s, 'archive', 'archived')}
              onRestore={(s) => changeStatus(s, 'restore', 'restored')}
              empty={{
                icon: 'users',
                title: 'No students found',
                message: 'Add a student, or try other filters.',
              }}
            />
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </>
        )}
      </div>
      {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <StudentDialog
          student={dialog.student ?? null}
          academies={canAddTo}
          onClose={close}
          onSaved={(s, opts) => {
            reload();
            if (!opts?.keepOpen) {
              close();
              setToast(`${s.name} saved.`);
            }
          }}
        />
      )}
      {dialog?.kind === 'login' && (
        <SendLoginDialog
          name={dialog.student.name}
          path={`/api/owner/students/${dialog.student.id}/new-login`}
          onClose={close}
        />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteStudentDialog
          student={dialog.student}
          onClose={close}
          onDeleted={(s) => {
            close();
            reload();
            setToast(`${s.name} deleted.`);
          }}
        />
      )}
      {dialog?.kind === 'approved' && (
        <StudentApprovedDialog student={dialog.student} login={dialog.login} onClose={close} />
      )}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </>
  );
}
