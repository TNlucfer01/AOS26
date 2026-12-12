// AOS26: Add student / Edit student. A new student gets a login at once; it is
// shown once here and sent by email and/or WhatsApp if ticked. When the level
// changes, the owner can add a note; it goes into the level history.
import { useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { Select } from '../../../components/ui/Select.jsx';
import { TextField } from '../../../components/ui/TextField.jsx';
import { SendByField } from '../../../components/SendByField.jsx';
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
  const [levelNote, setLevelNote] = useState('');
  const [sendBy, setSendBy] = useState(['email']);
  const [errors, setErrors] = useState({});
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [login, setLogin] = useState(null);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const levelChanged = student && form.level !== String(student.level);

  async function save(e) {
    e.preventDefault();
    const found = {};
    if (!student && !form.academyId) found.academyId = 'Choose an academy.';
    if (!form.name.trim()) found.name = "Enter the student's name.";
    if (!form.parentPhone.trim()) found.parentPhone = "Enter the parent's phone number.";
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
          body: { ...body, levelNote: levelChanged ? levelNote : undefined },
        });
        onSaved(d.student);
      } else {
        const d = await api('/api/owner/students', {
          method: 'POST',
          body: { ...body, academyId: Number(form.academyId), sendBy },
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
            label="Father's name (optional)"
            value={form.fatherName}
            onChange={set('fatherName')}
            error={errors.fatherName}
            maxLength={80}
          />
          <TextField
            label="Mother's name (optional)"
            value={form.motherName}
            onChange={set('motherName')}
            error={errors.motherName}
            maxLength={80}
          />
          <TextField
            label="Parent contact"
            inputMode="tel"
            value={form.parentPhone}
            onChange={set('parentPhone')}
            error={errors.parentPhone}
            hint="10-digit mobile"
          />
          <TextField
            label="WhatsApp (optional)"
            inputMode="tel"
            value={form.whatsapp}
            onChange={set('whatsapp')}
            error={errors.whatsapp}
          />
          <TextField
            label="Email (optional)"
            type="email"
            className="sm:col-span-2"
            value={form.email}
            onChange={set('email')}
            error={errors.email}
          />
        </div>
        {levelChanged && (
          <TextField
            label="Why the level changed (optional)"
            value={levelNote}
            onChange={(e) => setLevelNote(e.target.value)}
            maxLength={300}
            hint="Kept in the student's level history."
          />
        )}
        {!student && <SendByField value={sendBy} onChange={setSendBy} />}
      </form>
    </Dialog>
  );
}
