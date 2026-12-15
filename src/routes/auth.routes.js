const express = require('express');
const rateLimit = require('express-rate-limit');
const env = require('../config/env');
const { ROLES, ERROR_CODES } = require('../config/constants');
const identityMiddleware = require('../middleware/identity');
const authorize = require('../middleware/authorize');
const { verifyCsrf } = require('../middleware/csrf');
const {
  validate,
  registerSchema,
  loginSchema,
  activateAccountSchema,
  inviteTechnicianSchema,
} = require('../middleware/validate');
const { buildErrorResponse } = require('../middleware/errorHandler');
const authController = require('../controllers/authController');

function createAuthRouter({ authRateLimitMax = env.AUTH_RATE_LIMIT_MAX } = {}) {
  const router = express.Router();

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: authRateLimitMax,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res, _next, options) => {
      res
        .status(options.statusCode)
        .json(
          buildErrorResponse(
            ERROR_CODES.RATE_LIMITED,
            'Too many authentication attempts. Please wait and try again.'
          )
        );
    },
  });

  router.get('/csrf', authController.getCsrf);
  router.get('/me', identityMiddleware, authController.getMe);

  router.post(
    '/register',
    authLimiter,
    verifyCsrf,
    validate(registerSchema),
    authController.register
  );

  router.post(
    '/login',
    authLimiter,
    verifyCsrf,
    validate(loginSchema),
    authController.login
  );

  router.post(
    '/logout',
    verifyCsrf,
    authController.logout
  );

  router.post(
    '/activate',
    authLimiter,
    verifyCsrf,
    validate(activateAccountSchema),
    authController.activate
  );

  router.post(
    '/invite',
    identityMiddleware,
    authorize({ roles: [ROLES.TECHNICIAN], managerOnly: true }),
    verifyCsrf,
    validate(inviteTechnicianSchema),
    authController.invite
  );

  return router;
}

module.exports = createAuthRouter();
module.exports.createAuthRouter = createAuthRouter;
