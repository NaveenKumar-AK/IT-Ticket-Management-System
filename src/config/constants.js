/**
 * Domain constants and configuration values for IT Helpdesk Ticketing.
 * All technicians, categories, statuses, transitions, and limits live here
 * to keep a single MongoDB collection ("tickets") and avoid magic strings.
 */

const CATEGORIES = Object.freeze([
  'Hardware',
  'Software',
  'Network',
  'Email/Accounts',
  'Printer',
  'Access/Permissions',
  'Other',
]);

const URGENCY_LEVELS = Object.freeze(['Low', 'Medium', 'High', 'Critical']);

const PRIORITY_LEVELS = Object.freeze(['Low', 'Medium', 'High', 'Critical']);

const STATUSES = Object.freeze({
  NEW: 'New',
  IN_PROGRESS: 'In Progress',
  RESOLVED: 'Resolved',
  REOPENED: 'Reopened',
});

const STATUS_LIST = Object.freeze(Object.values(STATUSES));

const OPEN_STATUSES = Object.freeze([
  STATUSES.NEW,
  STATUSES.IN_PROGRESS,
  STATUSES.REOPENED,
]);

const HISTORY_TYPES = Object.freeze({
  CREATED: 'created',
  AUTO_ASSIGNED: 'auto_assigned',
  TRANSFERRED: 'transferred',
  STATUS_CHANGED: 'status_changed',
  PRIORITY_CHANGED: 'priority_changed',
  COMMENTED: 'commented',
});

const HISTORY_TYPE_LIST = Object.freeze(Object.values(HISTORY_TYPES));

const ASSIGNMENT_METHODS = Object.freeze({
  ROUND_ROBIN: 'round_robin',
});

const DEFAULT_REQUESTER_NAME = 'Anonymous';

/**
 * Strict server-enforced ticket status transition graph.
 * Any transition outside this map must be rejected with HTTP 409 Conflict.
 */
const STATUS_TRANSITIONS = Object.freeze({
  [STATUSES.NEW]: Object.freeze([STATUSES.IN_PROGRESS]),
  [STATUSES.IN_PROGRESS]: Object.freeze([STATUSES.RESOLVED]),
  [STATUSES.RESOLVED]: Object.freeze([STATUSES.REOPENED]),
  [STATUSES.REOPENED]: Object.freeze([STATUSES.IN_PROGRESS]),
});

const ROLES = Object.freeze({
  EMPLOYEE: 'employee',
  TECHNICIAN: 'technician',
});

const ROLE_LIST = Object.freeze(Object.values(ROLES));

/**
 * Three seeded IT technicians. Exactly one is flagged isManager: true
 * (manager = technician permissions + dashboard access + can transfer any ticket).
 */
const TECHNICIANS = Object.freeze([
  Object.freeze({
    name: 'Alex Rivera',
    roleTitle: 'IT Lead & Manager',
    specialty: 'Infrastructure & Access',
    isManager: true,
  }),
  Object.freeze({
    name: 'Priya Nair',
    roleTitle: 'Systems Engineer',
    specialty: 'Software & Email/Accounts',
    isManager: false,
  }),
  Object.freeze({
    name: 'Marcus Chen',
    roleTitle: 'Support Specialist',
    specialty: 'Hardware, Network & Printers',
    isManager: false,
  }),
]);

const TECHNICIAN_NAMES = Object.freeze(TECHNICIANS.map((tech) => tech.name));

const PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

const SORT_OPTIONS = Object.freeze({
  DEFAULT: 'default',
  NEWEST: 'newest',
  OLDEST: 'oldest',
});

const SORT_OPTION_LIST = Object.freeze(Object.values(SORT_OPTIONS));

const TRANSFER_NOTE = Object.freeze({
  MIN: 10,
  MAX: 500,
});

const FIELD_LIMITS = Object.freeze({
  TITLE_MAX: 100,
  DESCRIPTION_MAX: 2000,
  NOTES_MIN: 10,
  NOTES_MAX: 1000,
  TRANSFER_NOTE_MIN: TRANSFER_NOTE.MIN,
  TRANSFER_NOTE_MAX: TRANSFER_NOTE.MAX,
  COMMENT_MIN: 1,
  COMMENT_MAX: 1000,
  USER_NAME_MAX: 80,
});

const TICKET_NUMBER = Object.freeze({
  PREFIX: 'IT-',
  PAD_LENGTH: 4,
  MAX_RETRIES: 5,
});

const UNASSIGNED_FILTER = 'unassigned';

const HEADERS = Object.freeze({
  USER_NAME: 'x-user-name',
  USER_ROLE: 'x-user-role',
});

const HTTP_STATUS = Object.freeze({
  OK: 200,
  CREATED: 201,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_SERVER_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
});

const ERROR_CODES = Object.freeze({
  BAD_REQUEST: 'BAD_REQUEST',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  INVALID_TRANSITION: 'INVALID_STATUS_TRANSITION',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
});

module.exports = {
  CATEGORIES,
  URGENCY_LEVELS,
  PRIORITY_LEVELS,
  STATUSES,
  STATUS_LIST,
  OPEN_STATUSES,
  STATUS_TRANSITIONS,
  HISTORY_TYPES,
  HISTORY_TYPE_LIST,
  ASSIGNMENT_METHODS,
  DEFAULT_REQUESTER_NAME,
  ROLES,
  ROLE_LIST,
  TECHNICIANS,
  TECHNICIAN_NAMES,
  PAGE_SIZE,
  MAX_PAGE_SIZE,
  SORT_OPTIONS,
  SORT_OPTION_LIST,
  TRANSFER_NOTE,
  FIELD_LIMITS,
  TICKET_NUMBER,
  UNASSIGNED_FILTER,
  HEADERS,
  HTTP_STATUS,
  ERROR_CODES,
};
