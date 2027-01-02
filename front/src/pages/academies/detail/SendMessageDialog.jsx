// AOS26: "Send message" on the academy's Emails and history tab (Figma S-07 F), and
// "Message" on the Academies page, where it goes to every academy ticked (D-103).
// The owner writes a message and picks email, WhatsApp or both. Each channel
// is logged as its own row, so a failed one can be resent from the table.
// Why the subject only for email: WhatsApp messages have no subject line.
import { useId, useState } from 'react';
import { FormDialog } from '../../../components/FormDialog.jsx';
import { AcademyNames } from '../../../components/RemindAll.jsx';
import { Checkbox } from '../../../components/ui/Checkbox.jsx';
import { TextField, FieldMessage, fieldBox } from '../../../components/ui/TextField.jsx';
import { api } from '../../../api/client.js';
import { sendToAll, sentToAllToast } from '../../../lib/sendToAll.js';
import { sentToast } from '../../../lib/sentToast.js';
import { useFormSubmit } from '../../../lib/useFormSubmit.js';

const MAX_TEXT = 2000;

/** `academies`: who it goes to, each { id, name }. With one, its name isn't shown: it is its own page. */
export function SendMessageDialog({ open, academies, onClose, onDone }) {
  const many = academies.length > 1;
  const { errors, setErrors, problem, setProblem, saving, setSaving, submit } = useFormSubmit();
  const textId = useId();
  const [email, setEmail] = useState(true);
  const [whatsapp, setWhatsapp] = useState(false);
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');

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

  async function send() {
    const channels = [email && 'email', whatsapp && 'whatsapp'].filter(Boolean);
    const found = {};
    if (channels.length === 0) found.channels = 'Choose email, WhatsApp or both.';
    if (email && !subject.trim()) found.subject = 'Type a subject for the email.';
    if (!text.trim()) found.text = 'Type the message.';
    setErrors(found);
    if (Object.keys(found).length) return;

    await submit(async () => {
      const body = { channels, subject: email ? subject : undefined, text };
      const sendOne = async (academy) =>
        (await api(`/api/owner/academies/${academy.id}/messages`, { method: 'POST', body })).sent;
      const toast = many
        ? sentToAllToast(await sendToAll(academies, sendOne))
        : sentToast(await sendOne(academies[0]));
      reset();
      onDone(toast);
    });
  }

  return (
    <FormDialog
      open={open}
      title={many ? `Message ${academies.length} academies` : 'Send message'}
      onClose={close}
      label={many ? 'Send to all' : 'Send'}
      saving={saving}
      busyLabel="Sending…"
      problem={problem}
      onSubmit={send}
    >
      {many && <AcademyNames academies={academies} />}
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
          hint={`${text.length} of ${MAX_TEXT} characters. It goes to ${many ? "each academy's" : "the academy's"} email and WhatsApp number on file.`}
        />
      </div>
    </FormDialog>
  );
}
