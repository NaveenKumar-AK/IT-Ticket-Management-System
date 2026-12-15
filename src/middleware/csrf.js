const crypto = require('crypto');
const { HTTP_STATUS, ERROR_CODES } = require('../config/constants');
const AppError = require('../utils/AppError');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Ensures the active session holds a CSRF synchronizer token and exposes it
 * to EJS templates via res.locals.csrfToken.
 */
function attachCsrfToken(req, res, next) {
  if (req.session) {
    if (!req.session.csrfToken) {
      req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    }
    res.locals.csrfToken = req.session.csrfToken;
  } else {
    res.locals.csrfToken = '';
  }
  next();
}

/**
 * Rotates the CSRF token on the current session (e.g. after login/registration).
 * @param {import('express').Request} req
 * @returns {string} Newly generated CSRF token.
 */
function rotateCsrfToken(req) {
  const nextToken = crypto.randomBytes(32).toString('hex');
  if (req.session) {
    req.session.csrfToken = nextToken;
  }
  return nextToken;
}

/**
 * Verifies the X-CSRF-Token header or _csrf body field against the session token
 * using constant-time comparison for all state-changing HTTP methods.
 */
function verifyCsrf(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const sessionToken = req.session && req.session.csrfToken;
  const submittedToken =
    req.get('x-csrf-token') ||
    (req.body && typeof req.body._csrf === 'string' ? req.body._csrf : '');

  if (!sessionToken || !submittedToken || typeof submittedToken !== 'string') {
    return next(
      new AppError(
        HTTP_STATUS.FORBIDDEN,
        ERROR_CODES.CSRF_INVALID,
        'Missing or invalid CSRF token'
      )
    );
  }

  const expectedBuf = Buffer.from(sessionToken, 'utf8');
  const receivedBuf = Buffer.from(submittedToken, 'utf8');

  if (
    expectedBuf.length !== receivedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, receivedBuf)
  ) {
    return next(
      new AppError(
        HTTP_STATUS.FORBIDDEN,
        ERROR_CODES.CSRF_INVALID,
        'Missing or invalid CSRF token'
      )
    );
  }

  return next();
}

module.exports = {
  attachCsrfToken,
  rotateCsrfToken,
  verifyCsrf,
};
