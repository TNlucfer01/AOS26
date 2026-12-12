// AOS26: Reset password / Send login (academy or student). Both make a NEW
// password, because the old one is stored only as a hash and can't be read
// back. `path` is the API address that makes it, e.g.
// /api/owner/academies/3/new-login.
import { useState } from 'react';
import { Dialog } from './ui/Dialog.jsx';
import { Button } from './ui/Button.jsx';
import { Alert } from './ui/Alert.jsx';
import { api } from '../api/client.js';
import { SendByField } from './SendByField.jsx';
import { LoginShown } from './LoginShown.jsx';

export function SendLoginDialog({ name, path, onClose }) {
  const [sendBy, setSendBy] = useState(['email']);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState(null);
  const [login, setLogin] = useState(null);

  async function make() {
    setSaving(true);
    setProblem(null);
    try {
      setLogin((await api(path, { method: 'POST', body: { sendBy } })).login);
    } catch (err) {
      setProblem(err.message);
    }
    setSaving(false);
  }

  return (
    <Dialog
      open
      title={login ? `New login for ${name}` : `Send a new login to ${name}?`}
      onClose={onClose}
      actions={
        login ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={make} busy={saving}>
              Make new password
            </Button>
          </>
        )
      }
    >
      {login ? (
        <LoginShown login={login} />
      ) : (
        <div className="flex flex-col gap-4">
          {problem && <Alert tone="danger" title={problem} />}
          <p>A new password is made and the old one stops working at once.</p>
          <SendByField value={sendBy} onChange={setSendBy} />
        </div>
      )}
    </Dialog>
  );
}
