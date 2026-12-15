const mongoose = require('mongoose');
const Ticket = require('../models/Ticket');
const env = require('../config/env');
const { pickTechnician } = require('./roundRobin');
const {
  assertTransitionAllowed,
  evaluateStatusPermission,
} = require('./statusMachine');
const { enrichTicketWithAge } = require('../utils/age');
const { escapeRegex } = require('../utils/sanitize');
const {
  STATUSES,
  OPEN_STATUSES,
  ROLES,
  HISTORY_TYPES,
  ASSIGNMENT_METHODS,
  TECHNICIANS,
  TECHNICIAN_NAMES,
  PRIORITY_LEVELS,
  TRANSFER_NOTE,
  UNASSIGNED_FILTER,
  PAGE_SIZE,
  SORT_OPTIONS,
  FIELD_LIMITS,
  DEFAULT_REQUESTER_NAME,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../config/constants');
const AppError = require('../utils/AppError');

let creationQueue = Promise.resolve();
let transferQueue = Promise.resolve();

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
 * Serializes work-transfer checks and updates so concurrent requests cannot race
 * past a receiving technician's configured open-ticket workload limit.
 * @template T
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
function enqueueTransfer(task) {
  const next = transferQueue.then(task, task);
  transferQueue = next.catch(() => {});
  return next;
}

/**
 * Computes active open-ticket workload and availability for each configured technician.
 * Open statuses: New, In Progress, Reopened (Resolved tickets excluded).
 * @param {number} [maxOpenTickets=env.MAX_OPEN_TICKETS_PER_TECHNICIAN]
 * @returns {Promise<Array<{ name: string, roleTitle: string, isManager: boolean, openCount: number, maxOpenTickets: number, available: boolean }>>}
 */
async function getTechnicianWorkloadSummary(
  maxOpenTickets = env.MAX_OPEN_TICKETS_PER_TECHNICIAN
) {
  const counts = await Ticket.aggregate([
    {
      $match: {
        status: { $in: OPEN_STATUSES },
        assignee: { $in: TECHNICIAN_NAMES },
      },
    },
    {
      $group: {
        _id: '$assignee',
        openCount: { $sum: 1 },
      },
    },
  ]);

  const countMap = new Map(counts.map((row) => [row._id, row.openCount]));

  return TECHNICIANS.map((tech) => {
    const openCount = countMap.get(tech.name) || 0;
    return {
      name: tech.name,
      roleTitle: tech.roleTitle,
      isManager: Boolean(tech.isManager),
      openCount,
      maxOpenTickets,
      available: openCount < maxOpenTickets,
    };
  });
}

/**
 * Enriches a plain ticket object with computed age fields and transfer metadata.
 * @param {object} ticket - Plain ticket object or Mongoose JSON.
 * @param {Date} [now=new Date()] - Reference clock.
 * @returns {object}
 */
function enrichTicketReadModel(ticket, now = new Date()) {
  const enriched = enrichTicketWithAge(ticket, { now });
  const history = Array.isArray(enriched.history) ? enriched.history : [];
  const transferCount = history.filter(
    (entry) => entry && entry.type === HISTORY_TYPES.TRANSFERRED
  ).length;

  return {
    ...enriched,
    isTransferred: transferCount > 0,
    transferCount,
  };
}
/**
 * Checks whether an authenticated actor is the requester/owner of a ticket.
 * Supports both User-ID-bound tickets and legacy seeded tickets matched by name.
 * @param {object} ticket - Ticket document or plain object.
 * @param {{ id?: string, name?: string, email?: string }} actor
 * @returns {boolean}
 */
function isTicketOwner(ticket, actor) {
  if (!ticket || !actor) {
    return false;
  }

  if (ticket.requesterId) {
    return Boolean(actor.id && String(ticket.requesterId) === String(actor.id));
  }

  if (ticket.requesterEmail && actor.email) {
    return ticket.requesterEmail.toLowerCase() === actor.email.toLowerCase();
  }

  if (actor.name) {
    if (ticket.requesterName === actor.name) {
      return true;
    }
    const createdBy =
      Array.isArray(ticket.history) && ticket.history[0] ? ticket.history[0].by : null;
    if (createdBy && createdBy === actor.name) {
      return true;
    }
  }

  return false;
}

/**
 * Evaluates whether an authenticated user can access (view / comment / own-reopen) a ticket.
 * - IT Manager (isManager: true): all tickets.
 * - Non-manager Technician: tickets assigned to them or raised by them.
 * - Normal Employee: only tickets they raised.
 * @param {object} ticket
 * @param {{ id?: string, name?: string, email?: string, role?: string, isManager?: boolean }} actor
 * @returns {boolean}
 */
function canActorAccessTicket(ticket, actor) {
  if (!ticket || !actor) {
    return false;
  }
  if (actor.role === ROLES.TECHNICIAN && actor.isManager) {
    return true;
  }
  if (actor.role === ROLES.TECHNICIAN) {
    const isAssignee = Boolean(ticket.assignee && actor.name && ticket.assignee === actor.name);
    return isAssignee || isTicketOwner(ticket, actor);
  }
  if (actor.role === ROLES.EMPLOYEE) {
    return isTicketOwner(ticket, actor);
  }
  return false;
}

/**
 * Builds the MongoDB visibility filter for ticket listing based on the caller's role.
 * - IT Manager: null (unrestricted visibility across all tickets).
 * - Non-manager Technician: assigned tickets or tickets raised by them.
 * - Normal Employee: strictly tickets raised by them.
 * @param {{ id?: string, name?: string, email?: string, role?: string, isManager?: boolean }} actor
 * @returns {object | null}
 */
function buildAccessScopeFilter(actor) {
  if (!actor) {
    return null;
  }

  if (actor.role === ROLES.TECHNICIAN && actor.isManager) {
    return null;
  }

  const ownerBranches = [];
  if (actor.id && mongoose.isValidObjectId(actor.id)) {
    ownerBranches.push({ requesterId: new mongoose.Types.ObjectId(actor.id) });
  }
  if (actor.email) {
    ownerBranches.push({ requesterEmail: actor.email.toLowerCase() });
  }
  if (actor.name) {
    ownerBranches.push({
      requesterId: null,
      $or: [{ requesterName: actor.name }, { 'history.0.by': actor.name }],
    });
  }

  if (actor.role === ROLES.TECHNICIAN) {
    return {
      $or: [{ assignee: actor.name }, ...ownerBranches],
    };
  }

  if (ownerBranches.length === 0) {
    return { _id: null };
  }

  return ownerBranches.length === 1 ? ownerBranches[0] : { $or: ownerBranches };
}

/**
 * Builds a combined MongoDB match filter where all provided criteria combine with AND.
 * Uses a safe escaped case-insensitive regex for partial title / requesterName search.
 * @param {object} filters
 * @param {string} [filters.status]
 * @param {string} [filters.assignee]
 * @param {string} [filters.q]
 * @param {object | null} [filters.actor] - Optional authenticated actor for role scoping.
 * @returns {object}
 */
function buildTicketMatchFilter({ status, assignee, q, actor } = {}) {
  const conditions = [];

  const scopeFilter = actor ? buildAccessScopeFilter(actor) : null;
  if (scopeFilter) {
    conditions.push(scopeFilter);
  }

  if (status) {
    conditions.push({ status });
  }

  if (assignee === UNASSIGNED_FILTER) {
    conditions.push({ assignee: null });
  } else if (assignee) {
    conditions.push({ assignee });
  }

  if (q && q.trim().length > 0) {
    const pattern = new RegExp(escapeRegex(q.trim()), 'i');
    conditions.push({
      $or: [{ title: pattern }, { requesterName: pattern }],
    });
  }

  if (conditions.length === 0) {
    return {};
  }

  return conditions.length === 1 ? conditions[0] : { $and: conditions };
}

/**
 * Lists tickets with AND-combined filters, safe partial search, whitelisted sorting
 * (default: open tickets oldest-first, then resolved by most recent), pagination,
 * role-based visibility scoping, and computed age/overdue fields.
 * @param {object} [query={}] - Validated query parameters.
 * @param {string} [query.status]
 * @param {string} [query.assignee]
 * @param {string} [query.q]
 * @param {number} [query.page=1]
 * @param {number} [query.limit=PAGE_SIZE]
 * @param {string} [query.sort='default']
 * @param {object | null} [actor=null] - Authenticated actor from req.user.
 * @returns {Promise<{ items: Array<object>, page: number, limit: number, total: number, totalPages: number }>}
 */
async function listTickets(
  {
    status,
    assignee,
    q,
    page = 1,
    limit = PAGE_SIZE,
    sort = SORT_OPTIONS.DEFAULT,
  } = {},
  actor = null
) {
  const matchStage = buildTicketMatchFilter({ status, assignee, q, actor });
  const skip = (page - 1) * limit;

  const pipeline = [{ $match: matchStage }];

  if (sort === SORT_OPTIONS.NEWEST) {
    pipeline.push({ $sort: { createdAt: -1, sequence: -1 } });
  } else if (sort === SORT_OPTIONS.OLDEST) {
    pipeline.push({ $sort: { createdAt: 1, sequence: 1 } });
  } else {
    pipeline.push(
      {
        $addFields: {
          _isResolvedRank: {
            $cond: [{ $eq: ['$status', STATUSES.RESOLVED] }, 1, 0],
          },
          _openCreatedAtAsc: {
            $cond: [{ $eq: ['$status', STATUSES.RESOLVED] }, null, '$createdAt'],
          },
          _resolvedAtDesc: {
            $cond: [
              { $eq: ['$status', STATUSES.RESOLVED] },
              { $ifNull: ['$resolvedAt', '$updatedAt'] },
              null,
            ],
          },
        },
      },
      {
        $sort: {
          _isResolvedRank: 1,
          _openCreatedAtAsc: 1,
          _resolvedAtDesc: -1,
          sequence: 1,
        },
      },
      {
        $project: {
          _isResolvedRank: 0,
          _openCreatedAtAsc: 0,
          _resolvedAtDesc: 0,
        },
      }
    );
  }

  pipeline.push({ $skip: skip }, { $limit: limit });

  const [rawItems, total] = await Promise.all([
    Ticket.aggregate(pipeline),
    Ticket.countDocuments(matchStage),
  ]);

  const now = new Date();
  const items = rawItems.map((doc) =>
    enrichTicketReadModel(
      {
        ...doc,
        id: String(doc._id),
      },
      now
    )
  );

  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return {
    items,
    page,
    limit,
    total,
    totalPages,
  };
}

/**
 * Retrieves a single ticket by ObjectId including comments, history, and age fields.
 * Enforces role-based visibility (manager sees all; employees only own; technicians assigned/own).
 * Rejects invalid ObjectIds with 400, missing tickets with 404, unauthorized with 403.
 * @param {string} ticketId - MongoDB ObjectId string.
 * @param {object | null} [actor=null] - Authenticated actor from req.user.
 * @returns {Promise<object>} Enriched ticket JSON.
 */
async function getTicketById(ticketId, actor = null) {
  if (!mongoose.isValidObjectId(ticketId)) {
    throw new AppError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.BAD_REQUEST,
      'Invalid ticket ID format'
    );
  }

  const doc = await Ticket.findById(ticketId);
  if (!doc) {
    throw new AppError(
      HTTP_STATUS.NOT_FOUND,
      ERROR_CODES.NOT_FOUND,
      'Ticket not found'
    );
  }

  if (actor && !canActorAccessTicket(doc, actor)) {
    throw new AppError(
      HTTP_STATUS.FORBIDDEN,
      ERROR_CODES.FORBIDDEN,
      'You do not have permission to view this ticket'
    );
  }

  return enrichTicketReadModel(doc.toJSON());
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
 * @returns {Promise<object>} Newly created ticket JSON including virtuals and age details.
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
        requesterId: actor && actor.id && mongoose.isValidObjectId(actor.id) ? actor.id : null,
        requesterEmail: actor && actor.email ? actor.email.toLowerCase() : null,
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

  return enrichTicketReadModel(created.toJSON());
}

