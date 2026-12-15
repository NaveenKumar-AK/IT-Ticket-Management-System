const env = require('../src/config/env');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const authService = require('../src/services/authService');
const { TECHNICIANS } = require('../src/config/constants');

/**
 * Safely provisions invitation links for the 3 seeded technician/manager accounts
 * (Alex Rivera [Manager], Priya Nair, Marcus Chen) without ever setting hardcoded
 * passwords or modifying the tickets collection.
 */
async function provisionSeededTechnicians() {
  const results = [];

  for (const tech of TECHNICIANS) {
    const email = tech.email.toLowerCase();
    const existing = await User.findOne({ email });

    if (existing && existing.status === 'active') {
      results.push({
        name: tech.name,
        email,
        isManager: Boolean(tech.isManager),
        status: 'already_active',
        activationPath: null,
      });
      continue;
    }

    const invite = await authService.provisionPrivilegedInvite({
      name: tech.name,
      email,
      isManager: Boolean(tech.isManager),
    });

    results.push({
      name: tech.name,
      email,
      isManager: Boolean(tech.isManager),
      status: 'invited',
      activationPath: `/activate?token=${invite.inviteToken}`,
      expiresAt: invite.expiresAt,
    });
  }

  return results;
}

async function runCli() {
  try {
    await connectDB(env.MONGO_URI);
    await User.init();
    const results = await provisionSeededTechnicians();

    console.log('\n[Provision] Technician / Manager Accounts:');
    results.forEach((item) => {
      const roleLabel = item.isManager ? 'Manager' : 'Technician';
      if (item.status === 'already_active') {
        console.log(`- ${item.name} (${roleLabel}, ${item.email}): ACTIVE`);
      } else {
        console.log(
          `- ${item.name} (${roleLabel}, ${item.email}): INVITED -> http://localhost:${env.PORT}${item.activationPath}`
        );
      }
    });

    await disconnectDB();
    process.exit(0);
  } catch (err) {
    console.error('[Provision] Failed:', err.message);
    await disconnectDB().catch(() => {});
    process.exit(1);
  }
}

if (require.main === module) {
  runCli();
}

module.exports = {
  provisionSeededTechnicians,
};
