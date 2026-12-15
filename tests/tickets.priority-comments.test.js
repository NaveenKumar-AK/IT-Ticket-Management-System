const fs = require('fs');
const path = require('path');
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
  TECHNICIANS,
  HEADERS,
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

describe('Module 8 — Priority & Comments', () => {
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

  async function seedTicket({ status = STATUSES.IN_PROGRESS, assignee = TECH_2.name, claimedUrgency = 'Low' } = {}) {
    const payload = {
      category: 'Software',
      title: 'CRM export timing out',
      claimedUrgency,
      status,
      assignee,
      history: [
        { type: HISTORY_TYPES.CREATED, by: 'Jordan Lee', at: new Date(), to: STATUSES.NEW },
      ],
    };
    if (status === STATUSES.RESOLVED) {
      payload.resolutionNote = 'Increased export batch size timeout and verified CSV download.';
      payload.resolvedAt = new Date();
    }
    return Ticket.createWithSequentialNumber(payload);
  }

  describe('PATCH /api/tickets/:id/priority', () => {
    it('allows assignee to set priority without modifying claimedUrgency and appends priority_changed history', async () => {
      const ticket = await seedTicket({ assignee: TECH_2.name, claimedUrgency: 'Low' });

      const res1 = await request(app)
        .patch(`/api/tickets/${ticket._id}/priority`)
        .set(techHeaders(TECH_2))
        .send({ priority: 'High' });

      expect(res1.status).toBe(HTTP_STATUS.OK);
      expect(res1.body.ticket.priority).toBe('High');
      expect(res1.body.ticket.claimedUrgency).toBe('Low');

      const firstEntry = res1.body.ticket.history[res1.body.ticket.history.length - 1];
      expect(firstEntry).toMatchObject({
        type: HISTORY_TYPES.PRIORITY_CHANGED,
        by: TECH_2.name,
        from: null,
        to: 'High',
      });

      const res2 = await request(app)
        .patch(`/api/tickets/${ticket._id}/priority`)
        .set(techHeaders(MANAGER))
        .send({ priority: 'Critical' });

      expect(res2.status).toBe(HTTP_STATUS.OK);
      expect(res2.body.ticket.priority).toBe('Critical');
      expect(res2.body.ticket.claimedUrgency).toBe('Low');
      const secondEntry = res2.body.ticket.history[res2.body.ticket.history.length - 1];
      expect(secondEntry).toMatchObject({
        type: HISTORY_TYPES.PRIORITY_CHANGED,
        by: MANAGER.name,
        from: 'High',
        to: 'Critical',
      });
    });

    it('rejects employees and non-assignee non-manager technicians with 403', async () => {
      const ticket = await seedTicket({ assignee: TECH_2.name });

      const empRes = await request(app)
        .patch(`/api/tickets/${ticket._id}/priority`)
        .set(employeeHeaders)
        .send({ priority: 'High' });
      expect(empRes.status).toBe(HTTP_STATUS.FORBIDDEN);

      const otherTechRes = await request(app)
        .patch(`/api/tickets/${ticket._id}/priority`)
        .set(techHeaders(TECH_3))
        .send({ priority: 'High' });
      expect(otherTechRes.status).toBe(HTTP_STATUS.FORBIDDEN);
      expect(otherTechRes.body.error.message).toMatch(/assigned technician/i);
    });

    it('rejects invalid priority enum with 400 and Resolved tickets with 409', async () => {
      const openTicket = await seedTicket({ assignee: TECH_2.name });
      const badEnumRes = await request(app)
        .patch(`/api/tickets/${openTicket._id}/priority`)
        .set(techHeaders(TECH_2))
        .send({ priority: 'Blocker' });
      expect(badEnumRes.status).toBe(HTTP_STATUS.BAD_REQUEST);
      expect(badEnumRes.body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);

      const resolvedTicket = await seedTicket({ status: STATUSES.RESOLVED, assignee: TECH_2.name });
      const resolvedRes = await request(app)
        .patch(`/api/tickets/${resolvedTicket._id}/priority`)
        .set(techHeaders(TECH_2))
        .send({ priority: 'High' });
      expect(resolvedRes.status).toBe(HTTP_STATUS.CONFLICT);
      expect(resolvedRes.body.error.message).toMatch(/reopen the ticket first/i);
    });
  });

  describe('POST /api/tickets/:id/comments', () => {
    it('allows any authenticated employee or technician to append comments and logs commented history', async () => {
      const ticket = await seedTicket({ assignee: TECH_2.name });

      const empCommentRes = await request(app)
        .post(`/api/tickets/${ticket._id}/comments`)
        .set(employeeHeaders)
        .send({ text: '  Happens again when exporting > 500 rows.  ' });

      expect(empCommentRes.status).toBe(HTTP_STATUS.CREATED);
      expect(empCommentRes.body.comment).toMatchObject({
        author: 'Jordan Lee',
        role: ROLES.EMPLOYEE,
        text: 'Happens again when exporting > 500 rows.',
      });

      const techCommentRes = await request(app)
        .post(`/api/tickets/${ticket._id}/comments`)
        .set(techHeaders(TECH_2))
        .send({ text: 'Increasing nginx upstream proxy timeout now.' });

      expect(techCommentRes.status).toBe(HTTP_STATUS.CREATED);
      expect(techCommentRes.body.ticket.comments).toHaveLength(2);
      expect(techCommentRes.body.ticket.history.filter((h) => h.type === HISTORY_TYPES.COMMENTED)).toHaveLength(2);
    });

    it('rejects empty or oversize comments and missing tickets', async () => {
      const ticket = await seedTicket();

      const emptyRes = await request(app)
        .post(`/api/tickets/${ticket._id}/comments`)
        .set(employeeHeaders)
        .send({ text: '   ' });
      expect(emptyRes.status).toBe(HTTP_STATUS.BAD_REQUEST);

      const longRes = await request(app)
        .post(`/api/tickets/${ticket._id}/comments`)
        .set(employeeHeaders)
        .send({ text: 'x'.repeat(1001) });
      expect(longRes.status).toBe(HTTP_STATUS.BAD_REQUEST);

      const missingId = new mongoose.Types.ObjectId();
      const missingRes = await request(app)
        .post(`/api/tickets/${missingId}/comments`)
        .set(employeeHeaders)
        .send({ text: 'Hello?' });
      expect(missingRes.status).toBe(HTTP_STATUS.NOT_FOUND);
    });

    it('sanitises XSS payloads on input and renders ticketDetail safely via textContent', async () => {
      const ticket = await seedTicket();

      const mixedXss = await request(app)
        .post(`/api/tickets/${ticket._id}/comments`)
        .set(employeeHeaders)
        .send({
          text: '<script>alert("xss")</script><img src=x onerror=alert(1)>Restarted router',
        });

      expect(mixedXss.status).toBe(HTTP_STATUS.CREATED);
      expect(mixedXss.body.comment.text).toBe('Restarted router');
      expect(mixedXss.body.comment.text).not.toMatch(/<script|<img|onerror/i);

      const pureXss = await request(app)
        .post(`/api/tickets/${ticket._id}/comments`)
        .set(employeeHeaders)
        .send({ text: '<script>alert(1)</script>' });
      expect(pureXss.status).toBe(HTTP_STATUS.BAD_REQUEST);

      // Verify detail page renders banner/forms and client JS never uses innerHTML
      const pageRes = await request(app).get(`/tickets/${ticket._id}`);
      expect(pageRes.status).toBe(HTTP_STATUS.OK);
      expect(pageRes.text).toContain('urgencyPriorityBanner');
      expect(pageRes.text).toContain('priorityForm');
      expect(pageRes.text).toContain('addCommentForm');

      const clientScript = fs.readFileSync(
        path.join(__dirname, '../src/public/js/ticketDetail.js'),
        'utf8'
      );
      expect(clientScript).not.toContain('innerHTML');
      expect(clientScript).toContain('textContent');
    });
  });
});
