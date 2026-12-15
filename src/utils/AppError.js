/**
 * Operational application error carrying HTTP status, machine-readable code, and optional details.
 */
class AppError extends Error {
  /**
   * @param {number} statusCode - HTTP status code.
   * @param {string} code - Machine-readable error code from constants.ERROR_CODES.
   * @param {string} message - Human-readable error description.
   * @param {unknown} [details=null] - Optional structured validation or conflict metadata.
   */
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = AppError;
