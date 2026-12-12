// AOS26: academy logo (Figma: Add/Edit academy). The picture is sent to the
// API as a small data URL. The API takes PNG, JPG or WebP up to 200 KB.
import { useId, useRef, useState } from 'react';
import { Button } from './ui/Button.jsx';
import { FieldMessage } from './ui/TextField.jsx';

const TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX = 200 * 1024;

export function LogoPicker({ value, onChange, error }) {
  const input = useRef(null);
  const id = useId();
  const [problem, setProblem] = useState(null);

  function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!TYPES.includes(file.type)) return setProblem('Choose a PNG, JPG or WebP picture.');
    if (file.size > MAX) return setProblem('The logo must be 200 KB or smaller.');
    setProblem(null);
    const reader = new FileReader();
    reader.onload = () => onChange(reader.result);
    reader.readAsDataURL(file);
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-primary">Logo (optional)</span>
      <div className="flex items-center gap-4">
        <div className="flex size-16 items-center justify-center overflow-hidden rounded-md border border-subtle bg-subtle">
          {value ? (
            <img src={value} alt="Academy logo" className="size-full object-contain" />
          ) : (
            <span className="text-xs text-secondary">No logo</span>
          )}
        </div>
        <input id={id} ref={input} type="file" accept={TYPES.join(',')} className="sr-only" onChange={pick} />
        <Button variant="secondary" icon="upload" onClick={() => input.current?.click()}>
          {value ? 'Change logo' : 'Upload logo'}
        </Button>
        {value && (
          <Button variant="tertiary" onClick={() => onChange(null)}>
            Remove
          </Button>
        )}
      </div>
      <FieldMessage id={`${id}-message`} error={problem ?? error} hint="PNG, JPG or WebP, up to 200 KB." />
    </div>
  );
}
