// AOS26: the students table (Figma: Students page and the academy's Students
// tab). Columns agreed with Aathi: name, father's name, mother's name, parent
// contact, WhatsApp, level, email. Each row has Login, Edit, History, Delete.
import { Link } from 'react-router';
import { Table } from '../../../components/ui/Table.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { levelName } from '../../../lib/levels.js';

const dash = (v) => v || <span className="text-secondary">—</span>;

export function StudentsTable({ students, showAcademy = true, onLogin, onEdit, onHistory, onDelete, empty }) {
  const columns = [
    {
      key: 'name',
      header: 'Name',
      render: (s) => (
        <span className="flex flex-col">
          <span className="font-semibold text-primary">{s.name}</span>
          <span className="text-xs text-secondary">{s.username ?? s.rollNo}</span>
        </span>
      ),
    },
    ...(showAcademy
      ? [
          {
            key: 'academy',
            header: 'Academy',
            render: (s) => (
              <Link to={`/academies/${s.academyId}?tab=students`} className="text-brand hover:underline">
                {s.academyName}
              </Link>
            ),
          },
        ]
      : []),
    { key: 'father', header: "Father's name", render: (s) => dash(s.fatherName) },
    { key: 'mother', header: "Mother's name", render: (s) => dash(s.motherName) },
    {
      key: 'phone',
      header: 'Parent contact',
      render: (s) => <span className="tabular-nums">{s.parentPhone}</span>,
    },
    {
      key: 'whatsapp',
      header: 'WhatsApp',
      render: (s) => <span className="tabular-nums">{dash(s.whatsapp)}</span>,
    },
    { key: 'level', header: 'Level', render: (s) => levelName(s.level) },
    { key: 'email', header: 'Email', render: (s) => dash(s.email) },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (s) => (
        <div className="flex justify-end gap-1">
          <Button
            variant="tertiary"
            icon="lock"
            onClick={() => onLogin(s)}
            aria-label={`Send login to ${s.name}`}
          >
            Login
          </Button>
          <Button
            variant="tertiary"
            icon="clock"
            onClick={() => onHistory(s)}
            aria-label={`History of ${s.name}`}
          >
            History
          </Button>
          <Button variant="tertiary" icon="edit" onClick={() => onEdit(s)} aria-label={`Edit ${s.name}`} />
          <Button
            variant="tertiary"
            icon="trash"
            onClick={() => onDelete(s)}
            aria-label={`Delete ${s.name}`}
          />
        </div>
      ),
    },
  ];
  return <Table caption="Students" columns={columns} rows={students} empty={empty} />;
}
