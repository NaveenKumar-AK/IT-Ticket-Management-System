const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';

const app = require('../src/app');
const Ticket = require('../src/models/Ticket');
const dashboardService = require('../src/services/dashboardService');
const {
  ROLES,
  STATUSES,
  HISTORY_TYPES,
  TECHNICIANS,
  HEADERS,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../src/config/constants');

const MANAGER = TECHNICIANS.find((t) => t.isManager);
const TECH_2 = TECHNICIANS[1];

let mongoServer;

jest.setTimeout(60000);

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Ticket.init();
});

afterEach(async () => {
  await Ticket.deleteMany({});
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Module 10 — End-to-End Happy Path & Request-ID Tracing', () => {
  const employeeHeaders = {
    [HEADERS.USER_NAME]: 'Jordan Lee',
    [HEADERS.USER_ROLE]: ROLES.EMPLOYEE,
  };

  function techHeaders(tech) {
    return {
      [HEADERS.USER_NAME]: tech.name,
      [HEADERS.USER_ROLE]: ROLES.TECHNICIAN,
    };
  }

  it('runs the full E2E lifecycle: raise -> round-robin assign -> transfer -> in progress -> resolve -> reopen -> resolve -> closedThisMonth', async () => {
    // 1. Employee raises a ticket
    const raiseRes = await request(app)
      .post('/api/tickets')
      .set(employeeHeaders)
      .set('X-Request-Id', 'e2e-trace-001')
      .send({
        requesterName: 'Jordan Lee',
        category: 'Network',
        title: 'Corporate VPN disconnects after 10 minutes',
        description: 'Occurs on macOS 15 from home network.',
        claimedUrgency: 'High',
      });

    expect(raiseRes.status).toBe(HTTP_STATUS.CREATED);
    expect(raiseRes.headers['x-request-id']).toBe('e2e-trace-001');
    const ticketId = raiseRes.body.ticket._id;
    expect(raiseRes.body.ticket.ticketNumber).toBe('IT-0001');
    expect(raiseRes.body.ticket.assignee).toBe(MANAGER.name); // T1 round-robin
    expect(raiseRes.body.ticket.status).toBe(STATUSES.NEW);
    expect(raiseRes.body.ticket.priority).toBeNull();

    // 2. Manager transfers ticket to TECH_2 with a required note
    const transferRes = await request(app)
      .patch(`/api/tickets/${ticketId}/transfer`)
      .set(techHeaders(MANAGER))
      .send({
        toTechnician: TECH_2.name,
        note: 'Priya handles VPN client certificate and profile debugging.',
      });
    expect(transferRes.status).toBe(HTTP_STATUS.OK);
    expect(transferRes.body.ticket.assignee).toBe(TECH_2.name);
    expect(transferRes.body.ticket.isTransferred).toBe(true);

    // 3. Assigned technician sets priority separately from claimedUrgency
    const priorityRes = await request(app)
      .patch(`/api/tickets/${ticketId}/priority`)
      .set(techHeaders(TECH_2))
      .send({ priority: 'Critical' });
    expect(priorityRes.status).toBe(HTTP_STATUS.OK);
    expect(priorityRes.body.ticket.priority).toBe('Critical');
    expect(priorityRes.body.ticket.claimedUrgency).toBe('High');

    // 4. Assigned technician moves to In Progress
    const inProgressRes = await request(app)
      .patch(`/api/tickets/${ticketId}/status`)
      .set(techHeaders(TECH_2))
      .send({ status: STATUSES.IN_PROGRESS });
    expect(inProgressRes.status).toBe(HTTP_STATUS.OK);
    expect(inProgressRes.body.ticket.status).toBe(STATUSES.IN_PROGRESS);

    // 5. Technician adds diagnostic comment
    const commentRes = await request(app)
      .post(`/api/tickets/${ticketId}/comments`)
      .set(techHeaders(TECH_2))
      .send({ text: 'Pushed updated WireGuard MTU profile to your workstation.' });
    expect(commentRes.status).toBe(HTTP_STATUS.CREATED);

    // 6. Technician resolves with mandatory resolution note
    const resolve1Res = await request(app)
      .patch(`/api/tickets/${ticketId}/status`)
      .set(techHeaders(TECH_2))
      .send({
        status: STATUSES.RESOLVED,
        resolutionNote: 'Applied MTU 1380 fix and verified 30-minute continuous tunnel.',
      });
    expect(resolve1Res.status).toBe(HTTP_STATUS.OK);
    expect(resolve1Res.body.ticket.status).toBe(STATUSES.RESOLVED);
    expect(resolve1Res.body.ticket.resolvedAt).toBeTruthy();

    // 7. Employee reopens with reason
    const reopenRes = await request(app)
      .patch(`/api/tickets/${ticketId}/status`)
      .set(employeeHeaders)
      .send({
        status: STATUSES.REOPENED,
        reason: 'Dropped once more during morning standup video call.',
      });
    expect(reopenRes.status).toBe(HTTP_STATUS.OK);
    expect(reopenRes.body.ticket.status).toBe(STATUSES.REOPENED);
    expect(reopenRes.body.ticket.reopenCount).toBe(1);
    expect(reopenRes.body.ticket.resolvedAt).toBeNull();

    // 8. Technician resumes In Progress then resolves again
    const resumeRes = await request(app)
      .patch(`/api/tickets/${ticketId}/status`)
      .set(techHeaders(TECH_2))
      .send({ status: STATUSES.IN_PROGRESS });
    expect(resumeRes.status).toBe(HTTP_STATUS.OK);

    const resolve2Res = await request(app)
      .patch(`/api/tickets/${ticketId}/status`)
      .set(techHeaders(TECH_2))
      .send({
        status: STATUSES.RESOLVED,
        resolutionNote: 'Replaced corrupted client keypair and confirmed stable call.',
      });
    expect(resolve2Res.status).toBe(HTTP_STATUS.OK);

    // 9. Manager dashboard counts the ticket ONCE in closedThisMonth
    const dashRes = await request(app)
      .get('/api/dashboard')
      .set(techHeaders(MANAGER));
    expect(dashRes.status).toBe(HTTP_STATUS.OK);
    expect(dashRes.body.closedThisMonth).toBe(1);
    expect(dashRes.body.countsByStatus[STATUSES.RESOLVED]).toBe(1);
    expect(dashRes.body.ageingTickets.count).toBe(0);

    // 10. Detail view reflects full chronological audit trail
    const detailRes = await request(app)
      .get(`/api/tickets/${ticketId}`)
      .set(employeeHeaders);
    expect(detailRes.status).toBe(HTTP_STATUS.OK);
    expect(detailRes.body.ticket.history.map((h) => h.type)).toEqual([
      HISTORY_TYPES.CREATED,
      HISTORY_TYPES.AUTO_ASSIGNED,
      HISTORY_TYPES.TRANSFERRED,
      HISTORY_TYPES.PRIORITY_CHANGED,
      HISTORY_TYPES.STATUS_CHANGED,
      HISTORY_TYPES.COMMENTED,
      HISTORY_TYPES.STATUS_CHANGED,
      HISTORY_TYPES.STATUS_CHANGED,
      HISTORY_TYPES.STATUS_CHANGED,
      HISTORY_TYPES.STATUS_CHANGED,
    ]);
  });

  it('covers sort=newest/oldest, idempotent priority, invalid IDs/404s across mutations, and empty workload balance', async () => {
    const t1 = await request(app)
      .post('/api/tickets')
      .set(employeeHeaders)
      .send({ category: 'Hardware', title: 'Sort test ticket A' });
    const t2 = await request(app)
      .post('/api/tickets')
      .set(employeeHeaders)
      .send({ category: 'Software', title: 'Sort test ticket B' });

    const newest = await request(app).get('/api/tickets?sort=newest').set(employeeHeaders);
    expect(newest.status).toBe(HTTP_STATUS.OK);
    expect(newest.body.items[0].ticketNumber).toBe(t2.body.ticket.ticketNumber);

    const oldest = await request(app).get('/api/tickets?sort=oldest').set(employeeHeaders);
    expect(oldest.status).toBe(HTTP_STATUS.OK);
    expect(oldest.body.items[0].ticketNumber).toBe(t1.body.ticket.ticketNumber);

    // Idempotent priority update (same value twice -> 1 priority_changed entry)
    const ticketId = t1.body.ticket._id;
    await request(app)
      .patch(`/api/tickets/${ticketId}/priority`)
      .set(techHeaders(MANAGER))
      .send({ priority: 'Medium' });
    const samePri = await request(app)
      .patch(`/api/tickets/${ticketId}/priority`)
      .set(techHeaders(MANAGER))
      .send({ priority: 'Medium' });
    expect(samePri.status).toBe(HTTP_STATUS.OK);
    expect(samePri.body.ticket.history.filter((h) => h.type === HISTORY_TYPES.PRIORITY_CHANGED)).toHaveLength(1);

    // Invalid IDs & 404s across transfer / status / priority / comment
    const missingId = new mongoose.Types.ObjectId();
    const badTransfer = await request(app)
      .patch('/api/tickets/bad-id/transfer')
      .set(techHeaders(MANAGER))
      .send({ toTechnician: TECH_2.name, note: 'Valid note for bad id check.' });
    expect(badTransfer.status).toBe(HTTP_STATUS.BAD_REQUEST);

    const missingTransfer = await request(app)
      .patch(`/api/tickets/${missingId}/transfer`)
      .set(techHeaders(MANAGER))
      .send({ toTechnician: TECH_2.name, note: 'Valid note for missing id check.' });
    expect(missingTransfer.status).toBe(HTTP_STATUS.NOT_FOUND);

    const badStatus = await request(app)
      .patch('/api/tickets/bad-id/status')
      .set(techHeaders(MANAGER))
      .send({ status: STATUSES.IN_PROGRESS });
    expect(badStatus.status).toBe(HTTP_STATUS.BAD_REQUEST);

    const missingStatus = await request(app)
      .patch(`/api/tickets/${missingId}/status`)
      .set(techHeaders(MANAGER))
      .send({ status: STATUSES.IN_PROGRESS });
    expect(missingStatus.status).toBe(HTTP_STATUS.NOT_FOUND);

    const badPriority = await request(app)
      .patch('/api/tickets/bad-id/priority')
      .set(techHeaders(MANAGER))
      .send({ priority: 'High' });
    expect(badPriority.status).toBe(HTTP_STATUS.BAD_REQUEST);

    const missingPriority = await request(app)
      .patch(`/api/tickets/${missingId}/priority`)
      .set(techHeaders(MANAGER))
      .send({ priority: 'High' });
    expect(missingPriority.status).toBe(HTTP_STATUS.NOT_FOUND);

    const badComment = await request(app)
      .post('/api/tickets/bad-id/comments')
      .set(employeeHeaders)
      .send({ text: 'Invalid ticket id' });
    expect(badComment.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(badComment.body.error.code).toBe(ERROR_CODES.BAD_REQUEST);

    // Empty workload balance helper
    expect(dashboardService.evaluateWorkloadBalance([])).toEqual({
      isImbalanced: false,
      spread: 0,
      minOpen: 0,
      maxOpen: 0,
      overloaded: [],
      underloaded: [],
      message: null,
    });
  });
});
