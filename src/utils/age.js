const env = require('../config/env');
const { STATUSES, OPEN_STATUSES } = require('../config/constants');

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/**
 * Formats singular or plural unit cleanly.
 * @param {number} count
 * @param {string} singular
 * @returns {string}
 */
function pluralize(count, singular) {
  return `${count} ${count === 1 ? singular : `${singular}s`}`;
}

/**
 * Formats the human-readable age label for an open or resolved ticket.
 * @param {object} ticket - Ticket object containing createdAt, status, and optional resolvedAt.
 * @param {Date} [now=new Date()] - Reference clock.
 * @returns {string}
 */
function formatTicketAgeLabel(ticket, now = new Date()) {
  if (!ticket || !ticket.createdAt) {
    return 'raised just now';
  }

  const createdMs = new Date(ticket.createdAt).getTime();
  const nowMs = new Date(now).getTime();

  if (Number.isNaN(createdMs) || Number.isNaN(nowMs)) {
    return 'raised just now';
  }

  if (ticket.status === STATUSES.RESOLVED) {
    const resolvedMs = ticket.resolvedAt ? new Date(ticket.resolvedAt).getTime() : nowMs;
    const resolutionMs = Math.max(0, (Number.isNaN(resolvedMs) ? nowMs : resolvedMs) - createdMs);
    const resolvedDays = Math.floor(resolutionMs / MS_PER_DAY);
    return `resolved in ${pluralize(resolvedDays, 'day')}`;
  }

  const elapsedMs = Math.max(0, nowMs - createdMs);
  if (elapsedMs < MS_PER_MINUTE) {
    return 'raised just now';
  }
  if (elapsedMs < MS_PER_HOUR) {
    const minutes = Math.floor(elapsedMs / MS_PER_MINUTE);
    return `raised ${pluralize(minutes, 'minute')} ago`;
  }
  if (elapsedMs < MS_PER_DAY) {
    const hours = Math.floor(elapsedMs / MS_PER_HOUR);
    return `raised ${pluralize(hours, 'hour')} ago`;
  }

  const days = Math.floor(elapsedMs / MS_PER_DAY);
  return `raised ${pluralize(days, 'day')} ago`;
}

/**
 * Computes age metrics and overdue status for a ticket.
 * Overdue rule: ticket is open AND ageDays > ageingThresholdDays.
 * @param {object} ticket - Plain ticket object or Mongoose JSON.
 * @param {object} [options]
 * @param {Date} [options.now=new Date()] - Reference timestamp.
 * @param {number} [options.ageingThresholdDays=env.AGEING_THRESHOLD_DAYS] - Overdue threshold in days.
 * @returns {{
 *   isOpen: boolean,
 *   ageMs: number,
 *   ageDays: number,
 *   ageLabel: string,
 *   isOverdue: boolean,
 *   daysOverThreshold: number,
 * }}
 */
function computeTicketAge(
  ticket,
  { now = new Date(), ageingThresholdDays = env.AGEING_THRESHOLD_DAYS } = {}
) {
  const isOpen = OPEN_STATUSES.includes(ticket.status);
  const createdMs = ticket && ticket.createdAt ? new Date(ticket.createdAt).getTime() : NaN;
  const nowMs = new Date(now).getTime();

  if (Number.isNaN(createdMs) || Number.isNaN(nowMs)) {
    return {
      isOpen,
      ageMs: 0,
      ageDays: 0,
      ageLabel: formatTicketAgeLabel(ticket, now),
      isOverdue: false,
      daysOverThreshold: 0,
    };
  }

  const endMs =
    ticket.status === STATUSES.RESOLVED && ticket.resolvedAt
      ? new Date(ticket.resolvedAt).getTime()
      : nowMs;

  const ageMs = Math.max(0, (Number.isNaN(endMs) ? nowMs : endMs) - createdMs);
  const ageDays = Number((ageMs / MS_PER_DAY).toFixed(2));
  const isOverdue = Boolean(isOpen && ageDays > ageingThresholdDays);
  const daysOverThreshold = isOverdue
    ? Math.max(1, Math.ceil(ageDays - ageingThresholdDays))
    : 0;

  return {
    isOpen,
    ageMs,
    ageDays,
    ageLabel: formatTicketAgeLabel(ticket, now),
    isOverdue,
    daysOverThreshold,
  };
}

/**
 * Returns a new ticket object enriched with computed age and overdue fields.
 * @param {object} ticket - Plain ticket object.
 * @param {object} [options] - Optional reference clock and threshold override.
 * @returns {object}
 */
function enrichTicketWithAge(ticket, options = {}) {
  const ageInfo = computeTicketAge(ticket, options);
  return {
    ...ticket,
    ...ageInfo,
  };
}

module.exports = {
  MS_PER_MINUTE,
  MS_PER_HOUR,
  MS_PER_DAY,
  formatTicketAgeLabel,
  computeTicketAge,
  enrichTicketWithAge,
};
