const express = require('express');
const request = require('supertest');

process.env.NODE_ENV = 'test';

const identityMiddleware = require('../src/middleware/identity');
const authorize = require('../src/middleware/authorize');
const { notFoundHandler, errorHandler } = require('../src/middleware/errorHandler');
const { ACTIONS, PERMISSIONS, hasPermission } = require('../src/config/permissions');
const {
  ROLES,
  TECHNICIANS,
  ERROR_CODES,
  HTTP_STATUS,
  HEADERS,
} = require('../src/config/constants');

const MANAGER_TECH = TECHNICIANS.find((t) => t.isManager);
const REGULAR_TECH = TECHNICIANS.find((t) => !t.isManager);

function buildProtectedTestApp() {
  const app = express();
  app.use(express.json());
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

describe('Module 3 / CR-01 — Role & Identity Layer', () => {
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

  describe('identityMiddleware', () => {
    it('attaches employee identity when valid employee headers are provided', async () => {
      const res = await request(app)
        .get('/whoami')
        .set(HEADERS.USER_NAME, 'Jordan Lee')
        .set(HEADERS.USER_ROLE, ROLES.EMPLOYEE);

      expect(res.status).toBe(HTTP_STATUS.OK);
      expect(res.body.user).toEqual({
        name: 'Jordan Lee',
        role: ROLES.EMPLOYEE,
        isManager: false,
      });
    });

    it('attaches technician identity with isManager flag from seeded roster', async () => {
      const regularRes = await request(app)
        .get('/whoami')
        .set(HEADERS.USER_NAME, REGULAR_TECH.name)
        .set(HEADERS.USER_ROLE, ROLES.TECHNICIAN);

      expect(regularRes.status).toBe(HTTP_STATUS.OK);
      expect(regularRes.body.user).toEqual({
        name: REGULAR_TECH.name,
        role: ROLES.TECHNICIAN,
        isManager: false,
      });

      const managerRes = await request(app)
        .get('/whoami')
        .set(HEADERS.USER_NAME, MANAGER_TECH.name)
        .set(HEADERS.USER_ROLE, ROLES.TECHNICIAN);

      expect(managerRes.status).toBe(HTTP_STATUS.OK);
      expect(managerRes.body.user).toEqual({
        name: MANAGER_TECH.name,
        role: ROLES.TECHNICIAN,
        isManager: true,
      });
    });

    it('returns 401 standard JSON when headers are missing or blank', async () => {
      const missingRes = await request(app).get('/whoami');
      expect(missingRes.status).toBe(HTTP_STATUS.UNAUTHORIZED);
      expect(missingRes.body.error.code).toBe(ERROR_CODES.UNAUTHORIZED);

      const blankNameRes = await request(app)
        .get('/whoami')
        .set(HEADERS.USER_NAME, '   ')
        .set(HEADERS.USER_ROLE, ROLES.EMPLOYEE);
      expect(blankNameRes.status).toBe(HTTP_STATUS.UNAUTHORIZED);
      expect(blankNameRes.body.error.code).toBe(ERROR_CODES.UNAUTHORIZED);
    });

    it('returns 401 when role is invalid (including legacy "staff")', async () => {
      const invalidRes = await request(app)
        .get('/whoami')
        .set(HEADERS.USER_NAME, 'Jordan Lee')
        .set(HEADERS.USER_ROLE, 'admin');

      expect(invalidRes.status).toBe(HTTP_STATUS.UNAUTHORIZED);
      expect(invalidRes.body.error.code).toBe(ERROR_CODES.UNAUTHORIZED);

      const legacyRes = await request(app)
        .get('/whoami')
        .set(HEADERS.USER_NAME, 'Jordan Lee')
        .set(HEADERS.USER_ROLE, 'staff');

      expect(legacyRes.status).toBe(HTTP_STATUS.UNAUTHORIZED);
      expect(legacyRes.body.error.code).toBe(ERROR_CODES.UNAUTHORIZED);
    });

    it('returns 401 when a technician name is forged', async () => {
      const res = await request(app)
        .get('/whoami')
        .set(HEADERS.USER_NAME, 'Imposter Tech')
        .set(HEADERS.USER_ROLE, ROLES.TECHNICIAN);

      expect(res.status).toBe(HTTP_STATUS.UNAUTHORIZED);
      expect(res.body.error.code).toBe(ERROR_CODES.UNAUTHORIZED);
      expect(res.body.error.message).toMatch(/Unknown technician/i);
    });
  });

  describe('authorize middleware', () => {
    it('returns 403 when an employee calls a technician-only route', async () => {
      const res = await request(app)
        .patch('/tech-only')
        .set(HEADERS.USER_NAME, 'Jordan Lee')
        .set(HEADERS.USER_ROLE, ROLES.EMPLOYEE);

      expect(res.status).toBe(HTTP_STATUS.FORBIDDEN);
      expect(res.body).toEqual({
        error: {
          code: ERROR_CODES.FORBIDDEN,
          message: expect.stringMatching(/not permitted/i),
          details: null,
        },
      });
    });

    it('returns 403 when a non-manager technician calls a manager-only route', async () => {
      const res = await request(app)
        .get('/manager-only')
        .set(HEADERS.USER_NAME, REGULAR_TECH.name)
        .set(HEADERS.USER_ROLE, ROLES.TECHNICIAN);

      expect(res.status).toBe(HTTP_STATUS.FORBIDDEN);
      expect(res.body.error.code).toBe(ERROR_CODES.FORBIDDEN);
      expect(res.body.error.message).toMatch(/Manager privileges/i);
    });

    it('allows manager technician through managerOnly and authorize.forAction routes', async () => {
      const res1 = await request(app)
        .get('/manager-only')
        .set(HEADERS.USER_NAME, MANAGER_TECH.name)
        .set(HEADERS.USER_ROLE, ROLES.TECHNICIAN);

      expect(res1.status).toBe(HTTP_STATUS.OK);
      expect(res1.body.manager).toBe(MANAGER_TECH.name);

      const res2 = await request(app)
        .get('/dashboard-action')
        .set(HEADERS.USER_NAME, MANAGER_TECH.name)
        .set(HEADERS.USER_ROLE, ROLES.TECHNICIAN);

      expect(res2.status).toBe(HTTP_STATUS.OK);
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
