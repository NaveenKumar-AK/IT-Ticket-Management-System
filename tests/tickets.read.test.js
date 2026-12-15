const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';

const app = require('../src/app');
const Ticket = require('../src/models/Ticket');
const User = require('../src/models/User');
const { createEmployeeAgent, createTechnicianAgent } = require('./helpers/authHelper');
const {
  ROLES,
  STATUSES,
  HISTORY_TYPES,
  TECHNICIANS,
  TECHNICIAN_NAMES,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../src/config/constants');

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

describe('Module 5 — Ticket List & Detail Read APIs + /tickets UI', () => {
  async function seedReadFixtures() {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;

    return Ticket.insertMany(
      [
        {
          sequence: 1,
          ticketNumber: 'IT-0001',
          requesterName: 'Alice Verma',
          category: 'Network',
          title: 'VPN drops on C++ build workstation',
          status: STATUSES.IN_PROGRESS,
          assignee: TECHNICIAN_NAMES[0],
          priority: 'High',
          claimedUrgency: 'Critical',
          createdAt: new Date(now - 12 * day),
          updatedAt: new Date(now - 1 * day),
          history: [
            { type: HISTORY_TYPES.CREATED, by: 'Alice Verma', at: new Date(now - 12 * day), to: STATUSES.NEW },
            {
              type: HISTORY_TYPES.TRANSFERRED,
              by: TECHNICIAN_NAMES[1],
              at: new Date(now - 11 * day),
              from: TECHNICIAN_NAMES[1],
              to: TECHNICIAN_NAMES[0],
              reason: 'Routing VPN build issue to Alex Rivera.',
            },
          ],
        },
        {
          sequence: 2,
          ticketNumber: 'IT-0002',
          requesterName: 'Bharat Rao',
          category: 'Hardware',
          title: 'Docking station flickering',
          status: STATUSES.NEW,
          assignee: null,
          priority: null,
          claimedUrgency: 'Medium',
          createdAt: new Date(now - 4 * day),
          updatedAt: new Date(now - 4 * day),
        },
        {
          sequence: 3,
          ticketNumber: 'IT-0003',
          requesterName: 'Alice Verma',
          category: 'Software',
          title: 'Figma PDF export crash',
          status: STATUSES.REOPENED,
          assignee: TECHNICIAN_NAMES[1],
          priority: 'Medium',
          claimedUrgency: 'High',
          createdAt: new Date(now - 1 * day),
          updatedAt: new Date(now - 1 * day),
        },
        {
          sequence: 4,
          ticketNumber: 'IT-0004',
          requesterName: 'Chitra Nair',
          category: 'Printer',
          title: '3rd Floor Printer offline',
          status: STATUSES.RESOLVED,
          assignee: TECHNICIAN_NAMES[2],
          priority: 'Low',
          claimedUrgency: 'Low',
          resolutionNote: 'Restarted print spooler and assigned static DHCP lease.',
          resolvedAt: new Date(now - 1 * day),
          createdAt: new Date(now - 8 * day),
          updatedAt: new Date(now - 1 * day),
        },
        {
          sequence: 5,
          ticketNumber: 'IT-0005',
          requesterName: 'Deepak Sen',
          category: 'Access/Permissions',
          title: 'GitHub SSO reset needed',
          status: STATUSES.RESOLVED,
          assignee: TECHNICIAN_NAMES[0],
          priority: 'High',
          claimedUrgency: 'Critical',
          resolutionNote: 'Re-synced SAML assertion and verified access.',
          resolvedAt: new Date(now - 5 * day),
          createdAt: new Date(now - 10 * day),
          updatedAt: new Date(now - 5 * day),
          comments: [
            { author: 'Deepak Sen', role: ROLES.EMPLOYEE, text: 'Verified working now.' },
          ],
          history: [
            { type: HISTORY_TYPES.CREATED, by: 'Deepak Sen', at: new Date(now - 10 * day), to: STATUSES.NEW },
          ],
        },
      ],
      { timestamps: false }
    );
  }

  it('renders /tickets EJS page cleanly when authenticated with My tickets toggle and legacy Unassigned filter', async () => {
    const { agent } = await createEmployeeAgent(app);
    const res = await agent.get('/tickets');
    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('ticketsTableBody');
    expect(res.text).toContain('techScopeTabs');
    expect(res.text).toContain('My tickets');
    expect(res.text).toContain('filterAssignee');
    expect(res.text).toContain('Unassigned (Legacy)');
    expect(res.text).toContain('/js/tickets.js');
  });

  it('sorts open tickets oldest-first then resolved by most recent and computes age and transfer flags (Manager full view)', async () => {
    await seedReadFixtures();
    const { agent } = await createTechnicianAgent(app, TECHNICIANS[0]);

    const res = await agent.get('/api/tickets');
    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.body.total).toBe(5);
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(20);
    expect(res.body.totalPages).toBe(1);

    const orderedNumbers = res.body.items.map((item) => item.ticketNumber);
    expect(orderedNumbers).toEqual(['IT-0001', 'IT-0002', 'IT-0003', 'IT-0004', 'IT-0005']);

    const [first, second, third, fourth] = res.body.items;
    expect(first.isOverdue).toBe(true);
    expect(first.isTransferred).toBe(true);
    expect(first.transferCount).toBe(1);
    expect(first.ageLabel).toMatch(/raised 12 days ago/);
    expect(second.isOverdue).toBe(true);
    expect(second.isTransferred).toBe(false);
    expect(third.isOverdue).toBe(false);
    expect(fourth.isOverdue).toBe(false);
    expect(fourth.ageLabel).toBe('resolved in 7 days');
  });

  it('filters by status, technician, and literal "unassigned" for IT Manager', async () => {
    await seedReadFixtures();
    const { agent } = await createTechnicianAgent(app, TECHNICIANS[0]);

    const statusRes = await agent.get('/api/tickets?status=Reopened');
    expect(statusRes.status).toBe(HTTP_STATUS.OK);
    expect(statusRes.body.items.map((i) => i.ticketNumber)).toEqual(['IT-0003']);

    const techRes = await agent.get(`/api/tickets?assignee=${encodeURIComponent(TECHNICIAN_NAMES[0])}`);
    expect(techRes.status).toBe(HTTP_STATUS.OK);
    expect(techRes.body.items.map((i) => i.ticketNumber)).toEqual(['IT-0001', 'IT-0005']);

    const unassignedRes = await agent.get('/api/tickets?assignee=unassigned');
    expect(unassignedRes.status).toBe(HTTP_STATUS.OK);
    expect(unassignedRes.body.items.map((i) => i.ticketNumber)).toEqual(['IT-0002']);
  });

  it('supports case-insensitive partial search on title and requesterName with safe regex escaping', async () => {
    await seedReadFixtures();
    const { agent } = await createTechnicianAgent(app, TECHNICIANS[0]);

    const byTitlePartial = await agent.get('/api/tickets?q=flicker');
    expect(byTitlePartial.status).toBe(HTTP_STATUS.OK);
    expect(byTitlePartial.body.items.map((i) => i.ticketNumber)).toEqual(['IT-0002']);

    const byRequesterPartial = await agent.get('/api/tickets?q=verma');
    expect(byRequesterPartial.status).toBe(HTTP_STATUS.OK);
    expect(byRequesterPartial.body.items.map((i) => i.ticketNumber)).toEqual(['IT-0001', 'IT-0003']);

    const withRegexChars = await agent.get(`/api/tickets?q=${encodeURIComponent('C++')}`);
    expect(withRegexChars.status).toBe(HTTP_STATUS.OK);
    expect(withRegexChars.body.items.map((i) => i.ticketNumber)).toEqual(['IT-0001']);
  });

  it('combines status, assignee, and q filters with AND logic', async () => {
    await seedReadFixtures();
    const { agent } = await createTechnicianAgent(app, TECHNICIANS[0]);

    const combinedRes = await agent.get(
      `/api/tickets?status=In%20Progress&assignee=${encodeURIComponent(TECHNICIAN_NAMES[0])}&q=alice`
    );
    expect(combinedRes.status).toBe(HTTP_STATUS.OK);
    expect(combinedRes.body.items.map((i) => i.ticketNumber)).toEqual(['IT-0001']);

    const emptyCombined = await agent.get(
      `/api/tickets?status=Resolved&assignee=${encodeURIComponent(TECHNICIAN_NAMES[0])}&q=alice`
    );
    expect(emptyCombined.status).toBe(HTTP_STATUS.OK);
    expect(emptyCombined.body.items).toEqual([]);
    expect(emptyCombined.body.total).toBe(0);
    expect(emptyCombined.body.totalPages).toBe(0);
  });

  it('handles pagination boundaries and rejects invalid query params', async () => {
    await seedReadFixtures();
    const { agent } = await createTechnicianAgent(app, TECHNICIANS[0]);

    const page1 = await agent.get('/api/tickets?page=1&limit=2');
    expect(page1.status).toBe(HTTP_STATUS.OK);
    expect(page1.body.items).toHaveLength(2);
    expect(page1.body.total).toBe(5);
    expect(page1.body.totalPages).toBe(3);

    const page3 = await agent.get('/api/tickets?page=3&limit=2');
    expect(page3.status).toBe(HTTP_STATUS.OK);
    expect(page3.body.items).toHaveLength(1);
    expect(page3.body.items[0].ticketNumber).toBe('IT-0005');

    const pastEnd = await agent.get('/api/tickets?page=4&limit=2');
    expect(pastEnd.status).toBe(HTTP_STATUS.OK);
    expect(pastEnd.body.items).toEqual([]);

    const badStatus = await agent.get('/api/tickets?status=Closed');
    expect(badStatus.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(badStatus.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);

    const badLimit = await agent.get('/api/tickets?limit=500');
    expect(badLimit.status).toBe(HTTP_STATUS.BAD_REQUEST);
  });

  it('fetches full ticket details on GET /api/tickets/:id for IT Manager and validates ObjectId / 404', async () => {
    const docs = await seedReadFixtures();
    const target = docs[4];
    const { agent } = await createTechnicianAgent(app, TECHNICIANS[0]);

    const detailRes = await agent.get(`/api/tickets/${target._id}`);
    expect(detailRes.status).toBe(HTTP_STATUS.OK);
    expect(detailRes.body.ticket.ticketNumber).toBe('IT-0005');
    expect(detailRes.body.ticket.comments).toHaveLength(1);
    expect(detailRes.body.ticket.history).toHaveLength(1);
    expect(detailRes.body.ticket.ageLabel).toBe('resolved in 5 days');

    const badIdRes = await agent.get('/api/tickets/not-a-valid-objectid');
    expect(badIdRes.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(badIdRes.body.error.code).toBe(ERROR_CODES.BAD_REQUEST);

    const missingId = new mongoose.Types.ObjectId();
    const missingRes = await agent.get(`/api/tickets/${missingId}`);
    expect(missingRes.status).toBe(HTTP_STATUS.NOT_FOUND);
    expect(missingRes.body.error.code).toBe(ERROR_CODES.NOT_FOUND);
  });

  it('restricts employees strictly to their own raised tickets and their statuses, and restricts non-manager technicians to assigned/own tickets', async () => {
    const empA = await createEmployeeAgent(app, {
      name: 'Jordan Lee',
      email: 'jordan.a@company.com',
    });
    const empB = await createEmployeeAgent(app, {
      name: 'Jordan Lee', // Same display name, different authenticated user ID
      email: 'jordan.b@company.com',
    });
    const mgr = await createTechnicianAgent(app, TECHNICIANS[0]);
    const priya = await createTechnicianAgent(app, TECHNICIANS[1]);
    const marcus = await createTechnicianAgent(app, TECHNICIANS[2]);

    // Employee A creates 2 tickets (assigned to Alex [0] and Priya [1] via round-robin)
    const a1 = await empA.agent
      .post('/api/tickets')
      .set('X-CSRF-Token', empA.csrfToken)
      .send({ requesterName: '   ', category: 'Hardware', title: 'Emp A laptop issue' });
    const a2 = await empA.agent
      .post('/api/tickets')
      .set('X-CSRF-Token', empA.csrfToken)
      .send({ requesterName: 'Jordan Lee', category: 'Software', title: 'Emp A Excel crash' });

    // Employee B creates 1 ticket (assigned to Marcus [2])
    const b1 = await empB.agent
      .post('/api/tickets')
      .set('X-CSRF-Token', empB.csrfToken)
      .send({ requesterName: 'Jordan Lee', category: 'Network', title: 'Emp B VPN issue' });

    // Employee A sees ONLY their 2 tickets and their statuses
    const listA = await empA.agent.get('/api/tickets');
    expect(listA.status).toBe(HTTP_STATUS.OK);
    expect(listA.body.total).toBe(2);
    expect(listA.body.items.map((t) => t.title)).toEqual(
      expect.arrayContaining(['Emp A laptop issue', 'Emp A Excel crash'])
    );

    // Employee A gets 403 when trying to view Employee B's ticket detail
    const aViewB = await empA.agent.get(`/api/tickets/${b1.body.ticket._id}`);
    expect(aViewB.status).toBe(HTTP_STATUS.FORBIDDEN);
    expect(aViewB.body.error.code).toBe(ERROR_CODES.FORBIDDEN);

    // Employee B sees ONLY their 1 ticket (even with matching display name!)
    const listB = await empB.agent.get('/api/tickets');
    expect(listB.status).toBe(HTTP_STATUS.OK);
    expect(listB.body.total).toBe(1);
    expect(listB.body.items[0].title).toBe('Emp B VPN issue');

    // Non-manager Technician Priya sees only her assigned ticket (a2), NOT Marcus's (b1) or Alex's (a1)
    const listPriya = await priya.agent.get('/api/tickets');
    expect(listPriya.status).toBe(HTTP_STATUS.OK);
    expect(listPriya.body.items.map((t) => t.title)).toEqual(['Emp A Excel crash']);
    const priyaViewMarcus = await priya.agent.get(`/api/tickets/${b1.body.ticket._id}`);
    expect(priyaViewMarcus.status).toBe(HTTP_STATUS.FORBIDDEN);

    const listMarcus = await marcus.agent.get('/api/tickets');
    expect(listMarcus.status).toBe(HTTP_STATUS.OK);
    expect(listMarcus.body.items.map((t) => t.title)).toEqual(['Emp B VPN issue']);

    // IT Manager sees ALL 3 tickets
    const listMgr = await mgr.agent.get('/api/tickets');
    expect(listMgr.status).toBe(HTTP_STATUS.OK);
    expect(listMgr.body.total).toBe(3);
  });
});
