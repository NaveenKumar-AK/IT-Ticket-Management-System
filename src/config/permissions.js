const { ROLES } = require('./constants');

const ACTIONS = Object.freeze({
  RAISE: 'raise',
  VIEW: 'view',
  COMMENT: 'comment',
  SELF_ASSIGN: 'self-assign',
  ASSIGN_OTHERS: 'assign-others',
  REASSIGN: 'reassign',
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
    roles: Object.freeze([ROLES.STAFF, ROLES.TECHNICIAN]),
    managerOnly: false,
    description: 'Raise a new helpdesk ticket',
  }),
  [ACTIONS.VIEW]: Object.freeze({
    roles: Object.freeze([ROLES.STAFF, ROLES.TECHNICIAN]),
    managerOnly: false,
    description: 'View ticket list and ticket details',
  }),
  [ACTIONS.COMMENT]: Object.freeze({
    roles: Object.freeze([ROLES.STAFF, ROLES.TECHNICIAN]),
    managerOnly: false,
    description: 'Add a comment to a ticket',
  }),
  [ACTIONS.SELF_ASSIGN]: Object.freeze({
    roles: Object.freeze([ROLES.TECHNICIAN]),
    managerOnly: false,
    description: 'Assign an unassigned ticket to oneself',
  }),
  [ACTIONS.ASSIGN_OTHERS]: Object.freeze({
    roles: Object.freeze([ROLES.TECHNICIAN]),
    managerOnly: true,
    description: 'Assign an unassigned ticket to any technician',
  }),
  [ACTIONS.REASSIGN]: Object.freeze({
    roles: Object.freeze([ROLES.TECHNICIAN]),
    managerOnly: true,
    description: 'Reassign an already assigned ticket to another technician (reason required)',
  }),
  [ACTIONS.CHANGE_STATUS]: Object.freeze({
    roles: Object.freeze([ROLES.TECHNICIAN]),
    managerOnly: false,
    description: 'Transition ticket status along allowed workflow',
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
