// AOS26: mark paid, Razorpay link, cancel and details of a payment, the same
// on the Payments page, an academy's Payments tab and the Dashboard (card 28).
//
//   const { start, dialogs } = usePaymentActions({ say: setToast });
//   <PaymentsTable payments={data.payments} onAction={start} /> … {dialogs}
import { useState } from 'react';
import { pageChanged } from '../../../lib/pageChange.js';
import { CancelPaymentDialog } from './CancelPaymentDialog.jsx';
import { MarkPaymentPaidDialog } from './MarkPaymentPaidDialog.jsx';
import { PaymentDetailDialog } from './PaymentDetailDialog.jsx';
import { RazorpayLinkDialog } from './RazorpayLinkDialog.jsx';
import { PAYMENT_DONE } from './paymentActions.js';

/**
 * @param {object} options
 * @param {(message: string) => void} options.say shows the page's toast
 * @returns {{ start: (kind: string, payment: object) => void, dialogs: import('react').ReactNode }}
 */
export function usePaymentActions({ say }) {
  const [open, setOpen] = useState(null); // { kind, payment }
  const close = () => setOpen(null);
  const settled = () => {
    close();
    say(PAYMENT_DONE[open.kind]);
    pageChanged();
  };
  const payment = open?.payment;
  // Without a "done", the server may still have found the payment paid on Razorpay.
  const closeAndReload = () => {
    close();
    pageChanged();
  };
  // Opening the details asks Razorpay, so a waiting payment can turn out paid.
  const closeDetails = (status) => {
    close();
    if (!status || status === payment.status) return;
    pageChanged();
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
        {/* The link stays on screen to copy, so only the page behind it loads again. A
            refusal, such as "no longer waiting", loads it again on closing. */}
        {open?.kind === 'link' && (
          <RazorpayLinkDialog payment={payment} onClose={closeAndReload} onDone={pageChanged} />
        )}
        {open?.kind === 'details' && <PaymentDetailDialog paymentId={payment.id} onClose={closeDetails} />}
      </>
    ),
  };
}
