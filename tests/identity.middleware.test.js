const express = require('express');
const session = require('express-session');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';

const User = require('../src/models/User');
const authService = require('../src/services/authService');
const identityMiddleware = require('../src/middleware/identity');
const authorize = require('../src/middleware/authorize');
const { notFoundHandler, errorHandler } = require('../src/middleware/errorHandler');
const { ACTIONS, PERMISSIONS, hasPermission } = require('../src/config/permissions');
const {
  ROLES,
  TECHNICIANS,
  USER_STATUSES,
  ERROR_CODES,
  HTTP_STATUS,
} = require('../src/config/constants');

const MANAGER_TECH = TECHNICIANS.find((t) => t.isManager);
const REGULAR_TECH = TECHNICIANS.find((t) => !t.isManager);

let mongoServer;

jest.setTimeout(60000);

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await User.init();
});

afterEach(async () => {
  await User.deleteMany({});
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

function buildProtectedTestApp() {
  const app = express();
  app.use(express.json());
  app.use(
    session({
      secret: 'test-session-secret',
      resave: false,
      saveUninitialized: false,
    })
  );

  // Test-only helper endpoint to attach a session userId without headers
  app.post('/_test-session', (req, res) => {
    req.session.userId = req.body.userId;
    req.session.save(() => res.json({ ok: true }));
  });

  app.use(identityMiddleware);

  app.get('/whoami', (req, res) => {
    res.json({ user: req.user });
  });

  app.patch(
    '/tech-only',
    authorize({ roles: [ROLES.TECHNICIAN] }),
    (req, res) => {
      res.json({ ok: true, actor: req.user.name });
    }
  );

  app.get(
    '/manager-only',
    authorize({ roles: [ROLES.TECHNICIAN], managerOnly: true }),
    (req, res) => {
      res.json({ ok: true, manager: req.user.name });
    }
  );

  app.get(
    '/dashboard-action',
    authorize.forAction(ACTIONS.DASHBOARD),
    (req, res) => {
      res.json({ ok: true });
    }
  );

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

describe('Module 3 / Auth Upgrade — Role & Session Identity Layer', () => {
  const app = buildProtectedTestApp();

  describe('permissions matrix', () => {
    it('documents all domain actions cleanly with employee and technician roles', () => {
      expect(Object.keys(PERMISSIONS)).toEqual(
        expect.arrayContaining([
          ACTIONS.RAISE,
          ACTIONS.VIEW,
          ACTIONS.COMMENT,
          ACTIONS.TRANSFER,
          ACTIONS.CHANGE_STATUS,
          ACTIONS.SET_PRIORITY,
          ACTIONS.DASHBOARD,
        ])
      );

      expect(hasPermission({ role: ROLES.EMPLOYEE, isManager: false }, ACTIONS.RAISE)).toBe(true);
      expect(hasPermission({ role: ROLES.EMPLOYEE, isManager: false }, ACTIONS.TRANSFER)).toBe(false);
      expect(hasPermission({ role: ROLES.EMPLOYEE, isManager: false }, ACTIONS.SET_PRIORITY)).toBe(false);
      expect(hasPermission({ role: ROLES.EMPLOYEE, isManager: false }, ACTIONS.CHANGE_STATUS)).toBe(true);
      expect(hasPermission({ role: ROLES.TECHNICIAN, isManager: false }, ACTIONS.TRANSFER)).toBe(true);
      expect(hasPermission({ role: ROLES.TECHNICIAN, isManager: false }, ACTIONS.DASHBOARD)).toBe(false);
      expect(hasPermission({ role: ROLES.TECHNICIAN, isManager: true }, ACTIONS.DASHBOARD)).toBe(true);
    });
  });

  describe('identityMiddleware (session-backed)', () => {
    it('populates req.user from verified server-side session for employee, technician, and manager', async () => {
      const emp = await authService.registerEmployee({
        name: 'Jordan Lee',
        email: 'jordan@company.com',
        password: 'Password123!',
      });

      const empAgent = request.agent(app);
      await empAgent.post('/_test-session').send({ userId: emp.id });
      const empRes = await empAgent.get('/whoami');

      expect(empRes.status).toBe(HTTP_STATUS.OK);
      expect(empRes.body.user).toEqual({
        id: emp.id,
        name: 'Jordan Lee',
        email: 'jordan@company.com',
        role: ROLES.EMPLOYEE,
        isManager: false,
      });

      const mgrInvite = await authService.provisionPrivilegedInvite({
        name: MANAGER_TECH.name,
        email: MANAGER_TECH.email,
        isManager: true,
      });
      const mgr = await authService.activateInvitedAccount({
        token: mgrInvite.inviteToken,
        password: 'Password123!',
      });

      const mgrAgent = request.agent(app);
      await mgrAgent.post('/_test-session').send({ userId: mgr.id });
      const mgrRes = await mgrAgent.get('/whoami');

      expect(mgrRes.status).toBe(HTTP_STATUS.OK);
      expect(mgrRes.body.user).toEqual({
        id: mgr.id,
        name: MANAGER_TECH.name,
        email: MANAGER_TECH.email,
        role: ROLES.TECHNICIAN,
        isManager: true,
      });
    });

    it('rejects missing session with 401 even if forged x-user-name/x-user-role headers are sent', async () => {
      const res = await request(app)
        .get('/whoami')
        .set('x-user-name', MANAGER_TECH.name)
        .set('x-user-role', ROLES.TECHNICIAN);

      expect(res.status).toBe(HTTP_STATUS.UNAUTHORIZED);
      expect(res.body.error.code).toBe(ERROR_CODES.UNAUTHORIZED);
    });

    it('rejects disabled user sessions with 401', async () => {
      const emp = await authService.registerEmployee({
        name: 'Disabled User',
        email: 'disabled@company.com',
        password: 'Password123!',
      });
      await User.updateOne({ _id: emp.id }, { $set: { status: USER_STATUSES.DISABLED } });

      const agent = request.agent(app);
      await agent.post('/_test-session').send({ userId: emp.id });
      const res = await agent.get('/whoami');

      expect(res.status).toBe(HTTP_STATUS.UNAUTHORIZED);
      expect(res.body.error.code).toBe(ERROR_CODES.UNAUTHORIZED);
    });
  });

  describe('authorize middleware', () => {
    it('returns 403 when an employee calls a technician-only route and when a non-manager calls managerOnly', async () => {
      const emp = await authService.registerEmployee({
        name: 'Jordan Lee',
        email: 'jordan2@company.com',
        password: 'Password123!',
      });
      const empAgent = request.agent(app);
      await empAgent.post('/_test-session').send({ userId: emp.id });

      const empRes = await empAgent.patch('/tech-only');
      expect(empRes.status).toBe(HTTP_STATUS.FORBIDDEN);
      expect(empRes.body.error.code).toBe(ERROR_CODES.FORBIDDEN);

      const techInvite = await authService.provisionPrivilegedInvite({
        name: REGULAR_TECH.name,
        email: REGULAR_TECH.email,
        isManager: false,
      });
      const tech = await authService.activateInvitedAccount({
        token: techInvite.inviteToken,
        password: 'Password123!',
      });
      const techAgent = request.agent(app);
      await techAgent.post('/_test-session').send({ userId: tech.id });

      const techMgrRes = await techAgent.get('/manager-only');
      expect(techMgrRes.status).toBe(HTTP_STATUS.FORBIDDEN);
      expect(techMgrRes.body.error.code).toBe(ERROR_CODES.FORBIDDEN);

      const mgrInvite = await authService.provisionPrivilegedInvite({
        name: MANAGER_TECH.name,
        email: MANAGER_TECH.email,
        isManager: true,
      });
      const mgr = await authService.activateInvitedAccount({
        token: mgrInvite.inviteToken,
        password: 'Password123!',
      });
      const mgrAgent = request.agent(app);
      await mgrAgent.post('/_test-session').send({ userId: mgr.id });

      const mgrOk = await mgrAgent.get('/dashboard-action');
      expect(mgrOk.status).toBe(HTTP_STATUS.OK);
    });

    it('returns 401 if authorize runs without req.user', async () => {
      const bareApp = express();
      bareApp.get('/bare', authorize({ roles: [ROLES.EMPLOYEE] }), (_req, res) => res.json({ ok: true }));
      bareApp.use(errorHandler);

      const res = await request(bareApp).get('/bare');
      expect(res.status).toBe(HTTP_STATUS.UNAUTHORIZED);
      expect(res.body.error.code).toBe(ERROR_CODES.UNAUTHORIZED);
    });
  });
});
