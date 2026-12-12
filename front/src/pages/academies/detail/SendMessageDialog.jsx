// AOS26: "Send message" on the academy's Emails and history tab (Figma S-07 F).
// The owner writes a message and picks email, WhatsApp or both. Each channel
// is logged as its own row, so a failed one can be resent from the table.
// Why the subject only for email: WhatsApp messages have no subject line.
import { useId, useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { Checkbox } from '../../../components/ui/Checkbox.jsx';
import { TextField, FieldMessage, fieldBox } from '../../../components/ui/TextField.jsx';
import { api } from '../../../api/client.js';

const MAX_TEXT = 2000;
const NAMES = { email: 'Email', whatsapp: 'WhatsApp' };

/** One line for the toast, e.g. "Email sent. WhatsApp not sent: …". */
function summary(sent) {
  return sent
    .map((s) =>
      s.status === 'sent' ? `${NAMES[s.channel]} sent.` : `${NAMES[s.channel]} not sent: ${s.error}`,
    )
    .join(' ');
}

export function SendMessageDialog({ open, academyId, onClose, onDone }) {
  const formId = useId();
  const textId = useId();
  const [email, setEmail] = useState(true);
  const [whatsapp, setWhatsapp] = useState(false);
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [errors, setErrors] = useState({});
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);

  function reset() {
    setSubject('');
    setText('');
    setErrors({});
    setProblem(null);
    setSaving(false);
  }

  function close() {
    reset();
    onClose();
  }

  async function send(e) {
    e.preventDefault();
    const channels = [email && 'email', whatsapp && 'whatsapp'].filter(Boolean);
    const found = {};
    if (channels.length === 0) found.channels = 'Choose email, WhatsApp or both.';
    if (email && !subject.trim()) found.subject = 'Type a subject for the email.';
    if (!text.trim()) found.text = 'Type the message.';
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    setProblem(null);
    try {
      const { sent } = await api(`/api/owner/academies/${academyId}/messages`, {
        method: 'POST',
        body: { channels, subject: email ? subject : undefined, text },
      });
      reset();
      onDone(summary(sent));
    } catch (err) {
      if (err.field) setErrors({ [err.field]: err.message });
      else setProblem(err.message);
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      title="Send message"
      onClose={close}
      actions={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form={formId} busy={saving} busyLabel="Sending…">
            Send
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={send} className="flex flex-col gap-4" noValidate>
        {problem && <Alert tone="danger">{problem}</Alert>}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium text-primary">Send by</legend>
          <div className="flex gap-6">
            <Checkbox label="Email" checked={email} onChange={(e) => setEmail(e.target.checked)} />
            <Checkbox label="WhatsApp" checked={whatsapp} onChange={(e) => setWhatsapp(e.target.checked)} />
          </div>
          <FieldMessage error={errors.channels} />
        </fieldset>
        {email && (
          <TextField
            label="Subject"
            value={subject}
            maxLength={150}
            onChange={(e) => setSubject(e.target.value)}
            error={errors.subject}
          />
        )}
        <div className="flex flex-col gap-2">
          <label htmlFor={textId} className="text-sm font-medium text-primary">
            Message
          </label>
          <textarea
            id={textId}
            rows={6}
            value={text}
            maxLength={MAX_TEXT}
            onChange={(e) => setText(e.target.value)}
            aria-invalid={errors.text ? true : undefined}
            className={`${fieldBox} py-2 ${errors.text ? 'border-danger' : 'border-input'}`}
          />
          <FieldMessage
            error={errors.text}
            hint={`${text.length} of ${MAX_TEXT} characters. It goes to the academy's email and WhatsApp number on file.`}
          />
        </div>
      </form>
    </Dialog>
  );
}
