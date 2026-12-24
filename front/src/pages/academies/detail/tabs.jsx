// AOS26: the academy page's tabs (agreed with Aathi on 12 Dec):
// Limits and usage, Assessments, Payments, Students, Emails and history.
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Table } from '../../../components/ui/Table.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { ProgressBar } from '../../../components/ui/ProgressBar.jsx';
import { Toast } from '../../../components/ui/Toast.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { Select } from '../../../components/ui/Select.jsx';
import { TextField } from '../../../components/ui/TextField.jsx';
import { ActionButton } from '../../../components/ActionButton.jsx';
import { Loading, LoadFailed } from '../../../components/LoadState.jsx';
import { SendLoginDialog } from '../../../components/SendLoginDialog.jsx';
import { api } from '../../../api/client.js';
import { useApi } from '../../../lib/useApi.js';
import { daysFromNow, formatDate } from '../../../lib/dates.js';
import { formatCount, formatPaise } from '../../../lib/money.js';
import { formatMark } from '../../../lib/format.js';
import { AssessmentStatusBadge } from '../components/AssessmentStatusBadge.jsx';
import { PaymentsTable } from '../../payments/components/PaymentsTable.jsx';
import { PaymentDetailDialog } from '../../payments/components/PaymentDetailDialog.jsx';
import { MarkPaymentPaidDialog } from '../../payments/components/MarkPaymentPaidDialog.jsx';
import { RazorpayLinkDialog } from '../../payments/components/RazorpayLinkDialog.jsx';
import { CancelPaymentDialog } from '../../payments/components/CancelPaymentDialog.jsx';
import { StudentsTable } from '../../students/components/StudentsTable.jsx';
import { StudentDialog } from '../../students/components/StudentDialog.jsx';
import {
  DeleteStudentDialog,
  StudentApprovedDialog,
} from '../../students/components/StudentExtraDialogs.jsx';
import { MessagesTable } from '../../students/components/MessagesTable.jsx';
import { SendMessageDialog } from './SendMessageDialog.jsx';
import { ResendMessageDialog } from './ResendMessageDialog.jsx';

