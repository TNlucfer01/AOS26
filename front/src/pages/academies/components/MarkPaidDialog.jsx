// AOS26: the first payment for an academy added as "not paid yet" (M04).
// Either the owner marks it paid by hand, which starts the plan and creates
// the login (shown once), or sends a payment link (ADR AOS26-0002): the link
// is emailed to the academy, and when Razorpay says it is paid the plan
// starts and the login is emailed to the academy.
import { useEffect, useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { Radio } from '../../../components/ui/Radio.jsx';
import { api } from '../../../api/client.js';
import { useFormSubmit } from '../../../lib/useFormSubmit.js';
import { PlanFields } from './PlanFields.jsx';
import { emptyPlan, isReady, planToBody, planToLinkBody } from '../plan.js';
import { LoginCreated } from './LoginCreated.jsx';
import { RazorpayLinkDialog } from '../../payments/components/RazorpayLinkDialog.jsx';

const FORM_ID = 'mark-paid-form';

export function MarkPaidDialog({ academy, onClose, onPaid }) {
  const { errors, setErrors, problem, setProblem, saving, setSaving, submit } = useFormSubmit();
  const [packages, setPackages] = useState(null);
  const [plan, setPlan] = useState(null);
  const [how, setHow] = useState('paid'); // paid | link
  const [created, setCreated] = useState(null);
  const [linked, setLinked] = useState(null);

  useEffect(() => {
    let current = true;
    api('/api/owner/packages')
      .then((d) => {
        if (!current) return;
        setPackages(d.packages);
        setPlan(emptyPlan(d.packages));
      })
      .catch((err) => current && setProblem(err.message));
    return () => {
      current = false;
    };
  }, [setProblem]);

  async function save(e) {
    e.preventDefault();
    const byLink = how === 'link';
    const [body, found] = byLink ? planToLinkBody(plan) : planToBody(plan);
    setErrors(found);
    setProblem(null);
    if (Object.keys(found).length) return;
    await submit(async () => {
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
    setSaving(false);
  }

  const ready = packages?.some(isReady);

  if (linked) {
    return (
      <RazorpayLinkDialog payment={linked.payment} email={linked.email} onClose={onClose} onDone={() => {}} />
    );
  }

  return (
    <Dialog
      open
      title={created ? `${academy.name} is active` : `First payment for ${academy.name}`}
      onClose={onClose}
      actions={
        created ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              form={FORM_ID}
              busy={saving}
              busyLabel={how === 'link' ? 'Sending…' : undefined}
              disabled={!ready}
            >
              {how === 'link' ? 'Send payment link' : 'Mark as paid'}
            </Button>
          </>
        )
      }
    >
      {created ? (
        <LoginCreated academy={created.academy} login={created.login} />
      ) : (
        <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
          {problem && <Alert tone="danger" title={problem} />}
          {!packages && !problem && <p role="status">Loading packages…</p>}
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
        </form>
      )}
    </Dialog>
  );
}
