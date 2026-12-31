// AOS26: one helper for every call to the API.
//
// It adds the API address, sends the login cookie, and turns the shared
// error format { error: { code, message, field } } into an ApiError, so
// screens can simply show error.message (and highlight error.field).

import { ApiError, sendRequest } from './request.js';

export { ApiError };

const BASE = import.meta.env.VITE_API_URL || '';

export const LOGGED_OUT_EVENT = 'aos26:logged-out';
const LOGGED_IN_EVENT = 'aos26:logged-in';

/** The login code says it here, so what waited for the login goes on. */
export const loggedInAgain = () => window.dispatchEvent(new Event(LOGGED_IN_EVENT));

/** Shows the login over the page, and waits until the owner has used it. */
function loginAgain() {
  const again = new Promise((resolve) => {
    window.addEventListener(LOGGED_IN_EVENT, resolve, { once: true });
  });
  window.dispatchEvent(new Event(LOGGED_OUT_EVENT));
  return again;
}

export async function api(path, { method, body } = {}) {
  const otherwise = 'Something went wrong.';
  const res = await sendRequest(BASE, path, { method, body, otherwise, loginAgain });
  return res.json().catch(() => null);
}

/**
 * Downloads a file from the API (the Export CSV buttons). It goes through
 * fetch, not a plain link, so the login cookie is sent the same way as for
 * every other call, even when the API is on another address.
 */
export async function download(path, filename) {
  const res = await sendRequest(BASE, path, { otherwise: 'Download failed.', loginAgain });
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
