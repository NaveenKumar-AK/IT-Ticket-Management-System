const authService = require('../services/authService');
const asyncHandler = require('../utils/asyncHandler');
const env = require('../config/env');
const { SESSION, HTTP_STATUS } = require('../config/constants');
const { rotateCsrfToken } = require('../middleware/csrf');
const { getSafeRedirectPath } = require('../middleware/identity');

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
}

function destroySession(req) {
  return new Promise((resolve) => {
    if (!req.session) {
      resolve();
      return;
    }
    req.session.destroy(() => resolve());
  });
}

/**
 * Establishes a freshly regenerated server-side session and rotates the CSRF token.
 * @param {import('express').Request} req
 * @param {object} user
 * @param {boolean} [rememberMe=false]
 * @returns {Promise<string>} New CSRF token.
 */
async function establishAuthenticatedSession(req, user, rememberMe = false) {
  await regenerateSession(req);
  req.session.userId = user.id;
  req.session.cookie.maxAge = rememberMe ? SESSION.REMEMBER_ME_MAX_AGE_MS : null;
  const csrfToken = rotateCsrfToken(req);
  await saveSession(req);
  return csrfToken;
}

const getCsrf = (req, res) => {
  res.status(HTTP_STATUS.OK).json({
    csrfToken: req.session ? req.session.csrfToken : '',
  });
};

const getMe = (req, res) => {
  res.status(HTTP_STATUS.OK).json({ user: req.user });
};

const register = asyncHandler(async (req, res) => {
  const user = await authService.registerEmployee(req.body);
  const csrfToken = await establishAuthenticatedSession(req, user, false);
  res.status(HTTP_STATUS.CREATED).json({
    user,
    csrfToken,
    redirectTo: '/tickets',
  });
});

const login = asyncHandler(async (req, res) => {
  const { email, password, rememberMe } = req.body;
  const user = await authService.authenticateUser({ email, password });
  const csrfToken = await establishAuthenticatedSession(req, user, Boolean(rememberMe));
  const defaultHome = user.isManager ? '/dashboard' : '/tickets';
  const redirectTo = getSafeRedirectPath(req.query && req.query.next, defaultHome);

  res.status(HTTP_STATUS.OK).json({
    user,
    csrfToken,
    redirectTo,
  });
});

const logout = asyncHandler(async (req, res) => {
  await destroySession(req);
  res.clearCookie(SESSION.COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.IS_PRODUCTION,
    path: '/',
  });
  res.status(HTTP_STATUS.OK).json({
    ok: true,
    redirectTo: '/login',
  });
});

const activate = asyncHandler(async (req, res) => {
  const user = await authService.activateInvitedAccount(req.body);
  const csrfToken = await establishAuthenticatedSession(req, user, false);
  const redirectTo = user.isManager ? '/dashboard' : '/tickets';

  res.status(HTTP_STATUS.OK).json({
    user,
    csrfToken,
    redirectTo,
  });
});

const invite = asyncHandler(async (req, res) => {
  const result = await authService.provisionPrivilegedInvite(req.body);
  res.status(HTTP_STATUS.CREATED).json({
    user: result.user,
    activationPath: `/activate?token=${result.inviteToken}`,
    expiresAt: result.expiresAt,
  });
});

module.exports = {
  getCsrf,
  getMe,
  register,
  login,
  logout,
  activate,
  invite,
};
