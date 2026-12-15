const crypto = require('crypto');
const argon2 = require('argon2');
const User = require('../models/User');
const {
  ROLES,
  USER_STATUSES,
  SESSION,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../config/constants');
const AppError = require('../utils/AppError');

// Precomputed valid Argon2id dummy hash so failed logins on missing emails still
// perform Argon2 verification work to reduce user-enumeration timing leaks.
let dummyHashPromise = null;
function getDummyHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = argon2.hash('dummy-timing-guard-password-001', {
      type: argon2.argon2id,
    });
  }
  return dummyHashPromise;
}

/**
 * Computes SHA-256 hex digest of an opaque invitation token.
 * @param {string} rawToken
 * @returns {string}
 */
function hashInviteToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

/**
 * Registers a new Employee account using Argon2id password hashing.
 * Rejects any attempt to specify a privileged role or manager flag.
 * @param {object} input
 * @param {string} input.name - Employee full name.
 * @param {string} input.email - Work email address.
 * @param {string} input.password - Validated plain password.
 * @param {string} [input.role] - Forbidden in public registration.
 * @param {boolean} [input.isManager] - Forbidden in public registration.
 * @returns {Promise<object>} Safe user profile.
 */
async function registerEmployee(input) {
  if (input.role !== undefined || input.isManager !== undefined) {
    throw new AppError(
      HTTP_STATUS.FORBIDDEN,
      ERROR_CODES.FORBIDDEN,
      'Public registration creates employee accounts only; privileged roles cannot be requested'
    );
  }

  const normalizedEmail = String(input.email).trim().toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail }).lean();
  if (existing) {
    throw new AppError(
      HTTP_STATUS.CONFLICT,
      ERROR_CODES.CONFLICT,
      'An account with this work email already exists'
    );
  }

  const passwordHash = await argon2.hash(input.password, {
    type: argon2.argon2id,
  });

  try {
    const user = await User.create({
      name: input.name,
      email: normalizedEmail,
      passwordHash,
      role: ROLES.EMPLOYEE,
      isManager: false,
      status: USER_STATUSES.ACTIVE,
    });
    return user.toSafeProfile();
  } catch (err) {
    if (err && err.code === 11000) {
      throw new AppError(
        HTTP_STATUS.CONFLICT,
        ERROR_CODES.CONFLICT,
        'An account with this work email already exists'
      );
    }
    throw err;
  }
}

/**
 * Authenticates a user by email and password against Argon2id hash.
 * Never reveals whether the email exists or why authentication failed.
 * @param {{ email: string, password: string }} credentials
 * @returns {Promise<object>} Authenticated safe user profile.
 */
async function authenticateUser({ email, password }) {
  const normalizedEmail = String(email).trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');

  if (!user || !user.passwordHash || user.status !== USER_STATUSES.ACTIVE) {
    const dummy = await getDummyHash();
    await argon2.verify(dummy, String(password)).catch(() => false);
    throw new AppError(
      HTTP_STATUS.UNAUTHORIZED,
      ERROR_CODES.UNAUTHORIZED,
      'Invalid email or password'
    );
  }

  const valid = await argon2.verify(user.passwordHash, String(password));
  if (!valid) {
    throw new AppError(
      HTTP_STATUS.UNAUTHORIZED,
      ERROR_CODES.UNAUTHORIZED,
      'Invalid email or password'
    );
  }

  user.lastLoginAt = new Date();
  await user.save();

  return user.toSafeProfile();
}

/**
 * Loads an active user for an existing server-side session.
 * @param {string} userId - MongoDB ObjectId stored in session.
 * @returns {Promise<object | null>} Safe profile or null if invalid/inactive.
 */
async function getActiveSessionUser(userId) {
  if (!userId) {
    return null;
  }
  const user = await User.findById(userId);
  if (!user || user.status !== USER_STATUSES.ACTIVE) {
    return null;
  }
  return user.toSafeProfile();
}

/**
 * Provisions or re-issues a one-time invitation token for a technician or manager
 * account without ever inventing or storing a default password.
 * @param {{ name: string, email: string, isManager?: boolean }} input
 * @returns {Promise<{ user: object, inviteToken: string, expiresAt: Date }>}
 */
async function provisionPrivilegedInvite({ name, email, isManager = false }) {
  const normalizedEmail = String(email).trim().toLowerCase();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const inviteTokenHash = hashInviteToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION.INVITE_TTL_MS);

  let user = await User.findOne({ email: normalizedEmail });

  if (user && user.status === USER_STATUSES.ACTIVE) {
    throw new AppError(
      HTTP_STATUS.CONFLICT,
      ERROR_CODES.CONFLICT,
      `Account for ${normalizedEmail} is already active`
    );
  }

  if (!user) {
    user = new User({
      name,
      email: normalizedEmail,
      passwordHash: null,
      role: ROLES.TECHNICIAN,
      isManager: Boolean(isManager),
      status: USER_STATUSES.PENDING_ACTIVATION,
    });
  } else {
    user.name = name;
    user.role = ROLES.TECHNICIAN;
    user.isManager = Boolean(isManager);
    user.status = USER_STATUSES.PENDING_ACTIVATION;
  }

  user.inviteTokenHash = inviteTokenHash;
  user.inviteExpiresAt = expiresAt;
  await user.save();

  return {
    user: user.toSafeProfile(),
    inviteToken: rawToken,
    expiresAt,
  };
}

/**
 * Validates whether a one-time activation token is valid and unexpired.
 * @param {string} rawToken
 * @returns {Promise<{ name: string, email: string, role: string, isManager: boolean }>}
 */
async function inspectInviteToken(rawToken) {
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!token) {
    throw new AppError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.BAD_REQUEST,
      'Invitation token is required'
    );
  }

  const tokenHash = hashInviteToken(token);
  const user = await User.findOne({
    inviteTokenHash: tokenHash,
    status: USER_STATUSES.PENDING_ACTIVATION,
    inviteExpiresAt: { $gt: new Date() },
  });

  if (!user) {
    throw new AppError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.BAD_REQUEST,
      'This invitation link is invalid or has expired'
    );
  }

  return user.toSafeProfile();
}

/**
 * Activates a provisioned technician/manager account by consuming its one-time
 * invitation token and setting an Argon2id-hashed password.
 * @param {{ token: string, password: string }} input
 * @returns {Promise<object>} Activated safe user profile.
 */
async function activateInvitedAccount({ token, password }) {
  const tokenHash = hashInviteToken(String(token).trim());
  const user = await User.findOne({
    inviteTokenHash: tokenHash,
    status: USER_STATUSES.PENDING_ACTIVATION,
    inviteExpiresAt: { $gt: new Date() },
  }).select('+passwordHash +inviteTokenHash');

  if (!user) {
    throw new AppError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.BAD_REQUEST,
      'This invitation link is invalid or has expired'
    );
  }

  user.passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
  });
  user.status = USER_STATUSES.ACTIVE;
  user.inviteTokenHash = null;
  user.inviteExpiresAt = null;
  user.lastLoginAt = new Date();
  await user.save();

  return user.toSafeProfile();
}

module.exports = {
  hashInviteToken,
  registerEmployee,
  authenticateUser,
  getActiveSessionUser,
  provisionPrivilegedInvite,
  inspectInviteToken,
  activateInvitedAccount,
};