function Panel({ title, children, actions }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-subtle bg-surface p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex-1 text-lg font-semibold text-primary">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

function RefreshButton({ loading, onClick, disabled = false }) {
  return (
    <Button
      variant="secondary"
      icon="refresh"
      busy={loading}
      busyLabel="Refreshing…"
      disabled={disabled}
      onClick={onClick}
    >
      Refresh
    </Button>
  );
}

// ---- Limits and usage --------------------------------------------------------

const CREDIT_REASONS = [
  { value: '', label: 'All reasons' },
  { value: 'plan_grant', label: 'Plan started' },
  { value: 'plan_ended', label: 'Plan ended' },
  { value: 'top_up', label: 'Top-up add-on' },
  { value: 'owner_change', label: 'Changed by owner' },
  { value: 'assessment', label: 'Assessment' },
];

const LIMIT_FIELDS = {
  student_limit: 'Student places',
  credits_total: 'Total credits',
  plan_ends_at: 'Plan end',
};

/** A limit change's old or new value, in words the owner reads. */
function limitValue(field, value) {
  if (value === null || value === undefined) return '—';
  return field === 'plan_ends_at' ? formatDate(value) : formatCount(Number(value));
}

export function LimitsTab({ academy, onAction, version }) {
  // Credit history filters (Figma D-35): reason and a date range, in India time.
  const [reason, setReason] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const filters = new URLSearchParams({ v: String(version) });
  if (reason) filters.set('reason', reason);
  if (from) filters.set('from', from);
  if (to) filters.set('to', to);
  const badRange = Boolean(from && to && from > to);
  const { data, error, loading, reload } = useApi(
    badRange ? null : `/api/owner/academies/${academy.id}/limits?${filters}`,
    { keepOld: true },
  );
  const [undoing, setUndoing] = useState(null);
  // The change the owner pressed Undo on, waiting for them to confirm.
  const [confirmUndo, setConfirmUndo] = useState(null); // { id, what }
  const [toast, setToast] = useState(null);

  if (academy.actions.recordFirstPayment.ok) {
    return (
      <Alert tone="warning" title="Not paid yet.">
        <p>
          This academy has no plan or login yet. Mark its first payment as paid, or send it a payment link.
          The plan starts and the login is made once it is paid.
        </p>
        <Button className="mt-3" onClick={() => onAction('first-payment')}>
          First payment
        </Button>
      </Alert>
    );
  }

  async function undo(changeId) {
    setConfirmUndo(null);
    setUndoing(changeId);
    try {
      await api(`/api/owner/academies/${academy.id}/limits/${changeId}/undo`, {
        method: 'POST',
        body: {},
      });
      setToast('Change undone.');
      onAction('reload');
    } catch (err) {
      setToast(err.message);
    } finally {
      setUndoing(null);
    }
  }

  const filtered = Boolean(reason || from || to);
  const clearFilters = () => {
    setReason('');
    setFrom('');
    setTo('');
  };

  // The same credits left as the Academy app: held credits of running assessments don't count.
  const creditsLeft = academy.creditsLeft;
  const columns = [
    {
      key: 'date',
      header: 'Date',
      sortValue: (r) => r.createdAt,
      render: (h) => <span className="tabular-nums">{formatDate(h.createdAt)}</span>,
    },
    {
      key: 'change',
      header: 'Change',
      sortValue: (r) => r.change,
      align: 'right',
      render: (h) => (
        <span
          className={`tabular-nums font-semibold ${h.change < 0 ? 'text-danger-strong' : 'text-success-strong'}`}
        >
          {h.change > 0 ? '+' : ''}
          {formatCount(h.change)}
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Reason',
      sortValue: (r) => r.reasonText,
      render: (h) => (
        <span className="flex flex-col">
          {h.reasonText}
          {h.note && <span className="text-xs text-secondary">{h.note}</span>}
        </span>
      ),
    },
    {
      key: 'balance',
      header: 'Balance after',
      sortValue: (r) => r.balanceAfter,
      align: 'right',
      render: (h) => <span className="tabular-nums">{formatCount(h.balanceAfter)}</span>,
    },
    {
      key: 'undo',
      header: <span className="sr-only">Undo</span>,
      align: 'right',
      render: (h) =>
        h.canUndo ? (
          <Button
            variant="tertiary"
            busy={undoing === h.changeId}
            onClick={() => setConfirmUndo({ id: h.changeId, what: h.reasonText })}
          >
            Undo
          </Button>
        ) : null,
    },
  ];

  // Every change the owner made by hand (students, credits, plan end), so
  // each one can be undone, not only credit changes.
  const changeColumns = [
    {
      key: 'date',
      header: 'Date',
      sortValue: (r) => r.createdAt,
      render: (c) => <span className="tabular-nums">{formatDate(c.createdAt)}</span>,
    },
    {
      key: 'what',
      header: 'What changed',
      sortValue: (r) => LIMIT_FIELDS[r.field] ?? r.field,
      render: (c) => LIMIT_FIELDS[c.field] ?? c.field,
    },
    {
      key: 'values',
      header: 'From → to',
      sortValue: (r) => r.newValue,
      render: (c) => (
        <span className="tabular-nums">
          {limitValue(c.field, c.oldValue)} → {limitValue(c.field, c.newValue)}
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Reason',
      sortValue: (r) => r.reason,
      render: (c) => (
        <span className="flex flex-col">
          {c.reason}
          {c.isUndo && <span className="text-xs text-secondary">Undo of an earlier change</span>}
          {c.undoneAt && <span className="text-xs text-secondary">Undone on {formatDate(c.undoneAt)}</span>}
        </span>
      ),
    },
    {
      key: 'undo',
      header: <span className="sr-only">Undo</span>,
      align: 'right',
      render: (c) =>
        c.canUndo ? (
          <Button
            variant="tertiary"
            busy={undoing === c.id}
            onClick={() =>
              setConfirmUndo({
                id: c.id,
                what: `${LIMIT_FIELDS[c.field] ?? 'Limit'}: ${limitValue(c.field, c.oldValue)} → ${limitValue(c.field, c.newValue)}`,
              })
            }
            aria-label={`Undo the ${LIMIT_FIELDS[c.field] ?? 'limit'} change`}
          >
            Undo
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <RefreshButton loading={loading} disabled={badRange} onClick={reload} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Students">
          <ProgressBar label="Students" used={academy.studentsUsed} limit={academy.studentLimit} />
          <p className="text-sm text-secondary">
            {formatCount(Math.max(academy.studentLimit - academy.studentsUsed, 0))} places left.
          </p>
        </Panel>
        <Panel title="Credits">
          <ProgressBar
            label="Credits"
            used={academy.creditsTotal - academy.creditsLeft}
            limit={academy.creditsTotal}
          />
          <p className="text-sm text-secondary">
            {formatCount(creditsLeft)} left.
            {academy.creditsHeld > 0 &&
              ` ${formatCount(academy.creditsHeld)} are held by running assessments until they close.`}{' '}
            Each student who takes an assessment uses 1. Unused credits end with the plan.
          </p>
        </Panel>
        <Panel title="Plan">
          <p className="text-sm text-primary">
            {academy.packageName} · {academy.months === 1 ? '1 month' : `${academy.months} months`}
          </p>
          <p className="text-sm text-secondary">
            Ends {formatDate(academy.planEndsAt)} ({daysFromNow(academy.planEndsAt)})
          </p>
          {academy.nextPackageName && (
            <p className="text-sm text-secondary">Moves to {academy.nextPackageName} at the next renewal.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <ActionButton action={academy.actions.renew} onClick={() => onAction('renew')}>
              Renew plan
            </ActionButton>
            <Button variant="secondary" onClick={() => onAction('change-package')}>
              Change package
            </Button>
            <ActionButton
              action={academy.actions.buyAddon}
              variant="secondary"
              icon="plus"
              onClick={() => onAction('addon')}
            >
              Add-on
            </ActionButton>
          </div>
        </Panel>
      </div>

      <Panel
        title="Credit history"
        actions={
          <ActionButton
            action={academy.actions.changeLimits}
            variant="secondary"
            icon="edit"
            onClick={() => onAction('limits')}
          >
            Change limits
          </ActionButton>
        }
      >
        <div className="flex flex-wrap items-end gap-3">
          <Select
            prefix="Reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            options={CREDIT_REASONS}
          />
          <TextField
            label="From"
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
          />
          <TextField
            label="To"
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
            error={badRange ? "'To' must be on or after 'From'." : undefined}
          />
          {filtered && (
            <Button variant="tertiary" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
        {error && <LoadFailed what="the credit history" error={error} onRetry={reload} />}
        {!data && !error && !badRange && <Loading what="the credit history" />}
        {data && !badRange && (
          <Table
            caption="Credit history"
            columns={columns}
            rows={data.creditHistory}
            empty={
              filtered
                ? { icon: 'search', title: 'No credit changes match these filters' }
                : { icon: 'clock', title: 'No credit changes yet' }
            }
          />
        )}
      </Panel>

      {data && data.changes.length > 0 && (
        <Panel title="Limit changes by hand">
          <p className="text-sm text-secondary">
            The latest change of each kind can be undone. An undo is saved as a new change.
          </p>
          <Table caption="Limit changes by hand" columns={changeColumns} rows={data.changes} />
        </Panel>
      )}
      <Dialog
        open={Boolean(confirmUndo)}
        title="Undo this change?"
        onClose={() => setConfirmUndo(null)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirmUndo(null)}>
              Cancel
            </Button>
            <Button onClick={() => undo(confirmUndo.id)}>Undo change</Button>
          </>
        }
      >
        <p className="text-sm text-secondary">
          {confirmUndo?.what}. The undo is saved as a new change in the history.
        </p>
      </Dialog>
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}

// ---- Assessments -----------------------------------------------------------------

export function AssessmentsTab({ academyId }) {
  const { data, error, loading, reload } = useApi(`/api/owner/academies/${academyId}/assessments`);
  if (error) return <LoadFailed what="assessments" error={error} onRetry={reload} />;
  if (!data) return <Loading what="assessments" />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <RefreshButton loading={loading} onClick={reload} />
      </div>
      <AssessmentsTable assessments={data.assessments.map((a) => ({ ...a, academyId }))} />
    </div>
  );
}

/** Also used by the all-academies Assessments page (showAcademy). */
export function AssessmentsTable({ assessments, showAcademy = false, empty, sort, onSortChange, server }) {
  // The results page's back link returns here (this tab or the Assessments page).
  const here = useLocation();
  const from = { from: `${here.pathname}${here.search}`, fromLabel: showAcademy ? 'Assessments' : null };
  const columns = [
    {
      key: 'name',
      header: 'Assessment',
      sortValue: (r) => r.name,
      render: (a) => (
        <Link
          to={`/academies/${a.academyId}/assessments/${a.id}`}
          state={from}
          className="flex flex-col font-semibold text-brand hover:underline"
        >
          {a.name}
          <span className="text-xs font-normal text-secondary">{a.code}</span>
        </Link>
      ),
    },
    ...(showAcademy
      ? [
          {
            key: 'academy',
            header: 'Academy',
            sortValue: (r) => r.academyName,
            render: (a) => (
              <Link to={`/academies/${a.academyId}?tab=assessments`} className="text-brand hover:underline">
                {a.academyName}
              </Link>
            ),
          },
        ]
      : []),
    {
      key: 'date',
      header: 'Date',
      sortValue: (r) => r.sentAt,
      render: (a) => <span className="tabular-nums">{formatDate(a.sentAt)}</span>,
    },
    {
      key: 'took',
      header: 'Students who took it',
      sortValue: (r) => r.studentsTook,
      align: 'right',
      render: (a) => (
        <span className="tabular-nums">
          {a.studentsTook} of {a.studentsAssigned}
        </span>
      ),
    },
    {
      key: 'average',
      header: 'Average mark',
      sortValue: (r) => r.averageScore,
      align: 'right',
      render: (a) => <span className="tabular-nums">{formatMark(a.averageScore, a.outOf)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.status,
      render: (a) => <AssessmentStatusBadge status={a.status} />,
    },
  ];
  return (
    <Table
      caption="Assessments"
      columns={columns}
      rows={assessments}
      sort={sort}
      onSortChange={onSortChange}
      server={server}
      empty={
        empty ?? {
          icon: 'book',
          title: 'No assessments yet',
          message: 'Assessments show here once the academy sends them to its students.',
        }
      }
    />
  );
}

// ---- Payments ---------------------------------------------------------------------

export function PaymentsTab({ academy, onChanged }) {
  const { data, error, loading, reload } = useApi(`/api/owner/academies/${academy.id}/payments`);
  const [marking, setMarking] = useState(null);
  const [linking, setLinking] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [viewing, setViewing] = useState(null);
  if (error) return <LoadFailed what="payments" error={error} onRetry={reload} />;
  if (!data) return <Loading what="payments" />;

  function done() {
    setMarking(null);
    setLinking(null);
    setCancelling(null);
    reload();
    onChanged();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-secondary">
          Paid so far:{' '}
          <span className="font-semibold text-primary tabular-nums">{formatPaise(data.paidPaise)}</span>
        </p>
        <RefreshButton loading={loading} onClick={reload} />
      </div>
      <PaymentsTable
        payments={data.payments}
        showAcademy={false}
        onMarkPaid={setMarking}
        onLink={setLinking}
        onCancel={setCancelling}
        onDetails={setViewing}
        empty={{ icon: 'rupee', title: 'No payments yet' }}
      />
      {viewing && <PaymentDetailDialog paymentId={viewing.id} onClose={() => setViewing(null)} />}
      {marking && <MarkPaymentPaidDialog payment={marking} onClose={() => setMarking(null)} onDone={done} />}
      {linking && <RazorpayLinkDialog payment={linking} onClose={() => setLinking(null)} onDone={reload} />}
      {cancelling && (
        <CancelPaymentDialog payment={cancelling} onClose={() => setCancelling(null)} onDone={done} />
      )}
    </div>
  );
}

// ---- Students -----------------------------------------------------------------------

export function StudentsTab({ academy, onChanged }) {
  const { data, error, loading, reload } = useApi(`/api/owner/academies/${academy.id}/students`);
  const [dialog, setDialog] = useState(null); // { kind, student }
  const [toast, setToast] = useState(null);
  if (error) return <LoadFailed what="students" error={error} onRetry={reload} />;
  if (!data) return <Loading what="students" />;

  const close = () => setDialog(null);
  const changed = (message) => {
    reload();
    onChanged();
    if (message) setToast(message);
  };
  const full = academy.studentsUsed >= academy.studentLimit;
  const canAdd = academy.actions.addStudent;

  async function approveStudent(student) {
    try {
      const d = await api(`/api/owner/students/${student.id}/approve`, { method: 'POST' });
      changed();
      setDialog({ kind: 'approved', student: d.student, login: d.login });
    } catch (err) {
      setToast(err.message);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm text-secondary">
          {formatCount(academy.studentsUsed)} of {formatCount(academy.studentLimit)} students.
          {full && ' The academy is full: raise the limit or change package to add more.'}
          {!full && !canAdd.ok && ` ${canAdd.reason}`}
        </p>
        <RefreshButton loading={loading} onClick={reload} />
        <Button icon="plus" disabled={full || !canAdd.ok} onClick={() => setDialog({ kind: 'add' })}>
          Add student
        </Button>
      </div>
      <StudentsTable
        students={data.students}
        showAcademy={false}
        onApprove={approveStudent}
        canApprove={() => academy.actions.approveStudent}
        onLogin={(s) => setDialog({ kind: 'login', student: s })}
        onEdit={(s) => setDialog({ kind: 'edit', student: s })}
        onDelete={(s) => setDialog({ kind: 'delete', student: s })}
        empty={{ icon: 'users', title: 'No students yet', message: 'Students the academy adds show here.' }}
      />
      {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <StudentDialog
          student={dialog.student ?? null}
          academyId={academy.id}
          onClose={close}
          onSaved={(s, opts) => {
            changed();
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
            changed(`${s.name} deleted.`);
          }}
        />
      )}
      {dialog?.kind === 'approved' && (
        <StudentApprovedDialog student={dialog.student} login={dialog.login} onClose={close} />
      )}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}

// ---- Emails and history ------------------------------------------------------------

export function MessagesTab({ academyId }) {
  const { data, error, loading, reload } = useApi(`/api/owner/academies/${academyId}/messages`);
  const [composing, setComposing] = useState(false);
  const [resending, setResending] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [toast, setToast] = useState(null);

  function showSentToast(sent) {
    setToast(sent.status === 'sent' ? 'Sent again.' : `Still not sent. ${sent.error ?? ''}`);
  }

  async function resend(m) {
    if (m.channel === 'email') {
      setEditingMessage(m);
      return;
    }
    setResending(m.id);
    try {
      const { sent } = await api(`/api/owner/messages/${m.id}/resend`, { method: 'POST', body: {} });
      showSentToast(sent);
    } catch (err) {
      setToast(err.message);
    }
    setResending(null);
    reload();
  }

  if (error) return <LoadFailed what="messages" error={error} onRetry={reload} />;
  if (!data) return <Loading what="messages" />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <RefreshButton loading={loading} onClick={reload} />
        <Button icon="plus" onClick={() => setComposing(true)}>
          Send message
        </Button>
      </div>
      <MessagesTable messages={data.messages} onResend={resend} resending={resending} />
      <SendMessageDialog
        open={composing}
        academyId={academyId}
        onClose={() => setComposing(false)}
        onDone={(message) => {
          setComposing(false);
          setToast(message);
          reload();
        }}
      />
      {editingMessage && (
        <ResendMessageDialog
          message={editingMessage}
          onClose={() => setEditingMessage(null)}
          onDone={(sent) => {
            setEditingMessage(null);
            showSentToast(sent);
            reload();
          }}
        />
      )}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
