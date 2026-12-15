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
  PASSWORD_POLICY,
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

const transferTicketSchema = z
  .object({
    toTechnician: z
      .enum(TECHNICIAN_NAMES, {
        error: `Target technician must be one of: ${TECHNICIAN_NAMES.join(', ')}`,
      })
      .optional(),
    newAssignee: z
      .enum(TECHNICIAN_NAMES, {
        error: `Target technician must be one of: ${TECHNICIAN_NAMES.join(', ')}`,
      })
      .optional(),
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
      )
      .optional(),
    reason: z
      .string({ error: 'Transfer reason is required' })
      .trim()
      .min(
        TRANSFER_NOTE.MIN,
        `Transfer reason must be at least ${TRANSFER_NOTE.MIN} characters`
      )
      .max(
        TRANSFER_NOTE.MAX,
        `Transfer reason cannot exceed ${TRANSFER_NOTE.MAX} characters`
      )
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.toTechnician && !data.newAssignee) {
      ctx.addIssue({
        code: 'custom',
        path: ['toTechnician'],
        message: `Target technician must be one of: ${TECHNICIAN_NAMES.join(', ')}`,
      });
    }
    if (!data.note && !data.reason) {
      ctx.addIssue({
        code: 'custom',
        path: ['note'],
        message: `Transfer note must be at least ${TRANSFER_NOTE.MIN} characters`,
      });
    }
  })
  .transform((data) => ({
    toTechnician: data.toTechnician || data.newAssignee,
    note: data.note || data.reason,
  }));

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

const PASSWORD_COMPLEXITY_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/;

const passwordSchema = z
  .string({ error: 'Password is required' })
  .min(
    PASSWORD_POLICY.MIN_LENGTH,
    `Password must be at least ${PASSWORD_POLICY.MIN_LENGTH} characters`
  )
  .max(
    PASSWORD_POLICY.MAX_LENGTH,
    `Password cannot exceed ${PASSWORD_POLICY.MAX_LENGTH} characters`
  )
  .regex(
    PASSWORD_COMPLEXITY_REGEX,
    'Password must include at least one uppercase letter, one lowercase letter, and one number'
  );

const registerSchema = z
  .object({
    name: z
      .string({ error: 'Full name is required' })
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(
        FIELD_LIMITS.USER_NAME_MAX,
        `Full name cannot exceed ${FIELD_LIMITS.USER_NAME_MAX} characters`
      ),
    email: z
      .string({ error: 'Work email is required' })
      .trim()
      .toLowerCase()
      .max(FIELD_LIMITS.EMAIL_MAX, `Email cannot exceed ${FIELD_LIMITS.EMAIL_MAX} characters`)
      .email('Please provide a valid work email address'),
    password: passwordSchema,
    confirmPassword: z.string({ error: 'Password confirmation is required' }),
    role: z.any().optional(),
    isManager: z.any().optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

const loginSchema = z.object({
  email: z
    .string({ error: 'Email address is required' })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address'),
  password: z
    .string({ error: 'Password is required' })
    .min(1, 'Password is required')
    .max(PASSWORD_POLICY.MAX_LENGTH, 'Invalid password length'),
  rememberMe: z.boolean().optional().default(false),
});

const activateAccountSchema = z
  .object({
    token: z.string({ error: 'Invitation token is required' }).trim().min(10, 'Invalid invitation token'),
    password: passwordSchema,
    confirmPassword: z.string({ error: 'Password confirmation is required' }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

const inviteTechnicianSchema = z.object({
  name: z
    .string({ error: 'Technician name is required' })
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(FIELD_LIMITS.USER_NAME_MAX),
  email: z
    .string({ error: 'Work email is required' })
    .trim()
    .toLowerCase()
    .max(FIELD_LIMITS.EMAIL_MAX)
    .email('Please provide a valid email address'),
  isManager: z.boolean().optional().default(false),
});

const PRESERVED_SECRET_FIELDS = new Set(['password', 'confirmPassword']);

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
    const sanitized = sanitizeInput(raw, { preserveTextKeys: PRESERVED_SECRET_FIELDS });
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
  registerSchema,
  loginSchema,
  activateAccountSchema,
  inviteTechnicianSchema,
};
