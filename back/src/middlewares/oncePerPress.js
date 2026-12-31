// AOS26: a button of the Academy app that is sent twice counts once.
//
// When no answer comes within a minute (the server was asleep, the phone lost
// its connection) the app can't know whether the press arrived, and the academy
// presses again. The app sends the same X-Press-Key with that second try, and
// gets the first one's answer: the announcement, the student or the draft is
// made once. A refused press (any 4xx or 5xx) is forgotten, so it can be tried
// again. Calls without the header, from an older app, work as before.
//
// The answers are kept in memory, for the minutes in which somebody presses
// again. They can hold a new login, so they are not written to the database.
// With more than one server at once this needs a shared place.

import { academyOf } from './auth.js';

const KEEP_MS = 10 * 60_000;
const presses = new Map(); // academy, address and key -> the promised answer

export function oncePerPress(req, res, next) {
  const key = req.get('X-Press-Key');
  if (req.method !== 'POST' || !key) return next();
  const id = `${academyOf(req)} ${req.path} ${key.slice(0, 100)}`;

  const first = presses.get(id);
  if (first) {
    return first.then(({ status, body }) =>
      body === undefined ? res.status(status).end() : res.status(status).json(body),
    );
  }

  presses.set(id, new Promise((answer) => remember(res, id, answer)));
  return next();
}

/** Hands on what `res` is answered with, also when nobody waits for it any more. */
function remember(res, id, answer) {
  let body;
  const { json, end } = res;
  res.json = function (value) {
    body = value;
    return json.call(this, value);
  };
  res.end = function (...args) {
    const status = res.statusCode;
    answer({ status, body });
    if (status >= 200 && status < 300) setTimeout(() => presses.delete(id), KEEP_MS).unref();
    else presses.delete(id);
    return end.apply(this, args);
  };
}
