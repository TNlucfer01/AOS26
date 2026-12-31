// AOS26: what a payment recorded by hand can be for (D-25). Pure, so it is
// tested without a browser; the dialog is RecordPaymentDialog.jsx.
import { formatPaise } from '../../../lib/money.js';

/**
 * What the money can be for: the academy's waiting payments, and a new add-on
 * while the server lets it buy one (academy.actions.buyAddon, D-70).
 * @returns {{ value: string, label: string, basePaise?: number, gstPaise?: number, totalPaise?: number }[]}
 */
export function paysForChoices({ payments, addons, buyAddon }) {
  return [
    { value: '', label: 'Choose…' },
    ...payments
      .filter((x) => x.status === 'pending')
      .map((x) => ({
        value: `payment:${x.id}`,
        label: `Waiting: ${x.description} · ${formatPaise(x.amountPaise)}`,
        basePaise: x.baseAmountPaise,
        gstPaise: x.gstPaise,
        totalPaise: x.amountPaise,
      })),
    ...addons
      .filter((a) => a.isOffered && buyAddon.ok)
      .map((a) => ({
        value: `addon:${a.id}`,
        label: `New add-on: ${a.name} · ${formatPaise(a.priceWithGstPaise)} (incl. 18% GST)`,
      })),
  ];
}
