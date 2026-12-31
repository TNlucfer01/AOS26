// AOS26: India time (IST, +5:30) in one place. The database and the server
// keep moments in UTC; people here read days and hours in India. Everything
// that turns one into the other asks this module: messages, CSV files, exam
// Slots, reminders and "today". The website has its own copy of the few parts
// it needs in front/src/lib/dates.js. In SQL it is AT TIME ZONE 'Asia/Kolkata'.

const OFFSET = '+05:30'; // India has no summer time, so this never changes
const OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const two = (n) => String(n).padStart(2, '0');

/** A Date whose UTC parts read as the clock on a wall in India. Only for reading parts. */
const wallClock = (value) => new Date(new Date(value).getTime() + OFFSET_MS);

/** The day in India: '2026-12-01'. The same words sort and compare by date. */
export function indiaDay(value) {
  return wallClock(value).toISOString().slice(0, 10);
}

/** Today in India: '2026-12-24'. */
export function todayInIndia() {
  return indiaDay(Date.now());
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Days until a moment, counted by the calendar in India: 0 is today, 1 is
 * tomorrow, -1 was yesterday. So the words always agree with the date beside
 * them. (Days a plan is charged for are another sum: planStore.daysLeft.)
 */
export function daysUntil(value, now = new Date()) {
  return Math.round((Date.parse(indiaDay(value)) - Date.parse(indiaDay(now))) / DAY_MS);
}

/** The same in words, for a day that is still to come: "today", "tomorrow", "in 3 days". */
export function inDaysWords(days) {
  if (days <= 0) return 'today';
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

/** The day and the whole hour (0 to 23) in India. */
export function dateToIstDayHour(value) {
  return { day: indiaDay(value), hour: wallClock(value).getUTCHours() };
}

/** The moment a whole hour starts on a day in India, e.g. ('2026-12-01', 9). */
export function istHourToDate(day, hour) {
  return new Date(`${day}T${two(hour)}:00:00${OFFSET}`);
}

/** "18 Dec 2026". */
export function dayWords(value) {
  const d = wallClock(value);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "18 Dec, 8:00 pm". */
export function dayTimeWords(value) {
  const d = wallClock(value);
  const hour = d.getUTCHours();
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${hour % 12 || 12}:${two(d.getUTCMinutes())} ${hour < 12 ? 'am' : 'pm'}`;
}
