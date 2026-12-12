// AOS26: dates shown the Indian way ("11 Mar 2027"), in India's time zone,
// whatever the computer's own setting is.

const day = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

/** "2027-03-11T13:20:17Z" -> "11 Mar 2027". Empty -> "". */
export function formatDate(value) {
  return value ? day.format(new Date(value)) : '';
}

const dayTime = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

/** "2027-03-11T13:20:17Z" -> "11 Mar 2027, 6:50 pm". Empty -> "". */
export function formatDateTime(value) {
  return value ? dayTime.format(new Date(value)) : '';
}

/** Today in India as YYYY-MM-DD, for a date box. */
export function todayInIndia() {
  return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * How far away a plan end is, in whole days: "in 3 days", "today",
 * "2 days ago". Rounded so it doesn't flicker during the day.
 */
export function daysFromNow(value) {
  const days = Math.ceil((new Date(value).getTime() - Date.now()) / (24 * 60 * 60 * 1000));
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days > 0) return `in ${days} days`;
  return days === -1 ? '1 day ago' : `${-days} days ago`;
}

/** The date a plan of `months` would end if it started today: "11 Mar 2027". */
export function planEndFromToday(months) {
  const end = new Date();
  end.setMonth(end.getMonth() + months);
  return formatDate(end);
}
