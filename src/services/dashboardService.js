const env = require('../config/env');
const Ticket = require('../models/Ticket');
const { computeTicketAge, MS_PER_DAY } = require('../utils/age');
const {
  STATUSES,
  STATUS_LIST,
  OPEN_STATUSES,
  HISTORY_TYPES,
  TECHNICIANS,
} = require('../config/constants');

const UNASSIGNED_BUCKET = 'Unassigned';
const WORKLOAD_SPREAD_WARNING_THRESHOLD = 2;

/**
 * Extracts year, month, day, hour, minute, second in a specific IANA timezone.
 * @param {Date} date
 * @param {string} timeZone
 * @returns {{ year: number, month: number, day: number, hour: number, minute: number, second: number }}
 */
function getZonedParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      parts[part.type] = Number(part.value);
    }
  }
  return parts;
}

/**
 * Converts a local midnight (YYYY-MM-01 00:00:00.000) in `timeZone` to an exact UTC Date.
 * Handles Asia/Kolkata (+05:30) and general IANA timezones accurately.
 * @param {number} year
 * @param {number} month - 1-based month (1..12).
 * @param {string} timeZone
 * @returns {Date}
 */
function zonedMonthStartToUtc(year, month, timeZone) {
  const approxUtcMs = Date.UTC(year, month - 1, 1, 0, 0, 0, 0);
  const zonedAtApprox = getZonedParts(new Date(approxUtcMs), timeZone);
  const zonedAsUtcMs = Date.UTC(
    zonedAtApprox.year,
    zonedAtApprox.month - 1,
    zonedAtApprox.day,
    zonedAtApprox.hour,
    zonedAtApprox.minute,
    zonedAtApprox.second,
    0
  );
  const offsetMs = zonedAsUtcMs - approxUtcMs;
  const candidateUtcMs = approxUtcMs - offsetMs;

  // Refine once across potential DST transitions
  const verify = getZonedParts(new Date(candidateUtcMs), timeZone);
  const verifyAsUtcMs = Date.UTC(
    verify.year,
    verify.month - 1,
    verify.day,
    verify.hour,
    verify.minute,
    verify.second,
    0
  );
  const finalOffsetMs = verifyAsUtcMs - candidateUtcMs;
  return new Date(approxUtcMs - finalOffsetMs);
}

/**
 * Computes UTC boundaries for the current and previous calendar months in `timeZone`.
 * @param {Date} [now=new Date()] - Reference clock.
 * @param {string} [timeZone=env.TIMEZONE] - IANA timezone identifier.
 * @returns {{
 *   timeZone: string,
 *   currentMonthLabel: string,
 *   prevMonthLabel: string,
 *   prevMonthStartUtc: Date,
 *   currentMonthStartUtc: Date,
 *   nextMonthStartUtc: Date,
 * }}
 */
function getMonthBoundsInTimeZone(now = new Date(), timeZone = env.TIMEZONE) {
  const { year, month } = getZonedParts(now, timeZone);

  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;

  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;

  const currentMonthStartUtc = zonedMonthStartToUtc(year, month, timeZone);
  const nextMonthStartUtc = zonedMonthStartToUtc(nextYear, nextMonth, timeZone);
  const prevMonthStartUtc = zonedMonthStartToUtc(prevYear, prevMonth, timeZone);

  const currentMonthLabel = `${year}-${String(month).padStart(2, '0')}`;
  const prevMonthLabel = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;

  return {
    timeZone,
    currentMonthLabel,
    prevMonthLabel,
    prevMonthStartUtc,
    currentMonthStartUtc,
    nextMonthStartUtc,
  };
}

/**
 * Evaluates workload balance across the 3 seeded technicians based on open ticket counts.
 * @param {Array<{ name: string, open: number }>} technicianRows
 * @returns {{
 *   isImbalanced: boolean,
 *   spread: number,
 *   minOpen: number,
 *   maxOpen: number,
 *   overloaded: string[],
 *   underloaded: string[],
 *   message: string | null,
 * }}
 */
function evaluateWorkloadBalance(technicianRows) {
  if (!Array.isArray(technicianRows) || technicianRows.length === 0) {
    return {
      isImbalanced: false,
      spread: 0,
      minOpen: 0,
      maxOpen: 0,
      overloaded: [],
      underloaded: [],
      message: null,
    };
  }

  const openCounts = technicianRows.map((row) => row.open);
  const minOpen = Math.min(...openCounts);
  const maxOpen = Math.max(...openCounts);
  const spread = maxOpen - minOpen;
  const isImbalanced = spread >= WORKLOAD_SPREAD_WARNING_THRESHOLD;

  const overloaded = technicianRows
    .filter((row) => row.open === maxOpen)
    .map((row) => row.name);
  const underloaded = technicianRows
    .filter((row) => row.open === minOpen)
    .map((row) => row.name);

  const message = isImbalanced
    ? `Workload imbalance detected: open tickets range from ${minOpen} (${underloaded.join(', ')}) to ${maxOpen} (${overloaded.join(', ')}) — a spread of ${spread}. Consider transferring open tickets to balance the queue.`
    : null;

  return {
    isImbalanced,
    spread,
    minOpen,
    maxOpen,
    overloaded,
    underloaded,
    message,
  };
}

