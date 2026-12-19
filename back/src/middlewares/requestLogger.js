// AOS26: prints one line per request, so the server log shows what is happening.
//
//   2026-12-19T10:15:02.120Z POST /api/academy/auth/login 401 BAD_LOGIN 38ms guest
//   2026-12-19T10:15:09.844Z GET /api/academy/students 200 12ms academy:7
//
// What it never prints: the query string, the body or headers. They can hold
// passwords, tokens and phone numbers, and server logs are not a safe place for them.

export function requestLogger(req, res, next) {
  const started = process.hrtime.bigint(); // a high-precision clock, for the "ms" part

  // 'finish' fires after the response is sent, when the status code is known.
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const path = req.originalUrl.split('?')[0];
    const code = res.locals.errorCode; // set by errorHandler when the request failed
    const who = req.user ? `${req.user.role}:${req.user.academyId ?? req.user.id}` : 'guest';

    const parts = [new Date().toISOString(), req.method, path, res.statusCode];
    if (code) parts.push(code);
    parts.push(`${ms.toFixed(0)}ms`, who);

    const line = parts.join(' ');
    if (res.statusCode >= 500) console.error(line);
    else if (res.statusCode >= 400) console.warn(line);
    else console.log(line);
  });

  next();
}
