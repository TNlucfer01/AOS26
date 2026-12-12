// AOS26: Add student / Edit student. Every field is required (owner's rule,
// 12 Dec). A new student gets a login at once; it is shown once here but NOT
// sent: the owner sends it later with "Send login". (The level history
// section was removed, owner's ask 12 Dec.)
import { useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { Select } from '../../../components/ui/Select.jsx';
import { TextField } from '../../../components/ui/TextField.jsx';
import { LoginShown } from '../../../components/LoginShown.jsx';
import { api } from '../../../api/client.js';
import { LEVEL_OPTIONS } from '../../../lib/levels.js';

const EMPTY = {
  academyId: '',
  name: '',
  fatherName: '',
  motherName: '',
  parentPhone: '',
  whatsapp: '',
  email: '',
  level: '',
};

// Letters, spaces and . ' - only (so "R. K. Priya" is fine, "Priya123" is not).
const NAME = /^[\p{L}][\p{L} .'-]*$/u;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function checkName(found, key, value, words) {
  if (!value.trim()) found[key] = `Enter the ${words}.`;
  else if (!NAME.test(value.trim())) found[key] = "Use letters only (spaces and . ' - are fine).";
}

// An Indian mobile: exactly 10 digits, starting 6, 7, 8 or 9.
function checkPhone(found, key, value) {
  if (!value) found[key] = 'Enter a 10-digit mobile number.';
  else if (!/^[6-9]\d{9}$/.test(value)) found[key] = 'Enter a 10-digit mobile number starting 6, 7, 8 or 9.';
}

function fromStudent(s) {
  return {
    academyId: String(s.academyId),
    name: s.name,
    fatherName: s.fatherName ?? '',
    motherName: s.motherName ?? '',
    parentPhone: s.parentPhone ?? '',
    whatsapp: s.whatsapp ?? '',
    email: s.email ?? '',
    level: String(s.level),
  };
}

/**
 * student: the one being edited, or null to add.
 * academies: [{id, name}] to pick from when adding; academyId fixes it
 * (the academy's own Students tab).
 */
export function StudentDialog({ student, academies, academyId, onClose, onSaved }) {
  const [form, setForm] = useState(() =>
    student ? fromStudent(student) : { ...EMPTY, academyId: academyId ? String(academyId) : '' },
  );
  const [errors, setErrors] = useState({});
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [login, setLogin] = useState(null);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  // Phone boxes keep digits only, and never more than 10.
  const setPhone = (key) => (e) => setForm({ ...form, [key]: e.target.value.replace(/\D/g, '').slice(0, 10) });

  async function save(e) {
    e.preventDefault();
    const found = {};
    if (!student && !form.academyId) found.academyId = 'Choose an academy.';
    checkName(found, 'name', form.name, "student's name");
    checkName(found, 'fatherName', form.fatherName, "father's name");
    checkName(found, 'motherName', form.motherName, "mother's name");
    checkPhone(found, 'parentPhone', form.parentPhone);
    checkPhone(found, 'whatsapp', form.whatsapp);
    if (!form.email.trim()) found.email = 'Enter an email.';
    else if (!EMAIL.test(form.email.trim())) found.email = 'Enter an email like name@example.com.';
    if (form.level === '') found.level = 'Choose a level.';
    setErrors(found);
    if (Object.keys(found).length) return;

    const body = {
      name: form.name,
      fatherName: form.fatherName,
      motherName: form.motherName,
      parentPhone: form.parentPhone,
      whatsapp: form.whatsapp,
      email: form.email,
      level: Number(form.level),
    };
    setSaving(true);
    setProblem(null);
    try {
      if (student) {
        const d = await api(`/api/owner/students/${student.id}`, {
          method: 'PUT',
          body,
        });
        onSaved(d.student);
      } else {
        const d = await api('/api/owner/students', {
          method: 'POST',
          body: { ...body, academyId: Number(form.academyId) },
        });
        onSaved(d.student, { keepOpen: true });
        setLogin({ ...d.login, name: d.student.name });
      }
    } catch (err) {
      if (err.field) setErrors({ [err.field]: err.message });
      else setProblem(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (login) {
    return (
      <Dialog
        open
        title={`${login.name} is added`}
        onClose={onClose}
        actions={<Button onClick={onClose}>Done</Button>}
      >
        <LoginShown login={login} />
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      title={student ? `Edit ${student.name}` : 'Add student'}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="student-form" busy={saving}>
            {student ? 'Save changes' : 'Add student'}
          </Button>
        </>
      }
    >
      <form id="student-form" onSubmit={save} noValidate className="flex flex-col gap-4">
        {problem && <Alert tone="danger" title={problem} />}
        {!student && !academyId && (
          <Select
            label="Academy"
            value={form.academyId}
            onChange={set('academyId')}
            error={errors.academyId}
            options={[
              { value: '', label: 'Choose…' },
              ...(academies ?? []).map((a) => ({ value: String(a.id), label: a.name })),
            ]}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Student's name"
            value={form.name}
            onChange={set('name')}
            error={errors.name}
            maxLength={80}
          />
          <Select
            label="Level"
            value={form.level}
            onChange={set('level')}
            error={errors.level}
            options={[{ value: '', label: 'Choose…' }, ...LEVEL_OPTIONS]}
          />
          <TextField
            label="Father's name"
            value={form.fatherName}
            onChange={set('fatherName')}
            error={errors.fatherName}
            maxLength={80}
          />
          <TextField
            label="Mother's name"
            value={form.motherName}
            onChange={set('motherName')}
            error={errors.motherName}
            maxLength={80}
          />
          <TextField
            label="Parent contact"
            inputMode="tel"
            value={form.parentPhone}
            onChange={setPhone('parentPhone')}
            maxLength={10}
            error={errors.parentPhone}
            hint="10-digit mobile"
          />
          <TextField
            label="WhatsApp"
            inputMode="tel"
            value={form.whatsapp}
            onChange={setPhone('whatsapp')}
            maxLength={10}
            hint="10-digit mobile"
            error={errors.whatsapp}
          />
          <TextField
            label="Email"
            type="email"
            className="sm:col-span-2"
            value={form.email}
            onChange={set('email')}
            error={errors.email}
          />
        </div>
        {!student && (
          <p className="text-xs text-secondary">
            The login is made now but not sent. Send it later with Send login.
          </p>
        )}
      </form>
    </Dialog>
  );
}
