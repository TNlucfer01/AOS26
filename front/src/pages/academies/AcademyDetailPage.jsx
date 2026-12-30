// AOS26: S-07 Academy detail (M04). The header says who the academy is, with
// Reset password / Send login, Pause login and Edit. The tabs were agreed with
// Aathi on 12 Dec: Limits and usage, Assessments, Payments, Students, Emails
// and history. Renew plan, Change package, Add-on and Change limits open
// dialogs (detail/dialogs.jsx); after each one the page reloads the academy.
// ?dialog=renew (the Dashboard's Renew button) opens Renew plan straight away.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { Tabs } from '../../components/ui/Tabs.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Icon } from '../../components/ui/Icon.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { SendLoginDialog } from '../../components/SendLoginDialog.jsx';
import { useApi } from '../../lib/useApi.js';
import { formatDate } from '../../lib/dates.js';
import { ActionButton } from '../../components/ActionButton.jsx';
import { StatusBadge } from './components/StatusBadge.jsx';
import { MarkPaidDialog } from './components/MarkPaidDialog.jsx';
import { AssessmentsTab, LimitsTab, MessagesTab, PaymentsTab, StudentsTab } from './detail/tabs.jsx';
import {
  BuyAddonDialog,
  ChangeLimitsDialog,
  ChangePackageDialog,
  PauseDialog,
  ArchiveDialog,
  RenewDialog,
} from './detail/dialogs.jsx';

const TABS = [
  { id: 'limits', label: 'Limits and usage' },
  { id: 'assessments', label: 'Assessments' },
  { id: 'payments', label: 'Payments' },
  { id: 'students', label: 'Students' },
  { id: 'messages', label: 'Emails and history' },
];

/** What each dialog says once it has saved. */
function doneMessage(kind, academy, result) {
  const waiting = result?.payment?.status === 'pending';
  switch (kind) {
    case 'renew':
      return waiting ? 'Renewal added. It waits on the Payments tab until paid.' : 'Plan renewed.';
    case 'change-package':
      if (!result?.payment) return `${academy.name} moves package at the next renewal.`;
      return waiting ? 'Change added. It happens once the payment is paid.' : 'Package changed.';
    case 'addon':
      return waiting ? 'Add-on added. It waits on the Payments tab until paid.' : 'Add-on added.';
    case 'limits':
      return 'Limits changed.';
    case 'pause':
      return academy.loginPausedAt ? 'Login unpaused.' : 'Login paused.';
    case 'archive':
      return academy.archivedAt ? 'Academy unarchived.' : 'Academy archived.';
    default:
      return null;
  }
}

