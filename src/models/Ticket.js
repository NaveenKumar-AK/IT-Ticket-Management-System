const mongoose = require('mongoose');
const {
  CATEGORIES,
  URGENCY_LEVELS,
  PRIORITY_LEVELS,
  STATUSES,
  STATUS_LIST,
  OPEN_STATUSES,
  HISTORY_TYPE_LIST,
  DEFAULT_REQUESTER_NAME,
  ROLE_LIST,
  TECHNICIAN_NAMES,
  FIELD_LIMITS,
  TICKET_NUMBER,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../config/constants');
const AppError = require('../utils/AppError');

const { Schema } = mongoose;

const CommentSchema = new Schema(
  {
    author: {
      type: String,
      required: [true, 'Comment author is required'],
      trim: true,
      maxlength: [
        FIELD_LIMITS.USER_NAME_MAX,
        `Comment author cannot exceed ${FIELD_LIMITS.USER_NAME_MAX} characters`,
      ],
    },
    role: {
      type: String,
      required: [true, 'Comment role is required'],
      enum: {
        values: ROLE_LIST,
        message: `Comment role must be one of: ${ROLE_LIST.join(', ')}`,
      },
    },
    text: {
      type: String,
      required: [true, 'Comment text is required'],
      trim: true,
      minlength: [FIELD_LIMITS.COMMENT_MIN, 'Comment text cannot be empty'],
      maxlength: [
        FIELD_LIMITS.COMMENT_MAX,
        `Comment text cannot exceed ${FIELD_LIMITS.COMMENT_MAX} characters`,
      ],
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const HistoryEntrySchema = new Schema(
  {
    type: {
      type: String,
      required: [true, 'History event type is required'],
      enum: {
        values: HISTORY_TYPE_LIST,
        message: `History event type must be one of: ${HISTORY_TYPE_LIST.join(', ')}`,
      },
    },
    by: {
      type: String,
      required: [true, 'History actor is required'],
      trim: true,
      maxlength: [
        FIELD_LIMITS.USER_NAME_MAX,
        `History actor cannot exceed ${FIELD_LIMITS.USER_NAME_MAX} characters`,
      ],
    },
    at: {
      type: Date,
      required: [true, 'History timestamp is required'],
      default: Date.now,
    },
    from: {
      type: String,
      trim: true,
      default: null,
    },
    to: {
      type: String,
      trim: true,
      default: null,
    },
    method: {
      type: String,
      trim: true,
      default: null,
    },
    reason: {
      type: String,
      trim: true,
      default: null,
      maxlength: [
        FIELD_LIMITS.NOTES_MAX,
        `History reason cannot exceed ${FIELD_LIMITS.NOTES_MAX} characters`,
      ],
    },
  },
  { _id: true }
);

/**
 * Serializes history entries deterministically to verify append-only immutability.
 * @param {Array<object>} entries - Ticket history subdocuments.
 * @returns {string[]}
 */
function snapshotHistory(entries = []) {
  return entries.map((entry) =>
    JSON.stringify({
      _id: entry._id ? String(entry._id) : null,
      type: entry.type,
      by: entry.by,
      at: entry.at ? new Date(entry.at).getTime() : null,
      from: entry.from ?? null,
      to: entry.to ?? null,
      method: entry.method ?? null,
      reason: entry.reason ?? null,
    })
  );
}

const TicketSchema = new Schema(
  {
    sequence: {
      type: Number,
      required: [true, 'Sequence number is required'],
      unique: true,
      min: [1, 'Sequence must be a positive integer'],
      validate: {
        validator: Number.isInteger,
        message: 'Sequence must be an integer',
      },
    },
    ticketNumber: {
      type: String,
      required: [true, 'Ticket number is required'],
      unique: true,
      trim: true,
      match: [
        new RegExp(`^${TICKET_NUMBER.PREFIX}\\d{${TICKET_NUMBER.PAD_LENGTH},}$`),
        `Ticket number must follow ${TICKET_NUMBER.PREFIX}0001 format`,
      ],
    },
    requesterName: {
      type: String,
      trim: true,
      default: DEFAULT_REQUESTER_NAME,
      set: (value) => {
        if (typeof value !== 'string') {
          return DEFAULT_REQUESTER_NAME;
        }
        const trimmed = value.trim();
        return trimmed.length > 0 ? trimmed : DEFAULT_REQUESTER_NAME;
      },
      maxlength: [
        FIELD_LIMITS.USER_NAME_MAX,
        `Requester name cannot exceed ${FIELD_LIMITS.USER_NAME_MAX} characters`,
      ],
    },
    requesterId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    requesterEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: null,
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      enum: {
        values: CATEGORIES,
        message: `Category must be one of: ${CATEGORIES.join(', ')}`,
      },
    },
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
      minlength: [1, 'Title cannot be empty'],
      maxlength: [
        FIELD_LIMITS.TITLE_MAX,
        `Title cannot exceed ${FIELD_LIMITS.TITLE_MAX} characters`,
      ],
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [
        FIELD_LIMITS.DESCRIPTION_MAX,
        `Description cannot exceed ${FIELD_LIMITS.DESCRIPTION_MAX} characters`,
      ],
    },
    claimedUrgency: {
      type: String,
      enum: {
        values: URGENCY_LEVELS,
        message: `Claimed urgency must be one of: ${URGENCY_LEVELS.join(', ')}`,
      },
      default: 'Medium',
    },
    priority: {
      type: String,
      default: null,
      set: (value) => {
        if (value === undefined || value === null || value === '') {
          return null;
        }
        return typeof value === 'string' ? value.trim() : value;
      },
      validate: {
        validator(value) {
          return value === null || PRIORITY_LEVELS.includes(value);
        },
        message: `Priority must be null or one of: ${PRIORITY_LEVELS.join(', ')}`,
      },
    },
    status: {
      type: String,
      enum: {
        values: STATUS_LIST,
        message: `Status must be one of: ${STATUS_LIST.join(', ')}`,
      },
      default: STATUSES.NEW,
    },
    assignee: {
      type: String,
      default: null,
      set: (value) => {
        if (value === undefined || value === null || value === '') {
          return null;
        }
        return typeof value === 'string' ? value.trim() : value;
      },
      validate: {
        validator(value) {
          return value === null || TECHNICIAN_NAMES.includes(value);
        },
        message: `Assignee must be null or one of the technicians: ${TECHNICIAN_NAMES.join(', ')}`,
      },
    },
    resolutionNote: {
      type: String,
      trim: true,
      default: '',
      maxlength: [
        FIELD_LIMITS.NOTES_MAX,
        `Resolution note cannot exceed ${FIELD_LIMITS.NOTES_MAX} characters`,
      ],
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    reopenCount: {
      type: Number,
      default: 0,
      min: [0, 'Reopen count cannot be negative'],
    },
    comments: {
      type: [CommentSchema],
      default: [],
    },
    history: {
      type: [HistoryEntrySchema],
      default: [],
    },
  },
  {
    collection: 'tickets',
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Required indexes (sequence & ticketNumber unique via field definition, plus operational indexes)
TicketSchema.index({ status: 1 });
TicketSchema.index({ assignee: 1 });
TicketSchema.index({ createdAt: -1 });
TicketSchema.index({ status: 1, assignee: 1 });
TicketSchema.index({ resolvedAt: 1 });
TicketSchema.index({ title: 'text', requesterName: 'text' });

// Virtuals
TicketSchema.virtual('isOpen').get(function getIsOpen() {
  return OPEN_STATUSES.includes(this.status);
});

TicketSchema.virtual('ageMs').get(function getAgeMs() {
  if (!this.createdAt) {
    return 0;
  }
  return Math.max(0, Date.now() - new Date(this.createdAt).getTime());
});

/**
 * Formats a positive integer sequence into IT-XXXX format.
 * @param {number} sequence - Positive integer sequence.
 * @returns {string}
 */
TicketSchema.statics.formatTicketNumber = function formatTicketNumber(sequence) {
  return `${TICKET_NUMBER.PREFIX}${String(sequence).padStart(TICKET_NUMBER.PAD_LENGTH, '0')}`;
};

/**
 * Computes the next sequence number via find-max + 1 without a second collection.
 * @returns {Promise<number>}
 */
TicketSchema.statics.getNextSequence = async function getNextSequence() {
  const latest = await this.findOne({ sequence: { $type: 'number' } }, { sequence: 1 })
    .sort({ sequence: -1 })
    .lean();

  return (latest && Number.isInteger(latest.sequence) ? latest.sequence : 0) + 1;
};

/**
 * Creates a ticket with sequential sequence + derived ticketNumber, retrying up to
 * TICKET_NUMBER.MAX_RETRIES times on duplicate-key conflicts and recomputing
 * the payload (including round-robin assignee) on each attempt.
 * Throws 503 Service Unavailable if retries are exhausted.
 * @param {object | ((sequence: number, ticketNumber: string) => object)} payloadOrBuilder
 * @returns {Promise<import('mongoose').Document>}
 */
TicketSchema.statics.createWithSequentialNumber = async function createWithSequentialNumber(
  payloadOrBuilder
) {
  const maxAttempts = TICKET_NUMBER.MAX_RETRIES + 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const sequence = await this.getNextSequence();
    const ticketNumber = this.formatTicketNumber(sequence);
    const basePayload =
      typeof payloadOrBuilder === 'function'
        ? payloadOrBuilder(sequence, ticketNumber)
        : { ...payloadOrBuilder };

    const doc = new this({
      ...basePayload,
      sequence,
      ticketNumber,
    });

    try {
      return await doc.save();
    } catch (err) {
      const isSequenceOrNumberConflict =
        err &&
        err.code === 11000 &&
        ((err.keyPattern && (err.keyPattern.sequence || err.keyPattern.ticketNumber)) ||
          (err.message &&
            (err.message.includes('sequence') || err.message.includes('ticketNumber'))));

      if (isSequenceOrNumberConflict) {
        if (attempt < maxAttempts) {
          continue;
        }
        throw new AppError(
          HTTP_STATUS.SERVICE_UNAVAILABLE,
          ERROR_CODES.SERVICE_UNAVAILABLE,
          'Unable to allocate a unique ticket sequence after retries; please try again'
        );
      }

      throw err;
    }
  }

  throw new AppError(
    HTTP_STATUS.SERVICE_UNAVAILABLE,
    ERROR_CODES.SERVICE_UNAVAILABLE,
    'Unable to allocate a unique ticket sequence; please try again'
  );
};

/**
 * Appends a new audit trail entry without modifying existing history entries.
 * @param {object} entry - History entry object.
 * @returns {object} Appended entry.
 */
TicketSchema.methods.appendHistory = function appendHistory(entry) {
  this.history.push(entry);
  return this.history[this.history.length - 1];
};

// Pre-validate hook: derive sequence/ticketNumber if omitted + conditional Resolved validation
TicketSchema.pre('validate', async function preValidateTicket() {
  if (this.isNew) {
    if (this.sequence === undefined || this.sequence === null) {
      this.sequence = await this.constructor.getNextSequence();
    }
    if (Number.isInteger(this.sequence) && this.sequence >= 1) {
      this.ticketNumber = this.constructor.formatTicketNumber(this.sequence);
    }
  }

  if (this.status === STATUSES.RESOLVED) {
    const trimmedNote = typeof this.resolutionNote === 'string' ? this.resolutionNote.trim() : '';
    if (trimmedNote.length < FIELD_LIMITS.NOTES_MIN) {
      this.invalidate(
        'resolutionNote',
        `Resolution note must be at least ${FIELD_LIMITS.NOTES_MIN} characters when status is Resolved`
      );
    }
    if (!(this.resolvedAt instanceof Date) || Number.isNaN(this.resolvedAt.getTime())) {
      this.invalidate(
        'resolvedAt',
        'resolvedAt timestamp must be set when status is Resolved'
      );
    }
  }
});

// Snapshot history after hydration and after save to enforce append-only history
TicketSchema.post('init', function captureInitialHistory() {
  this.$locals.initialHistorySnapshot = snapshotHistory(this.history);
});

TicketSchema.post('save', function refreshHistorySnapshot() {
  this.$locals.initialHistorySnapshot = snapshotHistory(this.history);
});

// Schema-level guard: history must be strictly append-only
TicketSchema.pre('save', function enforceAppendOnlyHistory() {
  if (this.isNew) {
    return;
  }

  const initial = this.$locals.initialHistorySnapshot;
  if (!Array.isArray(initial)) {
    return;
  }

  const current = snapshotHistory(this.history);
  if (current.length < initial.length) {
    throw new Error('Ticket history is append-only; existing entries cannot be removed');
  }

  for (let i = 0; i < initial.length; i += 1) {
    if (current[i] !== initial[i]) {
      throw new Error('Ticket history is append-only; existing entries cannot be modified');
    }
  }
});

// Guard query-level updates from mutating or deleting existing history entries
function guardHistoryQueryUpdate() {
  const update = this.getUpdate() || {};
  const forbiddenOperators = ['$set', '$unset', '$pull', '$pop', '$pullAll'];

  for (const op of forbiddenOperators) {
    if (update[op] && Object.keys(update[op]).some((key) => key === 'history' || key.startsWith('history.'))) {
      throw new Error('Ticket history is append-only; query-level modification of existing entries is forbidden');
    }
  }

  if (Object.prototype.hasOwnProperty.call(update, 'history')) {
    throw new Error('Ticket history is append-only; replacing history is forbidden');
  }
}

TicketSchema.pre(['updateOne', 'findOneAndUpdate', 'updateMany'], guardHistoryQueryUpdate);

const Ticket = mongoose.models.Ticket || mongoose.model('Ticket', TicketSchema);

module.exports = Ticket;
