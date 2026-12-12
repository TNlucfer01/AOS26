// AOS26: shows a new login once (academy or student). The password is never
// shown again (only its hash is stored), so the owner copies it here.
// `login.sent` says what happened on each channel. Until the email and
// WhatsApp services are set up on the API, it says plainly that nothing
// really went out.
import { useState } from 'react';
import { Button } from './ui/Button.jsx';

function CopyRow({ label, value }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // Some browsers block copying; the value is on screen to select by hand.
    }
  }
  return (
    <div className="flex items-center gap-3">
      <span className="w-20 text-sm text-secondary">{label}</span>
      <code className="flex-1 rounded-sm bg-subtle px-3 py-2 font-mono text-sm text-primary select-all">
        {value}
      </code>
      <Button
        variant="secondary"
        icon={copied ? 'check' : 'copy'}
        onClick={copy}
        aria-label={`Copy ${label}`}
      >
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}

const CHANNEL = { email: 'Email', whatsapp: 'WhatsApp' };

function sentLine(s) {
  if (s.status === 'sent') return `${CHANNEL[s.channel]}: sent to ${s.to}.`;
  if (s.status === 'skipped')
    return `${CHANNEL[s.channel]}: not sent, no ${s.channel === 'email' ? 'email' : 'number'} saved.`;
  return `${CHANNEL[s.channel]}: not sent. ${s.error ?? ''}`;
}

export function LoginShown({ login }) {
  const sent = login.sent ?? [];
  const nothingWent = !sent.some((s) => s.status === 'sent');
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <CopyRow label="Username" value={login.username} />
        <CopyRow label="Password" value={login.password} />
      </div>
      {sent.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-secondary">
          {sent.map((s) => (
            <li key={s.channel}>{sentLine(s)}</li>
          ))}
        </ul>
      )}
      <p className="text-sm text-secondary">
        {nothingWent ? 'Please pass this login on yourself. ' : ''}This password is shown only once. Any older
        password no longer works.
      </p>
    </div>
  );
}
