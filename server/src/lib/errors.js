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

// Turn any error into the shared format. Express 5 sends errors thrown in
// async routes here automatically, so routes can simply `throw new AppError(...)`.
// eslint-disable-next-line no-unused-vars -- Express needs all 4 arguments to know this is an error handler
export function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: { code: err.code, message: err.message, field: err.field, ...err.details },
    });
  }

  // Bad JSON in the request body.
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: { code: 'BAD_JSON', message: 'The request body is not valid JSON.', field: null },
    });
  }

  // Anything else is a bug: log the details, but never send them to the browser.
  console.error(err);
  return res.status(500).json({
    error: { code: 'SERVER_ERROR', message: 'Something went wrong on our side.', field: null },
  });
}

export function notFound(req, res) {
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: `No route for ${req.method} ${req.path}`, field: null },
  });
}
