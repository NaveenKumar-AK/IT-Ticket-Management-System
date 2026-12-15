const { ROLES } = require('./constants');

const ACTIONS = Object.freeze({
  RAISE: 'raise',
  VIEW: 'view',
  COMMENT: 'comment',
  TRANSFER: 'transfer',
  CHANGE_STATUS: 'change-status',
  SET_PRIORITY: 'set-priority',
  DASHBOARD: 'dashboard',
});

/**
 * Role-based permissions matrix mapping each domain action to its allowed roles
 * and whether manager status (isManager: true) is required.
 */
const PERMISSIONS = Object.freeze({
  [ACTIONS.RAISE]: Object.freeze({
    roles: Object.freeze([ROLES.EMPLOYEE, ROLES.TECHNICIAN]),
    managerOnly: false,
    description: 'Raise a new helpdesk ticket (auto-assigned round-robin)',
  }),
  [ACTIONS.VIEW]: Object.freeze({
    roles: Object.freeze([ROLES.EMPLOYEE, ROLES.TECHNICIAN]),
    managerOnly: false,
    description: 'IT Manager sees all tickets; technicians see assigned/own tickets; employees see only tickets they raised',
  }),
  [ACTIONS.COMMENT]: Object.freeze({
    roles: Object.freeze([ROLES.EMPLOYEE, ROLES.TECHNICIAN]),
    managerOnly: false,
    description: 'Add a comment to a permitted ticket (own ticket for employee; assigned/own for technician; any for manager)',
  }),
  [ACTIONS.TRANSFER]: Object.freeze({
    roles: Object.freeze([ROLES.TECHNICIAN]),
    managerOnly: false,
    description: 'Transfer an open ticket to another technician with a required note (current assignee or manager)',
  }),
  [ACTIONS.CHANGE_STATUS]: Object.freeze({
    roles: Object.freeze([ROLES.EMPLOYEE, ROLES.TECHNICIAN]),
    managerOnly: false,
    description: 'Assignee/manager may advance or resolve tickets; employees may only reopen Resolved tickets',
  }),
  [ACTIONS.SET_PRIORITY]: Object.freeze({
    roles: Object.freeze([ROLES.TECHNICIAN]),
    managerOnly: false,
    description: 'Set or update technician-assessed ticket priority',
  }),
  [ACTIONS.DASHBOARD]: Object.freeze({
    roles: Object.freeze([ROLES.TECHNICIAN]),
    managerOnly: true,
    description: 'Access manager analytics dashboard and team aggregations',
  }),
});

/**
 * Pure helper evaluating whether a req.user identity is permitted to perform an action.
 * @param {{ name: string, role: string, isManager: boolean } | null | undefined} user
 * @param {string} action - Action key from ACTIONS.
 * @returns {boolean}
 */
function hasPermission(user, action) {
  const rule = PERMISSIONS[action];
  if (!user || !rule) {
    return false;
  }
  if (!rule.roles.includes(user.role)) {
    return false;
  }
  if (rule.managerOnly && !user.isManager) {
    return false;
  }
  return true;
}

module.exports = {
  ACTIONS,
  PERMISSIONS,
  hasPermission,
};
