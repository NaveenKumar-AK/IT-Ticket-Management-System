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
 * Four seeded IT staff (3 non-manager technicians + 1 IT manager flagged isManager: true).
 * Manager = technician permissions + dashboard access + full queue visibility + can transfer any ticket.
 */
const TECHNICIANS = Object.freeze([
  Object.freeze({
    name: 'Alex Rivera',
    email: 'alex.rivera@company.com',
    roleTitle: 'IT Lead & Manager',
    specialty: 'Infrastructure & Access',
    isManager: true,
  }),
  Object.freeze({
    name: 'Priya Nair',
    email: 'priya.nair@company.com',
    roleTitle: 'Systems Engineer',
    specialty: 'Software & Email/Accounts',
    isManager: false,
  }),
  Object.freeze({
    name: 'Marcus Chen',
    email: 'marcus.chen@company.com',
    roleTitle: 'Support Specialist',
    specialty: 'Hardware, Network & Printers',
    isManager: false,
  }),
  Object.freeze({
    name: 'Dev Patel',
    email: 'dev.patel@company.com',
    roleTitle: 'Cloud & Network Engineer',
    specialty: 'Access/Permissions, VPN & Hardware',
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

const WORKLOAD_LIMITS = Object.freeze({
  MAX_OPEN_TICKETS_PER_TECHNICIAN: 3,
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
  EMAIL_MAX: 160,
});

const PASSWORD_POLICY = Object.freeze({
  MIN_LENGTH: 8,
  MAX_LENGTH: 128,
});

const USER_STATUSES = Object.freeze({
  ACTIVE: 'active',
  PENDING_ACTIVATION: 'pending_activation',
  DISABLED: 'disabled',
});

const USER_STATUS_LIST = Object.freeze(Object.values(USER_STATUSES));

const SESSION = Object.freeze({
  COOKIE_NAME: 'it_helpdesk.sid',
  COLLECTION_NAME: 'sessions',
  TTL_SECONDS: 14 * 24 * 60 * 60,
  REMEMBER_ME_MAX_AGE_MS: 14 * 24 * 60 * 60 * 1000,
  INVITE_TTL_MS: 48 * 60 * 60 * 1000,
});

const TICKET_NUMBER = Object.freeze({
  PREFIX: 'IT-',
  PAD_LENGTH: 4,
  MAX_RETRIES: 5,
});

const UNASSIGNED_FILTER = 'unassigned';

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
  CSRF_INVALID: 'CSRF_INVALID',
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
  WORKLOAD_LIMITS,
  FIELD_LIMITS,
  PASSWORD_POLICY,
  USER_STATUSES,
  USER_STATUS_LIST,
  SESSION,
  TICKET_NUMBER,
  UNASSIGNED_FILTER,
  HTTP_STATUS,
  ERROR_CODES,
};
