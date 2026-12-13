// AOS26: S-15 Edit package (M05). Name, price per month, student limit and
// assessment credits per month. Academies already on the package keep the
// price they paid until they renew (D-27), and the dialog says so.
// With pkg = null it is "New package" (owner audit, 12 Dec: packages can be
// added and retired, so there are no longer always exactly 3).
import { useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { TextField } from '../../../components/ui/TextField.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { api } from '../../../api/client.js';
import { formatPaise, inputToPaise, inputToWhole, paiseToInput, withGst } from '../../../lib/money.js';

const FORM_ID = 'package-form';

export function PackageDialog({ pkg, onClose, onSaved }) {
  const [form, setForm] = useState(() =>
    pkg
      ? {
          name: pkg.name,
          price: paiseToInput(pkg.pricePerMonthPaise),
          students: pkg.studentLimit ?? '',
          credits: pkg.creditsPerMonth ?? '',
        }
      : { name: '', price: '', students: '', credits: '' },
  );
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState(null);

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const parsedPrice = inputToPaise(form.price);
  const priceHint =
    parsedPrice !== null
      ? `Before 18% GST. With GST: ${formatPaise(withGst(parsedPrice))} a month.`
      : 'Before 18% GST. A 3-month plan costs 3 times this plus 18% GST.';

  async function save(e) {
    e.preventDefault();
    // Check on this side first, so the person gets every message at once.
    const body = {
      name: form.name.trim(),
      pricePerMonthPaise: inputToPaise(form.price),
      studentLimit: inputToWhole(form.students),
      creditsPerMonth: inputToWhole(form.credits),
    };
    const found = {};
    if (!body.name) found.name = 'Enter a name.';
    if (body.pricePerMonthPaise === null) found.pricePerMonthPaise = 'Enter a price in rupees, like 1999.';
    if (!body.studentLimit) found.studentLimit = 'Enter how many students, 1 or more.';
    if (!body.creditsPerMonth) found.creditsPerMonth = 'Enter how many credits, 1 or more.';
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    setProblem(null);
    try {
      const result = pkg
        ? await api(`/api/owner/packages/${pkg.id}`, { method: 'PUT', body })
        : await api('/api/owner/packages', { method: 'POST', body });
      onSaved(result, !pkg);
    } catch (err) {
      // The server names the field when it can; otherwise show it on top.
      if (err.field) setErrors({ [err.field]: err.message });
      else setProblem(err.message);
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title={pkg ? `Edit ${pkg.name}` : 'New package'}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} busy={saving}>
            {pkg ? 'Save package' : 'Add package'}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
        {problem && <Alert tone="danger" title={problem} />}
        <TextField label="Name" value={form.name} onChange={set('name')} error={errors.name} maxLength={40} />
        <TextField
          label="Price per month (₹)"
          inputMode="decimal"
          value={form.price}
          onChange={set('price')}
          error={errors.pricePerMonthPaise}
          hint={priceHint}
        />
        <TextField
          label="Student limit"
          inputMode="numeric"
          value={form.students}
          onChange={set('students')}
          error={errors.studentLimit}
          hint="How many students an academy can register."
        />
        <TextField
          label="Assessment credits per month"
          inputMode="numeric"
          value={form.credits}
          onChange={set('credits')}
          error={errors.creditsPerMonth}
          hint="1 credit = 1 student taking 1 assessment. A 3-month plan gets 3 times this at the start, and unused credits end with the plan."
        />
        {pkg?.academiesUsing > 0 && (
          <p className="text-sm text-secondary">
            {pkg.academiesUsing === 1 ? '1 academy is' : `${pkg.academiesUsing} academies are`} on this
            package now. They keep the price they paid until they renew.
          </p>
        )}
      </form>
    </Dialog>
  );
}
