// AOS26: shows a new academy's login once, after its first payment is
// marked as paid. The password is never shown again (only its hash is
// stored), so the owner copies it here.
import { useState } from 'react';
import { Alert } from '../../../components/ui/Alert.jsx';
import { Button } from '../../../components/ui/Button.jsx';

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

export function LoginCreated({ academy, login }) {
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="success" title={`${academy.name} is active.`}>
        Its plan has started and its login is ready.
      </Alert>
      <div className="flex flex-col gap-3">
        <CopyRow label="Login" value={login.username} />
        <CopyRow label="Password" value={login.password} />
      </div>
      <p className="text-sm text-secondary">
        {login.emailed
          ? `We emailed this login to ${academy.email}. `
          : 'Email sending isn’t set up yet, so please send this login to the academy yourself. '}
        This password is shown only once.
      </p>
    </div>
  );
}