/**
 * Transfers an open ticket from its current assignee to another configured technician
 * with a mandatory reason/note. Enforces role, ownership/manager override,
 * open-status precondition, receiving technician workload limit, and serialized concurrency protection.
 * @param {string} ticketId - MongoDB ObjectId of the ticket.
 * @param {object} input - Validated transfer payload.
 * @param {string} [input.toTechnician] - Target configured technician name.
 * @param {string} [input.newAssignee] - Alias for target technician name.
 * @param {string} [input.note] - Mandatory transfer explanation.
 * @param {string} [input.reason] - Alias for transfer explanation.
 * @param {{ name: string, role: string, isManager: boolean }} actor - Authenticated technician.
 * @returns {Promise<object>} Updated ticket JSON.
 */
async function transferTicket(ticketId, { toTechnician, newAssignee, note, reason }, actor) {
  const targetTechnician = toTechnician || newAssignee;
  const transferReason = typeof (note || reason) === 'string' ? (note || reason).trim() : '';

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

  if (!TECHNICIAN_NAMES.includes(targetTechnician)) {
    throw new AppError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.VALIDATION_ERROR,
      `Target technician must be one of: ${TECHNICIAN_NAMES.join(', ')}`,
      [{ field: 'toTechnician', message: 'Invalid target technician' }]
    );
  }

  if (transferReason.length < TRANSFER_NOTE.MIN || transferReason.length > TRANSFER_NOTE.MAX) {
    throw new AppError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.VALIDATION_ERROR,
      `Transfer note must be between ${TRANSFER_NOTE.MIN} and ${TRANSFER_NOTE.MAX} characters`,
      [{ field: 'note', message: `Transfer note must be at least ${TRANSFER_NOTE.MIN} characters` }]
    );
  }

  return enqueueTransfer(async () => {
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

    if (existing.assignee === targetTechnician) {
      throw new AppError(
        HTTP_STATUS.CONFLICT,
        ERROR_CODES.CONFLICT,
        `Ticket is already assigned to ${targetTechnician}`
      );
    }

    const maxOpenTickets = env.MAX_OPEN_TICKETS_PER_TECHNICIAN;
    const targetOpenCount = await Ticket.countDocuments({
      assignee: targetTechnician,
      status: { $in: OPEN_STATUSES },
    });

    if (targetOpenCount >= maxOpenTickets) {
      const technicianWorkload = await getTechnicianWorkloadSummary(maxOpenTickets);
      throw new AppError(
        HTTP_STATUS.CONFLICT,
        ERROR_CODES.CONFLICT,
        `${targetTechnician} is currently unavailable (${targetOpenCount}/${maxOpenTickets} open tickets; maximum workload reached)`,
        {
          technician: targetTechnician,
          openCount: targetOpenCount,
          maxOpenTickets,
          technicianWorkload,
        }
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
        $set: { assignee: targetTechnician },
        $push: {
          history: {
            type: HISTORY_TYPES.TRANSFERRED,
            by: actor.name,
            at: now,
            from: existing.assignee,
            to: targetTechnician,
            method: null,
            reason: transferReason,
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
        { ticket: enrichTicketReadModel(latestDoc.toJSON()) }
      );
    }

    return enrichTicketReadModel(updated.toJSON());
  });
}

/**
 * Transitions a ticket status along the server-enforced state machine.
 * Enforces role permissions (assignee/manager for advancing/resolving; employees
 * may only reopen), unassigned check for In Progress, conditional resolutionNote/reason,
 * and optimistic concurrency on the current status.
 * @param {string} ticketId - MongoDB ObjectId of the ticket.
 * @param {object} input - Validated status transition payload.
 * @param {string} input.status - Target status from STATUSES.
 * @param {string} [input.resolutionNote] - Required (>= 10 chars) when transitioning to Resolved.
 * @param {string} [input.reason] - Required when transitioning to Reopened.
 * @param {{ name: string, role: string, isManager: boolean }} actor - Authenticated user.
 * @returns {Promise<object>} Updated ticket JSON.
 */
async function changeTicketStatus(ticketId, { status, resolutionNote, reason }, actor) {
  if (!mongoose.isValidObjectId(ticketId)) {
    throw new AppError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.BAD_REQUEST,
      'Invalid ticket ID format'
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

  const permission = evaluateStatusPermission(existing, status, actor);
  if (!permission.allowed) {
    throw new AppError(
      HTTP_STATUS.FORBIDDEN,
      ERROR_CODES.FORBIDDEN,
      permission.reason
    );
  }

  if (status === STATUSES.REOPENED && !canActorAccessTicket(existing, actor)) {
    throw new AppError(
      HTTP_STATUS.FORBIDDEN,
      ERROR_CODES.FORBIDDEN,
      'You can only reopen tickets assigned to you or raised by you'
    );
  }

  assertTransitionAllowed(existing.status, status);

  if (status === STATUSES.IN_PROGRESS && !existing.assignee) {
    throw new AppError(
      HTTP_STATUS.CONFLICT,
      ERROR_CODES.CONFLICT,
      'Cannot move an unassigned ticket to In Progress; assign a technician first'
    );
  }

  const now = new Date();
  const trimmedResolutionNote =
    typeof resolutionNote === 'string' ? resolutionNote.trim() : '';
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';

  const filter = {
    _id: existing._id,
    status: existing.status,
  };

  if (status === STATUSES.IN_PROGRESS) {
    filter.assignee = { $ne: null };
  }

  let updateDoc;

  if (status === STATUSES.RESOLVED) {
    if (trimmedResolutionNote.length < FIELD_LIMITS.NOTES_MIN) {
      throw new AppError(
        HTTP_STATUS.BAD_REQUEST,
        ERROR_CODES.VALIDATION_ERROR,
        `Resolution note must be at least ${FIELD_LIMITS.NOTES_MIN} characters`,
        [
          {
            field: 'resolutionNote',
            message: `Resolution note must be at least ${FIELD_LIMITS.NOTES_MIN} characters`,
          },
        ]
      );
    }

    updateDoc = {
      $set: {
        status: STATUSES.RESOLVED,
        resolutionNote: trimmedResolutionNote,
        resolvedAt: now,
      },
      $push: {
        history: {
          type: HISTORY_TYPES.STATUS_CHANGED,
          by: actor.name,
          at: now,
          from: existing.status,
          to: STATUSES.RESOLVED,
          method: null,
          reason: trimmedResolutionNote,
        },
      },
    };
  } else if (status === STATUSES.REOPENED) {
    if (!trimmedReason) {
      throw new AppError(
        HTTP_STATUS.BAD_REQUEST,
        ERROR_CODES.VALIDATION_ERROR,
        'A reason is required when reopening a resolved ticket',
        [{ field: 'reason', message: 'Reopen reason is required' }]
      );
    }

    const commentText = `Reopened: ${trimmedReason}`.slice(0, FIELD_LIMITS.COMMENT_MAX);

    updateDoc = {
      $set: {
        status: STATUSES.REOPENED,
        resolutionNote: '',
        resolvedAt: null,
      },
      $inc: { reopenCount: 1 },
      $push: {
        history: {
          type: HISTORY_TYPES.STATUS_CHANGED,
          by: actor.name,
          at: now,
          from: existing.status,
          to: STATUSES.REOPENED,
          method: null,
          reason: trimmedReason,
        },
        comments: {
          author: actor.name,
          role: actor.role,
          text: commentText,
          createdAt: now,
        },
      },
    };
  } else {
    updateDoc = {
      $set: { status: STATUSES.IN_PROGRESS },
      $push: {
        history: {
          type: HISTORY_TYPES.STATUS_CHANGED,
          by: actor.name,
          at: now,
          from: existing.status,
          to: STATUSES.IN_PROGRESS,
          method: null,
          reason: trimmedReason || null,
        },
      },
    };
  }

  const updated = await Ticket.findOneAndUpdate(filter, updateDoc, {
    new: true,
    runValidators: true,
  });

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
      'Ticket status was modified concurrently; please review the latest state and retry',
      { ticket: enrichTicketReadModel(latestDoc.toJSON()) }
    );
  }

  return enrichTicketReadModel(updated.toJSON());
}

