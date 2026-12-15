const env = require('../config/env');
const { ERROR_CODES, HTTP_STATUS } = require('../config/constants');
const AppError = require('../utils/AppError');

/**
 * Formats all error responses into the standard { error: { code, message, details } } payload.
 * @param {string} code - Error code identifier.
 * @param {string} message - Error summary.
 * @param {unknown} [details=null] - Additional error details.
 * @returns {{ error: { code: string, message: string, details: unknown } }}
 */
function buildErrorResponse(code, message, details = null) {
  return {
    error: {
      code,
      message,
      details,
    },
  };
}

/**
 * Catch-all 404 middleware for unmatched routes.
 */
function notFoundHandler(req, res, next) {
  next(
    new AppError(
      HTTP_STATUS.NOT_FOUND,
      ERROR_CODES.NOT_FOUND,
      `Route not found: ${req.method} ${req.originalUrl}`
    )
  );
}

/**
 * Maps known framework/Mongoose errors to clean operational status codes and messages.
 * @param {Error} err - Thrown error instance.
 * @returns {{ statusCode: number, code: string, message: string, details: unknown } | null}
 */
function mapKnownError(err) {
  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
      details: err.details,
    };
  }

  if (err.type === 'entity.parse.failed' && err instanceof SyntaxError) {
    return {
      statusCode: HTTP_STATUS.BAD_REQUEST,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'Malformed JSON request body',
      details: null,
    };
  }

  if (err.type === 'entity.too.large') {
    return {
      statusCode: HTTP_STATUS.BAD_REQUEST,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'Request payload exceeds allowed size limit',
      details: null,
    };
  }

  if (err.name === 'ValidationError' && err.errors) {
    const details = Object.values(err.errors).map((item) => ({
      field: item.path,
      message: item.message,
    }));
    return {
      statusCode: HTTP_STATUS.BAD_REQUEST,
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Validation failed',
      details,
    };
  }

  if (err.name === 'CastError') {
    return {
      statusCode: HTTP_STATUS.BAD_REQUEST,
      code: ERROR_CODES.BAD_REQUEST,
      message: `Invalid value for ${err.path}`,
      details: null,
    };
  }

  if (err.code === 11000) {
    return {
      statusCode: HTTP_STATUS.CONFLICT,
      code: ERROR_CODES.CONFLICT,
      message: 'Duplicate resource conflict',
      details: err.keyValue || null,
    };
  }

  return null;
}

/**
 * Centralised Express error-handling middleware.
 * Never leaks stack traces or internal error messages in production.
 */
function errorHandler(err, req, res, _next) {
  const mapped = mapKnownError(err);

  if (mapped) {
    return res
      .status(mapped.statusCode)
      .json(buildErrorResponse(mapped.code, mapped.message, mapped.details));
  }

  if (!env.IS_TEST) {
    console.error(
      JSON.stringify({
        level: 'error',
        requestId: req.requestId || null,
        method: req.method,
        path: req.originalUrl,
        message: err.message,
        stack: env.IS_PRODUCTION ? undefined : err.stack,
        timestamp: new Date().toISOString(),
      })
    );
  }

  const isProd = process.env.NODE_ENV === 'production' || env.IS_PRODUCTION;
  const message = isProd ? 'An unexpected internal server error occurred' : err.message || 'Internal server error';
  const details = isProd ? null : { name: err.name || 'Error' };

  return res
    .status(HTTP_STATUS.INTERNAL_SERVER_ERROR)
    .json(buildErrorResponse(ERROR_CODES.INTERNAL_ERROR, message, details));
}

module.exports = {
  buildErrorResponse,
  notFoundHandler,
  errorHandler,
};
