const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';

const app = require('../src/app');
const Ticket = require('../src/models/Ticket');
const {
  ROLES,
  STATUSES,
  HISTORY_TYPES,
  ASSIGNMENT_METHODS,
  TECHNICIANS,
  TECHNICIAN_NAMES,
  HEADERS,
  HTTP_STATUS,
  ERROR_CODES,
  DEFAULT_REQUESTER_NAME,
} = require('../src/config/constants');

let mongoServer;

jest.setTimeout(60000);

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Ticket.init();
});

afterEach(async () => {
  jest.restoreAllMocks();
  await Ticket.deleteMany({});
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Module 4 / CR-01 — Raise Ticket & Round-Robin Auto-Assignment', () => {
  const employeeHeaders = {
    [HEADERS.USER_NAME]: 'Jordan Lee',
    [HEADERS.USER_ROLE]: ROLES.EMPLOYEE,
  };

  const techHeaders = {
    [HEADERS.USER_NAME]: TECHNICIANS[1].name,
    [HEADERS.USER_ROLE]: ROLES.TECHNICIAN,
  };

  it('renders GET /raise EJS page without assignee input and with round-robin copy', async () => {
    const res = await request(app).get('/raise');
    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('raiseTicketForm');
    expect(res.text).toContain('was assigned to');
    expect(res.text).not.toContain('name="assignee"');
  });

  it('creates a ticket for an employee, auto-assigns round-robin, and logs created + auto_assigned', async () => {
    const res = await request(app)
      .post('/api/tickets')
      .set(employeeHeaders)
      .send({
        requesterName: 'Jordan Lee',
        category: 'Network',
        title: '  VPN drops every 15 minutes  ',
        description: 'Disconnects on home Wi-Fi since yesterday.',
        claimedUrgency: 'High',
        unknownField: 'should-be-stripped',
        status: STATUSES.RESOLVED,
        priority: 'Critical',
        assignee: TECHNICIANS[2].name,
      });

    expect(res.status).toBe(HTTP_STATUS.CREATED);
    expect(res.body.ticket).toBeDefined();
    expect(res.body.ticket.sequence).toBe(1);
    expect(res.body.ticket.ticketNumber).toBe('IT-0001');
    expect(res.body.ticket.requesterName).toBe('Jordan Lee');
    expect(res.body.ticket.category).toBe('Network');
    expect(res.body.ticket.title).toBe('VPN drops every 15 minutes');
    expect(res.body.ticket.claimedUrgency).toBe('High');
    expect(res.body.ticket.status).toBe(STATUSES.NEW);
    expect(res.body.ticket.priority).toBeNull();
    expect(res.body.ticket.assignee).toBe(TECHNICIAN_NAMES[0]);
    expect(res.body.ticket.unknownField).toBeUndefined();
    expect(res.body.ticket.history).toHaveLength(2);
    expect(res.body.ticket.history[0]).toMatchObject({
      type: HISTORY_TYPES.CREATED,
      by: 'Jordan Lee',
      from: null,
      to: STATUSES.NEW,
      reason: null,
    });
    expect(res.body.ticket.history[1]).toMatchObject({
      type: HISTORY_TYPES.AUTO_ASSIGNED,
      to: TECHNICIAN_NAMES[0],
      method: ASSIGNMENT_METHODS.ROUND_ROBIN,
    });
  });

  it('assigns 7 sequential creations in strict round-robin T1, T2, T3, T1, T2, T3, T1', async () => {
    const assignees = [];
    const sequences = [];

    for (let i = 1; i <= 7; i += 1) {
      const res = await request(app)
        .post('/api/tickets')
        .set(employeeHeaders)
        .send({
          category: 'Software',
          title: `Sequential ticket ${i}`,
        });

      expect(res.status).toBe(HTTP_STATUS.CREATED);
      assignees.push(res.body.ticket.assignee);
      sequences.push(res.body.ticket.sequence);
    }

    const [t1, t2, t3] = TECHNICIAN_NAMES;
    expect(sequences).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(assignees).toEqual([t1, t2, t3, t1, t2, t3, t1]);
  });

  it('handles 20 concurrent creations with unique sequences and even spread (difference <= 1)', async () => {
    const requests = Array.from({ length: 20 }, (_, i) =>
      request(app)
        .post('/api/tickets')
        .set(employeeHeaders)
        .send({
          category: 'Hardware',
          title: `Concurrent burst ticket ${i + 1}`,
        })
    );

    const responses = await Promise.all(requests);
    responses.forEach((res) => expect(res.status).toBe(HTTP_STATUS.CREATED));

    const sequences = responses.map((res) => res.body.ticket.sequence).sort((a, b) => a - b);
    expect(sequences).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));

    const counts = new Map(TECHNICIAN_NAMES.map((name) => [name, 0]));
    responses.forEach((res) => {
      const name = res.body.ticket.assignee;
      counts.set(name, (counts.get(name) || 0) + 1);
    });

    const values = Array.from(counts.values());
    expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);
    expect(values.reduce((sum, n) => sum + n, 0)).toBe(20);
  });

  it('retries duplicate-key conflict recomputing sequence & assignee, returning 503 after 5 retries', async () => {
    const dupErr = Object.assign(new Error('E11000 duplicate key error collection: tickets index: sequence_1'), {
      code: 11000,
      keyPattern: { sequence: 1 },
    });

    const saveSpy = jest.spyOn(Ticket.prototype, 'save').mockRejectedValue(dupErr);

    const res = await request(app)
      .post('/api/tickets')
      .set(employeeHeaders)
      .send({
        category: 'Network',
        title: 'Duplicate key exhaustion test',
      });

    expect(saveSpy).toHaveBeenCalledTimes(6);
    expect(res.status).toBe(HTTP_STATUS.SERVICE_UNAVAILABLE);
    expect(res.body.error.code).toBe(ERROR_CODES.SERVICE_UNAVAILABLE);
  });

  it('allows a technician to raise a ticket and defaults blank requesterName to Anonymous', async () => {
    const res = await request(app)
      .post('/api/tickets')
      .set(techHeaders)
      .send({
        requesterName: '   ',
        category: 'Hardware',
        title: 'Replacement keyboard needed',
      });

    expect(res.status).toBe(HTTP_STATUS.CREATED);
    expect(res.body.ticket.ticketNumber).toBe('IT-0001');
    expect(res.body.ticket.requesterName).toBe(DEFAULT_REQUESTER_NAME);
    expect(res.body.ticket.claimedUrgency).toBe('Medium');
    expect(res.body.ticket.assignee).toBe(TECHNICIAN_NAMES[0]);
    expect(res.body.ticket.history[0].by).toBe(TECHNICIANS[1].name);
  });

  it('rejects missing title with 400 validation error', async () => {
    const res = await request(app)
      .post('/api/tickets')
      .set(employeeHeaders)
      .send({
        category: 'Software',
        description: 'Cannot open Slack',
      });

    expect(res.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(res.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'title' })])
    );
  });

  it('rejects invalid category with 400 validation error', async () => {
    const res = await request(app)
      .post('/api/tickets')
      .set(employeeHeaders)
      .send({
        category: 'Facilities',
        title: 'Broken chair',
      });

    expect(res.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(res.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'category' })])
    );
  });

  it('rejects oversize description (> 2000 chars) with 400 validation error', async () => {
    const res = await request(app)
      .post('/api/tickets')
      .set(employeeHeaders)
      .send({
        category: 'Other',
        title: 'Long description test',
        description: 'a'.repeat(2001),
      });

    expect(res.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(res.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'description' })])
    );
  });

  it('sanitises HTML/script injection and rejects pure script payloads', async () => {
    const sanitizedRes = await request(app)
      .post('/api/tickets')
      .set(employeeHeaders)
      .send({
        category: 'Software',
        title: '<script>alert(1)</script>Outlook crashes on launch',
        description: '<img src="x" onerror="alert(1)">Needs profile reset <a href="javascript:alert(1)">link</a>',
      });

    expect(sanitizedRes.status).toBe(HTTP_STATUS.CREATED);
    expect(sanitizedRes.body.ticket.title).toBe('Outlook crashes on launch');
    expect(sanitizedRes.body.ticket.description).not.toMatch(/<img|<script|onerror|javascript:/i);

    const pureScriptRes = await request(app)
      .post('/api/tickets')
      .set(employeeHeaders)
      .send({
        category: 'Software',
        title: '<script>alert("xss")</script>',
      });

    expect(pureScriptRes.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(pureScriptRes.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
  });

  it('blocks NoSQL operator injection ($-keys)', async () => {
    const operatorInField = await request(app)
      .post('/api/tickets')
      .set(employeeHeaders)
      .send({
        category: 'Hardware',
        title: { $gt: '' },
      });

    expect(operatorInField.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(operatorInField.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);

    const operatorTopLevel = await request(app)
      .post('/api/tickets')
      .set(employeeHeaders)
      .send({
        category: 'Printer',
        title: 'Printer jam on floor 2',
        $set: { status: STATUSES.RESOLVED },
      });

    expect(operatorTopLevel.status).toBe(HTTP_STATUS.CREATED);
    expect(operatorTopLevel.body.ticket.status).toBe(STATUSES.NEW);
  });

  it('returns 401 when identity headers are missing', async () => {
    const res = await request(app)
      .post('/api/tickets')
      .send({
        category: 'Hardware',
        title: 'No auth header test',
      });

    expect(res.status).toBe(HTTP_STATUS.UNAUTHORIZED);
    expect(res.body.error.code).toBe(ERROR_CODES.UNAUTHORIZED);
  });
});
