const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';

const app = require('../src/app').createApp({ authRateLimitMax: 500 });
const Ticket = require('../src/models/Ticket');
const User = require('../src/models/User');
const {
  createEmployeeAgent,
  createAllTechnicianAgents,
} = require('./helpers/authHelper');
const {
  STATUSES,
  STATUS_LIST,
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
  jest.restoreAllMocks();
  await Promise.all([Ticket.deleteMany({}), User.deleteMany({})]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Module 7 — Status State Machine (PATCH /api/tickets/:id/status)', () => {
  let techAgents;
  let empSession;

  beforeEach(async () => {
    techAgents = await createAllTechnicianAgents(app);
    empSession = await createEmployeeAgent(app, { name: 'Jordan Lee' });
  });

  function techClient(tech) {
    return techAgents[tech.name];
  }

  async function seedTicket({ status = STATUSES.NEW, assignee = TECH_2.name, createdAt } = {}) {
    const payload = {
      category: 'Network',
      title: 'VPN gateway intermittent',
      status,
      assignee,
      history: [
        {
          type: HISTORY_TYPES.CREATED,
          by: 'Jordan Lee',
          at: createdAt || new Date(),
          to: STATUSES.NEW,
        },
      ],
    };
    if (createdAt) {
      payload.createdAt = createdAt;
    }
    if (status === STATUSES.RESOLVED) {
      payload.resolutionNote = 'Restarted gateway tunnel and updated client config.';
      payload.resolvedAt = new Date();
    }
    return Ticket.createWithSequentialNumber(payload);
  }

  it('executes full valid lifecycle New -> In Progress -> Resolved -> Reopened -> In Progress -> Resolved', async () => {
    const originalCreated = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const ticket = await seedTicket({ status: STATUSES.NEW, assignee: TECH_2.name, createdAt: originalCreated });

    const tech2Client = techClient(TECH_2);
    const mgrClient = techClient(MANAGER);

    // 1. New -> In Progress (by assignee)
    const step1 = await tech2Client.agent
      .patch(`/api/tickets/${ticket._id}/status`)
      .set('X-CSRF-Token', tech2Client.csrfToken)
      .send({ status: STATUSES.IN_PROGRESS });

    expect(step1.status).toBe(HTTP_STATUS.OK);
    expect(step1.body.ticket.status).toBe(STATUSES.IN_PROGRESS);

    // 2. In Progress -> Resolved (by assignee with >=10 char note)
    const step2 = await tech2Client.agent
      .patch(`/api/tickets/${ticket._id}/status`)
      .set('X-CSRF-Token', tech2Client.csrfToken)
      .send({
        status: STATUSES.RESOLVED,
        resolutionNote: 'Cleared stale IPSec session and verified steady throughput.',
      });

    expect(step2.status).toBe(HTTP_STATUS.OK);
    expect(step2.body.ticket.status).toBe(STATUSES.RESOLVED);
    expect(step2.body.ticket.resolvedAt).toBeTruthy();
    expect(step2.body.ticket.resolutionNote).toContain('IPSec session');

    // 3. Resolved -> Reopened (by employee with reason; logs history + comment, clears active note/resolvedAt, keeps assignee & createdAt)
    const step3 = await empSession.agent
      .patch(`/api/tickets/${ticket._id}/status`)
      .set('X-CSRF-Token', empSession.csrfToken)
      .send({
        status: STATUSES.REOPENED,
        reason: 'Tunnel dropped again after waking laptop from sleep.',
      });

    expect(step3.status).toBe(HTTP_STATUS.OK);
    expect(step3.body.ticket.status).toBe(STATUSES.REOPENED);
    expect(step3.body.ticket.reopenCount).toBe(1);
    expect(step3.body.ticket.resolutionNote).toBe('');
    expect(step3.body.ticket.resolvedAt).toBeNull();
    expect(step3.body.ticket.assignee).toBe(TECH_2.name);
    expect(new Date(step3.body.ticket.createdAt).getTime()).toBe(originalCreated.getTime());
    expect(step3.body.ticket.comments).toHaveLength(1);
    expect(step3.body.ticket.comments[0].text).toContain('Tunnel dropped again');

    // 4. Reopened -> In Progress (by manager override)
    const step4 = await mgrClient.agent
      .patch(`/api/tickets/${ticket._id}/status`)
      .set('X-CSRF-Token', mgrClient.csrfToken)
      .send({ status: STATUSES.IN_PROGRESS });

    expect(step4.status).toBe(HTTP_STATUS.OK);
    expect(step4.body.ticket.status).toBe(STATUSES.IN_PROGRESS);
    const statusHistory = step4.body.ticket.history.filter(
      (h) => h.type === HISTORY_TYPES.STATUS_CHANGED
    );
    expect(statusHistory).toHaveLength(4);
  });

  it('rejects every invalid from->to transition across the matrix with 409', async () => {
    const validPairs = new Set([
      `${STATUSES.NEW}->${STATUSES.IN_PROGRESS}`,
      `${STATUSES.IN_PROGRESS}->${STATUSES.RESOLVED}`,
      `${STATUSES.RESOLVED}->${STATUSES.REOPENED}`,
      `${STATUSES.REOPENED}->${STATUSES.IN_PROGRESS}`,
    ]);

    const mgrClient = techClient(MANAGER);
    for (const from of STATUS_LIST) {
      for (const to of STATUS_LIST) {
        if (validPairs.has(`${from}->${to}`)) continue;

        const ticket = await seedTicket({ status: from, assignee: TECH_2.name });
        const res = await mgrClient.agent
          .patch(`/api/tickets/${ticket._id}/status`)
          .set('X-CSRF-Token', mgrClient.csrfToken)
          .send({
            status: to,
            resolutionNote: 'Valid length resolution note for testing.',
            reason: 'Valid reason for testing.',
          });

        expect(res.status).toBe(HTTP_STATUS.CONFLICT);
        expect(res.body.error.code).toBe(ERROR_CODES.INVALID_TRANSITION);
        expect(res.body.error.message).toMatch(/Allowed next status/i);
      }
    }
  });

  it('rejects moving an unassigned legacy ticket to In Progress with 409', async () => {
    const legacy = await seedTicket({ status: STATUSES.NEW, assignee: null });

    const mgrClient = techClient(MANAGER);
    const res = await mgrClient.agent
      .patch(`/api/tickets/${legacy._id}/status`)
      .set('X-CSRF-Token', mgrClient.csrfToken)
      .send({ status: STATUSES.IN_PROGRESS });

    expect(res.status).toBe(HTTP_STATUS.CONFLICT);
    expect(res.body.error.code).toBe(ERROR_CODES.CONFLICT);
    expect(res.body.error.message).toMatch(/unassigned/i);
  });

  it('enforces conditional validation on resolutionNote (>=10) and reopen reason', async () => {
    const inProgress = await seedTicket({ status: STATUSES.IN_PROGRESS, assignee: TECH_2.name });

    const tech2Client = techClient(TECH_2);
    const shortNoteRes = await tech2Client.agent
      .patch(`/api/tickets/${inProgress._id}/status`)
      .set('X-CSRF-Token', tech2Client.csrfToken)
      .send({ status: STATUSES.RESOLVED, resolutionNote: 'Too short' });

    expect(shortNoteRes.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(shortNoteRes.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(shortNoteRes.body.error.details[0].field).toBe('resolutionNote');

    const resolved = await seedTicket({ status: STATUSES.RESOLVED, assignee: TECH_2.name });

    const missingReasonRes = await empSession.agent
      .patch(`/api/tickets/${resolved._id}/status`)
      .set('X-CSRF-Token', empSession.csrfToken)
      .send({ status: STATUSES.REOPENED, reason: '   ' });

    expect(missingReasonRes.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(missingReasonRes.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(missingReasonRes.body.error.details[0].field).toBe('reason');
  });

  it('enforces role and ownership permissions (employees only reopen; only assignee or manager changes status)', async () => {
    const newTicket = await seedTicket({ status: STATUSES.NEW, assignee: TECH_2.name });

    // Employee cannot start progress
    const empProgress = await empSession.agent
      .patch(`/api/tickets/${newTicket._id}/status`)
      .set('X-CSRF-Token', empSession.csrfToken)
      .send({ status: STATUSES.IN_PROGRESS });
    expect(empProgress.status).toBe(HTTP_STATUS.FORBIDDEN);

    // Non-assignee non-manager technician cannot start progress
    const tech3Client = techClient(TECH_3);
    const otherTechRes = await tech3Client.agent
      .patch(`/api/tickets/${newTicket._id}/status`)
      .set('X-CSRF-Token', tech3Client.csrfToken)
      .send({ status: STATUSES.IN_PROGRESS });
    expect(otherTechRes.status).toBe(HTTP_STATUS.FORBIDDEN);

    // Another employee cannot reopen someone else's resolved ticket
    const resolvedByJordan = await seedTicket({ status: STATUSES.RESOLVED, assignee: TECH_2.name });
    const otherEmp = await createEmployeeAgent(app, {
      name: 'Other Employee',
      email: 'other.employee@company.com',
    });
    const otherEmpReopen = await otherEmp.agent
      .patch(`/api/tickets/${resolvedByJordan._id}/status`)
      .set('X-CSRF-Token', otherEmp.csrfToken)
      .send({ status: STATUSES.REOPENED, reason: 'Trying to reopen someone else ticket.' });
    expect(otherEmpReopen.status).toBe(HTTP_STATUS.FORBIDDEN);
  });

  it('returns 409 with latest ticket on concurrent status modification', async () => {
    const ticket = await seedTicket({ status: STATUSES.NEW, assignee: TECH_2.name });

    const originalFindOneAndUpdate = Ticket.findOneAndUpdate.bind(Ticket);
    jest.spyOn(Ticket, 'findOneAndUpdate').mockImplementationOnce(async () => {
      await originalFindOneAndUpdate(
        { _id: ticket._id },
        { $set: { status: STATUSES.IN_PROGRESS } }
      );
      return null;
    });

    const tech2Client = techClient(TECH_2);
    const res = await tech2Client.agent
      .patch(`/api/tickets/${ticket._id}/status`)
      .set('X-CSRF-Token', tech2Client.csrfToken)
      .send({ status: STATUSES.IN_PROGRESS });

    expect(res.status).toBe(HTTP_STATUS.CONFLICT);
    expect(res.body.error.details.ticket.status).toBe(STATUSES.IN_PROGRESS);
  });

  it('renders GET /tickets/:id with statusActionBar, resolveModal, and reopenModal', async () => {
    const ticket = await seedTicket({ status: STATUSES.NEW, assignee: TECH_2.name });
    const res = await empSession.agent.get(`/tickets/${ticket._id}`);
    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.text).toContain('statusActionBar');
    expect(res.text).toContain('resolveModal');
    expect(res.text).toContain('reopenModal');
  });
});
