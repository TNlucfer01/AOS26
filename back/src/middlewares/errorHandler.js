// AOS26: turns every error into the shared format from M00 (see
// utils/httpError.js for the shape and the AppError class).

import { AppError } from '../utils/httpError.js';

// Turn any error into the shared format. Express 5 sends errors thrown in
// async routes here automatically, so routes can simply `throw new AppError(...)`.
// eslint-disable-next-line no-unused-vars -- Express needs all 4 arguments to know this is an error handler
export function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    res.locals.errorCode = err.code; // so the request log line says why it failed
    return res.status(err.status).json({
      error: { code: err.code, message: err.message, field: err.field, ...err.details },
    });
  }

  // Bad JSON in the request body.
  if (err.type === 'entity.parse.failed') {
    res.locals.errorCode = 'BAD_JSON';
    return res.status(400).json({
      error: { code: 'BAD_JSON', message: 'The request body is not valid JSON.', field: null },
    });
  }

  // Postgres can't hold a value that was sent: a number too big (22003), one
  // it can't read (22P02, e.g. 1e30) or text with a zero byte (22021). That is
  // a bad request, not our bug.
  if (['22003', '22P02', '22021'].includes(err.code)) {
    res.locals.errorCode = 'INVALID';
    return res.status(400).json({
      error: { code: 'INVALID', message: 'Something you sent is not valid.', field: null },
    });
  }

  // Anything else is a bug: log the details, but never send them to the browser.
  console.error(err);
  res.locals.errorCode = 'SERVER_ERROR';
  return res.status(500).json({
    error: { code: 'SERVER_ERROR', message: 'Something went wrong on our side.', field: null },
  });
}

export function notFound(req, res) {
  res.locals.errorCode = 'NOT_FOUND';
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: `No route for ${req.method} ${req.path}`, field: null },
  });
}
