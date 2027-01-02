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

const clock = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

/** "2027-03-11T13:20:17Z" -> "6:50 pm", for something of today. Empty -> "". */
export function formatTime(value) {
  return value ? clock.format(new Date(value)) : '';
}

// The rest of India time for date and time boxes. The server has the same
// rules in back/src/utils/indiaTime.js.

/** The clock on a wall in India: "2027-03-11T18:50:17.000Z". Only for reading parts. */
const wallClock = (value) => new Date(new Date(value).getTime() + 5.5 * 60 * 60 * 1000).toISOString();

/** A moment as a day in India, for a date box: "2027-03-11". Empty -> "". */
export function toDayBox(value) {
  return value ? wallClock(value).slice(0, 10) : '';
}

/** A moment as a time in India, for a time box: "18:50". Empty -> "". */
export function toTimeBox(value) {
  return value ? wallClock(value).slice(11, 16) : '';
}

/** What a date box and a time box say, in India time, as a moment for the server. */
export function fromBoxes(day, time) {
  return new Date(`${day}T${time}:00+05:30`).toISOString();
}

/** Today in India as YYYY-MM-DD, for a date box. */
export function todayInIndia() {
  return toDayBox(Date.now());
}

/** Tomorrow in India, the same way. */
export function tomorrowInIndia() {
  return toDayBox(Date.now() + 24 * 60 * 60 * 1000);
}

/** The day after one in a date box, also as YYYY-MM-DD. Empty -> "". */
export function dayAfter(day) {
  return day ? toDayBox(Date.parse(`${day}T12:00:00+05:30`) + 24 * 60 * 60 * 1000) : '';
}

const dayMonth = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Kolkata',
});

/** "2026-12-05T..." -> "5 Dec", for a chart. Empty -> "". */
export function formatDayMonth(value) {
  return value ? dayMonth.format(new Date(value)) : '';
}

/**
 * How far away a moment is, in days of the calendar in India: "in 3 days",
 * "today", "2 days ago". It always agrees with the date shown beside it.
 */
export function daysFromNow(value, now = Date.now()) {
  const days = Math.round((Date.parse(toDayBox(value)) - Date.parse(toDayBox(now))) / (24 * 60 * 60 * 1000));
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days > 0) return `in ${days} days`;
  return days === -1 ? '1 day ago' : `${-days} days ago`;
}
