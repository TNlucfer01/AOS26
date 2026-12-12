// AOS26: messages we sent (logins, reminders, the owner's own messages), on
// the academy's "Emails and history" tab and in a student's history. Until the
// email and WhatsApp services are set up on the API, they show as Not sent.
// Pass onResend to show a Resend button on failed messages that can be sent
// again (a login can't: its password is never stored).
import { Table } from '../../../components/ui/Table.jsx';
import { Badge } from '../../../components/ui/Badge.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { formatDate } from '../../../lib/dates.js';

const TRIGGER_WORDS = {
  login_details: 'Login details',
  manual_whatsapp: 'Renewal reminder',
  owner_message: 'Message from you',
  usage_80: 'Usage at 80%',
  usage_100: 'Usage at 100%',
  days_7: 'Plan ends in 7 days',
  days_3: 'Plan ends in 3 days',
  days_1: 'Plan ends tomorrow',
  expired: 'Plan ended',
  competition_exam_details: 'Competition exam details',
};

function StatusOf({ m }) {
  if (m.status === 'sent') return <Badge tone="success">Sent</Badge>;
  if (m.status === 'sending') return <Badge tone="neutral">Sending</Badge>;
  return (
    <span className="flex flex-col gap-1">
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
      render: (m) => <span className="tabular-nums">{formatDate(m.sentAt ?? m.createdAt)}</span>,
    },
    { key: 'what', header: 'Message', render: (m) => m.subject || TRIGGER_WORDS[m.trigger] || m.trigger },
    { key: 'channel', header: 'Channel', render: (m) => (m.channel === 'whatsapp' ? 'WhatsApp' : 'Email') },
    { key: 'to', header: 'Sent to', render: (m) => m.recipient || '—' },
    ...(showStudent ? [{ key: 'student', header: 'Student', render: (m) => m.studentName || '—' }] : []),
    { key: 'status', header: 'Status', render: (m) => <StatusOf m={m} /> },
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
