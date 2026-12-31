// AOS26: mark paid, Razorpay link, cancel and details of a payment, the same
// on the Payments page, an academy's Payments tab and the Dashboard (card 28).
//
//   const { start, dialogs } = usePaymentActions({ reload, onChanged, say: setToast });
//   <PaymentsTable payments={data.payments} onAction={start} /> … {dialogs}
import { useState } from 'react';
import { CancelPaymentDialog } from './CancelPaymentDialog.jsx';
import { MarkPaymentPaidDialog } from './MarkPaymentPaidDialog.jsx';
import { PaymentDetailDialog } from './PaymentDetailDialog.jsx';
import { RazorpayLinkDialog } from './RazorpayLinkDialog.jsx';
import { PAYMENT_DONE } from './paymentActions.js';

/**
 * @param {object} options
 * @param {() => void} options.reload loads the page's payments again
 * @param {() => void} [options.onChanged] the payment is settled, so what is around
 *   the list (the academy, the Dashboard's counts) may be different too
 * @param {(message: string) => void} options.say shows the page's toast
 * @returns {{ start: (kind: string, payment: object) => void, dialogs: import('react').ReactNode }}
 */
export function usePaymentActions({ reload, onChanged, say }) {
  const [open, setOpen] = useState(null); // { kind, payment }
  const close = () => setOpen(null);
  const settled = () => {
    close();
    say(PAYMENT_DONE[open.kind]);
    reload();
    onChanged?.();
  };
  const payment = open?.payment;
  // Without a "done", the server may still have found the payment paid on Razorpay.
  const closeAndReload = () => {
    close();
    reload();
    onChanged?.();
  };
  // Opening the details asks Razorpay, so a waiting payment can turn out paid.
  const closeDetails = (status) => {
    close();
    if (!status || status === payment.status) return;
    reload();
    onChanged?.();
  };

  return {
    start: (kind, of) => setOpen({ kind, payment: of }),
    dialogs: (
      <>
        {open?.kind === 'markPaid' && (
          <MarkPaymentPaidDialog payment={payment} onClose={closeAndReload} onDone={settled} />
        )}
        {open?.kind === 'cancel' && (
          <CancelPaymentDialog payment={payment} onClose={closeAndReload} onDone={settled} />
        )}
        {/* The link stays on screen to copy, so only the list behind it loads again. A
            refusal, such as "no longer waiting", loads it again on closing. */}
        {open?.kind === 'link' && (
          <RazorpayLinkDialog payment={payment} onClose={closeAndReload} onDone={reload} />
        )}
        {open?.kind === 'details' && <PaymentDetailDialog paymentId={payment.id} onClose={closeDetails} />}
      </>
    ),
  };
}
