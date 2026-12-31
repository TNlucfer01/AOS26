// AOS26: one helper for every call to the API.
//
// It adds the API address, sends the login cookie, and turns the shared
// error format { error: { code, message, field } } into an ApiError, so
// screens can simply show error.message (and highlight error.field).

import { ApiError, sendRequest } from './request.js';

export { ApiError };

const BASE = import.meta.env.VITE_API_URL || '';

export const LOGGED_OUT_EVENT = 'aos26:logged-out';

/** Tells the login code (context/AuthContext.jsx) to show the login page. */
const onLoggedOut = () => window.dispatchEvent(new Event(LOGGED_OUT_EVENT));

export async function api(path, { method, body } = {}) {
  const otherwise = 'Something went wrong.';
  const res = await sendRequest(BASE, path, { method, body, otherwise, onLoggedOut });
  return res.json().catch(() => null);
}

/**
 * Downloads a file from the API (the Export CSV buttons). It goes through
 * fetch, not a plain link, so the login cookie is sent the same way as for
 * every other call, even when the API is on another address.
 */
export async function download(path, filename) {
  const res = await sendRequest(BASE, path, { otherwise: 'Download failed.', onLoggedOut });
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
