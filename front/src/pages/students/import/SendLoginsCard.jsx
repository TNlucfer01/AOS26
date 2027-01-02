// AOS26: the logins going out after an import or Approve all: how far it is, a way to go on
// when it stopped, and at the end whose login did not go.
import { Alert } from '../../../components/ui/Alert.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Card } from '../../../components/ui/Card.jsx';
import { ProgressBar } from '../../../components/ui/ProgressBar.jsx';
import { Table } from '../../../components/ui/Table.jsx';

const columns = [
  { key: 'name', header: 'Student', sortValue: (r) => r.student.name, render: (r) => r.student.name },
  { key: 'rollNo', header: 'Roll no', sortValue: (r) => r.student.rollNo, render: (r) => r.student.rollNo },
  {
    key: 'approved',
    header: 'Approved',
    sortValue: (r) => (r.approved ? 'Yes' : 'No'),
    render: (r) => (r.approved ? 'Yes' : 'No'),
  },
  { key: 'words', header: 'What happened' },
];

const academyColumn = {
  key: 'academy',
  header: 'Academy',
  sortValue: (r) => r.student.academyName,
  render: (r) => r.student.academyName,
};

/** `logins` is what useSendLogins gives. */
export function SendLoginsCard({ logins }) {
  const { students, done, running, stopped, resume } = logins;
  const left = students.length - done.length;
  const approved = done.filter((d) => d.approved).length;
  const severalAcademies = new Set(students.map((s) => s.academyId)).size > 1;
  const toTell = done.filter((d) => d.words).map((d) => ({ ...d, id: d.student.id }));

  return (
    <div className="flex flex-col gap-4">
      <Card title={left ? 'Sending logins' : 'Logins'}>
        <div className="flex flex-col gap-3">
          <ProgressBar label="Logins" used={done.length} limit={students.length} done={left === 0} />
          {running && (
            <p className="text-sm text-secondary" role="status">
              Keep this page open. If it closes, the rest stay waiting approval.
            </p>
          )}
          {stopped && (
            <Alert tone="warning" title={stopped}>
              The other {left} are still waiting approval.
            </Alert>
          )}
          {stopped && (
            <div>
              <Button onClick={resume}>Send the other {left}</Button>
            </div>
          )}
          {left === 0 && (
            <p className="text-sm text-primary" role="status">
              {approved === 1
                ? '1 student is approved and has a login.'
                : `${approved} students are approved and have a login.`}
            </p>
          )}
        </div>
      </Card>
      {!running && toTell.length > 0 && (
        <>
          <Alert tone="warning" title="Some logins need you">
            You can tell a parent the login yourself. The username is the roll number. The password is the
            first 4 letters of the child&apos;s name in small letters, then the last 4 digits of the
            parent&apos;s phone.
          </Alert>
          <Table
            caption="Logins that need you"
            columns={severalAcademies ? [columns[0], academyColumn, ...columns.slice(1)] : columns}
            rows={toTell}
          />
        </>
      )}
    </div>
  );
}
