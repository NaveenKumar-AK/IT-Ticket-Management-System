const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { MongoStore } = require('connect-mongo');

process.env.NODE_ENV = 'test';

const app = require('../src/app');
const User = require('../src/models/User');
const authService = require('../src/services/authService');
const { provisionSeededTechnicians } = require('../seed/provision-technicians');
const {
  fetchCsrf,
  createEmployeeAgent,
  createTechnicianAgent,
  TEST_PASSWORD,
} = require('./helpers/authHelper');
const {
  ROLES,
  TECHNICIANS,
  SESSION,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../src/config/constants');

const MANAGER = TECHNICIANS.find((t) => t.isManager);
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

function extractSessionCookie(setCookieHeader = []) {
  const cookies = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  return cookies.find((c) => c && c.startsWith(`${SESSION.COOKIE_NAME}=`)) || '';
}

describe('Authentication, Sessions, CSRF & Authorization Security', () => {
  describe('Pages & Unauthenticated Redirects', () => {
    it('renders public /login and /register pages with CSRF meta tags', async () => {
      const loginRes = await request(app).get('/login');
      expect(loginRes.status).toBe(HTTP_STATUS.OK);
      expect(loginRes.text).toContain('loginForm');
      expect(loginRes.text).toContain('meta name="csrf-token"');

      const registerRes = await request(app).get('/register');
      expect(registerRes.status).toBe(HTTP_STATUS.OK);
      expect(registerRes.text).toContain('registerForm');
      expect(registerRes.text).toContain('meta name="csrf-token"');
    });

    it('redirects unauthenticated requests to protected EJS pages to /login and rejects API calls with 401', async () => {
      for (const pagePath of ['/tickets', '/raise', '/dashboard']) {
        const res = await request(app).get(pagePath);
        expect(res.status).toBe(302);
        expect(res.headers.location).toMatch(/^\/login/);
      }

      const apiRes = await request(app).get('/api/tickets');
      expect(apiRes.status).toBe(HTTP_STATUS.UNAUTHORIZED);
      expect(apiRes.body.error.code).toBe(ERROR_CODES.UNAUTHORIZED);
    });
  });

  describe('Employee Registration (POST /api/auth/register)', () => {
    it('registers an employee with Argon2id hash, sets HTTP-only cookie, and logs in', async () => {
      const agent = request.agent(app);
      const csrfToken = await fetchCsrf(agent);

      const res = await agent
        .post('/api/auth/register')
        .set('X-CSRF-Token', csrfToken)
        .send({
          name: 'Jordan Lee',
          email: 'Jordan.Lee@Company.com',
          password: TEST_PASSWORD,
          confirmPassword: TEST_PASSWORD,
        });

      expect(res.status).toBe(HTTP_STATUS.CREATED);
      expect(res.body.user).toMatchObject({
        name: 'Jordan Lee',
        email: 'jordan.lee@company.com',
        role: ROLES.EMPLOYEE,
        isManager: false,
      });
      expect(res.body.user.passwordHash).toBeUndefined();

      const cookieStr = extractSessionCookie(res.headers['set-cookie']);
      expect(cookieStr).toContain('HttpOnly');
      expect(cookieStr).toContain('SameSite=Lax');

      const dbUser = await User.findOne({ email: 'jordan.lee@company.com' }).select('+passwordHash');
      expect(dbUser.passwordHash).toMatch(/^\$argon2id\$/);
    });

    it('prevents duplicate registration with 409', async () => {
      await createEmployeeAgent(app, { email: 'dup@company.com' });

      const agent2 = request.agent(app);
      const csrf2 = await fetchCsrf(agent2);
      const dupRes = await agent2
        .post('/api/auth/register')
        .set('X-CSRF-Token', csrf2)
        .send({
          name: 'Duplicate User',
          email: 'DUP@company.com',
          password: TEST_PASSWORD,
          confirmPassword: TEST_PASSWORD,
        });

      expect(dupRes.status).toBe(HTTP_STATUS.CONFLICT);
      expect(dupRes.body.error.code).toBe(ERROR_CODES.CONFLICT);
    });

    it('rejects invalid email, weak password, and password confirmation mismatch with 400', async () => {
      const agent = request.agent(app);
      const csrf = await fetchCsrf(agent);

      const badEmail = await agent
        .post('/api/auth/register')
        .set('X-CSRF-Token', csrf)
        .send({
          name: 'Bad Email',
          email: 'not-an-email',
          password: TEST_PASSWORD,
          confirmPassword: TEST_PASSWORD,
        });
      expect(badEmail.status).toBe(HTTP_STATUS.BAD_REQUEST);

      const weakPw = await agent
        .post('/api/auth/register')
        .set('X-CSRF-Token', csrf)
        .send({
          name: 'Weak Pw',
          email: 'weak@company.com',
          password: 'password',
          confirmPassword: 'password',
        });
      expect(weakPw.status).toBe(HTTP_STATUS.BAD_REQUEST);

      const mismatch = await agent
        .post('/api/auth/register')
        .set('X-CSRF-Token', csrf)
        .send({
          name: 'Mismatch Pw',
          email: 'mismatch@company.com',
          password: TEST_PASSWORD,
          confirmPassword: 'DifferentPassword1!',
        });
      expect(mismatch.status).toBe(HTTP_STATUS.BAD_REQUEST);
    });

    it('blocks privilege escalation during public registration with 403', async () => {
      const agent = request.agent(app);
      const csrf = await fetchCsrf(agent);

      const techAttempt = await agent
        .post('/api/auth/register')
        .set('X-CSRF-Token', csrf)
        .send({
          name: 'Attacker',
          email: 'attacker@company.com',
          password: TEST_PASSWORD,
          confirmPassword: TEST_PASSWORD,
          role: ROLES.TECHNICIAN,
          isManager: true,
        });

      expect(techAttempt.status).toBe(HTTP_STATUS.FORBIDDEN);
      expect(await User.findOne({ email: 'attacker@company.com' })).toBeNull();
    });
  });

  describe('Login, Session Fixation, Remember-Me, Logout & Header Spoofing Defense', () => {
    it('logs in with valid credentials, regenerates session ID (fixation protection), and logs out cleanly', async () => {
      await createEmployeeAgent(app, { name: 'Jordan Lee', email: 'jordan@company.com' });

      const agent = request.agent(app);
      const csrfRes = await agent.get('/api/auth/csrf');
      const preLoginCookie = extractSessionCookie(csrfRes.headers['set-cookie']);

      const loginRes = await agent
        .post('/api/auth/login')
        .set('X-CSRF-Token', csrfRes.body.csrfToken)
        .send({ email: 'jordan@company.com', password: TEST_PASSWORD, rememberMe: true });

      expect(loginRes.status).toBe(HTTP_STATUS.OK);
      expect(loginRes.body.user.email).toBe('jordan@company.com');
      const postLoginCookie = extractSessionCookie(loginRes.headers['set-cookie']);
      expect(postLoginCookie).toBeTruthy();
      expect(postLoginCookie).not.toBe(preLoginCookie);
      expect(postLoginCookie).toContain('Expires=');

      // Authenticated page sets Cache-Control: no-store and replaces switcher with profile menu
      const ticketsPage = await agent.get('/tickets');
      expect(ticketsPage.status).toBe(HTTP_STATUS.OK);
      expect(ticketsPage.headers['cache-control']).toContain('no-store');
      expect(ticketsPage.text).toContain('Jordan Lee');
      expect(ticketsPage.text).not.toContain('signInAsSelect');

      // Logout destroys session and prevents reuse of old session cookie
      const logoutRes = await agent
        .post('/api/auth/logout')
        .set('X-CSRF-Token', loginRes.body.csrfToken)
        .send({});
      expect(logoutRes.status).toBe(HTTP_STATUS.OK);

      const staleMe = await request(app)
        .get('/api/auth/me')
        .set('Cookie', postLoginCookie);
      expect(staleMe.status).toBe(HTTP_STATUS.UNAUTHORIZED);

      const stalePage = await agent.get('/tickets');
      expect(stalePage.status).toBe(302);
      expect(stalePage.headers.location).toMatch(/^\/login/);
    });

    it('returns identical generic 401 message for nonexistent email and wrong password', async () => {
      await createEmployeeAgent(app, { email: 'real@company.com' });

      const agent = request.agent(app);
      const csrf = await fetchCsrf(agent);

      const wrongEmail = await agent
        .post('/api/auth/login')
        .set('X-CSRF-Token', csrf)
        .send({ email: 'nobody@company.com', password: TEST_PASSWORD });

      const wrongPw = await agent
        .post('/api/auth/login')
        .set('X-CSRF-Token', csrf)
        .send({ email: 'real@company.com', password: 'WrongPassword99!' });

      expect(wrongEmail.status).toBe(HTTP_STATUS.UNAUTHORIZED);
      expect(wrongPw.status).toBe(HTTP_STATUS.UNAUTHORIZED);
      expect(wrongEmail.body.error.message).toBe('Invalid email or password');
      expect(wrongPw.body.error.message).toBe('Invalid email or password');
    });

    it('ignores forged x-user-name and x-user-role headers on both unauthenticated and authenticated requests', async () => {
      // Unauthenticated with forged manager headers -> 401
      const unauthForged = await request(app)
        .get('/api/dashboard')
        .set('x-user-name', MANAGER.name)
        .set('x-user-role', ROLES.TECHNICIAN);
      expect(unauthForged.status).toBe(HTTP_STATUS.UNAUTHORIZED);

      // Authenticated Employee sending forged manager headers -> still Employee -> 403
      const { agent } = await createEmployeeAgent(app, { email: 'emp@company.com' });
      const meRes = await agent
        .get('/api/auth/me')
        .set('x-user-name', MANAGER.name)
        .set('x-user-role', ROLES.TECHNICIAN);
      expect(meRes.status).toBe(HTTP_STATUS.OK);
      expect(meRes.body.user.role).toBe(ROLES.EMPLOYEE);
      expect(meRes.body.user.isManager).toBe(false);

      const dashRes = await agent
        .get('/api/dashboard')
        .set('x-user-name', MANAGER.name)
        .set('x-user-role', ROLES.TECHNICIAN);
      expect(dashRes.status).toBe(HTTP_STATUS.FORBIDDEN);
    });
  });

  describe('CSRF Protection, Rate Limiting, Provisioning & Server-Restart Persistence', () => {
    it('rejects state-changing requests missing or mismatching CSRF token with 403', async () => {
      const { agent } = await createEmployeeAgent(app, { email: 'csrf@company.com' });

      const noCsrf = await agent.post('/api/tickets').send({
        category: 'Hardware',
        title: 'Missing CSRF token',
      });
      expect(noCsrf.status).toBe(HTTP_STATUS.FORBIDDEN);
      expect(noCsrf.body.error.code).toBe(ERROR_CODES.CSRF_INVALID);

      const badCsrf = await agent
        .post('/api/tickets')
        .set('X-CSRF-Token', 'invalid-token-value')
        .send({
          category: 'Hardware',
          title: 'Bad CSRF token',
        });
      expect(badCsrf.status).toBe(HTTP_STATUS.FORBIDDEN);
      expect(badCsrf.body.error.code).toBe(ERROR_CODES.CSRF_INVALID);
    });

    it('rate limits repeated login attempts with 429', async () => {
      const limitedApp = app.createApp({ authRateLimitMax: 3 });
      const agent = request.agent(limitedApp);
      const csrf = await fetchCsrf(agent);

      for (let i = 0; i < 3; i += 1) {
        const res = await agent
          .post('/api/auth/login')
          .set('X-CSRF-Token', csrf)
          .send({ email: 'nobody@company.com', password: 'WrongPassword1!' });
        expect(res.status).toBe(HTTP_STATUS.UNAUTHORIZED);
      }

      const blocked = await agent
        .post('/api/auth/login')
        .set('X-CSRF-Token', csrf)
        .send({ email: 'nobody@company.com', password: 'WrongPassword1!' });
      expect(blocked.status).toBe(HTTP_STATUS.TOO_MANY_REQUESTS);
      expect(blocked.body.error.code).toBe(ERROR_CODES.RATE_LIMITED);
    });

    it('provisions technician/manager invites safely and makes activation tokens single-use', async () => {
      // Missing / invalid token on GET /activate shows helpful error state
      const noTokenPage = await request(app).get('/activate');
      expect(noTokenPage.status).toBe(HTTP_STATUS.OK);
      expect(noTokenPage.text).toContain('invitation token is required');

      const badTokenPage = await request(app).get('/activate?token=nonexistent-token-123');
      expect(badTokenPage.status).toBe(HTTP_STATUS.OK);
      expect(badTokenPage.text).toContain('invalid or has expired');

      const results = await provisionSeededTechnicians();
      expect(results).toHaveLength(TECHNICIANS.length);
      expect(results.every((r) => r.status === 'invited')).toBe(true);

      // Re-provisioning pending accounts safely rotates invite tokens
      const rotated = await provisionSeededTechnicians();
      const priyaInvite = rotated.find((r) => r.name === REGULAR_TECH.name);
      const token = priyaInvite.activationPath.split('token=')[1];

      // GET /activate shows invited user
      const activatePage = await request(app).get(`/activate?token=${token}`);
      expect(activatePage.status).toBe(HTTP_STATUS.OK);
      expect(activatePage.text).toContain(REGULAR_TECH.name);

      // Complete activation
      const agent = request.agent(app);
      const csrf = await fetchCsrf(agent);
      const actRes = await agent
        .post('/api/auth/activate')
        .set('X-CSRF-Token', csrf)
        .send({ token, password: TEST_PASSWORD, confirmPassword: TEST_PASSWORD });

      expect(actRes.status).toBe(HTTP_STATUS.OK);
      expect(actRes.body.user).toMatchObject({
        name: REGULAR_TECH.name,
        role: ROLES.TECHNICIAN,
        isManager: false,
      });

      // Re-inviting an already active account throws 409 Conflict
      await expect(
        authService.provisionPrivilegedInvite({
          name: REGULAR_TECH.name,
          email: REGULAR_TECH.email,
          isManager: false,
        })
      ).rejects.toMatchObject({
        statusCode: HTTP_STATUS.CONFLICT,
        code: ERROR_CODES.CONFLICT,
      });

      await expect(authService.inspectInviteToken('')).rejects.toMatchObject({
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: ERROR_CODES.BAD_REQUEST,
      });
      expect(await authService.getActiveSessionUser(null)).toBeNull();

      // Reusing same single-use token fails
      const reuseRes = await agent
        .post('/api/auth/activate')
        .set('X-CSRF-Token', actRes.body.csrfToken)
        .send({ token, password: TEST_PASSWORD, confirmPassword: TEST_PASSWORD });
      expect(reuseRes.status).toBe(HTTP_STATUS.BAD_REQUEST);
    });

    it('preserves authenticated sessions in MongoStore across server restarts and rejects expired sessions', async () => {
      const store1 = MongoStore.create({
        mongoUrl: mongoServer.getUri(),
        collectionName: 'sessions',
      });
      const store2 = MongoStore.create({
        mongoUrl: mongoServer.getUri(),
        collectionName: 'sessions',
      });

      try {
        const server1 = app.createApp({ sessionStore: store1 });
        const { inviteToken } = await authService.provisionPrivilegedInvite({
          name: MANAGER.name,
          email: MANAGER.email,
          isManager: true,
        });

        const agent1 = request.agent(server1);
        const csrf1 = await fetchCsrf(agent1);
        const actRes = await agent1
          .post('/api/auth/activate')
          .set('X-CSRF-Token', csrf1)
          .send({ token: inviteToken, password: TEST_PASSWORD, confirmPassword: TEST_PASSWORD });
        expect(actRes.status).toBe(HTTP_STATUS.OK);

        const sessionCookie = extractSessionCookie(actRes.headers['set-cookie']);
        expect(sessionCookie).toBeTruthy();
        const cookieHeader = sessionCookie.split(';')[0];

        // Simulate server restart with a brand new Express app sharing MongoDB sessions
        const server2 = app.createApp({ sessionStore: store2 });

        // Verify cookie still authenticates against server2
        const meAfterRestart = await request(server2)
          .get('/api/auth/me')
          .set('Cookie', cookieHeader);
        expect(meAfterRestart.status).toBe(HTTP_STATUS.OK);
        expect(meAfterRestart.body.user.name).toBe(MANAGER.name);
        expect(meAfterRestart.body.user.isManager).toBe(true);

        // Simulate expired/evicted session in MongoDB -> 401
        await mongoose.connection.db.collection('sessions').deleteMany({});
        const afterExpiry = await request(server2)
          .get('/api/auth/me')
          .set('Cookie', cookieHeader);
        expect(afterExpiry.status).toBe(HTTP_STATUS.UNAUTHORIZED);
      } finally {
        await store1.close().catch(() => {});
        await store2.close().catch(() => {});
      }
    });
  });

  describe('Manager Invitation Endpoint', () => {
    it('allows manager to invite a technician and rejects non-manager/employee with 403', async () => {
      const { agent: empAgent, csrfToken: empCsrf } = await createEmployeeAgent(app, {
        email: 'emp2@company.com',
      });
      const empInvite = await empAgent
        .post('/api/auth/invite')
        .set('X-CSRF-Token', empCsrf)
        .send({ name: 'New Tech', email: 'newtech@company.com', isManager: false });
      expect(empInvite.status).toBe(HTTP_STATUS.FORBIDDEN);

      const { agent: mgrAgent, csrfToken: mgrCsrf } = await createTechnicianAgent(app, MANAGER);
      const mgrInvite = await mgrAgent
        .post('/api/auth/invite')
        .set('X-CSRF-Token', mgrCsrf)
        .send({ name: 'New Tech', email: 'newtech@company.com', isManager: false });
      expect(mgrInvite.status).toBe(HTTP_STATUS.CREATED);
      expect(mgrInvite.body.activationPath).toMatch(/^\/activate\?token=/);
    });
  });
});
