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
  OPEN_STATUSES,
  ROLES,
  HISTORY_TYPES,
  TECHNICIANS,
  WORKLOAD_LIMITS,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../src/config/constants');

const MANAGER = TECHNICIANS.find((t) => t.isManager);
const NON_MANAGERS = TECHNICIANS.filter((t) => !t.isManager);
const TECH_1 = TECHNICIANS[0];
const TECH_2 = TECHNICIANS[1];
const TECH_3 = TECHNICIANS[2];
const TECH_4 = TECHNICIANS[3];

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

describe('CR-01 — Ticket Transfer (PATCH /api/tickets/:id/transfer)', () => {
  let techAgents;
  let empSession;

  beforeEach(async () => {
    techAgents = await createAllTechnicianAgents(app);
    empSession = await createEmployeeAgent(app, { name: 'Jordan Lee' });
  });

  function techClient(tech) {
    return techAgents[tech.name];
  }

  async function createTicketWithAssignee(targetTechName, status = STATUSES.NEW) {
    const payload = {
      category: 'Hardware',
      title: 'Workstation dock intermittent',
      status,
      assignee: targetTechName,
      history: [
        {
          type: HISTORY_TYPES.CREATED,
          by: 'Jordan Lee',
          at: new Date(),
          from: null,
          to: STATUSES.NEW,
        },
      ],
    };

    if (status === STATUSES.RESOLVED) {
      payload.resolutionNote = 'Replaced faulty USB-C docking station and tested.';
      payload.resolvedAt = new Date();
    }

    return Ticket.createWithSequentialNumber(payload);
  }

  it('transfers an open ticket when requested by the current assignee with a valid note', async () => {
    const ticket = await createTicketWithAssignee(TECH_2.name, STATUSES.IN_PROGRESS);

    const actor = techClient(TECH_2);
    const res = await actor.agent
      .patch(`/api/tickets/${ticket._id}/transfer`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        toTechnician: TECH_3.name,
        note: 'Requires physical hardware bench testing at office.',
      });

    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.body.ticket.assignee).toBe(TECH_3.name);
    expect(res.body.ticket.status).toBe(STATUSES.IN_PROGRESS);

    const lastHistory = res.body.ticket.history[res.body.ticket.history.length - 1];
    expect(lastHistory).toMatchObject({
      type: HISTORY_TYPES.TRANSFERRED,
      by: TECH_2.name,
      from: TECH_2.name,
      to: TECH_3.name,
      reason: 'Requires physical hardware bench testing at office.',
    });
  });

  it('rejects missing note and short note (< 10 chars) with 400 validation error', async () => {
    const ticket = await createTicketWithAssignee(TECH_2.name);

    const actor = techClient(TECH_2);
    const missingNoteRes = await actor.agent
      .patch(`/api/tickets/${ticket._id}/transfer`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({ toTechnician: TECH_3.name });

    expect(missingNoteRes.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(missingNoteRes.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);

    const shortNoteRes = await actor.agent
      .patch(`/api/tickets/${ticket._id}/transfer`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({ toTechnician: TECH_3.name, note: 'too short' });

    expect(shortNoteRes.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(shortNoteRes.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
  });

  it('rejects transfer by another non-manager technician with 403', async () => {
    const owner = NON_MANAGERS[0];
    const otherTech = NON_MANAGERS[1];
    const ticket = await createTicketWithAssignee(owner.name);

    const otherClient = techClient(otherTech);
    const res = await otherClient.agent
      .patch(`/api/tickets/${ticket._id}/transfer`)
      .set('X-CSRF-Token', otherClient.csrfToken)
      .send({
        toTechnician: MANAGER.name,
        note: 'Trying to steal someone else ticket.',
      });

    expect(res.status).toBe(HTTP_STATUS.FORBIDDEN);
    expect(res.body.error.code).toBe(ERROR_CODES.FORBIDDEN);
    expect(res.body.error.message).toMatch(/current assignee/i);
  });

  it('allows the manager to transfer any open ticket regardless of current assignee', async () => {
    const ticket = await createTicketWithAssignee(TECH_2.name);

    const mgrClient = techClient(MANAGER);
    const res = await mgrClient.agent
      .patch(`/api/tickets/${ticket._id}/transfer`)
      .set('X-CSRF-Token', mgrClient.csrfToken)
      .send({
        toTechnician: TECH_3.name,
        note: 'Rebalancing workload while Priya is out for training.',
      });

    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.body.ticket.assignee).toBe(TECH_3.name);
    const lastHistory = res.body.ticket.history[res.body.ticket.history.length - 1];
    expect(lastHistory.by).toBe(MANAGER.name);
    expect(lastHistory.from).toBe(TECH_2.name);
    expect(lastHistory.to).toBe(TECH_3.name);
  });

  it('rejects transferring to the current assignee (self-transfer) with 409', async () => {
    const ticket = await createTicketWithAssignee(TECH_2.name);

    const actor = techClient(TECH_2);
    const res = await actor.agent
      .patch(`/api/tickets/${ticket._id}/transfer`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        toTechnician: TECH_2.name,
        note: 'Attempted transfer to myself with valid note.',
      });

    expect(res.status).toBe(HTTP_STATUS.CONFLICT);
    expect(res.body.error.code).toBe(ERROR_CODES.CONFLICT);
  });

  it('rejects invalid target technician with 400 validation error', async () => {
    const ticket = await createTicketWithAssignee(TECH_2.name);

    const actor = techClient(TECH_2);
    const res = await actor.agent
      .patch(`/api/tickets/${ticket._id}/transfer`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        toTechnician: 'Nonexistent Tech',
        note: 'Valid length transfer explanation.',
      });

    expect(res.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(res.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
  });

  it('rejects transferring a Resolved ticket with 409 "reopen the ticket first"', async () => {
    const ticket = await createTicketWithAssignee(TECH_1.name, STATUSES.RESOLVED);

    const actor = techClient(TECH_1);
    const res = await actor.agent
      .patch(`/api/tickets/${ticket._id}/transfer`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        toTechnician: TECH_2.name,
        note: 'Trying to transfer an already resolved ticket.',
      });

    expect(res.status).toBe(HTTP_STATUS.CONFLICT);
    expect(res.body.error.code).toBe(ERROR_CODES.CONFLICT);
    expect(res.body.error.message).toMatch(/reopen the ticket first/i);
  });

  it('returns 403 when an employee attempts to transfer a ticket', async () => {
    const ticket = await createTicketWithAssignee(TECH_1.name);

    const res = await empSession.agent
      .patch(`/api/tickets/${ticket._id}/transfer`)
      .set('X-CSRF-Token', empSession.csrfToken)
      .send({
        toTechnician: TECH_2.name,
        note: 'Employee attempting unauthorized transfer.',
      });

    expect(res.status).toBe(HTTP_STATUS.FORBIDDEN);
    expect(res.body.error.code).toBe(ERROR_CODES.FORBIDDEN);
  });

  it('returns 409 with the latest ticket on concurrent-transfer conflict', async () => {
    const ticket = await createTicketWithAssignee(TECH_2.name);

    const originalFindOneAndUpdate = Ticket.findOneAndUpdate.bind(Ticket);
    jest.spyOn(Ticket, 'findOneAndUpdate').mockImplementationOnce(async () => {
      await originalFindOneAndUpdate(
        { _id: ticket._id },
        {
          $set: { assignee: TECH_3.name },
          $push: {
            history: {
              type: HISTORY_TYPES.TRANSFERRED,
              by: MANAGER.name,
              at: new Date(),
              from: TECH_2.name,
              to: TECH_3.name,
              reason: 'Manager transferred concurrently first.',
            },
          },
        }
      );
      return null;
    });

    const actor = techClient(TECH_2);
    const res = await actor.agent
      .patch(`/api/tickets/${ticket._id}/transfer`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        toTechnician: TECH_1.name,
        note: 'Concurrent transfer attempt by Priya Nair.',
      });

    expect(res.status).toBe(HTTP_STATUS.CONFLICT);
    expect(res.body.error.code).toBe(ERROR_CODES.CONFLICT);
    expect(res.body.error.details).toBeDefined();
    expect(res.body.error.details.ticket).toBeDefined();
    expect(res.body.error.details.ticket.assignee).toBe(TECH_3.name);
  });

  it('returns 404 for old removed PATCH /api/tickets/:id/assign route', async () => {
    const ticket = await createTicketWithAssignee(TECH_1.name);

    const mgrClient = techClient(MANAGER);
    const res = await mgrClient.agent
      .patch(`/api/tickets/${ticket._id}/assign`)
      .set('X-CSRF-Token', mgrClient.csrfToken)
      .send({ assignee: TECH_2.name });

    expect(res.status).toBe(HTTP_STATUS.NOT_FOUND);
  });

  it('renders GET /tickets/:id detail view with transfer modal and audit timeline', async () => {
    const ticket = await createTicketWithAssignee(TECH_1.name);

    const res = await empSession.agent.get(`/tickets/${ticket._id}`);
    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('transferModal');
    expect(res.text).toContain('transferAvailabilityList');
    expect(res.text).toContain('Transfer Work');
    expect(res.text).toContain('transferToSelect');
    expect(res.text).toContain('transferNoteInput');
    expect(res.text).toContain('auditTimelineList');
    expect(res.text).toContain('/js/ticketDetail.js');
  });

  it('rejects transfer with 409 when receiving technician has reached the maximum workload limit (3 open tickets)', async () => {
    const limit = WORKLOAD_LIMITS.MAX_OPEN_TICKETS_PER_TECHNICIAN;
    await createTicketWithAssignee(TECH_3.name, STATUSES.NEW);
    await createTicketWithAssignee(TECH_3.name, STATUSES.IN_PROGRESS);
    await createTicketWithAssignee(TECH_3.name, STATUSES.REOPENED);

    const ticketToTransfer = await createTicketWithAssignee(TECH_2.name, STATUSES.IN_PROGRESS);
    const actor = techClient(TECH_2);

    const res = await actor.agent
      .patch(`/api/tickets/${ticketToTransfer._id}/transfer`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        toTechnician: TECH_3.name,
        note: 'Attempting transfer to a technician already at 3 open tickets.',
      });

    expect(res.status).toBe(HTTP_STATUS.CONFLICT);
    expect(res.body.error.code).toBe(ERROR_CODES.CONFLICT);
    expect(res.body.error.message).toMatch(/maximum workload reached/i);
    expect(res.body.error.details.openCount).toBe(limit);
    expect(res.body.error.details.maxOpenTickets).toBe(limit);
  });

  it('excludes Resolved tickets from active workload so a technician below 3 open tickets accepts the transfer', async () => {
    await createTicketWithAssignee(TECH_3.name, STATUSES.NEW);
    await createTicketWithAssignee(TECH_3.name, STATUSES.IN_PROGRESS);
    await createTicketWithAssignee(TECH_3.name, STATUSES.RESOLVED);
    await createTicketWithAssignee(TECH_3.name, STATUSES.RESOLVED);
    await createTicketWithAssignee(TECH_3.name, STATUSES.RESOLVED);

    const ticketToTransfer = await createTicketWithAssignee(TECH_2.name, STATUSES.IN_PROGRESS);
    const actor = techClient(TECH_2);

    const res = await actor.agent
      .patch(`/api/tickets/${ticketToTransfer._id}/transfer`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        newAssignee: TECH_3.name,
        reason: 'Marcus only has 2 open tickets because resolved ones do not count.',
      });

    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.body.ticket.assignee).toBe(TECH_3.name);
    const marcusWorkload = res.body.technicianWorkload.find((w) => w.name === TECH_3.name);
    expect(marcusWorkload.openCount).toBe(3);
    expect(marcusWorkload.available).toBe(false);
  });

  it('preserves status, priority, claimedUrgency, comments, ticketNumber, and createdAt when transferring via { newAssignee, reason }', async () => {
    const fixedCreated = new Date('2026-12-01T10:00:00.000Z');
    const createdTicket = await Ticket.createWithSequentialNumber({
      category: 'Access/Permissions',
      title: 'Production SSO role sync',
      claimedUrgency: 'Critical',
      priority: 'High',
      status: STATUSES.REOPENED,
      assignee: TECH_2.name,
      reopenCount: 1,
      createdAt: fixedCreated,
      comments: [
        { author: 'Jordan Lee', role: ROLES.EMPLOYEE, text: 'Still failing after re-login.' },
      ],
      history: [
        { type: HISTORY_TYPES.CREATED, by: 'Jordan Lee', at: fixedCreated, to: STATUSES.NEW },
      ],
    });

    const actor = techClient(TECH_2);
    const detailRes = await actor.agent.get(`/api/tickets/${createdTicket._id}`);
    expect(detailRes.status).toBe(HTTP_STATUS.OK);
    expect(Array.isArray(detailRes.body.technicianWorkload)).toBe(true);
    expect(detailRes.body.technicianWorkload).toHaveLength(TECHNICIANS.length);

    const transferRes = await actor.agent
      .patch(`/api/tickets/${createdTicket._id}/transfer`)
      .set('X-CSRF-Token', actor.csrfToken)
      .send({
        newAssignee: TECH_4.name,
        reason: 'Dev Patel manages SSO identity permissions.',
      });

    expect(transferRes.status).toBe(HTTP_STATUS.OK);
    expect(transferRes.body.ticket.assignee).toBe(TECH_4.name);
    expect(transferRes.body.ticket.status).toBe(STATUSES.REOPENED);
    expect(transferRes.body.ticket.priority).toBe('High');
    expect(transferRes.body.ticket.claimedUrgency).toBe('Critical');
    expect(transferRes.body.ticket.ticketNumber).toBe(createdTicket.ticketNumber);
    expect(transferRes.body.ticket.comments).toHaveLength(1);
    expect(new Date(transferRes.body.ticket.createdAt).getTime()).toBe(fixedCreated.getTime());
    const lastEntry = transferRes.body.ticket.history[transferRes.body.ticket.history.length - 1];
    expect(lastEntry).toMatchObject({
      type: HISTORY_TYPES.TRANSFERRED,
      by: TECH_2.name,
      from: TECH_2.name,
      to: TECH_4.name,
      reason: 'Dev Patel manages SSO identity permissions.',
    });
  });

  it('prevents simultaneous concurrent transfers from exceeding the receiving technician workload limit', async () => {
    // TECH_4 starts with 2 open tickets -> room for ONLY 1 more (limit = 3)
    await createTicketWithAssignee(TECH_4.name, STATUSES.NEW);
    await createTicketWithAssignee(TECH_4.name, STATUSES.IN_PROGRESS);

    const ticketFromTech2 = await createTicketWithAssignee(TECH_2.name, STATUSES.NEW);
    const ticketFromTech3 = await createTicketWithAssignee(TECH_3.name, STATUSES.NEW);

    const actor2 = techClient(TECH_2);
    const actor3 = techClient(TECH_3);

    const [resA, resB] = await Promise.all([
      actor2.agent
        .patch(`/api/tickets/${ticketFromTech2._id}/transfer`)
        .set('X-CSRF-Token', actor2.csrfToken)
        .send({
          newAssignee: TECH_4.name,
          reason: 'Concurrent transfer attempt A to Dev Patel.',
        }),
      actor3.agent
        .patch(`/api/tickets/${ticketFromTech3._id}/transfer`)
        .set('X-CSRF-Token', actor3.csrfToken)
        .send({
          newAssignee: TECH_4.name,
          reason: 'Concurrent transfer attempt B to Dev Patel.',
        }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([HTTP_STATUS.OK, HTTP_STATUS.CONFLICT]);

    const openForTech4 = await Ticket.countDocuments({
      assignee: TECH_4.name,
      status: { $in: OPEN_STATUSES },
    });
    expect(openForTech4).toBe(WORKLOAD_LIMITS.MAX_OPEN_TICKETS_PER_TECHNICIAN);
  });

  it('keeps audit timeline entries strictly append-only and chronologically ordered across multiple transfers', async () => {
    const ticket = await createTicketWithAssignee(TECH_2.name);

    const actor1 = techClient(TECH_2);
    const firstTransfer = await actor1.agent
      .patch(`/api/tickets/${ticket._id}/transfer`)
      .set('X-CSRF-Token', actor1.csrfToken)
      .send({
        toTechnician: TECH_3.name,
        note: 'First handoff to hardware specialist Marcus.',
      });
    expect(firstTransfer.status).toBe(HTTP_STATUS.OK);

    const mgrClient = techClient(MANAGER);
    const secondTransfer = await mgrClient.agent
      .patch(`/api/tickets/${ticket._id}/transfer`)
      .set('X-CSRF-Token', mgrClient.csrfToken)
      .send({
        toTechnician: TECH_1.name,
        note: 'Second handoff escalated to IT manager Alex.',
      });
    expect(secondTransfer.status).toBe(HTTP_STATUS.OK);

    const history = secondTransfer.body.ticket.history;
    expect(history).toHaveLength(3);
    expect(history.map((h) => h.type)).toEqual([
      HISTORY_TYPES.CREATED,
      HISTORY_TYPES.TRANSFERRED,
      HISTORY_TYPES.TRANSFERRED,
    ]);
    expect(history[1].from).toBe(TECH_2.name);
    expect(history[1].to).toBe(TECH_3.name);
    expect(history[2].from).toBe(TECH_3.name);
    expect(history[2].to).toBe(TECH_1.name);
    expect(new Date(history[1].at).getTime()).toBeLessThanOrEqual(
      new Date(history[2].at).getTime()
    );
  });
});
