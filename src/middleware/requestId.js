const crypto = require('crypto');
const env = require('../config/env');

/**
 * Attaches a unique requestId (honouring incoming X-Request-Id when present)
 * to req and X-Request-Id response header, and emits structured JSON logs
 * on response completion (suppressed during test runs).
 */
function requestIdMiddleware(req, res, next) {
  const incomingId = req.get('x-request-id');
  const requestId =
    typeof incomingId === 'string' && incomingId.trim().length > 0 && incomingId.trim().length <= 64
      ? incomingId.trim()
      : crypto.randomUUID();

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  if (!env.IS_TEST) {
    const startNs = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      const logEntry = {
        level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
        requestId,
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
        actor: req.user ? `${req.user.role}:${req.user.name}` : 'anonymous',
        timestamp: new Date().toISOString(),
      };
      console.log(JSON.stringify(logEntry));
    });
  }

  next();
}

module.exports = requestIdMiddleware;
