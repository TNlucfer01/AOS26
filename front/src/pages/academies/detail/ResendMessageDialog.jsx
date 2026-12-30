// AOS26: resend a failed email message with an optional recipient email edit.
// Updating the recipient edits only this message log entry; the academy and
// student profile emails stay unchanged.
import { useState } from 'react';
import { FormDialog } from '../../../components/FormDialog.jsx';
import { TextField } from '../../../components/ui/TextField.jsx';
import { api } from '../../../api/client.js';
import { useFormSubmit } from '../../../lib/useFormSubmit.js';

export function ResendMessageDialog({ message, onClose, onDone }) {
  const [recipient, setRecipient] = useState(message.recipient ?? '');
  const { errors, setErrors, problem, saving, submit } = useFormSubmit();

  async function send() {
    const trimmed = recipient.trim();
    if (!trimmed) {
      setErrors({ recipient: 'Email is required.' });
      return;
    }
    if (trimmed.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setErrors({ recipient: 'Enter an email like name@example.com.' });
      return;
    }

    await submit(async () => {
      const { sent } = await api(`/api/owner/messages/${message.id}/resend`, {
        method: 'POST',
        body: { recipient: trimmed },
      });
      onDone(sent);
    });
  }

  return (
    <FormDialog
      title="Resend email"
      onClose={onClose}
      label="Resend"
      saving={saving}
      busyLabel="Sending…"
      problem={problem}
      onSubmit={send}
    >
      {message.subject && (
        <p className="text-sm text-primary">
          <span className="font-medium">Subject:</span> {message.subject}
        </p>
      )}
      <TextField
        label="Recipient email"
        type="email"
        value={recipient}
        onChange={(e) => setRecipient(e.target.value)}
        error={errors.recipient}
        hint="Changes only this message's recipient. Academy and student profile emails stay unchanged."
      />
    </FormDialog>
  );
}
