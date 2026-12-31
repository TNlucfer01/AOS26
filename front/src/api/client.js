// AOS26: one helper for every call to the API.
//
// It adds the API address, sends the login cookie, and turns the shared
// error format { error: { code, message, field } } into an ApiError, so
// screens can simply show error.message (and highlight error.field).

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

export class ApiError extends Error {
  constructor(status, { code, message, field, ...details }) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field ?? null;
    this.details = details; // extra facts, e.g. lockedUntil on a locked login
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      credentials: 'include', // send the httpOnly login cookie
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, { code: 'OFFLINE', message: "Can't reach the server. Check your internet." });
  }

  const data = await res.json().catch(() => null);
  if (res.status === 401 && !path.startsWith('/api/owner/auth/')) {
    // The login ended while working (expired, or the password was changed
    // elsewhere). The server did nothing, so once the owner has logged in over
    // the page (RequireOwner.jsx), the same call is made again.
    await loginAgain();
    return api(path, { method, body });
  }
  if (!res.ok) {
    throw new ApiError(res.status, data?.error ?? { code: 'SERVER_ERROR', message: 'Something went wrong.' });
  }
  return data;
}

/**
 * Downloads a file from the API (the Export CSV buttons). It goes through
 * fetch, not a plain link, so the login cookie is sent the same way as for
 * every other call, even when the API is on another address.
 */
export async function download(path, filename) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, { credentials: 'include' });
  } catch {
    throw new ApiError(0, { code: 'OFFLINE', message: "Can't reach the server. Check your internet." });
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.error ?? { code: 'SERVER_ERROR', message: 'Download failed.' });
  }
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
