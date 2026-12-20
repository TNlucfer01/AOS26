// AOS26: the academy page's dialogs (Figma D-22 Renew plan, D-23 Change
// package, D-1 Change limits, add-on, Pause login). Each one calls the API
// and hands the result back with onDone(); the page then reloads.
import { useEffect, useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { Select } from '../../../components/ui/Select.jsx';
import { TextField } from '../../../components/ui/TextField.jsx';
import { Checkbox } from '../../../components/ui/Checkbox.jsx';
import { Radio } from '../../../components/ui/Radio.jsx';
import { PaidFields } from '../../../components/PaidFields.jsx';
import { GstPriceBreakdown } from '../../../components/GstPriceBreakdown.jsx';
import { emptyPaid, paidToBody } from '../../../lib/paid.js';
import { api } from '../../../api/client.js';
import { useFormSubmit } from '../../../lib/useFormSubmit.js';
import { useApi } from '../../../lib/useApi.js';
import { isPriceChanged, useQuote } from '../../../lib/quote.js';
import { formatDate } from '../../../lib/dates.js';
import { formatCount, formatPaise, inputToWhole } from '../../../lib/money.js';

const MONTH_OPTIONS = [1, 3, 6, 12].map((m) => ({
  value: String(m),
  label: m === 1 ? '1 month' : `${m} months`,
}));

/** Packages that can be picked now (the server says which) and offered add-ons. */
function usePackages() {
  const [state, setState] = useState({ packages: null, addons: null, error: null });
  useEffect(() => {
    let current = true;
    api('/api/owner/packages')
      .then(
        (d) =>
          current &&
          setState({
            packages: d.packages.filter((p) => p.usable),
            addons: d.addons.filter((a) => a.isOffered),
            error: null,
          }),
      )
      .catch((err) => current && setState((s) => ({ ...s, error: err.message })));
    return () => {
      current = false;
    };
  }, []);
  return state;
}

/** The dialog frame every form here shares: Cancel + main button. */
function FormDialog({ title, formId, busy, label, onClose, children, disabled, danger }) {
  return (
    <Dialog
      open
      title={title}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            busy={busy}
            disabled={disabled}
            variant={danger ? 'danger-solid' : 'primary'}
          >
            {label}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

/**
 * Runs a save; shows a field error under its box, anything else on top.
 * When the price changed after it was shown, it calls onPriceChanged so the
 * dialog loads the new Quote.
 */
function useSave(onDone, onPriceChanged) {
  // "for" and "expectedAmountPaise" are not boxes, so show them on top.
  const form = useFormSubmit({
    mapField: (field) => (field === 'for' || field === 'expectedAmountPaise' ? null : field),
  });
  async function run(fn) {
    const { ok, value, error } = await form.submit(fn);
    if (ok) onDone(value);
    else if (isPriceChanged(error)) onPriceChanged?.();
  }
  return { ...form, run };
}

function MarkPaidNow({ checked, onChange, paid, setPaid, errors, waitingText }) {
  return (
    <div className="flex flex-col gap-3">
      <Checkbox label="Mark as paid now" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {checked ? (
        <PaidFields paid={paid} setPaid={setPaid} errors={errors} />
      ) : (
        <p className="text-sm text-secondary">{waitingText}</p>
      )}
    </div>
  );
}

// ---- D-22 Renew plan -----------------------------------------------------

export function RenewDialog({ academy, onClose, onDone }) {
  const { packages, error } = usePackages();
  const [packageId, setPackageId] = useState(String(academy.nextPackageId ?? academy.packageId ?? ''));
  const [months, setMonths] = useState(String(academy.months ?? 1));
  const [payNow, setPayNow] = useState(true);
  const [paid, setPaid] = useState(emptyPaid);
  const pkg = packages?.find((p) => String(p.id) === packageId);
  const {
    quote,
    error: quoteError,
    reload,
  } = useQuote(pkg ? { purchase: 'renew', academyId: academy.id, packageId: pkg.id, months } : null);
  const { errors, setErrors, problem, saving, run } = useSave(onDone, reload);
  const [now] = useState(() => Date.now());

  // The new plan starts today; days left on the old one are added at the end.
  const daysLeft = academy.planEndsAt
    ? Math.max(0, Math.ceil((new Date(academy.planEndsAt) - now) / 86400000))
    : 0;
  const end = new Date(now);
  end.setMonth(end.getMonth() + Number(months));
  end.setDate(end.getDate() + daysLeft);

  function save(e) {
    e.preventDefault();
    const body = {
      packageId: Number(packageId),
      months: Number(months),
      expectedAmountPaise: quote.amountPaise,
    };
    if (payNow) {
      const [paidBody, found] = paidToBody(paid);
      setErrors(found);
      if (Object.keys(found).length) return;
      body.markPaid = paidBody;
    }
    run(() => api(`/api/owner/academies/${academy.id}/renew`, { method: 'POST', body }));
  }

  return (
    <FormDialog
      title={`Renew ${academy.name}`}
      formId="renew"
      busy={saving}
      label="Renew plan"
      onClose={onClose}
      disabled={!pkg || !quote}
    >
      <form id="renew" onSubmit={save} noValidate className="flex flex-col gap-4">
        {(problem || error || quoteError) && <Alert tone="danger" title={problem || error || quoteError} />}
        {packages && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Package"
              value={packageId}
              onChange={(e) => setPackageId(e.target.value)}
              error={errors.packageId}
              options={[
                { value: '', label: 'Choose…' },
                ...packages.map((p) => ({ value: String(p.id), label: p.name })),
              ]}
            />
            <Select
              label="Plan length"
              value={months}
              onChange={(e) => setMonths(e.target.value)}
              options={MONTH_OPTIONS}
              error={errors.months}
            />
          </div>
        )}
        {pkg && quote && (
          <dl className="grid grid-cols-2 gap-3 rounded-md bg-subtle p-4 text-sm">
            <dt>Starts</dt>
            <dd className="text-right text-primary">Today</dd>
            <dt>Ends</dt>
            <dd className="text-right text-primary">
              {formatDate(end)}
              {daysLeft > 0 && (
                <span className="block text-xs text-secondary">includes {daysLeft} days left now</span>
              )}
            </dd>
            <dt className="font-semibold">Total amount</dt>
            <dd className="text-right text-primary">
              <GstPriceBreakdown
                totalPaise={quote.amountPaise}
                basePaise={quote.baseAmountPaise}
                gstPaise={quote.gstPaise}
              />
            </dd>
            <dt>Credits</dt>
            <dd className="text-right text-primary tabular-nums">{formatCount(quote.credits)}</dd>
          </dl>
        )}
        <p className="text-xs text-secondary">
          Credits are added when the plan starts. Credits left from the current plan end.
        </p>
        <MarkPaidNow
          checked={payNow}
          onChange={setPayNow}
          paid={paid}
          setPaid={setPaid}
          errors={errors}
          waitingText="It shows as Waiting on the Payments page until it is marked paid or paid through Razorpay."
        />
      </form>
    </FormDialog>
  );
}

// ---- D-23 Change package ------------------------------------------------

export function ChangePackageDialog({ academy, onClose, onDone }) {
  const { packages, error } = usePackages();
  const [packageId, setPackageId] = useState('');
  const [when, setWhen] = useState('now');
  const [payNow, setPayNow] = useState(true);
  const [paid, setPaid] = useState(emptyPaid);
  const others = packages?.filter((p) => p.id !== academy.packageId) ?? [];
  // The server's Quote for this change (amounts, credits, do the students fit).
  const {
    data: quote,
    error: quoteError,
    loading,
    reload,
  } = useApi(
    packageId ? `/api/owner/academies/${academy.id}/change-package/quote?packageId=${packageId}` : null,
  );
  const { errors, setErrors, problem, saving, run } = useSave(onDone, reload);

  const shown = quote && !loading && String(quote.to.id) === packageId ? quote : null;
  const blocked = when === 'now' && shown && !shown.studentsFit;

  function save(e) {
    e.preventDefault();
    const body = { packageId: Number(packageId), when };
    if (when === 'now') body.expectedAmountPaise = shown.amountPaise;
    if (when === 'now' && shown?.amountPaise > 0 && payNow) {
      const [paidBody, found] = paidToBody(paid);
      setErrors(found);
      if (Object.keys(found).length) return;
      body.markPaid = paidBody;
    }
    run(() => api(`/api/owner/academies/${academy.id}/change-package`, { method: 'POST', body }));
  }

  return (
    <FormDialog
      title="Change package"
      formId="change-package"
      busy={saving}
      label="Change package"
      onClose={onClose}
      disabled={!packageId || blocked || (when === 'now' && !shown)}
    >
      <form id="change-package" onSubmit={save} noValidate className="flex flex-col gap-4">
        {(problem || error) && <Alert tone="danger" title={problem || error} />}
        <p>
          Now: <span className="font-semibold text-primary">{academy.packageName}</span>
        </p>
        {packages && (
          <Select
            label="Change to"
            value={packageId}
            onChange={(e) => setPackageId(e.target.value)}
            error={errors.packageId || quoteError}
            options={[
              { value: '', label: 'Choose…' },
              ...others.map((p) => ({ value: String(p.id), label: p.name })),
            ]}
          />
        )}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-primary">When</legend>
          <Radio name="when" label="Straight away" checked={when === 'now'} onChange={() => setWhen('now')} />
          <Radio
            name="when"
            label="At next renewal"
            checked={when === 'next_renewal'}
            onChange={() => setWhen('next_renewal')}
          />
        </fieldset>
        {shown && when === 'now' && (
          <>
            <dl className="grid grid-cols-2 gap-3 rounded-md bg-subtle p-4 text-sm">
              <dt>Days left on the plan</dt>
              <dd className="text-right text-primary tabular-nums">{shown.daysLeft}</dd>
              <dt>To pay now</dt>
              <dd className="text-right text-primary">
                <GstPriceBreakdown
                  totalPaise={shown.amountPaise}
                  basePaise={shown.baseAmountPaise}
                  gstPaise={shown.gstPaise}
                />
              </dd>
              <dt>Credits</dt>
              <dd className="text-right text-primary tabular-nums">
                {shown.creditsChange >= 0 ? '+' : ''}
                {formatCount(shown.creditsChange)}
              </dd>
              <dt>Students allowed</dt>
              <dd className="text-right text-primary tabular-nums">{formatCount(shown.to.studentLimit)}</dd>
            </dl>
            {blocked && (
              <Alert
                tone="warning"
                title={`${academy.name} has ${academy.studentsUsed} students, more than ${shown.to.name} allows.`}
              >
                Pick “At next renewal”, or remove students first.
              </Alert>
            )}
            {shown.amountPaise > 0 ? (
              <MarkPaidNow
                checked={payNow}
                onChange={setPayNow}
                paid={paid}
                setPaid={setPaid}
                errors={errors}
                waitingText="The change happens when this payment is marked paid or paid through Razorpay."
              />
            ) : (
              <p className="text-sm text-secondary">
                Nothing to pay: the change happens at once. There is no refund.
              </p>
            )}
          </>
        )}
        {when === 'next_renewal' && (
          <p className="text-sm text-secondary">
            The next renewal starts on this package. Nothing changes now.
          </p>
        )}
      </form>
    </FormDialog>
  );
}

// ---- add-on ----------------------------------------------------------------

export function BuyAddonDialog({ academy, onClose, onDone }) {
  const { addons, error } = usePackages();
  const [addonId, setAddonId] = useState('');
  const [payNow, setPayNow] = useState(true);
  const [paid, setPaid] = useState(emptyPaid);
  const addon = addons?.find((a) => String(a.id) === addonId);
  const {
    quote,
    error: quoteError,
    reload,
  } = useQuote(addon ? { purchase: 'addon', academyId: academy.id, addonId: addon.id } : null);
  const { errors, setErrors, problem, saving, run } = useSave(onDone, reload);

  function save(e) {
    e.preventDefault();
    const body = { addonId: Number(addonId), expectedAmountPaise: quote.amountPaise };
    if (payNow) {
      const [paidBody, found] = paidToBody(paid);
      setErrors(found);
      if (Object.keys(found).length) return;
      body.markPaid = paidBody;
    }
    run(() => api(`/api/owner/academies/${academy.id}/addons`, { method: 'POST', body }));
  }

  return (
    <FormDialog
      title="Add an add-on"
      formId="addon"
      busy={saving}
      label="Add add-on"
      onClose={onClose}
      disabled={!addon || !quote}
    >
      <form id="addon" onSubmit={save} noValidate className="flex flex-col gap-4">
        {(problem || error || quoteError) && <Alert tone="danger" title={problem || error || quoteError} />}
        {addons && addons.length === 0 && (
          <Alert tone="warning" title="No add-ons are offered yet.">
            Add one on the Packages page first.
          </Alert>
        )}
        {addons && addons.length > 0 && (
          <Select
            label="Add-on"
            value={addonId}
            onChange={(e) => setAddonId(e.target.value)}
            error={errors.addonId}
            options={[
              { value: '', label: 'Choose…' },
              ...addons.map((a) => ({
                value: String(a.id),
                label: `${a.name} · ${formatPaise(a.priceWithGstPaise)} (incl. 18% GST)`,
              })),
            ]}
          />
        )}
        {addon && (
          <div className="flex flex-col gap-1 text-sm text-secondary">
            <p>
              Adds {addon.extraCredits ? `${formatCount(addon.extraCredits)} credits` : ''}
              {addon.extraCredits && addon.extraStudents ? ' and ' : ''}
              {addon.extraStudents ? `${formatCount(addon.extraStudents)} student places` : ''} until the plan
              ends.
            </p>
            {quote && (
              <GstPriceBreakdown
                totalPaise={quote.amountPaise}
                basePaise={quote.baseAmountPaise}
                gstPaise={quote.gstPaise}
              />
            )}
          </div>
        )}
        <MarkPaidNow
          checked={payNow}
          onChange={setPayNow}
          paid={paid}
          setPaid={setPaid}
          errors={errors}
          waitingText="It is added when the payment is marked paid or paid through Razorpay."
        />
      </form>
    </FormDialog>
  );
}

// ---- D-1 Change limits -------------------------------------------------------

function toDay(value) {
  return value ? new Date(new Date(value).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10) : '';
}

export function ChangeLimitsDialog({ academy, onClose, onDone }) {
  // The same credits left as the Academy app (held credits don't count).
  const creditsLeft = academy.creditsLeft;
  const [form, setForm] = useState({
    studentLimit: String(academy.studentLimit),
    creditsLeft: String(creditsLeft),
    planEndsOn: toDay(academy.planEndsAt),
    reason: '',
  });
  const { errors, setErrors, problem, saving, run } = useSave(onDone);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  function save(e) {
    e.preventDefault();
    const found = {};
    const body = { reason: form.reason };
    const students = inputToWhole(form.studentLimit);
    const credits = inputToWhole(form.creditsLeft);
    if (students === null) found.studentLimit = 'Enter a whole number.';
    else if (students !== academy.studentLimit) body.studentLimit = students;
    if (credits === null) found.creditsLeft = 'Enter a whole number.';
    else if (credits !== creditsLeft) body.creditsLeft = credits;
    if (!form.planEndsOn) found.planEndsOn = 'Enter the end date.';
    else if (form.planEndsOn !== toDay(academy.planEndsAt)) body.planEndsOn = form.planEndsOn;
    if (!form.reason.trim()) found.reason = 'Say why, so the history makes sense later.';
    if (!found.studentLimit && !found.creditsLeft && !found.planEndsOn && Object.keys(body).length === 1) {
      found.studentLimit = 'Change at least one limit.';
    }
    setErrors(found);
    if (Object.keys(found).length) return;
    run(() => api(`/api/owner/academies/${academy.id}/limits`, { method: 'POST', body }));
  }

  return (
    <FormDialog title="Change limits" formId="limits" busy={saving} label="Save limits" onClose={onClose}>
      <form id="limits" onSubmit={save} noValidate className="flex flex-col gap-4">
        {problem && <Alert tone="danger" title={problem} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Students"
            inputMode="numeric"
            value={form.studentLimit}
            onChange={set('studentLimit')}
            error={errors.studentLimit}
            hint={`${academy.studentsUsed} used`}
          />
          <TextField
            label="Credits left"
            inputMode="numeric"
            value={form.creditsLeft}
            onChange={set('creditsLeft')}
            error={errors.creditsLeft}
            hint={
              academy.creditsHeld > 0
                ? `${formatCount(academy.creditsUsed)} used, ${formatCount(academy.creditsHeld)} held`
                : `${formatCount(academy.creditsUsed)} used`
            }
          />
          <TextField
            label="End date"
            type="date"
            value={form.planEndsOn}
            onChange={set('planEndsOn')}
            error={errors.planEndsOn}
          />
        </div>
        <TextField
          label="Reason"
          value={form.reason}
          onChange={set('reason')}
          error={errors.reason}
          maxLength={300}
          placeholder="e.g. Goodwill for a server outage"
        />
        <p className="text-xs text-secondary">
          Every change is kept in the history, and the latest one can be undone.
        </p>
      </form>
    </FormDialog>
  );
}

// ---- Pause login ---------------------------------------------------------------

export function PauseDialog({ academy, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const { errors, setErrors, problem, saving, run } = useSave(onDone);
  const pausing = !academy.loginPausedAt;

  function save(e) {
    e.preventDefault();
    if (pausing && !reason.trim()) {
      setErrors({ reason: 'Say why the login is paused.' });
      return;
    }
    run(() =>
      api(`/api/owner/academies/${academy.id}/${pausing ? 'pause' : 'unpause'}`, {
        method: 'POST',
        body: pausing ? { reason } : {},
      }),
    );
  }

  return (
    <FormDialog
      title={pausing ? `Pause ${academy.name}'s login?` : `Let ${academy.name} log in again?`}
      formId="pause"
      busy={saving}
      label={pausing ? 'Pause login' : 'Unpause login'}
      danger={pausing}
      onClose={onClose}
    >
      <form id="pause" onSubmit={save} noValidate className="flex flex-col gap-4">
        {problem && <Alert tone="danger" title={problem} />}
        {pausing ? (
          <>
            <p>
              The academy and its students can’t log in until you unpause. The plan keeps running and nothing
              is deleted.
            </p>
            <TextField
              label="Reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              error={errors.reason}
              maxLength={300}
            />
          </>
        ) : (
          <p>Paused because: {academy.loginPausedReason}</p>
        )}
      </form>
    </FormDialog>
  );
}

// ---- Archive (D-77) ------------------------------------------------------------

export function ArchiveDialog({ academy, onClose, onDone }) {
  const { problem, saving, run } = useSave(onDone);
  const archiving = !academy.archivedAt;

  function save(e) {
    e.preventDefault();
    run(() =>
      api(`/api/owner/academies/${academy.id}/${archiving ? 'archive' : 'unarchive'}`, { method: 'POST' }),
    );
  }

  return (
    <FormDialog
      title={archiving ? `Archive ${academy.name}?` : `Unarchive ${academy.name}?`}
      formId="archive"
      busy={saving}
      label={archiving ? 'Archive' : 'Unarchive'}
      onClose={onClose}
    >
      <form id="archive" onSubmit={save} noValidate className="flex flex-col gap-4">
        {problem && <Alert tone="danger" title={problem} />}
        <p>
          {archiving
            ? 'It moves to the bottom of the Academies list with an Archived badge. Its logins, students and plan keep working, and nothing is deleted.'
            : 'It goes back to its place in the Academies list.'}
        </p>
      </form>
    </FormDialog>
  );
}
