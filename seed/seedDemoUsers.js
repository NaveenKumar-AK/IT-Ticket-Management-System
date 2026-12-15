const argon2 = require('argon2');
const env = require('../src/config/env');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const { ROLES, USER_STATUSES, TECHNICIANS } = require('../src/config/constants');

const DEMO_PASSWORDS = Object.freeze({
  MANAGER: 'Manager@123',
  TECHNICIAN: 'Tech@1234',
  EMPLOYEE: 'Employee@123',
});

const DEMO_ACCOUNTS = Object.freeze([
  ...TECHNICIANS.map((tech) => ({
    name: tech.name,
    email: tech.email.toLowerCase(),
    role: ROLES.TECHNICIAN,
    isManager: Boolean(tech.isManager),
    password: tech.isManager ? DEMO_PASSWORDS.MANAGER : DEMO_PASSWORDS.TECHNICIAN,
  })),
  {
    name: 'Neha Kapoor',
    email: 'neha.kapoor@company.com',
    role: ROLES.EMPLOYEE,
    isManager: false,
    password: DEMO_PASSWORDS.EMPLOYEE,
  },
  {
    name: 'Jordan Lee',
    email: 'jordan.lee@company.com',
    role: ROLES.EMPLOYEE,
    isManager: false,
    password: DEMO_PASSWORDS.EMPLOYEE,
  },
]);

/**
 * Idempotently seeds active demo accounts for Manager, Technicians, and Employees.
 * Existing active accounts are preserved unless `{ reset: true }` is passed.
 * @param {{ reset?: boolean }} [options]
 * @returns {Promise<{ createdCount: number, activatedCount: number, skippedCount: number }>}
 */
async function seedDemoUsers({ reset = false } = {}) {
  let createdCount = 0;
  let activatedCount = 0;
  let skippedCount = 0;

  for (const account of DEMO_ACCOUNTS) {
    const existing = await User.findOne({ email: account.email }).select('+passwordHash');

    if (
      existing &&
      existing.status === USER_STATUSES.ACTIVE &&
      existing.passwordHash &&
      !reset
    ) {
      skippedCount += 1;
      continue;
    }

    const passwordHash = await argon2.hash(account.password, {
      type: argon2.argon2id,
    });

    if (existing) {
      existing.name = account.name;
      existing.role = account.role;
      existing.isManager = account.isManager;
      existing.status = USER_STATUSES.ACTIVE;
      existing.passwordHash = passwordHash;
      existing.inviteTokenHash = null;
      existing.inviteExpiresAt = null;
      await existing.save();
      activatedCount += 1;
    } else {
      await User.create({
        name: account.name,
        email: account.email,
        passwordHash,
        role: account.role,
        isManager: account.isManager,
        status: USER_STATUSES.ACTIVE,
        inviteTokenHash: null,
        inviteExpiresAt: null,
      });
      createdCount += 1;
    }
  }

  return { createdCount, activatedCount, skippedCount };
}

async function runCli() {
  const reset = process.argv.includes('--reset');
  try {
    await connectDB(env.MONGO_URI);
    await User.init();
    const result = await seedDemoUsers({ reset });
    console.log(
      `[Seed:DemoUsers] Created: ${result.createdCount}, Activated/Updated: ${result.activatedCount}, Skipped (already active): ${result.skippedCount}`
    );
    await disconnectDB();
    process.exit(0);
  } catch (err) {
    console.error('[Seed:DemoUsers] Failed:', err.message);
    await disconnectDB().catch(() => {});
    process.exit(1);
  }
}

if (require.main === module) {
  runCli();
}

module.exports = {
  DEMO_PASSWORDS,
  DEMO_ACCOUNTS,
  seedDemoUsers,
};
