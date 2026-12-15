const mongoose = require('mongoose');
const Ticket = require('../models/Ticket');
const { pickTechnician } = require('./roundRobin');
const {
  STATUSES,
  ROLES,
  HISTORY_TYPES,
  ASSIGNMENT_METHODS,
  TECHNICIANS,
  TECHNICIAN_NAMES,
  DEFAULT_REQUESTER_NAME,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../config/constants');
const AppError = require('../utils/AppError');

let creationQueue = Promise.resolve();

/**
 * Serializes in-process ticket creations so concurrent bursts read deterministic
 * sequential find-max + 1 values while preserving cross-process duplicate-key retry.
 * @template T
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
function enqueueCreation(task) {
  const next = creationQueue.then(task, task);
  creationQueue = next.catch(() => {});
  return next;
}

/**
 * Creates a new helpdesk ticket with sequential sequence/ticketNumber,
 * automatic strict round-robin technician assignment, and audit entries
 * ('created' and 'auto_assigned').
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

  const created = await enqueueCreation(() =>
    Ticket.createWithSequentialNumber((sequence) => {
      const assignedTechnician = pickTechnician(sequence, TECHNICIANS);
      const now = new Date();

      return {
        requesterName,
        category: input.category,
        title: input.title,
        description: input.description || '',
        claimedUrgency: input.claimedUrgency || 'Medium',
        priority: null,
        status: STATUSES.NEW,
        assignee: assignedTechnician.name,
        resolutionNote: '',
        resolvedAt: null,
        reopenCount: 0,
        comments: [],
        history: [
          {
            type: HISTORY_TYPES.CREATED,
            by: actor.name,
            at: now,
            from: null,
            to: STATUSES.NEW,
            method: null,
            reason: null,
          },
          {
            type: HISTORY_TYPES.AUTO_ASSIGNED,
            by: 'system',
            at: now,
            from: null,
            to: assignedTechnician.name,
            method: ASSIGNMENT_METHODS.ROUND_ROBIN,
            reason: null,
          },
        ],
      };
    })
  );

  return created.toJSON();
}

/**
 * Transfers an open ticket from its current assignee to another seeded technician
 * with a mandatory transfer note. Enforces role, ownership/manager override,
 * open-status precondition, and atomic compare-and-swap update.
 * @param {string} ticketId - MongoDB ObjectId of the ticket.
 * @param {object} input - Validated transfer payload.
 * @param {string} input.toTechnician - Target seeded technician name.
 * @param {string} input.note - Mandatory transfer explanation (10-500 chars).
 * @param {{ name: string, role: string, isManager: boolean }} actor - Authenticated technician.
 * @returns {Promise<object>} Updated ticket JSON.
 */
async function transferTicket(ticketId, { toTechnician, note }, actor) {
  if (!actor || actor.role !== ROLES.TECHNICIAN) {
    throw new AppError(
      HTTP_STATUS.FORBIDDEN,
      ERROR_CODES.FORBIDDEN,
      'Only technicians can transfer tickets'
    );
  }

  if (!mongoose.isValidObjectId(ticketId)) {
    throw new AppError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.BAD_REQUEST,
      'Invalid ticket ID format'
    );
  }

  if (!TECHNICIAN_NAMES.includes(toTechnician)) {
    throw new AppError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.VALIDATION_ERROR,
      `Target technician must be one of: ${TECHNICIAN_NAMES.join(', ')}`,
      [{ field: 'toTechnician', message: 'Invalid target technician' }]
    );
  }

  const existing = await Ticket.findById(ticketId);
  if (!existing) {
    throw new AppError(
      HTTP_STATUS.NOT_FOUND,
      ERROR_CODES.NOT_FOUND,
      'Ticket not found'
    );
  }

  if (existing.status === STATUSES.RESOLVED) {
    throw new AppError(
      HTTP_STATUS.CONFLICT,
      ERROR_CODES.CONFLICT,
      'Cannot transfer a Resolved ticket; reopen the ticket first'
    );
  }

  const isCurrentAssignee = existing.assignee === actor.name;
  if (!isCurrentAssignee && !actor.isManager) {
    throw new AppError(
      HTTP_STATUS.FORBIDDEN,
      ERROR_CODES.FORBIDDEN,
      `Only the current assignee (${existing.assignee || 'none'}) or the IT manager can transfer this ticket`
    );
  }

  if (existing.assignee === toTechnician) {
    throw new AppError(
      HTTP_STATUS.CONFLICT,
      ERROR_CODES.CONFLICT,
      `Ticket is already assigned to ${toTechnician}`
    );
  }

  const now = new Date();
  const updated = await Ticket.findOneAndUpdate(
    {
      _id: existing._id,
      assignee: existing.assignee,
      status: { $ne: STATUSES.RESOLVED },
    },
    {
      $set: { assignee: toTechnician },
      $push: {
        history: {
          type: HISTORY_TYPES.TRANSFERRED,
          by: actor.name,
          at: now,
          from: existing.assignee,
          to: toTechnician,
          method: null,
          reason: note,
        },
      },
    },
    {
      new: true,
      runValidators: true,
    }
  );

  if (!updated) {
    const latestDoc = await Ticket.findById(existing._id);
    if (!latestDoc) {
      throw new AppError(
        HTTP_STATUS.NOT_FOUND,
        ERROR_CODES.NOT_FOUND,
        'Ticket not found'
      );
    }

    throw new AppError(
      HTTP_STATUS.CONFLICT,
      ERROR_CODES.CONFLICT,
      'Ticket was updated concurrently before this transfer completed',
      { ticket: latestDoc.toJSON() }
    );
  }

  return updated.toJSON();
}

module.exports = {
  createTicket,
  transferTicket,
};
