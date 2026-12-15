const {
  STATUSES,
  STATUS_TRANSITIONS,
  ROLES,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../config/constants');
const AppError = require('../utils/AppError');

/**
 * Returns the list of valid next statuses for a given ticket status.
 * @param {string} currentStatus - Current status from STATUSES.
 * @returns {readonly string[]}
 */
function getAllowedNextStatuses(currentStatus) {
  return STATUS_TRANSITIONS[currentStatus] || [];
}

/**
 * Returns true if transitioning from `fromStatus` to `toStatus` is permitted.
 * @param {string} fromStatus
 * @param {string} toStatus
 * @returns {boolean}
 */
function isTransitionAllowed(fromStatus, toStatus) {
  const allowed = getAllowedNextStatuses(fromStatus);
  return allowed.includes(toStatus);
}

/**
 * Asserts that a status transition is allowed by STATUS_TRANSITIONS;
 * throws HTTP 409 Conflict listing allowed next states otherwise.
 * @param {string} fromStatus
 * @param {string} toStatus
 */
function assertTransitionAllowed(fromStatus, toStatus) {
  if (!isTransitionAllowed(fromStatus, toStatus)) {
    const allowed = getAllowedNextStatuses(fromStatus);
    const allowedLabel = allowed.length > 0 ? allowed.join(', ') : 'none';
    throw new AppError(
      HTTP_STATUS.CONFLICT,
      ERROR_CODES.INVALID_TRANSITION,
      `Cannot transition ticket from "${fromStatus}" to "${toStatus}". Allowed next status(es): ${allowedLabel}`,
      {
        from: fromStatus,
        to: toStatus,
        allowed,
      }
    );
  }
}

/**
 * Evaluates whether `actor` is permitted to request `toStatus` on `ticket`.
 * Rules:
 * - Employees may ONLY reopen (toStatus === Reopened).
 * - For all other transitions, only the current assignee or the IT manager may change status.
 * @param {{ assignee: string | null }} ticket
 * @param {string} toStatus
 * @param {{ name: string, role: string, isManager: boolean }} actor
 * @returns {{ allowed: boolean, reason?: string }}
 */
function evaluateStatusPermission(ticket, toStatus, actor) {
  if (!actor || !actor.role) {
    return { allowed: false, reason: 'Authenticated identity is required' };
  }

  if (actor.role === ROLES.EMPLOYEE) {
    if (toStatus === STATUSES.REOPENED) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: 'Employees may only reopen Resolved tickets; only the assigned technician or manager can change status',
    };
  }

  if (actor.role === ROLES.TECHNICIAN) {
    if (toStatus === STATUSES.REOPENED) {
      return { allowed: true };
    }
    const isAssignee = Boolean(ticket && ticket.assignee && ticket.assignee === actor.name);
    if (isAssignee || actor.isManager) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `Only the assigned technician (${(ticket && ticket.assignee) || 'none'}) or the IT manager can change ticket status`,
    };
  }

  return { allowed: false, reason: 'Role is not permitted to change ticket status' };
}

module.exports = {
  getAllowedNextStatuses,
  isTransitionAllowed,
  assertTransitionAllowed,
  evaluateStatusPermission,
};
