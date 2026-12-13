// AOS26: the students table (Figma: Students page and the academy's Students
// tab). Columns agreed with Aathi: name, father's name, mother's name, parent
// contact, WhatsApp, level, email. The name opens the student's portfolio
// (S-14). Each row has Send login, Edit, Delete. Logins are never sent on
// their own: the owner presses Send login.
import { Link } from 'react-router';
import { Table } from '../../../components/ui/Table.jsx';
import { Badge } from '../../../components/ui/Badge.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { levelName } from '../../../lib/levels.js';

const dash = (v) => v || <span className="text-secondary">—</span>;

const STATUS_BADGE = {
  waiting_approval: { tone: 'warning', label: 'Waiting approval' },
  archived: { tone: 'neutral', label: 'Archived' },
};

export function StudentsTable({
  students,
  showAcademy = true,
  onLogin,
  onEdit,
  onDelete,
  onApprove,
  onArchive,
  onRestore,
  empty,
}) {
  const columns = [
    {
      key: 'name',
      header: 'Name',
      render: (s) => {
        const badge = STATUS_BADGE[s.status];
        return (
          <span className="flex flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-2">
              <Link to={`/students/${s.id}`} className="font-semibold text-brand hover:underline">
                {s.name}
              </Link>
              {badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
            </span>
            <span className="text-xs text-secondary">{s.username ?? s.rollNo}</span>
          </span>
        );
      },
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
          {s.status === 'waiting_approval' && onApprove && (
            <Button variant="tertiary" onClick={() => onApprove(s)} aria-label={`Approve ${s.name}`}>
              Approve
            </Button>
          )}
          {s.status === 'archived' && onRestore && (
            <Button variant="tertiary" onClick={() => onRestore(s)} aria-label={`Restore ${s.name}`}>
              Restore
            </Button>
          )}
          {s.status !== 'archived' && onArchive && (
            <Button variant="tertiary" onClick={() => onArchive(s)} aria-label={`Archive ${s.name}`}>
              Archive
            </Button>
          )}
          <Button
            variant="tertiary"
            icon="lock"
            onClick={() => onLogin(s)}
            aria-label={`Send login to ${s.name}`}
          >
            Send login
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
