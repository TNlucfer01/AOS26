// AOS26: D-4 Add academy & D-13 Academy added (Figma: 27:3053 & 86:6030).
// Matches the 520px Figma modal layout while keeping all existing backend
// fields (POST /api/owner/academies) wired up with no DB changes.
import { useEffect, useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../../../api/client.js';
import { LogoPicker } from '../../../components/LogoPicker.jsx';
import { SendByField } from '../../../components/SendByField.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Checkbox } from '../../../components/ui/Checkbox.jsx';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Radio } from '../../../components/ui/Radio.jsx';
import { TextField } from '../../../components/ui/TextField.jsx';
import { emptyPlan, isReady, planToBody } from '../plan.js';
import { LoginCreated } from './LoginCreated.jsx';
import { PlanFields } from './PlanFields.jsx';

const EMPTY = {
  name: '',
  description: '',
  ownerName: '',
  phone: '',
  whatsapp: '',
  whatsappSame: true,
  email: '',
  address: '',
  logo: null,
};

export function AddAcademyDialog({ open, onClose, onAdded }) {
  const formId = useId();
  const navigate = useNavigate();

  const [form, setForm] = useState(EMPTY);
  const [packages, setPackages] = useState(null);
  const [paidNow, setPaidNow] = useState(true);
  const [plan, setPlan] = useState(null);
  const [sendBy, setSendBy] = useState(['email', 'whatsapp']);
  const [errors, setErrors] = useState({});
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState(null); // { academy, login } after paid add

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  function close() {
    setForm(EMPTY);
    setErrors({});
    setProblem(null);
    setCreated(null);
    setPaidNow(true);
    setSendBy(['email', 'whatsapp']);
    onClose();
  }

  async function save(e) {
    e.preventDefault();
    const body = {
      name: form.name,
      description: form.description,
      ownerName: form.ownerName,
      phone: form.phone,
      whatsapp: form.whatsappSame ? form.phone : form.whatsapp,
      email: form.email,
      address: form.address,
      logo: form.logo,
    };
    let found = {};
    if (paidNow && packages?.some(isReady)) {
      const [planBody, planErrors] = planToBody(plan);
      body.plan = planBody;
      body.sendBy = sendBy;
      found = planErrors;
    }
    setErrors(found);
    setProblem(null);
    if (Object.keys(found).length) return;

    setSaving(true);
    try {
      const result = await api('/api/owner/academies', { method: 'POST', body });
      setSaving(false);
      onAdded?.(result.academy);
      if (result.login) {
        setCreated(result);
      } else {
        close();
      }
    } catch (err) {
      const field = err.field === 'whatsapp' && form.whatsappSame ? 'phone' : err.field;
      if (field) setErrors({ [field]: err.message });
      else setProblem(err.message);
      setSaving(false);
    }
  }

  // D-13 Academy added
  if (created) {
    return (
      <Dialog
        open={open}
        size="lg"
        title={`Academy added · ${created.academy.name}`}
        onClose={close}
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                const academyId = created.academy.id;
                close();
                navigate(`/academies/${academyId}`);
              }}
            >
              Open academy
            </Button>
            <Button onClick={close}>Done</Button>
          </>
        }
      >
        <LoginCreated academy={created.academy} login={created.login} />
      </Dialog>
    );
  }

  const noPackageReady = packages && !packages.some(isReady);

  return (
    <Dialog
      open={open}
      size="lg"
      title="Add academy"
      onClose={close}
      actions={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form={formId} busy={saving} disabled={!packages}>
            Add academy
          </Button>
        </>
      }
    >
      {!packages ? (
        problem ? (
          <Alert tone="danger" title={problem} />
        ) : (
          <p className="text-sm text-secondary" role="status">
            Loading…
          </p>
        )
      ) : (
        <form id={formId} onSubmit={save} noValidate className="flex flex-col gap-4">
          {problem && <Alert tone="danger" title={problem} />}

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Academy name"
              value={form.name}
              onChange={set('name')}
              error={errors.name}
              maxLength={80}
            />
            <TextField
              label="Address (optional)"
              value={form.address}
              onChange={set('address')}
              error={errors.address}
              maxLength={300}
            />
          </div>

          <LogoPicker value={form.logo} onChange={(logo) => setForm({ ...form, logo })} error={errors.logo} />

          <TextField
            label="Description (optional)"
            value={form.description}
            onChange={set('description')}
            error={errors.description}
            maxLength={300}
            placeholder="Abacus classes for kids since 2015"
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Owner name"
              value={form.ownerName}
              onChange={set('ownerName')}
              error={errors.ownerName}
              maxLength={80}
              autoComplete="off"
            />
            <div className="flex flex-col gap-2">
              <TextField
                label="Owner phone (WhatsApp)"
                type="tel"
                inputMode="tel"
                value={form.phone}
                onChange={set('phone')}
                error={errors.phone}
                placeholder="98765 43210"
                autoComplete="off"
              />
              {!form.whatsappSame && (
                <TextField
                  label="WhatsApp number"
                  type="tel"
                  inputMode="tel"
                  value={form.whatsapp}
                  onChange={set('whatsapp')}
                  error={errors.whatsapp}
                  autoComplete="off"
                />
              )}
              <Checkbox
                label="WhatsApp same as mobile"
                checked={form.whatsappSame}
                onChange={(e) => setForm({ ...form, whatsappSame: e.target.checked })}
              />
            </div>
          </div>

          <TextField
            label="Email"
            type="email"
            value={form.email}
            onChange={set('email')}
            error={errors.email}
            hint="This becomes the academy’s login."
            autoComplete="off"
          />

          <fieldset className="flex flex-wrap gap-6 pt-1">
            <legend className="sr-only">Has the academy paid?</legend>
            <Radio
              name="paid"
              label="Paid: mark as paid now"
              checked={paidNow && !noPackageReady}
              onChange={() => setPaidNow(true)}
              disabled={noPackageReady}
            />
            <Radio
              name="paid"
              label="Not paid yet"
              checked={!paidNow || noPackageReady}
              onChange={() => setPaidNow(false)}
            />
          </fieldset>

          {noPackageReady ? (
            <Alert tone="warning" title="No package has a price yet.">
              Set the prices on{' '}
              <Link to="/packages" onClick={close} className="font-semibold text-brand underline">
                Packages
              </Link>{' '}
              first. You can still add the academy now and mark it as paid later.
            </Alert>
          ) : paidNow ? (
            <>
              <PlanFields plan={plan} setPlan={setPlan} packages={packages} errors={errors} />
              <SendByField value={sendBy} onChange={setSendBy} />
            </>
          ) : (
            <p className="text-sm text-secondary">
              The academy is added without a plan or login. Mark it as paid from the Academies table when the
              money comes in.
            </p>
          )}
        </form>
      )}
    </Dialog>
  );
}
