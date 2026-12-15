const { HTTP_STATUS, ERROR_CODES } = require('../config/constants');
const { PERMISSIONS } = require('../config/permissions');
const AppError = require('../utils/AppError');

/**
 * Authorization middleware factory.
 * Enforces role membership and optional manager-only restriction against req.user.
 * @param {object} [options]
 * @param {string[]} [options.roles=[]] - Allowed roles (empty allows any authenticated role).
 * @param {boolean} [options.managerOnly=false] - Requires req.user.isManager === true.
 * @returns {Function} Express middleware.
 */
function authorize({ roles = [], managerOnly = false } = {}) {
  return function authorizeMiddleware(req, res, next) {
    if (!req.user) {
      return next(
        new AppError(
          HTTP_STATUS.UNAUTHORIZED,
          ERROR_CODES.UNAUTHORIZED,
          'Authentication identity is required'
        )
      );
    }

    if (roles.length > 0 && !roles.includes(req.user.role)) {
      return next(
        new AppError(
          HTTP_STATUS.FORBIDDEN,
          ERROR_CODES.FORBIDDEN,
          `Role "${req.user.role}" is not permitted to perform this action`
        )
      );
    }

    if (managerOnly && !req.user.isManager) {
      return next(
        new AppError(
          HTTP_STATUS.FORBIDDEN,
          ERROR_CODES.FORBIDDEN,
          'Manager privileges are required to perform this action'
        )
      );
    }

    return next();
  };
}

/**
 * Convenience helper creating an authorize middleware from a permissions matrix key.
 * @param {string} action - Key from config/permissions ACTIONS.
 * @returns {Function} Express middleware.
 */
authorize.forAction = function forAction(action) {
  const rule = PERMISSIONS[action];
  if (!rule) {
    throw new Error(`Unknown permission action: ${action}`);
  }
  return authorize({ roles: rule.roles, managerOnly: rule.managerOnly });
};

module.exports = authorize;
