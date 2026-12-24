// AOS26: the first payment for an academy added as "not paid yet" (M04).
// Either the owner marks it paid by hand, which starts the plan and creates
// the login (shown once), or sends a payment link (ADR AOS26-0002): the link
// is emailed to the academy, and when Razorpay says it is paid the plan
// starts and the login is emailed to the academy.
import { useState } from 'react';
import { FormDialog } from '../../../components/FormDialog.jsx';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { Radio } from '../../../components/ui/Radio.jsx';
import { api } from '../../../api/client.js';
import { useApi, useFillOnce } from '../../../lib/useApi.js';
import { useFormSubmit } from '../../../lib/useFormSubmit.js';
import { PlanFields } from './PlanFields.jsx';
import { emptyPlan, isReady, planToBody, planToLinkBody } from '../plan.js';
import { LoginCreated } from './LoginCreated.jsx';
import { RazorpayLinkDialog } from '../../payments/components/RazorpayLinkDialog.jsx';

export function MarkPaidDialog({ academy, onClose, onPaid }) {
  const { errors, setErrors, problem, setProblem, saving, setSaving, submit } = useFormSubmit();
  const [plan, setPlan] = useState(null);
  const [how, setHow] = useState('paid'); // paid | link
  const [created, setCreated] = useState(null);
  const [linked, setLinked] = useState(null);

  const { data, error } = useApi('/api/owner/packages');
  const packages = data?.packages;
  useFillOnce(data, () => setPlan(emptyPlan(packages)));

  async function save() {
    const byLink = how === 'link';
    const [body, found] = byLink ? planToLinkBody(plan) : planToBody(plan);
    setErrors(found);
    setProblem(null);
    if (Object.keys(found).length) return;
    const { error: refused } = await submit(async () => {
      const path = byLink ? 'first-payment-link' : 'first-payment';
      const result = await api(`/api/owner/academies/${academy.id}/${path}`, { method: 'POST', body });
      if (byLink) {
        setLinked(result);
        onPaid(academy);
      } else {
        setCreated(result);
        onPaid(result.academy);
      }
    });
    if (refused?.code === 'NOT_PENDING') onPaid(academy); // it was just paid by its payment link
    setSaving(false);
  }

  const ready = packages?.some(isReady);

  if (linked) {
    return (
      <RazorpayLinkDialog payment={linked.payment} email={linked.email} onClose={onClose} onDone={() => {}} />
    );
  }

  if (created) {
    return (
      <Dialog
        open
        title={`${academy.name} is active`}
        onClose={onClose}
        actions={<Button onClick={onClose}>Done</Button>}
      >
        <LoginCreated academy={created.academy} login={created.login} />
      </Dialog>
    );
  }

  return (
    <FormDialog
      title={`First payment for ${academy.name}`}
      label={how === 'link' ? 'Send payment link' : 'Mark as paid'}
      busyLabel={how === 'link' ? 'Sending…' : undefined}
      saving={saving}
      disabled={!ready}
      problem={problem || error}
      onSubmit={save}
      onClose={onClose}
    >
      {!packages && !error && <p role="status">Loading packages…</p>}
      {packages && !ready && (
        <Alert tone="warning" title="No package has a price yet.">
          Set the prices on the Packages page first.
        </Alert>
      )}
      {ready && (
        <>
          <fieldset className="flex flex-wrap gap-x-6 gap-y-2">
            <legend className="mb-2 text-sm font-semibold text-primary">How is it paid?</legend>
            <Radio
              name="first-payment-how"
              label="Already paid: mark as paid"
              checked={how === 'paid'}
              onChange={() => setHow('paid')}
            />
            <Radio
              name="first-payment-how"
              label="Send a payment link"
              checked={how === 'link'}
              onChange={() => setHow('link')}
            />
          </fieldset>
          {how === 'link' && (
            <Alert tone="info" title={`The link is emailed to ${academy.email}.`}>
              When the academy pays, the plan starts and its login is emailed to it.
            </Alert>
          )}
          <PlanFields
            plan={plan}
            setPlan={setPlan}
            packages={packages}
            errors={errors}
            byLink={how === 'link'}
          />
        </>
      )}
    </FormDialog>
  );
}
