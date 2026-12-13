// AOS26: a Razorpay payment link for a waiting payment. The owner copies
// the link and sends it to the academy. When the academy pays, Razorpay
// tells the API (webhook) and the payment is applied by itself.
// Needs RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET on the server; until then the
// API says so and the owner can mark it paid by hand instead.
import { useEffect, useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { api } from '../../../api/client.js';
import { formatPaise } from '../../../lib/money.js';

export function RazorpayLinkDialog({ payment, onClose, onDone }) {
  const [url, setUrl] = useState(payment.razorpayLinkUrl);
  const [problem, setProblem] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (payment.razorpayLinkUrl) return undefined;
    let current = true;
    api(`/api/owner/payments/${payment.id}/razorpay-link`, { method: 'POST' })
      .then((d) => {
        if (!current) return;
        setUrl(d.payment.razorpayLinkUrl);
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

  return (
    <Dialog
      open
      title="Razorpay payment link"
      onClose={onClose}
      actions={<Button onClick={onClose}>Done</Button>}
    >
      <div className="flex flex-col gap-4">
        <div>
          <p>
            {payment.academyName} · {payment.description} ·{' '}
            <span className="font-semibold text-primary tabular-nums">
              {formatPaise(payment.amountPaise)}
            </span>
          </p>
          {payment.baseAmountPaise !== null && payment.gstPaise !== null && (
            <p className="mt-1 text-xs text-secondary tabular-nums">
              Base: {formatPaise(payment.baseAmountPaise)} + 18% GST ({formatPaise(payment.gstPaise)})
            </p>
          )}
        </div>
        {problem && <Alert tone="danger" title={problem} />}
        {!problem && !url && <p role="status">Making the link…</p>}
        {url && (
          <>
            <div className="flex items-center gap-3">
              <code className="flex-1 truncate rounded-sm bg-subtle px-3 py-2 font-mono text-sm text-primary select-all">
                {url}
              </code>
              <Button variant="secondary" icon={copied ? 'check' : 'copy'} onClick={copy}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p className="text-sm text-secondary">
              Send this link to the academy. When they pay, the payment is marked paid and applied by itself.
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
}
