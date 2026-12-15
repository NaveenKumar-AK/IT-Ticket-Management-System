const { z } = require('zod');
const {
  CATEGORIES,
  URGENCY_LEVELS,
  TECHNICIAN_NAMES,
  TRANSFER_NOTE,
  FIELD_LIMITS,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../config/constants');
const { sanitizeInput } = require('../utils/sanitize');
const AppError = require('../utils/AppError');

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
};
