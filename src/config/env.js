const dotenv = require('dotenv');

dotenv.config({ quiet: true });

const VALID_NODE_ENVS = ['development', 'production', 'test'];

/**
 * Validates whether a string is a valid IANA timezone identifier.
 * @param {string} tz - Timezone string to test.
 * @returns {boolean} True when valid.
 */
function isValidTimeZone(tz) {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Parses and validates environment variables from a plain object.
 * @param {NodeJS.ProcessEnv} rawEnv - Environment dictionary to validate.
 * @returns {Readonly<object>} Validated, frozen configuration object.
 */
function loadEnv(rawEnv = process.env) {
  const errors = [];

  const NODE_ENV = rawEnv.NODE_ENV || 'development';
  if (!VALID_NODE_ENVS.includes(NODE_ENV)) {
    errors.push(`NODE_ENV must be one of: ${VALID_NODE_ENVS.join(', ')}`);
  }

  const rawPort = rawEnv.PORT !== undefined && rawEnv.PORT !== '' ? rawEnv.PORT : '3000';
  const PORT = Number(rawPort);
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    errors.push('PORT must be an integer between 1 and 65535');
  }

  const MONGO_URI =
    rawEnv.MONGO_URI ||
    (NODE_ENV === 'test' ? 'mongodb://127.0.0.1:27017/it_helpdesk_test' : '');
  if (!MONGO_URI || !/^mongodb(\+srv)?:\/\/.+/.test(MONGO_URI)) {
    errors.push('MONGO_URI is required and must be a valid mongodb:// or mongodb+srv:// URI');
  }

  const rawThreshold =
    rawEnv.AGEING_THRESHOLD_DAYS !== undefined && rawEnv.AGEING_THRESHOLD_DAYS !== ''
      ? rawEnv.AGEING_THRESHOLD_DAYS
      : '3';
  const AGEING_THRESHOLD_DAYS = Number(rawThreshold);
  if (!Number.isInteger(AGEING_THRESHOLD_DAYS) || AGEING_THRESHOLD_DAYS < 1) {
    errors.push('AGEING_THRESHOLD_DAYS must be a positive integer');
  }

  const TIMEZONE = rawEnv.TIMEZONE || 'Asia/Kolkata';
  if (!isValidTimeZone(TIMEZONE)) {
    errors.push(`TIMEZONE "${TIMEZONE}" is not a valid IANA timezone`);
  }

  const CORS_ORIGIN = rawEnv.CORS_ORIGIN ? rawEnv.CORS_ORIGIN.trim() : '';

  let TRUST_PROXY = NODE_ENV === 'production' ? 1 : false;
  if (rawEnv.TRUST_PROXY !== undefined && rawEnv.TRUST_PROXY !== '') {
    const rawTrustProxy = String(rawEnv.TRUST_PROXY).trim().toLowerCase();
    if (rawTrustProxy === 'true') {
      TRUST_PROXY = true;
    } else if (rawTrustProxy === 'false') {
      TRUST_PROXY = false;
    } else if (/^\d+$/.test(rawTrustProxy)) {
      TRUST_PROXY = Number(rawTrustProxy);
    } else {
      errors.push('TRUST_PROXY must be "true", "false", or a non-negative integer');
    }
  }

  const rawSessionSecret = rawEnv.SESSION_SECRET ? rawEnv.SESSION_SECRET.trim() : '';
  if (NODE_ENV === 'production' && rawSessionSecret.length < 32) {
    errors.push('SESSION_SECRET is required in production and must be at least 32 characters');
  }
  const SESSION_SECRET =
    rawSessionSecret || 'dev-only-session-secret-change-in-production-32chars';

  const rawAuthRateLimit =
    rawEnv.AUTH_RATE_LIMIT_MAX !== undefined && rawEnv.AUTH_RATE_LIMIT_MAX !== ''
      ? rawEnv.AUTH_RATE_LIMIT_MAX
      : '20';
  const AUTH_RATE_LIMIT_MAX = Number(rawAuthRateLimit);
  if (!Number.isInteger(AUTH_RATE_LIMIT_MAX) || AUTH_RATE_LIMIT_MAX < 1) {
    errors.push('AUTH_RATE_LIMIT_MAX must be a positive integer');
  }

  const rawMaxOpenPerTech =
    rawEnv.MAX_OPEN_TICKETS_PER_TECHNICIAN !== undefined &&
    rawEnv.MAX_OPEN_TICKETS_PER_TECHNICIAN !== ''
      ? rawEnv.MAX_OPEN_TICKETS_PER_TECHNICIAN
      : '3';
  const MAX_OPEN_TICKETS_PER_TECHNICIAN = Number(rawMaxOpenPerTech);
  if (!Number.isInteger(MAX_OPEN_TICKETS_PER_TECHNICIAN) || MAX_OPEN_TICKETS_PER_TECHNICIAN < 1) {
    errors.push('MAX_OPEN_TICKETS_PER_TECHNICIAN must be a positive integer');
  }

  if (errors.length > 0) {
    throw new Error(`Environment configuration validation failed:\n- ${errors.join('\n- ')}`);
  }

  const config = {
    NODE_ENV,
    PORT,
    MONGO_URI,
    AGEING_THRESHOLD_DAYS,
    TIMEZONE,
    CORS_ORIGIN,
    TRUST_PROXY,
    SESSION_SECRET,
    AUTH_RATE_LIMIT_MAX,
    MAX_OPEN_TICKETS_PER_TECHNICIAN,
    IS_PRODUCTION: NODE_ENV === 'production',
    IS_TEST: NODE_ENV === 'test',
  };

  Object.defineProperty(config, 'loadEnv', {
    value: loadEnv,
    enumerable: false,
  });

  return Object.freeze(config);
}

module.exports = loadEnv();
