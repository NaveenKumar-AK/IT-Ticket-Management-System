const Ticket = require('../models/Ticket');
const {
  STATUSES,
  HISTORY_TYPES,
  DEFAULT_REQUESTER_NAME,
} = require('../config/constants');

/**
 * Creates a new helpdesk ticket with server-enforced defaults, sequential IT-XXXX
 * ticketNumber, and an initial 'created' audit history entry.
 * @param {object} input - Validated ticket creation payload.
 * @param {string} [input.requesterName] - Optional requester name (defaults to "Anonymous").
 * @param {string} input.category - Fixed ticket category.
 * @param {string} input.title - Short issue summary.
 * @param {string} [input.description=''] - Detailed issue description.
 * @param {string} [input.claimedUrgency='Medium'] - Requester-claimed urgency.
 * @param {{ name: string, role: string, isManager: boolean }} actor - Authenticated identity.
 * @returns {Promise<object>} Newly created ticket JSON including virtuals.
 */
async function createTicket(input, actor) {
  const requesterName =
    typeof input.requesterName === 'string' && input.requesterName.trim().length > 0
      ? input.requesterName.trim()
      : DEFAULT_REQUESTER_NAME;

  const created = await Ticket.createWithSequentialNumber({
    requesterName,
    category: input.category,
    title: input.title,
    description: input.description || '',
    claimedUrgency: input.claimedUrgency || 'Medium',
    priority: null,
    status: STATUSES.NEW,
    assignee: null,
    resolutionNote: '',
    resolvedAt: null,
    reopenCount: 0,
    comments: [],
    history: [
      {
        type: HISTORY_TYPES.CREATED,
        by: actor.name,
        at: new Date(),
        from: null,
        to: STATUSES.NEW,
        reason: null,
      },
    ],
  });

  return created.toJSON();
}

module.exports = {
  createTicket,
};
