// AOS26: "Mark as paid" for an academy added as "not paid yet" (M04).
// Records the first payment by hand, starts the plan and creates the
// login, which the dialog then shows once.
import { useEffect, useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { api } from '../../../api/client.js';
import { PlanFields } from './PlanFields.jsx';
import { emptyPlan, isReady, planToBody } from '../plan.js';
import { LoginCreated } from './LoginCreated.jsx';

const FORM_ID = 'mark-paid-form';

export function MarkPaidDialog({ academy, onClose, onPaid }) {
  const [packages, setPackages] = useState(null);
  const [plan, setPlan] = useState(null);
  const [errors, setErrors] = useState({});
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState(null);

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
  }, []);

  async function save(e) {
    e.preventDefault();
    const [body, found] = planToBody(plan);
    setErrors(found);
    setProblem(null);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      const result = await api(`/api/owner/academies/${academy.id}/first-payment`, { method: 'POST', body });
      setCreated(result);
      onPaid(result.academy);
    } catch (err) {
      if (err.field) setErrors({ [err.field]: err.message });
      else setProblem(err.message);
    }
    setSaving(false);
  }

  const ready = packages?.some(isReady);

  return (
    <Dialog
      open
      title={created ? `${academy.name} is active` : `Mark ${academy.name} as paid`}
      onClose={onClose}
      actions={
        created ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form={FORM_ID} busy={saving} disabled={!ready}>
              Mark as paid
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
          {ready && <PlanFields plan={plan} setPlan={setPlan} packages={packages} errors={errors} />}
        </form>
      )}
    </Dialog>
  );
}
