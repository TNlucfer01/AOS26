// AOS26: Add academy and Edit academy (M04). There is no public sign-up
// (11 Dec call): the owner adds every academy here.
//
// Add academy also records the first payment, which the owner marks as paid
// by hand. "Not paid yet" adds the academy without a plan or login; the
// owner marks it as paid later from the Academies table.
// Edit academy changes the contact details only. Limits change with a
// reason on the academy's page (next module), so every change is logged.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TextField } from '../../components/ui/TextField.jsx';
import { Checkbox } from '../../components/ui/Checkbox.jsx';
import { Radio } from '../../components/ui/Radio.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { api } from '../../api/client.js';
import { PlanFields } from './components/PlanFields.jsx';
import { emptyPlan, isReady, planToBody } from './plan.js';
import { LoginCreated } from './components/LoginCreated.jsx';
import { LogoPicker } from '../../components/LogoPicker.jsx';
import { SendByField } from '../../components/SendByField.jsx';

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

function fromAcademy(a) {
  return {
    name: a.name,
    description: a.description ?? '',
    ownerName: a.ownerName,
    phone: a.phone,
    whatsapp: a.whatsapp ?? '',
    whatsappSame: !a.whatsapp || a.whatsapp === a.phone,
    email: a.email,
    address: a.address ?? '',
    logo: a.logo ?? null,
  };
}

function Section({ title, children }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-subtle bg-surface p-6">
      <h2 className="text-lg font-semibold text-primary">{title}</h2>
      {children}
    </section>
  );
}

export function AcademyFormPage() {
  const { id } = useParams(); // set on Edit, missing on Add
  const isNew = !id;
  const navigate = useNavigate();

  const [form, setForm] = useState(isNew ? EMPTY : null);
  const [packages, setPackages] = useState(null);
  const [paidNow, setPaidNow] = useState(true);
  const [plan, setPlan] = useState(null);
  const [sendBy, setSendBy] = useState(['email']);
  const [errors, setErrors] = useState({});
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState(null); // { academy, login } after a paid add

  // Load what the form needs: the academy (Edit) or the packages (Add).
  useEffect(() => {
    let current = true;
    const load = isNew
      ? api('/api/owner/packages').then((d) => {
          if (!current) return;
          setPackages(d.packages);
          setPlan(emptyPlan(d.packages));
        })
      : api(`/api/owner/academies/${id}`).then((d) => current && setForm(fromAcademy(d.academy)));
    load.catch((err) => current && setProblem(err.message));
    return () => {
      current = false;
    };
  }, [id, isNew]);

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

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
    if (isNew && paidNow && packages.some(isReady)) {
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
      const result = isNew
        ? await api('/api/owner/academies', { method: 'POST', body })
        : await api(`/api/owner/academies/${id}`, { method: 'PUT', body });
      if (result.login) {
        setCreated(result); // show the login once
        setSaving(false);
      } else {
        navigate('/academies', { state: { saved: `${result.academy.name} ${isNew ? 'added' : 'saved'}.` } });
      }
    } catch (err) {
      // WhatsApp "same as phone" sends the phone, so show its error on Phone.
      const field = err.field === 'whatsapp' && form.whatsappSame ? 'phone' : err.field;
      if (field) setErrors({ [field]: err.message });
      else setProblem(err.message);
      setSaving(false);
    }
  }

  const title = isNew ? 'Add academy' : 'Edit academy';

  if (created) {
    return (
      <>
        <PageHeader title="Academy added" />
        <div className="flex max-w-2xl flex-col gap-6">
          <LoginCreated academy={created.academy} login={created.login} />
          <div className="flex gap-3">
            <Button onClick={() => navigate('/academies')}>Back to academies</Button>
            <Button
              variant="secondary"
              onClick={() => {
                setCreated(null);
                setForm(EMPTY);
                setPlan(emptyPlan(packages));
              }}
            >
              Add another
            </Button>
          </div>
        </div>
      </>
    );
  }

  if (!form || (isNew && !packages)) {
    return (
      <>
        <PageHeader title={title} />
        {problem ? (
          <Alert tone="danger" title={problem} />
        ) : (
          <p className="text-sm text-secondary" role="status">
            Loading…
          </p>
        )}
      </>
    );
  }

  const noPackageReady = isNew && !packages.some(isReady);

  return (
    <>
      <PageHeader
        title={title}
        subtitle={
          isNew
            ? 'Add the academy, then mark its first payment as paid to start its plan and login.'
            : `Contact details for ${form.name}. Limits change from the academy's page, with a reason.`
        }
      />
      <form onSubmit={save} noValidate className="flex max-w-3xl flex-col gap-6">
        {problem && <Alert tone="danger" title={problem} />}

        <Section title="Academy">
          <TextField
            label="Academy name"
            value={form.name}
            onChange={set('name')}
            error={errors.name}
            maxLength={80}
          />
          <TextField
            label="Description (optional)"
            value={form.description}
            onChange={set('description')}
            error={errors.description}
            maxLength={300}
            placeholder="Abacus classes for kids since 2015"
          />
          <LogoPicker value={form.logo} onChange={(logo) => setForm({ ...form, logo })} error={errors.logo} />
        </Section>

        <Section title="Contact">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Owner's name"
              value={form.ownerName}
              onChange={set('ownerName')}
              error={errors.ownerName}
              maxLength={80}
              autoComplete="off"
            />
            <TextField
              label="Email"
              type="email"
              value={form.email}
              onChange={set('email')}
              error={errors.email}
              hint={isNew ? 'This becomes the academy’s login.' : undefined}
              autoComplete="off"
            />
            <TextField
              label="Mobile number"
              type="tel"
              inputMode="tel"
              value={form.phone}
              onChange={set('phone')}
              error={errors.phone}
              placeholder="98765 43210"
              autoComplete="off"
            />
            <div className="flex flex-col gap-2">
              {form.whatsappSame ? (
                <p className="text-sm font-medium text-primary">WhatsApp</p>
              ) : (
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
            label="Address (optional)"
            value={form.address}
            onChange={set('address')}
            error={errors.address}
            maxLength={300}
          />
        </Section>

        {isNew && (
          <Section title="First payment">
            <fieldset className="flex flex-wrap gap-6">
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
                <Link to="/packages" className="font-semibold text-brand underline">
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
                The academy is added without a plan or login. Mark it as paid from the Academies table when
                the money comes in.
              </p>
            )}
          </Section>
        )}

        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={() => navigate('/academies')}>
            Cancel
          </Button>
          <Button type="submit" busy={saving}>
            {isNew ? 'Add academy' : 'Save changes'}
          </Button>
        </div>
      </form>
    </>
  );
}
