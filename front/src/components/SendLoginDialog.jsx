// AOS26: Reset password / Send login (academy or student). Both make a NEW
// password, because the old one is stored only as a hash and can't be read
// back. `path` is the API address that makes it, e.g.
// /api/owner/academies/3/new-login.
import { useState } from 'react';
import { Dialog } from './ui/Dialog.jsx';
import { Button } from './ui/Button.jsx';
import { FormDialog } from './FormDialog.jsx';
import { api } from '../api/client.js';
import { useAuth } from '../context/index.js';
import { useFormSubmit } from '../lib/useFormSubmit.js';
import { SendByField } from './SendByField.jsx';
import { LoginShown } from './LoginShown.jsx';
import { pageChanged } from '../lib/pageChange.js';

export function SendLoginDialog({ name, path, onClose }) {
  const [sendBy, setSendBy] = useState(useAuth().owner.loginChannels);
  const { problem, saving, submit } = useFormSubmit({ mapField: () => null }); // every refusal on top
  const [login, setLogin] = useState(null);

  const make = () =>
    submit(async () => {
      setLogin((await api(path, { method: 'POST', body: { sendBy } })).login);
      pageChanged(); // a list of messages behind this shows it
    });

  if (login) {
    return (
      <Dialog
        open
        title={`New login for ${name}`}
        onClose={onClose}
        actions={<Button onClick={onClose}>Done</Button>}
      >
        <LoginShown login={login} />
      </Dialog>
    );
  }
  return (
    <FormDialog
      title={`Send a new login to ${name}?`}
      label="Make new password"
      saving={saving}
      problem={problem}
      onSubmit={make}
      onClose={onClose}
    >
      <p>A new password is made and the old one stops working at once.</p>
      <SendByField value={sendBy} onChange={setSendBy} />
    </FormDialog>
  );
}
