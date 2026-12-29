// AOS26: what the revenue chart shows and its time range, for any page that
// has the chart (Payments and the Dashboard):
//
//   const revenue = useRevenue();
//   <RevenueChart {...revenue} />
import { useState } from 'react';
import { useApi } from '../../../lib/useApi.js';

/** @param {string} [academyId] only this academy's payments; empty = every academy */
export function useRevenue(academyId) {
  const [range, setRange] = useState('30d');
  const query = new URLSearchParams({ range });
  if (academyId) query.set('academyId', academyId);
  const { data, error, reload } = useApi(`/api/owner/payments/revenue?${query}`, { keepOld: true });
  return { range, onRangeChange: setRange, data, error, reload };
}
