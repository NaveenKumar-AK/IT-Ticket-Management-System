const { z } = require('zod');
const {
  CATEGORIES,
  URGENCY_LEVELS,
  PRIORITY_LEVELS,
  STATUS_LIST,
  TECHNICIAN_NAMES,
  UNASSIGNED_FILTER,
  PAGE_SIZE,
  MAX_PAGE_SIZE,
  SORT_OPTIONS,
  SORT_OPTION_LIST,
  TRANSFER_NOTE,
  FIELD_LIMITS,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../config/constants');
const env = require('../config/env');
const { sanitizeInput } = require('../utils/sanitize');
const AppError = require('../utils/AppError');

/**
 * Converts empty strings in URL query parameters to undefined so optional filters
 * do not fail enum/number checks when left blank by forms.
 * @param {import('zod').ZodType} schema
 * @returns {import('zod').ZodType}
 */
function optionalQueryParam(schema) {
  return z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    schema.optional()
  );
}

const createTicketSchema = z.object({
  requesterName: z
    .string({ error: 'Requester name must be a string' })
    .trim()
    .max(
      FIELD_LIMITS.USER_NAME_MAX,
      `Requester name cannot exceed ${FIELD_LIMITS.USER_NAME_MAX} characters`
    )
    .optional(),
  category: z.enum(CATEGORIES, {
    error: `Category must be one of: ${CATEGORIES.join(', ')}`,
  }),
  title: z
    .string({ error: 'Title is required' })
    .trim()
    .min(1, 'Title is required')
    .max(
      FIELD_LIMITS.TITLE_MAX,
      `Title cannot exceed ${FIELD_LIMITS.TITLE_MAX} characters`
    ),
  description: z
    .string({ error: 'Description must be a string' })
    .trim()
    .max(
      FIELD_LIMITS.DESCRIPTION_MAX,
      `Description cannot exceed ${FIELD_LIMITS.DESCRIPTION_MAX} characters`
    )
    .optional()
    .default(''),
  claimedUrgency: z
    .enum(URGENCY_LEVELS, {
      error: `Claimed urgency must be one of: ${URGENCY_LEVELS.join(', ')}`,
    })
    .optional()
    .default('Medium'),
});

const transferTicketSchema = z.object({
  toTechnician: z.enum(TECHNICIAN_NAMES, {
    error: `Target technician must be one of: ${TECHNICIAN_NAMES.join(', ')}`,
  }),
  note: z
    .string({ error: 'Transfer note is required' })
    .trim()
    .min(
      TRANSFER_NOTE.MIN,
      `Transfer note must be at least ${TRANSFER_NOTE.MIN} characters`
    )
    .max(
      TRANSFER_NOTE.MAX,
      `Transfer note cannot exceed ${TRANSFER_NOTE.MAX} characters`
    ),
});

const changeStatusSchema = z.object({
  status: z.enum(STATUS_LIST, {
    error: `Status must be one of: ${STATUS_LIST.join(', ')}`,
  }),
  resolutionNote: z
    .string({ error: 'Resolution note must be a string' })
    .trim()
    .max(
      FIELD_LIMITS.NOTES_MAX,
      `Resolution note cannot exceed ${FIELD_LIMITS.NOTES_MAX} characters`
    )
    .optional(),
  reason: z
    .string({ error: 'Reason must be a string' })
    .trim()
    .max(
      FIELD_LIMITS.NOTES_MAX,
      `Reason cannot exceed ${FIELD_LIMITS.NOTES_MAX} characters`
    )
    .optional(),
});

const setPrioritySchema = z.object({
  priority: z.enum(PRIORITY_LEVELS, {
    error: `Priority must be one of: ${PRIORITY_LEVELS.join(', ')}`,
  }),
});

const addCommentSchema = z.object({
  text: z
    .string({ error: 'Comment text is required' })
    .trim()
    .min(FIELD_LIMITS.COMMENT_MIN, 'Comment text cannot be empty')
    .max(
      FIELD_LIMITS.COMMENT_MAX,
      `Comment text cannot exceed ${FIELD_LIMITS.COMMENT_MAX} characters`
    ),
});

const ALLOWED_ASSIGNEE_FILTERS = [...TECHNICIAN_NAMES, UNASSIGNED_FILTER];

const listTicketsQuerySchema = z.object({
  status: optionalQueryParam(
    z.enum(STATUS_LIST, {
      error: `Status filter must be one of: ${STATUS_LIST.join(', ')}`,
    })
  ),
  assignee: optionalQueryParam(
    z.enum(ALLOWED_ASSIGNEE_FILTERS, {
      error: `Assignee filter must be "${UNASSIGNED_FILTER}" or one of: ${TECHNICIAN_NAMES.join(', ')}`,
    })
  ),
  q: optionalQueryParam(
    z
      .string({ error: 'Search query must be a string' })
      .trim()
      .max(FIELD_LIMITS.TITLE_MAX, `Search query cannot exceed ${FIELD_LIMITS.TITLE_MAX} characters`)
  ),
  page: z.preprocess(
    (val) => (val === '' || val === undefined ? 1 : val),
    z.coerce
      .number({ error: 'Page must be a positive integer' })
      .int('Page must be an integer')
      .min(1, 'Page must be at least 1')
  ),
  limit: z.preprocess(
    (val) => (val === '' || val === undefined ? PAGE_SIZE : val),
    z.coerce
      .number({ error: 'Limit must be an integer' })
      .int('Limit must be an integer')
      .min(1, 'Limit must be at least 1')
      .max(MAX_PAGE_SIZE, `Limit cannot exceed ${MAX_PAGE_SIZE}`)
  ),
  sort: z.preprocess(
    (val) => (val === '' || val === undefined ? SORT_OPTIONS.DEFAULT : val),
    z.enum(SORT_OPTION_LIST, {
      error: `Sort must be one of: ${SORT_OPTION_LIST.join(', ')}`,
    })
  ),
});

const dashboardQuerySchema = z.object({
  thresholdDays: z.preprocess(
    (val) => (val === '' || val === undefined ? env.AGEING_THRESHOLD_DAYS : val),
    z.coerce
      .number({ error: 'thresholdDays must be a whole number between 1 and 60' })
      .int('thresholdDays must be a whole number')
      .min(1, 'thresholdDays must be at least 1')
      .max(60, 'thresholdDays cannot exceed 60')
  ),
});

/**
 * Sanitises req[target] against NoSQL operator injection and HTML/script injection,
 * validates against a Zod schema (stripping unknown fields), and forwards
 * field-level errors in the standard AppError format.
 * @param {import('zod').ZodType} schema - Zod schema to validate against.
 * @param {'body'|'query'|'params'} [target='body'] - Request property to validate.
 * @returns {Function} Express middleware.
 */
function validate(schema, target = 'body') {
  return function validateMiddleware(req, _res, next) {
    const raw = req[target] === undefined ? {} : req[target];
    const sanitized = sanitizeInput(raw);
    const parsed = schema.safeParse(sanitized);

    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        field: issue.path.length > 0 ? issue.path.join('.') : target,
        message: issue.message,
      }));

      return next(
        new AppError(
          HTTP_STATUS.BAD_REQUEST,
          ERROR_CODES.VALIDATION_ERROR,
          'Validation failed',
          details
        )
      );
    }

    req[target] = parsed.data;
    return next();
  };
}

module.exports = {
  validate,
  createTicketSchema,
  transferTicketSchema,
  changeStatusSchema,
  setPrioritySchema,
  addCommentSchema,
  listTicketsQuerySchema,
  dashboardQuerySchema,
};