/**
 * Builds the single MongoDB $facet aggregation pipeline for the manager dashboard.
 * @param {{ now: Date, thresholdDays: number, timeZone: string }} params
 * @returns {Array<object>} MongoDB aggregation pipeline stages.
 */
function buildDashboardPipeline({ now, thresholdDays, timeZone }) {
  const cutoffDate = new Date(now.getTime() - thresholdDays * MS_PER_DAY);
  const { prevMonthStartUtc, currentMonthStartUtc, nextMonthStartUtc } =
    getMonthBoundsInTimeZone(now, timeZone);

  return [
    {
      $facet: {
        countsByStatus: [
          {
            $group: {
              _id: '$status',
              count: { $sum: 1 },
            },
          },
        ],
        countsByTechnician: [
          {
            $group: {
              _id: { $ifNull: ['$assignee', UNASSIGNED_BUCKET] },
              open: {
                $sum: { $cond: [{ $in: ['$status', OPEN_STATUSES] }, 1, 0] },
              },
              inProgress: {
                $sum: { $cond: [{ $eq: ['$status', STATUSES.IN_PROGRESS] }, 1, 0] },
              },
              resolved: {
                $sum: { $cond: [{ $eq: ['$status', STATUSES.RESOLVED] }, 1, 0] },
              },
              total: { $sum: 1 },
            },
          },
        ],
        transfersOut: [
          { $unwind: '$history' },
          {
            $match: {
              'history.type': HISTORY_TYPES.TRANSFERRED,
              'history.from': { $ne: null },
            },
          },
          {
            $group: {
              _id: '$history.from',
              count: { $sum: 1 },
            },
          },
        ],
        transfersIn: [
          { $unwind: '$history' },
          {
            $match: {
              'history.type': HISTORY_TYPES.TRANSFERRED,
              'history.to': { $ne: null },
            },
          },
          {
            $group: {
              _id: '$history.to',
              count: { $sum: 1 },
            },
          },
        ],
        unassignedCount: [
          {
            $match: {
              status: { $in: OPEN_STATUSES },
              assignee: null,
            },
          },
          { $count: 'count' },
        ],
        oldestUnassigned: [
          {
            $match: {
              status: { $in: OPEN_STATUSES },
              assignee: null,
            },
          },
          { $sort: { createdAt: 1, sequence: 1 } },
          { $limit: 5 },
          {
            $project: {
              _id: 1,
              ticketNumber: 1,
              title: 1,
              category: 1,
              status: 1,
              claimedUrgency: 1,
              requesterName: 1,
              createdAt: 1,
            },
          },
        ],
        ageingTickets: [
          {
            $match: {
              status: { $in: OPEN_STATUSES },
              createdAt: { $lt: cutoffDate },
            },
          },
          { $sort: { createdAt: 1, sequence: 1 } },
          {
            $project: {
              _id: 1,
              ticketNumber: 1,
              title: 1,
              category: 1,
              status: 1,
              assignee: 1,
              priority: 1,
              claimedUrgency: 1,
              requesterName: 1,
              createdAt: 1,
            },
          },
        ],
        closedThisMonth: [
          {
            $match: {
              status: STATUSES.RESOLVED,
              resolvedAt: { $gte: currentMonthStartUtc, $lt: nextMonthStartUtc },
            },
          },
          { $count: 'count' },
        ],
        closedLastMonth: [
          {
            $match: {
              status: STATUSES.RESOLVED,
              resolvedAt: { $gte: prevMonthStartUtc, $lt: currentMonthStartUtc },
            },
          },
          { $count: 'count' },
        ],
        averageResolution: [
          {
            $match: {
              status: STATUSES.RESOLVED,
              resolvedAt: { $ne: null },
            },
          },
          {
            $group: {
              _id: null,
              avgMs: { $avg: { $subtract: ['$resolvedAt', '$createdAt'] } },
              resolvedTotal: { $sum: 1 },
            },
          },
        ],
      },
    },
  ];
}

/**
 * Executes the single-$facet MongoDB aggregation pipeline and shapes the manager dashboard payload.
 * @param {object} [options]
 * @param {number} [options.thresholdDays=env.AGEING_THRESHOLD_DAYS] - Overdue threshold in days (1-60).
 * @param {Date} [options.now=new Date()] - Reference clock (injectable for frozen-clock tests).
 * @param {string} [options.timeZone=env.TIMEZONE] - Calendar month timezone (default Asia/Kolkata).
 * @returns {Promise<object>}
 */
