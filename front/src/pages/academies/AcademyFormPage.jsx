// AOS26: Edit academy (M04): the contact details only. Limits change with a reason
// on the academy's page, so every change is logged. Adding an academy is
// AddAcademyDialog.jsx, on the Academies page.
import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TextField } from '../../components/ui/TextField.jsx';
import { Checkbox } from '../../components/ui/Checkbox.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { useLeaveGuard } from '../../components/useLeaveGuard.jsx';
import { api } from '../../api/client.js';
import { academyErrorField, academyToBody } from './academyForm.js';
import { useApi, useFillOnce } from '../../lib/useApi.js';
import { useFormSubmit } from '../../lib/useFormSubmit.js';
import { useShowRefusal } from '../../lib/useShowRefusal.js';
import { LogoPicker } from '../../components/LogoPicker.jsx';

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
  const { id } = useParams();
  const navigate = useNavigate();

  const [form, setForm] = useState(null);
  const { errors, setErrors, problem, setProblem, saving, submit } = useFormSubmit({
    mapField: form ? academyErrorField(form) : undefined,
  });
  const guard = useLeaveGuard();
  const formRef = useRef(null);
  const pressed = useShowRefusal(formRef, saving);
  const { data, error, reload } = useApi(`/api/owner/academies/${id}`);
  useFillOnce(data, () => setForm(fromAcademy(data.academy)));

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function save(e) {
    e.preventDefault();
    pressed();
    const [body, found] = academyToBody(form, { withPlan: false });
    setErrors(found);
    setProblem(null);
    if (Object.keys(found).length) return;

    const { ok, value } = await submit(() => api(`/api/owner/academies/${id}`, { method: 'PUT', body }));
    if (!ok) return;
    guard.saved();
    navigate(`/academies/${id}`, { state: { saved: `${value.academy.name} saved.` } });
  }

  if (!form) {
    return (
      <>
        <PageHeader title="Edit academy" />
        {error ? (
          <LoadFailed what="the academy" error={error} onRetry={reload} />
        ) : (
          <Loading what="the form" />
        )}
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Edit academy"
        subtitle={`Contact details for ${form.name}. Limits change from the academy's page, with a reason.`}
      />
      <form
        ref={formRef}
        onInput={guard.changed}
        onSubmit={save}
        noValidate
        className="flex max-w-3xl flex-col gap-6"
      >
        {problem && (
          <div data-refusal>
            <Alert tone="danger" title={problem} />
          </div>
        )}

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
          <LogoPicker
            value={form.logo}
            onChange={(logo) => {
              guard.changed(); // Remove is a button, so the form hears nothing
              setForm({ ...form, logo });
            }}
            error={errors.logo}
          />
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

        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={() => navigate(`/academies/${id}`)}>
            Cancel
          </Button>
          <Button type="submit" busy={saving}>
            Save changes
          </Button>
        </div>
      </form>
      {guard.question}
    </>
  );
}
