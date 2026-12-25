// AOS26: messages we sent (logins, reminders, the owner's own messages), on
// the academy's "Emails and history" tab and in a student's history. Until the
// email and WhatsApp services are set up on the API, they show as Not sent.
// Pass onResend to show a Resend button on failed messages that can be sent
// again (a login can't: its password is never stored).
import { Table } from '../../../components/ui/Table.jsx';
import { Badge } from '../../../components/ui/Badge.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { formatDate } from '../../../lib/dates.js';

function StatusOf({ m }) {
  if (m.status === 'sent') return <Badge tone="success">Sent</Badge>;
  if (m.status === 'sending') return <Badge tone="neutral">Sending</Badge>;
  return (
    <span className="flex flex-col items-start gap-1">
      <Badge tone="danger">Not sent</Badge>
      {m.error && <span className="text-xs text-secondary">{m.error}</span>}
    </span>
  );
}

export function MessagesTable({ messages, showStudent = true, onResend, resending }) {
  const columns = [
    {
      key: 'date',
      header: 'Date',
      sortValue: (r) => r.sentAt ?? r.createdAt,
      render: (m) => <span className="tabular-nums">{formatDate(m.sentAt ?? m.createdAt)}</span>,
    },
    {
      key: 'what',
      header: 'Message',
      sortValue: (r) => r.subject || r.triggerWords,
      render: (m) => m.subject || m.triggerWords,
    },
    {
      key: 'channel',
      header: 'Channel',
      sortValue: (r) => r.channel,
      // The server sends the words (Email, WhatsApp, In-app, Phone alert; D-74).
      render: (m) => m.channelWords ?? (m.channel === 'whatsapp' ? 'WhatsApp' : 'Email'),
    },
    { key: 'to', header: 'Sent to', sortValue: (r) => r.recipient, render: (m) => m.recipient || '—' },
    ...(showStudent
      ? [
          {
            key: 'student',
            header: 'Student',
            sortValue: (r) => r.studentName,
            render: (m) => m.studentName || '—',
          },
        ]
      : []),
    { key: 'status', header: 'Status', sortValue: (r) => r.status, render: (m) => <StatusOf m={m} /> },
    ...(onResend
      ? [
          {
            key: 'resend',
            header: <span className="sr-only">Resend</span>,
            render: (m) =>
              m.canResend ? (
                <Button
                  variant="tertiary"
                  icon="refresh"
                  disabled={resending === m.id}
                  onClick={() => onResend(m)}
                >
                  {resending === m.id ? 'Sending…' : 'Resend'}
                </Button>
              ) : null,
          },
        ]
      : []),
  ];
  return (
    <Table
      caption="Messages sent"
      columns={columns}
      rows={messages}
      empty={{ icon: 'info', title: 'No messages yet', message: 'Logins and reminders we send show here.' }}
    />
  );
}