async function getDashboardMetrics({
  thresholdDays = env.AGEING_THRESHOLD_DAYS,
  now = new Date(),
  timeZone = env.TIMEZONE,
} = {}) {
  const monthBounds = getMonthBoundsInTimeZone(now, timeZone);
  const pipeline = buildDashboardPipeline({ now, thresholdDays, timeZone });
  const [facetResult = {}] = await Ticket.aggregate(pipeline);

  // a) countsByStatus
  const countsByStatus = {};
  STATUS_LIST.forEach((status) => {
    countsByStatus[status] = 0;
  });
  (facetResult.countsByStatus || []).forEach((row) => {
    if (Object.prototype.hasOwnProperty.call(countsByStatus, row._id)) {
      countsByStatus[row._id] = row.count;
    }
  });

  // b) countsByTechnician + transfersIn / transfersOut + Unassigned bucket
  const techBuckets = new Map();
  (facetResult.countsByTechnician || []).forEach((row) => {
    techBuckets.set(row._id, row);
  });

  const transfersOutMap = new Map(
    (facetResult.transfersOut || []).map((row) => [row._id, row.count])
  );
  const transfersInMap = new Map(
    (facetResult.transfersIn || []).map((row) => [row._id, row.count])
  );

  const technicianRows = TECHNICIANS.map((tech) => {
    const bucket = techBuckets.get(tech.name) || {};
    return {
      name: tech.name,
      isManager: Boolean(tech.isManager),
      open: bucket.open || 0,
      inProgress: bucket.inProgress || 0,
      resolved: bucket.resolved || 0,
      total: bucket.total || 0,
      transfersIn: transfersInMap.get(tech.name) || 0,
      transfersOut: transfersOutMap.get(tech.name) || 0,
    };
  });

  const unassignedBucket = techBuckets.get(UNASSIGNED_BUCKET) || {};
  const countsByTechnician = [
    ...technicianRows,
    {
      name: UNASSIGNED_BUCKET,
      isManager: false,
      isUnassignedBucket: true,
      open: unassignedBucket.open || 0,
      inProgress: unassignedBucket.inProgress || 0,
      resolved: unassignedBucket.resolved || 0,
      total: unassignedBucket.total || 0,
      transfersIn: 0,
      transfersOut: 0,
    },
  ];

  const workloadBalance = evaluateWorkloadBalance(technicianRows);

  // c) unassignedCount + 5 oldest unassigned open tickets
  const unassignedCount =
    facetResult.unassignedCount && facetResult.unassignedCount[0]
      ? facetResult.unassignedCount[0].count
      : 0;
  const oldestUnassigned = (facetResult.oldestUnassigned || []).map((doc) => ({
    ...doc,
    id: String(doc._id),
    ...computeTicketAge(doc, { now, ageingThresholdDays: thresholdDays }),
  }));

  // d) ageingTickets
  const ageingItems = (facetResult.ageingTickets || []).map((doc) => ({
    ...doc,
    id: String(doc._id),
    ...computeTicketAge(doc, { now, ageingThresholdDays: thresholdDays }),
  }));

  // e) closedThisMonth & closedLastMonth
  const closedThisMonth =
    facetResult.closedThisMonth && facetResult.closedThisMonth[0]
      ? facetResult.closedThisMonth[0].count
      : 0;
  const closedLastMonth =
    facetResult.closedLastMonth && facetResult.closedLastMonth[0]
      ? facetResult.closedLastMonth[0].count
      : 0;

  // f) averageResolutionDays
  const avgEntry =
    facetResult.averageResolution && facetResult.averageResolution[0]
      ? facetResult.averageResolution[0]
      : null;
  const averageResolutionDays =
    avgEntry && typeof avgEntry.avgMs === 'number'
      ? Number((Math.max(0, avgEntry.avgMs) / MS_PER_DAY).toFixed(1))
      : 0;

  return {
    thresholdDays,
    timeZone: monthBounds.timeZone,
    currentMonthLabel: monthBounds.currentMonthLabel,
    prevMonthLabel: monthBounds.prevMonthLabel,
    countsByStatus,
    countsByTechnician,
    workloadBalance,
    unassignedCount,
    oldestUnassigned,
    ageingTickets: {
      count: ageingItems.length,
      thresholdDays,
      items: ageingItems,
    },
    closedThisMonth,
    closedLastMonth,
    averageResolutionDays,
  };
}

module.exports = {
  getZonedParts,
  zonedMonthStartToUtc,
  getMonthBoundsInTimeZone,
  evaluateWorkloadBalance,
  buildDashboardPipeline,
  getDashboardMetrics,
};
