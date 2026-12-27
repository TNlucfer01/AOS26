// AOS26: what a failed "who am I?" means, without React, so it can be tested.
// Only the server can say that nobody is logged in (401). No answer, or a
// server that is still starting, says nothing about the login.

/** @param {{ status: number }} err the ApiError; status 0 = no answer at all */
export function statusAfter(err) {
  return err.status === 0 || err.status >= 500 ? 'unreachable' : 'out';
}
