// AOS26: the shared error format from M00.
//
// Every error the API sends looks the same, so the React app shows errors
// in one way:
//   { "error": { "code": "LIMIT_REACHED", "message": "...", "field": null } }

export class AppError extends Error {
  /**
   * @param {number} status  HTTP status, e.g. 400, 401, 403, 404, 409
   * @param {string} code    Short machine code in CAPS, e.g. "NOT_FOUND"
   * @param {string} message Plain English the owner can read
   * @param {string|null} field  Which form field is wrong, if any
   * @param {object} [details] Extra facts the screen needs, e.g. { lockedUntil }
   */
  constructor(status, code, message, field = null, details = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
    this.details = details;
  }
}
