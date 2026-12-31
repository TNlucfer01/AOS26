// AOS26: My account (Figma S-20): the owner's own login for this website.
// Two cards, each saved on its own:
//   - Your details: name, email (used to log in and for reset links), phone.
//   - Change password: needs the current one. After a change, this browser
//     stays logged in and every other browser is logged out.
// Why Figma says 8 characters but we ask for 10: the API's rule is 10, and
// the screen must never promise less than the server will accept.
import { useId, useRef, useState } from 'react';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Card } from '../../components/ui/Card.jsx';
import { TextField } from '../../components/ui/TextField.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { useLeaveGuard } from '../../components/useLeaveGuard.jsx';
import { api } from '../../api/client.js';
import { useFormSubmit } from '../../lib/useFormSubmit.js';
import { useAuth } from '../../context/index.js';
import { formatDateTime } from '../../lib/dates.js';
import { checkPhone } from '../../lib/validate.js';

const MIN_PASSWORD = 10;

/** Saves a form and stays on the page; true when it worked. */
function useForm() {
  const form = useFormSubmit();
  async function run(fn) {
    const { ok } = await form.submit(fn);
    if (ok) form.setSaving(false);
    return ok;
  }
  return { ...form, run };
}

function DetailsCard({ owner, setOwner, onTyped, onSaved }) {
  const formId = useId();
  const [name, setName] = useState(owner.name ?? '');
  const [email, setEmail] = useState(owner.email ?? '');
  const [phone, setPhone] = useState(owner.phone ?? '');
  const { errors, setErrors, problem, saving, run } = useForm();

  async function save(e) {
    e.preventDefault();
    const found = {};
    checkPhone(found, 'phone', phone, { required: false });
    if (Object.keys(found).length) {
      setErrors(found);
      return;
    }
    const ok = await run(async () => {
      const res = await api('/api/owner/account', {
        method: 'PUT',
        body: { name, email, phone: phone.trim() || null },
      });
      setOwner({ ...owner, ...res.owner });
    });
    if (ok) onSaved('Your details are saved.');
  }

  const lastLogin = owner.lastLoginAt ? `Last login: ${formatDateTime(owner.lastLoginAt)}. ` : '';

  return (
    <Card title="Your details">
      <form id={formId} onSubmit={save} onInput={onTyped} className="flex flex-col gap-4" noValidate>
        {problem && <Alert tone="danger">{problem}</Alert>}
        <TextField
          label="Name"
          value={name}
          autoComplete="name"
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
        />
        <TextField
          label="Email"
          type="email"
          value={email}
          autoComplete="email"
          onChange={(e) => setEmail(e.target.value)}
          error={errors.email}
          hint="You log in with this email."
        />
        <TextField
          label="Phone (WhatsApp)"
          type="tel"
          value={phone}
          autoComplete="tel"
          placeholder="10-digit mobile number"
          onChange={(e) => setPhone(e.target.value)}
          error={errors.phone}
        />
        <p className="text-xs text-muted">{lastLogin}Password reset links go to this email.</p>
        <div>
          <Button type="submit" busy={saving}>
            Save changes
          </Button>
        </div>
      </form>
    </Card>
  );
}

function PasswordCard({ onTyped, onSaved }) {
  const formId = useId();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const { errors, setErrors, problem, saving, run } = useForm();

  async function save(e) {
    e.preventDefault();
    // Checks the browser can do at once, before asking the server.
    const found = {};
    if (!current) found.currentPassword = 'Enter your current password.';
    if (next.length < MIN_PASSWORD) found.newPassword = `Use at least ${MIN_PASSWORD} characters.`;
    else if (next !== again) found.again = "The two new passwords don't match.";
    if (Object.keys(found).length) {
      setErrors(found);
      return;
    }
    const ok = await run(() =>
      api('/api/owner/account/password', {
        method: 'POST',
        body: { currentPassword: current, newPassword: next },
      }),
    );
    if (ok) {
      setCurrent('');
      setNext('');
      setAgain('');
      onSaved('Password changed. You are logged out on every other browser.');
    }
  }

  return (
    <Card title="Change password">
      <form
        id={formId}
        onSubmit={save}
        // The browser fills in the current password by itself: that isn't typing.
        onInput={(e) => {
          if (e.target.autocomplete === 'new-password') onTyped();
        }}
        className="flex flex-col gap-4"
        noValidate
      >
        {problem && <Alert tone="danger">{problem}</Alert>}
        <TextField
          label="Current password"
          type="password"
          value={current}
          autoComplete="current-password"
          onChange={(e) => setCurrent(e.target.value)}
          error={errors.currentPassword}
        />
        <TextField
          label="New password"
          type="password"
          value={next}
          autoComplete="new-password"
          onChange={(e) => setNext(e.target.value)}
          error={errors.newPassword}
        />
        <TextField
          label="Type the new password again"
          type="password"
          value={again}
          autoComplete="new-password"
          onChange={(e) => setAgain(e.target.value)}
          error={errors.again}
        />
        <p className="text-xs text-muted">
          At least {MIN_PASSWORD} characters. You stay logged in here and are logged out everywhere else.
        </p>
        <div>
          <Button type="submit" icon="lock" busy={saving}>
            Change password
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function AccountPage() {
  const { owner, setOwner } = useAuth();
  const [toast, setToast] = useState(null);
  // Two forms, one question on leaving: it stays until both are saved.
  const guard = useLeaveGuard();
  const typed = useRef(new Set());
  const onTyped = (form) => {
    typed.current.add(form);
    guard.changed();
  };
  const onSaved = (form, words) => {
    typed.current.delete(form);
    if (!typed.current.size) guard.saved();
    setToast(words);
  };

  return (
    <>
      <PageHeader title="My account" subtitle="Your login for the Markitech admin website." />
      <div className="grid max-w-5xl gap-6 lg:grid-cols-2 lg:items-start">
        <DetailsCard
          owner={owner}
          setOwner={setOwner}
          onTyped={() => onTyped('details')}
          onSaved={(words) => onSaved('details', words)}
        />
        <PasswordCard onTyped={() => onTyped('password')} onSaved={(words) => onSaved('password', words)} />
      </div>
      {guard.question}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </>
  );
}
