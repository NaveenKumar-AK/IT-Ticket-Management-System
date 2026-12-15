const request = require('supertest');
const authService = require('../../src/services/authService');
const User = require('../../src/models/User');
const { ROLES, TECHNICIANS, HTTP_STATUS } = require('../../src/config/constants');

const TEST_PASSWORD = 'Password123!';

/**
 * Fetches a fresh session-bound CSRF token using a Supertest agent.
 * @param {import('supertest').SuperAgentTest} agent
 * @returns {Promise<string>}
 */
async function fetchCsrf(agent) {
  const res = await agent.get('/api/auth/csrf');
  return res.body.csrfToken;
}

/**
 * Creates an authenticated Supertest agent for an Employee account via real registration.
 * @param {import('express').Express} app
 * @param {{ name?: string, email?: string, password?: string }} [opts]
 * @returns {Promise<{ agent: import('supertest').SuperAgentTest, user: object, csrfToken: string, email: string }>}
 */
async function createEmployeeAgent(
  app,
  { name = 'Jordan Lee', email = 'jordan.lee@company.com', password = TEST_PASSWORD } = {}
) {
  const agent = request.agent(app);
  const csrfToken = await fetchCsrf(agent);

  const existing = await User.findOne({ email: email.toLowerCase() });
  let res;
  if (existing) {
    res = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfToken)
      .send({ email, password });
  } else {
    res = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({ name, email, password, confirmPassword: password });
  }

  if (res.status !== HTTP_STATUS.CREATED && res.status !== HTTP_STATUS.OK) {
    throw new Error(`Failed to authenticate employee agent: ${res.status} ${JSON.stringify(res.body)}`);
  }

  return {
    agent,
    user: res.body.user,
    csrfToken: res.body.csrfToken,
    email,
  };
}

/**
 * Provisions and activates a seeded Technician (or Manager) via the trusted
 * invitation + activation workflow, returning an authenticated Supertest agent.
 * @param {import('express').Express} app
 * @param {{ name: string, email?: string, isManager?: boolean }} tech
 * @param {string} [password=TEST_PASSWORD]
 * @returns {Promise<{ agent: import('supertest').SuperAgentTest, user: object, csrfToken: string }>}
 */
async function createTechnicianAgent(app, tech = TECHNICIANS[0], password = TEST_PASSWORD) {
  const email = (tech.email || `${tech.name.toLowerCase().replace(/\s+/g, '.')}@company.com`).toLowerCase();
  const agent = request.agent(app);
  let csrfToken = await fetchCsrf(agent);

  const existing = await User.findOne({ email });
  if (existing && existing.status === 'active') {
    const loginRes = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfToken)
      .send({ email, password });
    if (loginRes.status !== HTTP_STATUS.OK) {
      throw new Error(`Failed to log in existing technician: ${loginRes.status} ${JSON.stringify(loginRes.body)}`);
    }
    return {
      agent,
      user: loginRes.body.user,
      csrfToken: loginRes.body.csrfToken,
    };
  }

  const invite = await authService.provisionPrivilegedInvite({
    name: tech.name,
    email,
    isManager: Boolean(tech.isManager),
  });

  const activateRes = await agent
    .post('/api/auth/activate')
    .set('X-CSRF-Token', csrfToken)
    .send({
      token: invite.inviteToken,
      password,
      confirmPassword: password,
    });

  if (activateRes.status !== HTTP_STATUS.OK) {
    throw new Error(`Failed to activate technician agent: ${activateRes.status} ${JSON.stringify(activateRes.body)}`);
  }

  return {
    agent,
    user: activateRes.body.user,
    csrfToken: activateRes.body.csrfToken,
  };
}

/**
 * Provisions all 3 seeded technicians and returns a lookup map by technician name.
 * @param {import('express').Express} app
 * @returns {Promise<Record<string, { agent: import('supertest').SuperAgentTest, user: object, csrfToken: string }>>}
 */
async function createAllTechnicianAgents(app) {
  const map = {};
  for (const tech of TECHNICIANS) {
    map[tech.name] = await createTechnicianAgent(app, tech);
  }
  return map;
}

module.exports = {
  TEST_PASSWORD,
  ROLES,
  fetchCsrf,
  createEmployeeAgent,
  createTechnicianAgent,
  createAllTechnicianAgents,
};
