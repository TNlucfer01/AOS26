import { formatPaise, GST_PERCENT } from '../lib/money.js';

export function GstPriceBreakdown({ totalPaise, basePaise, gstPaise }) {
  const hasBreakdown =
    basePaise !== null &&
    basePaise !== undefined &&
    gstPaise !== null &&
    gstPaise !== undefined;
  const hasTotal = totalPaise !== null && totalPaise !== undefined;

  return (
    <span className="tabular-nums">
      {hasTotal ? (
        <strong className="block font-semibold text-primary">{formatPaise(totalPaise)}</strong>
      ) : (
        <span className="block text-primary">{formatPaise(totalPaise)}</span>
      )}
      {hasBreakdown && (
        <span className="block text-xs text-secondary">
          {formatPaise(basePaise)} base + {formatPaise(gstPaise)} GST ({GST_PERCENT}%)
        </span>
      )}
    </span>
  );
}
