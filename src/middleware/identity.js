const authService = require('../services/authService');
const { HTTP_STATUS, ERROR_CODES } = require('../config/constants');
const AppError = require('../utils/AppError');

/**
 * Sanitizes redirect targets so only internal relative paths (e.g. /tickets)
 * are accepted, preventing open-redirect vulnerabilities.
 * @param {string} target
 * @param {string} [fallback='/tickets']
 * @returns {string}
 */
function getSafeRedirectPath(target, fallback = '/tickets') {
  if (typeof target !== 'string') {
    return fallback;
  }
  const trimmed = target.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }
  if (trimmed === '/login' || trimmed === '/register' || trimmed.startsWith('/api/')) {
    return fallback;
  }
  return trimmed;
}

/**
 * Sets strict no-store cache headers on authenticated responses so sensitive
 * pages cannot be served from browser cache after logout.
 * @param {import('express').Response} res
 */
function applyNoCacheHeaders(res) {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    Pragma: 'no-cache',
    Expires: '0',
  });
}

/**
 * Resolves the authenticated user purely from the verified server-side session.
 * Completely ignores any client-supplied x-user-name or x-user-role headers.
 * Populates req.user = { id, name, email, role, isManager }.
 */
async function identityMiddleware(req, res, next) {
  applyNoCacheHeaders(res);

  try {
    if (!req.session || !req.session.userId) {
      return next(
        new AppError(
          HTTP_STATUS.UNAUTHORIZED,
          ERROR_CODES.UNAUTHORIZED,
          'Authentication required. Please sign in.'
        )
      );
    }

    const user = await authService.getActiveSessionUser(req.session.userId);
    if (!user) {
      req.session.destroy(() => {});
      return next(
        new AppError(
          HTTP_STATUS.UNAUTHORIZED,
          ERROR_CODES.UNAUTHORIZED,
          'Session is invalid or has expired. Please sign in again.'
        )
      );
    }

    req.user = Object.freeze({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      isManager: Boolean(user.isManager),
    });
    res.locals.currentUser = req.user;
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Page-route authentication guard for EJS views.
 * Redirects unauthenticated browsers to /login while setting no-store headers
 * so protected views are never replayed from cache after logout.
 */
async function requirePageAuth(req, res, next) {
  applyNoCacheHeaders(res);

  try {
    if (!req.session || !req.session.userId) {
      const nextUrl = getSafeRedirectPath(req.originalUrl, '/tickets');
      const loginUrl =
        nextUrl && nextUrl !== '/tickets'
          ? `/login?next=${encodeURIComponent(nextUrl)}`
          : '/login';
      return res.redirect(loginUrl);
    }

    const user = await authService.getActiveSessionUser(req.session.userId);
    if (!user) {
      req.session.destroy(() => {});
      return res.redirect('/login');
    }

    req.user = Object.freeze({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      isManager: Boolean(user.isManager),
    });
    res.locals.currentUser = req.user;
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Redirects already-authenticated users away from /login or /register to their workspace.
 */
async function redirectIfAuthenticated(req, res, next) {
  applyNoCacheHeaders(res);
  try {
    if (req.session && req.session.userId) {
      const user = await authService.getActiveSessionUser(req.session.userId);
      if (user) {
        const defaultHome = user.isManager ? '/dashboard' : '/tickets';
        const target = getSafeRedirectPath(req.query && req.query.next, defaultHome);
        return res.redirect(target);
      }
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = identityMiddleware;
module.exports.requirePageAuth = requirePageAuth;
module.exports.redirectIfAuthenticated = redirectIfAuthenticated;
module.exports.getSafeRedirectPath = getSafeRedirectPath;
module.exports.applyNoCacheHeaders = applyNoCacheHeaders;
