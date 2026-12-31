// AOS26: one request to the API, for api() and download() (api/client.js): what
// is said when the server can't be reached, how its errors are read, and noticing
// that the login has ended. No Vite and no page in here, so it can be tested.

export class ApiError extends Error {
  constructor(status, { code, message, field, ...details }) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field ?? null;
    this.details = details; // extra facts, e.g. lockedUntil on a locked login
  }
}

/**
 * Sends one request with the httpOnly login cookie and gives back the response.
 * Throws an ApiError for anything but success.
 * @param {string} base the API's address, '' for this one
 * @param {string} path
 * @param {object} options
 * @param {string} [options.method]
 * @param {object} [options.body]
 * @param {string} options.otherwise what to say when the error has no words
 * @param {() => Promise<void>} options.loginAgain asks for the login that has ended;
 *   settles once the owner is logged in, and the same request goes again
 */
export async function sendRequest(base, path, { method = 'GET', body, otherwise, loginAgain }) {
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      credentials: 'include',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, { code: 'OFFLINE', message: "Can't reach the server. Check your internet." });
  }
  // The login ended while working (expired, or the password was changed
  // elsewhere). The server did nothing, so the same request can simply go again.
  if (res.status === 401 && !path.startsWith('/api/owner/auth/')) {
    await loginAgain();
    return sendRequest(base, path, { method, body, otherwise, loginAgain });
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.error ?? { code: 'SERVER_ERROR', message: otherwise });
  }
  return res;
}
