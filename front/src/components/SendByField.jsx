// AOS26: "Send the login by" (Figma: email, WhatsApp or both). Leaving both
// unticked means the login is only shown on screen. `emailHint` and
// `whatsappHint` say which address it is, when the same form asks for it.
import { Checkbox } from './ui/Checkbox.jsx';

export function SendByField({ value, onChange, emailHint = '', whatsappHint = '' }) {
  const toggle = (channel) => (e) =>
    onChange(e.target.checked ? [...value, channel] : value.filter((c) => c !== channel));
  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="mb-1 text-sm font-medium text-primary">Send login details by</legend>
      <Checkbox label={`Email${emailHint}`} checked={value.includes('email')} onChange={toggle('email')} />
      <Checkbox
        label={`WhatsApp${whatsappHint}`}
        checked={value.includes('whatsapp')}
        onChange={toggle('whatsapp')}
      />
    </fieldset>
  );
}
