// AOS26: a Razorpay payment link for a waiting payment (ADR AOS26-0002).
// Abacus Online emails the link to the academy as soon as it is made, and
// "Send again" emails it once more. The owner can also copy it and share
// it another way. When the academy pays, Razorpay tells the API (webhook)
// and the payment is applied by itself.
// Needs RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET on the server; until then the
// API says so and the owner can mark it paid by hand instead.
import { useEffect, useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { GstPriceBreakdown } from '../../../components/GstPriceBreakdown.jsx';
import { api } from '../../../api/client.js';

/** What the API said about the link email, as a line for the owner. */
export function EmailResult({ email }) {
  if (!email) return null;
  if (email.status === 'sent') return <Alert tone="success" title={`Emailed to ${email.to}.`} />;
  if (email.status === 'skipped') {
    return (
      <Alert tone="warning" title="Not emailed: this academy has no email saved. Copy the link instead." />
    );
  }
  return (
    <Alert tone="warning" title="The email didn’t go. Copy the link and send it another way.">
      {email.error}
    </Alert>
  );
}

export function RazorpayLinkDialog({ payment, email: emailAtStart = null, onClose, onDone }) {
  const [url, setUrl] = useState(payment.razorpayLinkUrl);
  const [email, setEmail] = useState(emailAtStart);
  const [problem, setProblem] = useState(null);
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (payment.razorpayLinkUrl) return undefined;
    let current = true;
    api(`/api/owner/payments/${payment.id}/razorpay-link`, { method: 'POST' })
      .then((d) => {
        if (!current) return;
        setUrl(d.payment.razorpayLinkUrl);
        setEmail(d.email);
        onDone(d.payment);
      })
      .catch((err) => current && setProblem(err.message));
    return () => {
      current = false;
    };
    // Make the link once when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // The link is on screen to select by hand.
    }
  }

  async function sendAgain() {
    setSending(true);
    setProblem(null);
    try {
      const d = await api(`/api/owner/payments/${payment.id}/send-link`, { method: 'POST' });
      setEmail(d.email);
    } catch (err) {
      setProblem(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog
      open
      title="Razorpay payment link"
      onClose={onClose}
      actions={
        <>
          {url && (
            <Button variant="secondary" busy={sending} busyLabel="Sending…" onClick={sendAgain}>
              Send again
            </Button>
          )}
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div>
          <p>
            {payment.academyName} · {payment.description}
          </p>
          <GstPriceBreakdown
            totalPaise={payment.amountPaise}
            basePaise={payment.baseAmountPaise}
            gstPaise={payment.gstPaise}
          />
        </div>
        {problem && <Alert tone="danger" title={problem} />}
        {!problem && !url && <p role="status">Making the link…</p>}
        {url && (
          <>
            <EmailResult email={email} />
            <div className="flex items-center gap-3">
              <code className="flex-1 truncate rounded-sm bg-subtle px-3 py-2 font-mono text-sm text-primary select-all">
                {url}
              </code>
              <Button variant="secondary" icon={copied ? 'check' : 'copy'} onClick={copy}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p className="text-sm text-secondary">
              The link doesn’t expire. When the academy pays, the payment is marked paid and applied by
              itself.
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
}