/**
 * Sets or updates the technician-assessed priority on an open ticket without modifying
 * requester-claimed urgency. Only the assigned technician or the IT manager may set priority.
 * @param {string} ticketId - MongoDB ObjectId of the ticket.
 * @param {object} input - Validated priority payload.
 * @param {string} input.priority - Priority level from PRIORITY_LEVELS.
 * @param {{ name: string, role: string, isManager: boolean }} actor - Authenticated technician.
 * @returns {Promise<object>} Updated ticket JSON.
 */
async function setTicketPriority(ticketId, { priority }, actor) {
  if (!actor || actor.role !== ROLES.TECHNICIAN) {
    throw new AppError(
      HTTP_STATUS.FORBIDDEN,
      ERROR_CODES.FORBIDDEN,
      'Only technicians can set ticket priority'
    );
  }

  if (!mongoose.isValidObjectId(ticketId)) {
    throw new AppError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.BAD_REQUEST,
      'Invalid ticket ID format'
    );
  }

  if (!PRIORITY_LEVELS.includes(priority)) {
    throw new AppError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.VALIDATION_ERROR,
      `Priority must be one of: ${PRIORITY_LEVELS.join(', ')}`,
      [{ field: 'priority', message: 'Invalid priority level' }]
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

  const isAssignee = Boolean(existing.assignee && existing.assignee === actor.name);
  if (!isAssignee && !actor.isManager) {
    throw new AppError(
      HTTP_STATUS.FORBIDDEN,
      ERROR_CODES.FORBIDDEN,
      `Only the assigned technician (${existing.assignee || 'none'}) or the IT manager can set ticket priority`
    );
  }

  if (existing.status === STATUSES.RESOLVED) {
    throw new AppError(
      HTTP_STATUS.CONFLICT,
      ERROR_CODES.CONFLICT,
      'Cannot change priority on a Resolved ticket; reopen the ticket first'
    );
  }

  if (existing.priority === priority) {
    return enrichTicketReadModel(existing.toJSON());
  }

  const now = new Date();
  const updated = await Ticket.findOneAndUpdate(
    {
      _id: existing._id,
      status: { $ne: STATUSES.RESOLVED },
    },
    {
      $set: { priority },
      $push: {
        history: {
          type: HISTORY_TYPES.PRIORITY_CHANGED,
          by: actor.name,
          at: now,
          from: existing.priority || null,
          to: priority,
          method: null,
          reason: null,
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
      'Ticket was updated concurrently before priority could be saved',
      { ticket: enrichTicketReadModel(latestDoc.toJSON()) }
    );
  }

  return enrichTicketReadModel(updated.toJSON());
}

/**
 * Appends an immutable comment subdocument to a ticket and records a 'commented'
 * audit trail entry. Any authenticated employee or technician may comment.
 * @param {string} ticketId - MongoDB ObjectId of the ticket.
 * @param {object} input - Validated comment payload.
 * @param {string} input.text - Sanitized, trimmed comment text (1-1000 chars).
 * @param {{ name: string, role: string }} actor - Authenticated identity.
 * @returns {Promise<{ comment: object, ticket: object }>} Newly added comment and updated ticket JSON.
 */
async function addComment(ticketId, { text }, actor) {
  if (!mongoose.isValidObjectId(ticketId)) {
    throw new AppError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.BAD_REQUEST,
      'Invalid ticket ID format'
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

  if (actor && !canActorAccessTicket(existing, actor)) {
    throw new AppError(
      HTTP_STATUS.FORBIDDEN,
      ERROR_CODES.FORBIDDEN,
      'You do not have permission to comment on this ticket'
    );
  }

  const commentId = new mongoose.Types.ObjectId();
  const now = new Date();
  const newComment = {
    _id: commentId,
    author: actor.name,
    role: actor.role,
    text,
    createdAt: now,
  };

  const updated = await Ticket.findByIdAndUpdate(
    ticketId,
    {
      $push: {
        comments: newComment,
        history: {
          type: HISTORY_TYPES.COMMENTED,
          by: actor.name,
          at: now,
          from: null,
          to: null,
          method: null,
          reason: null,
        },
      },
    },
    {
      new: true,
      runValidators: true,
    }
  );

  if (!updated) {
    throw new AppError(
      HTTP_STATUS.NOT_FOUND,
      ERROR_CODES.NOT_FOUND,
      'Ticket not found'
    );
  }

  const savedComment = updated.comments.id(commentId);
  return {
    comment: savedComment ? savedComment.toJSON() : newComment,
    ticket: enrichTicketReadModel(updated.toJSON()),
  };
}

module.exports = {
  buildAccessScopeFilter,
  canActorAccessTicket,
  buildTicketMatchFilter,
  getTechnicianWorkloadSummary,
  listTickets,
  getTicketById,
  createTicket,
  transferTicket,
  changeTicketStatus,
  setTicketPriority,
  addComment,
};
