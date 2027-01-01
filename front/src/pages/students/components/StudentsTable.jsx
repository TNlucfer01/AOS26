// AOS26: the students table (Figma: Students page and the academy's Students
// tab). Columns agreed with Aathi: name, father's name, parent contact,
// WhatsApp, level. Mother's name and email are kept but not shown in the
// table (owner's review, 15 Dec); Edit still shows them. The name opens the student's portfolio
// (S-14). Each row has Send login, Edit, Delete. Logins are never sent on
// their own: the owner presses Send login.
import { Link } from 'react-router';
import { Table } from '../../../components/ui/Table.jsx';
import { Badge } from '../../../components/ui/Badge.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { ActionButton } from '../../../components/ActionButton.jsx';
import { levelName } from '../../../lib/levels.js';

const dash = (v) => v || <span className="text-secondary">—</span>;

// Only a waiting student gets a badge; its words come from the server (D-74).
// Active needs no badge; Archived (#95) shows as a quiet one.
const STATUS_TONE = { waiting_approval: 'warning', archived: 'neutral' };

export function StudentsTable({
  students,
  showAcademy = true,
  onAction, // (kind, student) => …, from useStudentActions
  canApprove, // (student) => the server's answer for their academy
  empty,
  sort,
  onSortChange,
  server,
  loading,
}) {
  const columns = [
    {
      key: 'name',
      header: 'Name',
      sortValue: (r) => r.name,
      render: (s) => {
        const tone = STATUS_TONE[s.status];
        return (
          <span className="flex flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-2">
              <Link to={`/students/${s.id}`} className="font-semibold text-brand hover:underline">
                {s.name}
              </Link>
              {tone && <Badge tone={tone}>{s.statusWords}</Badge>}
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
            sortValue: (r) => r.academyName,
            render: (s) => (
              <Link to={`/academies/${s.academyId}?tab=students`} className="text-brand hover:underline">
                {s.academyName}
              </Link>
            ),
          },
        ]
      : []),
    {
      key: 'father',
      header: "Father's name",
      sortValue: (r) => r.fatherName,
      render: (s) => dash(s.fatherName),
    },
    {
      key: 'phone',
      header: 'Parent contact',
      sortValue: (r) => r.parentPhone,
      render: (s) => <span className="tabular-nums">{s.parentPhone}</span>,
    },
    {
      key: 'whatsapp',
      header: 'WhatsApp',
      sortValue: (r) => r.whatsapp,
      render: (s) => <span className="tabular-nums">{dash(s.whatsapp)}</span>,
    },
    { key: 'level', header: 'Level', sortValue: (r) => r.level, render: (s) => levelName(s.level) },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (s) => (
        <div className="flex justify-end gap-1">
          {s.status === 'waiting_approval' && (
            <ActionButton
              action={canApprove(s)}
              showReason={false}
              variant="tertiary"
              onClick={() => onAction('approve', s)}
              aria-label={`Approve ${s.name}`}
            >
              Approve
            </ActionButton>
          )}
          <ActionButton
            action={s.canSendLogin}
            showReason={false}
            variant="tertiary"
            icon="lock"
            onClick={() => onAction('login', s)}
            aria-label={`Send login to ${s.name}`}
          >
            Send login
          </ActionButton>
          <Button
            variant="tertiary"
            icon="edit"
            onClick={() => onAction('edit', s)}
            aria-label={`Edit ${s.name}`}
          />
          <Button
            variant="danger-quiet"
            icon="trash"
            className="ml-3"
            onClick={() => onAction('delete', s)}
            aria-label={`Delete ${s.name}`}
          />
        </div>
      ),
    },
  ];
  return (
    <Table
      caption="Students"
      columns={columns}
      rows={students}
      empty={empty}
      sort={sort}
      onSortChange={onSortChange}
      server={server}
      loading={loading}
    />
  );
}
