// AOS26: Add or edit an add-on (M05), e.g. a top-up of 500 assessment
// credits. Add-ons are never deleted once they exist (D-34): untick
// "Offered" to hide one from new purchases.
import { useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { GstPriceBreakdown } from '../../../components/GstPriceBreakdown.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { TextField } from '../../../components/ui/TextField.jsx';
import { Checkbox } from '../../../components/ui/Checkbox.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { api } from '../../../api/client.js';
import { useFormSubmit } from '../../../lib/useFormSubmit.js';
import {
  gstFromBase,
  inputToPaise,
  inputToWhole,
  paiseToInput,
  withGst,
} from '../../../lib/money.js';

const FORM_ID = 'addon-form';

export function AddonDialog({ addon, onClose, onSaved }) {
  const { errors, setErrors, problem, saving, submit } = useFormSubmit();
  const isNew = !addon;
  const [form, setForm] = useState(() => ({
    name: addon?.name ?? '',
    price: paiseToInput(addon?.pricePaise),
    credits: addon ? String(addon.extraCredits) : '',
    students: addon ? String(addon.extraStudents) : '0',
    offered: addon?.isOffered ?? true,
  }));

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const parsedPrice = inputToPaise(form.price);
  const priceHint =
    parsedPrice !== null ? (
      <GstPriceBreakdown
        totalPaise={withGst(parsedPrice)}
        basePaise={parsedPrice}
        gstPaise={gstFromBase(parsedPrice)}
      />
    ) : (
      "Enter the one-time base price before 18% GST. This add-on ends with the academy's current plan."
    );

  async function save(e) {
    e.preventDefault();
    const body = {
      name: form.name.trim(),
      pricePaise: inputToPaise(form.price),
      extraCredits: form.credits.trim() === '' ? 0 : inputToWhole(form.credits),
      extraStudents: form.students.trim() === '' ? 0 : inputToWhole(form.students),
      isOffered: form.offered,
    };
    const found = {};
    if (!body.name) found.name = 'Enter a name.';
    if (body.pricePaise === null) found.pricePaise = 'Enter a price in rupees, like 499.';
    if (body.extraCredits === null) found.extraCredits = 'Enter a whole number.';
    if (body.extraStudents === null) found.extraStudents = 'Enter a whole number.';
    if (!found.extraCredits && !found.extraStudents && !body.extraCredits && !body.extraStudents) {
      found.extraCredits = 'An add-on must give extra credits or extra students.';
    }
    setErrors(found);
    if (Object.keys(found).length) return;

    await submit(async () => {
      const result = isNew
        ? await api('/api/owner/addons', { method: 'POST', body })
        : await api(`/api/owner/addons/${addon.id}`, { method: 'PUT', body });
      onSaved(result.addon, isNew);
    });
  }

  return (
    <Dialog
      open
      title={isNew ? 'Add add-on' : `Edit ${addon.name}`}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} busy={saving}>
            {isNew ? 'Add add-on' : 'Save add-on'}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
        {problem && <Alert tone="danger" title={problem} />}
        <TextField
          label="Name"
          value={form.name}
          onChange={set('name')}
          error={errors.name}
          maxLength={40}
          placeholder="500 extra credits"
        />
        <TextField
          label="Base price (₹)"
          inputMode="decimal"
          value={form.price}
          onChange={set('price')}
          error={errors.pricePaise}
          hint={priceHint}
        />
        <TextField
          label="Extra assessment credits"
          inputMode="numeric"
          value={form.credits}
          onChange={set('credits')}
          error={errors.extraCredits}
        />
        <TextField
          label="Extra students"
          inputMode="numeric"
          value={form.students}
          onChange={set('students')}
          error={errors.extraStudents}
        />
        <Checkbox
          label="Offered to academies"
          checked={form.offered}
          onChange={(e) => setForm({ ...form, offered: e.target.checked })}
        />
      </form>
    </Dialog>
  );
}
