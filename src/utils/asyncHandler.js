/**
 * Wraps an async Express route handler so rejected promises forward to error middleware.
 * @param {Function} fn - Async Express handler (req, res, next).
 * @returns {Function} Wrapped Express middleware.
 */
function asyncHandler(fn) {
  return function wrappedHandler(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

module.exports = asyncHandler;
