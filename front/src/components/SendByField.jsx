// AOS26: "Send the login by" (Figma: email, WhatsApp or both). Leaving both
// unticked means the login is only shown on screen.
import { Checkbox } from './ui/Checkbox.jsx';

export function SendByField({ value, onChange, legend = 'Send the login by' }) {
  const toggle = (channel) => (e) =>
    onChange(e.target.checked ? [...value, channel] : value.filter((c) => c !== channel));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-primary">{legend}</legend>
      <div className="flex flex-wrap gap-6">
        <Checkbox label="Email" checked={value.includes('email')} onChange={toggle('email')} />
        <Checkbox label="WhatsApp" checked={value.includes('whatsapp')} onChange={toggle('whatsapp')} />
      </div>
      <p className="text-xs text-secondary">Untick both to only show it on screen.</p>
    </fieldset>
  );
}
