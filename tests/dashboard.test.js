const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';

const app = require('../src/app').createApp({ authRateLimitMax: 500 });
const Ticket = require('../src/models/Ticket');
const User = require('../src/models/User');
const dashboardService = require('../src/services/dashboardService');
const {
  createEmployeeAgent,
  createTechnicianAgent,
} = require('./helpers/authHelper');
const {
  STATUSES,
  HISTORY_TYPES,
  TECHNICIANS,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../src/config/constants');

const MANAGER = TECHNICIANS.find((t) => t.isManager);
const TECH_2 = TECHNICIANS[1];
const TECH_3 = TECHNICIANS[2];

let mongoServer;

jest.setTimeout(60000);

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all([Ticket.init(), User.init()]);
});

afterEach(async () => {
  await Promise.all([Ticket.deleteMany({}), User.deleteMany({})]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Module 9 — Manager Dashboard ($facet Aggregation & /dashboard UI)', () => {
  it('renders /dashboard EJS shell cleanly for authenticated users', async () => {
    const mgr = await createTechnicianAgent(app, MANAGER);
    const res = await mgr.agent.get('/dashboard');
    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('dashboardForbiddenState');
    expect(res.text).toContain('thresholdDaysInput');
    expect(res.text).toContain('statusChartList');
    expect(res.text).toContain('techWorkloadList');
    expect(res.text).toContain('Nothing overdue');
    expect(res.text).toContain('/js/dashboard.js');
  });

  it('enforces manager-only access on GET /api/dashboard', async () => {
    const emp = await createEmployeeAgent(app, { name: 'Jordan Lee' });
    const empRes = await emp.agent.get('/api/dashboard');
    expect(empRes.status).toBe(HTTP_STATUS.FORBIDDEN);

    const tech = await createTechnicianAgent(app, TECH_2);
    const techRes = await tech.agent.get('/api/dashboard');
    expect(techRes.status).toBe(HTTP_STATUS.FORBIDDEN);
    expect(techRes.body.error.code).toBe(ERROR_CODES.FORBIDDEN);

    const mgr = await createTechnicianAgent(app, MANAGER);
    const mgrRes = await mgr.agent.get('/api/dashboard');
    expect(mgrRes.status).toBe(HTTP_STATUS.OK);
  });

  it('validates thresholdDays between 1 and 60', async () => {
    const mgr = await createTechnicianAgent(app, MANAGER);
    const tooLow = await mgr.agent.get('/api/dashboard?thresholdDays=0');
    expect(tooLow.status).toBe(HTTP_STATUS.BAD_REQUEST);

    const tooHigh = await mgr.agent.get('/api/dashboard?thresholdDays=61');
    expect(tooHigh.status).toBe(HTTP_STATUS.BAD_REQUEST);

    const nonInt = await mgr.agent.get('/api/dashboard?thresholdDays=abc');
    expect(nonInt.status).toBe(HTTP_STATUS.BAD_REQUEST);
  });

  it('computes all $facet metrics, Asia/Kolkata month boundaries (23:30 vs 00:15 IST), transfers in/out, and workload warning with a frozen clock', async () => {
    // Frozen clock: 2026-12-15 12:00 UTC (2026-12-15 17:30 IST)
    const frozenNow = new Date('2026-12-15T12:00:00.000Z');
    const dayMs = 24 * 60 * 60 * 1000;

    await Ticket.insertMany(
      [
        // 1. Open, assigned to MANAGER, 10 days old (overdue for threshold=3)
        {
          sequence: 1,
          ticketNumber: 'IT-0001',
          category: 'Network',
          title: 'Open 10d manager ticket',
          status: STATUSES.IN_PROGRESS,
          assignee: MANAGER.name,
          createdAt: new Date(frozenNow.getTime() - 10 * dayMs),
          updatedAt: frozenNow,
        },
        // 2. Open, assigned to MANAGER (transferred from TECH_2), 5 days old (overdue)
        {
          sequence: 2,
          ticketNumber: 'IT-0002',
          category: 'Hardware',
          title: 'Open 5d transferred to manager',
          status: STATUSES.NEW,
          assignee: MANAGER.name,
          createdAt: new Date(frozenNow.getTime() - 5 * dayMs),
          updatedAt: frozenNow,
          history: [
            {
              type: HISTORY_TYPES.TRANSFERRED,
              by: TECH_2.name,
              at: new Date(frozenNow.getTime() - 4 * dayMs),
              from: TECH_2.name,
              to: MANAGER.name,
              reason: 'Escalating hardware warranty check to Alex.',
            },
          ],
        },
        // 3. Open, assigned to MANAGER, 1 day old (not overdue; creates spread: MANAGER=3 open, TECH_2=0, TECH_3=0)
        {
          sequence: 3,
          ticketNumber: 'IT-0003',
          category: 'Software',
          title: 'Open 1d manager ticket',
          status: STATUSES.REOPENED,
          assignee: MANAGER.name,
          createdAt: new Date(frozenNow.getTime() - 1 * dayMs),
          updatedAt: frozenNow,
        },
        // 4. Resolved at 2026-11-30 23:30 IST (= 2026-11-30T18:00:00Z) -> belongs to NOVEMBER (last month!)
        {
          sequence: 4,
          ticketNumber: 'IT-0004',
          category: 'Email/Accounts',
          title: 'Resolved Nov 30 23:30 IST',
          status: STATUSES.RESOLVED,
          assignee: TECH_2.name,
          resolutionNote: 'Reset user MFA token before midnight IST.',
          createdAt: new Date('2026-11-28T18:00:00.000Z'), // 2.0 days to resolve
          resolvedAt: new Date('2026-11-30T18:00:00.000Z'),
          updatedAt: new Date('2026-11-30T18:00:00.000Z'),
        },
        // 5. Resolved at 2026-12-01 00:15 IST (= 2026-11-30T18:45:00Z) -> belongs to DECEMBER (this month!)
        {
          sequence: 5,
          ticketNumber: 'IT-0005',
          category: 'Printer',
          title: 'Resolved Dec 01 00:15 IST',
          status: STATUSES.RESOLVED,
          assignee: TECH_3.name,
          resolutionNote: 'Replaced toner cartridge after midnight IST.',
          createdAt: new Date('2026-11-26T18:45:00.000Z'), // 4.0 days to resolve
          resolvedAt: new Date('2026-11-30T18:45:00.000Z'),
          updatedAt: new Date('2026-11-30T18:45:00.000Z'),
        },
        // 6..11: Six legacy unassigned open tickets (should return top 5 oldest in oldestUnassigned!)
        ...[14, 12, 9, 7, 6, 2].map((daysAgo, idx) => ({
          sequence: 6 + idx,
          ticketNumber: `IT-000${6 + idx}`,
          category: 'Other',
          title: `Legacy unassigned ${daysAgo}d`,
          status: STATUSES.NEW,
          assignee: null,
          createdAt: new Date(frozenNow.getTime() - daysAgo * dayMs),
          updatedAt: frozenNow,
        })),
      ],
      { timestamps: false }
    );

    const metrics = await dashboardService.getDashboardMetrics({
      thresholdDays: 3,
      now: frozenNow,
      timeZone: 'Asia/Kolkata',
    });

    expect(metrics.currentMonthLabel).toBe('2026-12');
    expect(metrics.prevMonthLabel).toBe('2026-11');

    // a) countsByStatus
    expect(metrics.countsByStatus).toEqual({
      [STATUSES.NEW]: 7,
      [STATUSES.IN_PROGRESS]: 1,
      [STATUSES.RESOLVED]: 2,
      [STATUSES.REOPENED]: 1,
    });

    // b) countsByTechnician + transfersIn / transfersOut + workloadBalance
    const mgrRow = metrics.countsByTechnician.find((r) => r.name === MANAGER.name);
    const tech2Row = metrics.countsByTechnician.find((r) => r.name === TECH_2.name);
    const tech3Row = metrics.countsByTechnician.find((r) => r.name === TECH_3.name);
    const unassignedRow = metrics.countsByTechnician.find((r) => r.isUnassignedBucket);

    expect(mgrRow).toMatchObject({
      open: 3,
      inProgress: 1,
      resolved: 0,
      total: 3,
      transfersIn: 1,
      transfersOut: 0,
    });
    expect(tech2Row).toMatchObject({
      open: 0,
      resolved: 1,
      transfersIn: 0,
      transfersOut: 1,
    });
    expect(tech3Row).toMatchObject({
      open: 0,
      resolved: 1,
      transfersIn: 0,
      transfersOut: 0,
    });
    expect(unassignedRow.open).toBe(6);

    expect(metrics.workloadBalance.isImbalanced).toBe(true);
    expect(metrics.workloadBalance.spread).toBe(3);
    expect(metrics.workloadBalance.message).toMatch(/imbalance/i);

    // c) unassignedCount + 5 oldest unassigned
    expect(metrics.unassignedCount).toBe(6);
    expect(metrics.oldestUnassigned).toHaveLength(5);
    expect(metrics.oldestUnassigned.map((t) => t.ticketNumber)).toEqual([
      'IT-0006',
      'IT-0007',
      'IT-0008',
      'IT-0009',
      'IT-0010',
    ]);

    // d) ageingTickets (> 3 days old, sorted oldest first)
    // Open > 3d: IT-0006(14d), IT-0007(12d), IT-0001(10d), IT-0008(9d), IT-0009(7d), IT-0010(6d), IT-0002(5d) -> 7 items
    expect(metrics.ageingTickets.count).toBe(7);
    expect(metrics.ageingTickets.items[0].ticketNumber).toBe('IT-0006');
    expect(metrics.ageingTickets.items[0].daysOverThreshold).toBe(11);

    // e) IST month boundary verification!
    expect(metrics.closedThisMonth).toBe(1); // Dec 01 00:15 IST
    expect(metrics.closedLastMonth).toBe(1); // Nov 30 23:30 IST

    // f) averageResolutionDays: (2.0 + 4.0) / 2 = 3.0
    expect(metrics.averageResolutionDays).toBe(3.0);
  });

  it('supports explain("executionStats") on the dashboard $facet pipeline', async () => {
    const pipeline = dashboardService.buildDashboardPipeline({
      now: new Date('2026-12-15T12:00:00.000Z'),
      thresholdDays: 3,
      timeZone: 'Asia/Kolkata',
    });

    const explanation = await Ticket.aggregate(pipeline).explain('executionStats');
    expect(explanation).toBeDefined();
    expect(explanation.ok).toBe(1);
  });
});
