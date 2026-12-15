const env = require('../src/config/env');
const { connectDB, disconnectDB } = require('../src/config/db');
const Ticket = require('../src/models/Ticket');
const { pickTechnician } = require('../src/services/roundRobin');
const {
  OPEN_STATUSES,
  HISTORY_TYPES,
  ASSIGNMENT_METHODS,
  TECHNICIANS,
} = require('../src/config/constants');

/**
 * Assigns open tickets with assignee === null round-robin in createdAt ascending order.
 * Idempotent: uses { assignee: null } atomic preconditions and ignores already-assigned tickets.
 * Supports dryRun mode to preview changes without modifying MongoDB.
 * @param {object} [options]
 * @param {boolean} [options.dryRun=false] - When true, computes assignments without writing.
 * @returns {Promise<{ found: number, updatedCount: number, dryRun: boolean, assignments: Array<{ ticketNumber: string, to: string }> }>}
 */
async function migrateUnassignedTickets({ dryRun = false } = {}) {
  const unassignedOpen = await Ticket.find({
    status: { $in: OPEN_STATUSES },
    assignee: null,
  })
    .sort({ createdAt: 1, _id: 1 })
    .select('_id ticketNumber createdAt')
    .lean();

  const assignments = [];
  let updatedCount = 0;

  for (let i = 0; i < unassignedOpen.length; i += 1) {
    const ticket = unassignedOpen[i];
    const targetTech = pickTechnician(i + 1, TECHNICIANS);
    assignments.push({
      ticketNumber: ticket.ticketNumber,
      to: targetTech.name,
    });

    if (dryRun) {
      continue;
    }

    const res = await Ticket.updateOne(
      {
        _id: ticket._id,
        status: { $in: OPEN_STATUSES },
        assignee: null,
      },
      {
        $set: { assignee: targetTech.name },
        $push: {
          history: {
            type: HISTORY_TYPES.AUTO_ASSIGNED,
            by: 'migration',
            at: new Date(),
            from: null,
            to: targetTech.name,
            method: ASSIGNMENT_METHODS.ROUND_ROBIN,
            reason: 'Legacy unassigned open ticket round-robin migration',
          },
        },
      }
    );

    if (res.modifiedCount === 1) {
      updatedCount += 1;
    }
  }

  return {
    found: unassignedOpen.length,
    updatedCount,
    dryRun,
    assignments,
  };
}

async function runCli() {
  const dryRun = process.argv.includes('--dry-run');
  try {
    await connectDB(env.MONGO_URI);
    const result = await migrateUnassignedTickets({ dryRun });
    if (dryRun) {
      console.log(
        `[Migrate] DRY RUN: found ${result.found} unassigned open ticket(s).`,
        result.assignments
      );
    } else {
      console.log(
        `[Migrate] Found ${result.found}, assigned ${result.updatedCount} open ticket(s) round-robin.`
      );
    }
    await disconnectDB();
    process.exit(0);
  } catch (err) {
    console.error('[Migrate] Failed:', err.message);
    await disconnectDB().catch(() => {});
    process.exit(1);
  }
}

if (require.main === module) {
  runCli();
}

module.exports = {
  migrateUnassignedTickets,
};