export function AcademyDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'limits';
  const { data, error, reload } = useApi(`/api/owner/academies/${id}`);
  // Opened from the Dashboard's Renew (?dialog=renew): start with the Renew dialog open.
  const [dialog, setDialog] = useState(() => (params.get('dialog') === 'renew' ? 'renew' : null));
  // Starts with the message passed from Edit academy, e.g. "Sri Abacus saved."
  const [toast, setToast] = useState(location.state?.saved ?? null);
  // Forget that message once read, so a page refresh doesn't show it again.
  useEffect(() => {
    if (location.state?.saved) navigate('.', { replace: true, state: null });
  }, [location.state, navigate]);
  // Bumped after a change, so the tabs load their tables again.
  const [version, setVersion] = useState(0);
  const askedFor = params.get('dialog');

  // Drop ?dialog= once it has been read, so a reload doesn't open it again.
  useEffect(() => {
    if (!askedFor) return;
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete('dialog');
        return next;
      },
      { replace: true },
    );
  }, [askedFor, setParams]);

  if (error) return <LoadFailed what="the academy" error={error} onRetry={reload} />;
  if (!data) return <Loading what="the academy" />;
  const academy = data.academy;

  function changed() {
    reload();
    setVersion((v) => v + 1);
  }
  function onAction(kind) {
    if (kind === 'reload') changed();
    else setDialog(kind);
  }
  function done(kind) {
    return (result) => {
      setDialog(null);
      setToast(doneMessage(kind, academy, result));
      changed();
    };
  }
  const close = () => setDialog(null);
  // What may be done now, and why not, is the server's answer (D-70).
  const { actions } = academy;
  const notPaidYet = actions.recordFirstPayment.ok;

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/academies"
        className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"
      >
        <Icon name="chevron-left" size={16} />
        Academies
      </Link>

      <div className="flex flex-wrap items-start gap-4">
        {academy.logo ? (
          <img src={academy.logo} alt="" className="size-14 rounded-lg border border-subtle object-cover" />
        ) : (
          <span className="flex size-14 items-center justify-center rounded-lg bg-subtle text-secondary">
            <Icon name="academy" size={24} />
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-primary">{academy.name}</h1>
            <StatusBadge academy={academy} />
          </div>
          {academy.description && <p className="text-sm text-secondary">{academy.description}</p>}
          <p className="text-sm text-secondary">
            {academy.ownerName} · {academy.phone}
            {academy.whatsapp &&
              academy.whatsapp !== academy.phone &&
              ` · WhatsApp ${academy.whatsapp}`} · {academy.email}
          </p>
          {academy.loginUsername && <p className="text-sm text-secondary">Login: {academy.loginUsername}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {!notPaidYet && (
            <>
              <ActionButton
                action={actions.newLogin}
                variant="secondary"
                icon="lock"
                onClick={() => setDialog('login')}
              >
                Send login
              </ActionButton>
              <ActionButton
                action={actions.pauseLogin}
                variant="secondary"
                onClick={() => setDialog('pause')}
              >
                {academy.loginPausedAt ? 'Unpause login' : 'Pause login'}
              </ActionButton>
            </>
          )}
          <Button variant="secondary" onClick={() => setDialog('archive')}>
            {academy.archivedAt ? 'Unarchive' : 'Archive'}
          </Button>
          <Button variant="secondary" icon="edit" onClick={() => navigate(`/academies/${academy.id}/edit`)}>
            Edit
          </Button>
        </div>
      </div>

      {academy.loginPausedAt && (
        <Alert tone="warning" title={`Login paused on ${formatDate(academy.loginPausedAt)}`}>
          {academy.loginPausedReason}
        </Alert>
      )}
      {!notPaidYet && !actions.addStudent.ok && (
        <Alert tone="danger" title={`Expired on ${formatDate(academy.planEndsAt)} · read-only`}>
          The academy can see its data but can’t add students or send assessments until it renews.
        </Alert>
      )}
      {academy.paymentsPending > 0 && (
        <Alert
          tone="info"
          title={`${academy.paymentsPending} payment${academy.paymentsPending === 1 ? '' : 's'} waiting`}
        >
          See the Payments tab to mark it paid or send a Razorpay link.
        </Alert>
      )}

      <Tabs
        label="Academy details"
        tabs={TABS}
        value={tab}
        onChange={(next) => setParams(next === 'limits' ? {} : { tab: next }, { replace: true })}
      />
      {tab === 'limits' && <LimitsTab academy={academy} onAction={onAction} version={version} />}
      {tab === 'assessments' && <AssessmentsTab academyId={academy.id} key={version} />}
      {tab === 'payments' && (
        <PaymentsTab academy={academy} onChanged={changed} say={setToast} key={version} />
      )}
      {tab === 'students' && <StudentsTab academy={academy} onChanged={reload} say={setToast} />}
      {tab === 'messages' && <MessagesTab academyId={academy.id} key={version} />}

      {dialog === 'renew' && actions.renew.ok && (
        <RenewDialog academy={academy} onClose={close} onDone={done('renew')} />
      )}
      {dialog === 'change-package' && (
        <ChangePackageDialog academy={academy} onClose={close} onDone={done('change-package')} />
      )}
      {dialog === 'addon' && <BuyAddonDialog academy={academy} onClose={close} onDone={done('addon')} />}
      {dialog === 'limits' && (
        <ChangeLimitsDialog academy={academy} onClose={close} onDone={done('limits')} />
      )}
      {dialog === 'pause' && <PauseDialog academy={academy} onClose={close} onDone={done('pause')} />}
      {dialog === 'archive' && <ArchiveDialog academy={academy} onClose={close} onDone={done('archive')} />}
      {dialog === 'first-payment' && <MarkPaidDialog academy={academy} onClose={close} onPaid={changed} />}
      {dialog === 'login' && (
        <SendLoginDialog
          name={academy.name}
          path={`/api/owner/academies/${academy.id}/new-login`}
          onClose={close}
        />
      )}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
