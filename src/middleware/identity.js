const {
  ROLES,
  ROLE_LIST,
  TECHNICIANS,
  FIELD_LIMITS,
  HEADERS,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../config/constants');
const AppError = require('../utils/AppError');

const TECHNICIAN_BY_NAME = new Map(
  TECHNICIANS.map((tech) => [tech.name, tech])
);

/**
 * Auth-lite middleware reading x-user-name and x-user-role headers.
 * Validates role in {employee, technician}, verifies technician names against the
 * seeded roster, and attaches req.user = { name, role, isManager }.
 * Rejects missing or invalid identities with HTTP 401.
 */
function identityMiddleware(req, res, next) {
  const rawName = req.get(HEADERS.USER_NAME);
  const rawRole = req.get(HEADERS.USER_ROLE);

  const name = typeof rawName === 'string' ? rawName.trim() : '';
  const role = typeof rawRole === 'string' ? rawRole.trim() : '';

  if (!name || !role) {
    return next(
      new AppError(
        HTTP_STATUS.UNAUTHORIZED,
        ERROR_CODES.UNAUTHORIZED,
        `Missing required identity headers (${HEADERS.USER_NAME} and ${HEADERS.USER_ROLE})`
      )
    );
  }

  if (name.length > FIELD_LIMITS.USER_NAME_MAX) {
    return next(
      new AppError(
        HTTP_STATUS.UNAUTHORIZED,
        ERROR_CODES.UNAUTHORIZED,
        `Identity name cannot exceed ${FIELD_LIMITS.USER_NAME_MAX} characters`
      )
    );
  }

  if (!ROLE_LIST.includes(role)) {
    return next(
      new AppError(
        HTTP_STATUS.UNAUTHORIZED,
        ERROR_CODES.UNAUTHORIZED,
        `Invalid user role "${role}". Expected one of: ${ROLE_LIST.join(', ')}`
      )
    );
  }

  if (role === ROLES.TECHNICIAN) {
    const technician = TECHNICIAN_BY_NAME.get(name);
    if (!technician) {
      return next(
        new AppError(
          HTTP_STATUS.UNAUTHORIZED,
          ERROR_CODES.UNAUTHORIZED,
          `Unknown technician identity "${name}"`
        )
      );
    }

    req.user = Object.freeze({
      name: technician.name,
      role: ROLES.TECHNICIAN,
      isManager: Boolean(technician.isManager),
    });
    return next();
  }

  req.user = Object.freeze({
    name,
    role: ROLES.EMPLOYEE,
    isManager: false,
  });

  return next();
}

module.exports = identityMiddleware;
