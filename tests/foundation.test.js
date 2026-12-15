const mongoose = require('mongoose');
const request = require('supertest');
const express = require('express');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';

const app = require('../src/app');
const User = require('../src/models/User');
const { loadEnv } = require('../src/config/env');
const { errorHandler, notFoundHandler } = require('../src/middleware/errorHandler');
const { createEmployeeAgent } = require('./helpers/authHelper');
const { ERROR_CODES, HTTP_STATUS } = require('../src/config/constants');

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

describe('Module 1 — Foundation', () => {
  describe('env validation', () => {
    it('loads defaults for AGEING_THRESHOLD_DAYS and TIMEZONE', () => {
      const cfg = loadEnv({
        NODE_ENV: 'development',
        PORT: '4000',
        MONGO_URI: 'mongodb://127.0.0.1:27017/test_db',
      });

      expect(cfg.PORT).toBe(4000);
      expect(cfg.AGEING_THRESHOLD_DAYS).toBe(3);
      expect(cfg.TIMEZONE).toBe('Asia/Kolkata');
    });

    it('throws when MONGO_URI is missing outside test env', () => {
      expect(() =>
        loadEnv({
          NODE_ENV: 'production',
          PORT: '3000',
          SESSION_SECRET: 'a-very-secure-32-character-secret-key',
        })
      ).toThrow(/MONGO_URI/);
    });

    it('throws when SESSION_SECRET is missing or short in production', () => {
      expect(() =>
        loadEnv({
          NODE_ENV: 'production',
          PORT: '3000',
          MONGO_URI: 'mongodb://127.0.0.1:27017/test_db',
          SESSION_SECRET: 'short',
        })
      ).toThrow(/SESSION_SECRET/);
    });
  });

  describe('GET /health', () => {
    it('returns ok with DB connection state', async () => {
      const res = await request(app).get('/health');

      expect(res.status).toBe(HTTP_STATUS.OK);
      expect(res.body.status).toBe('ok');
      expect(res.body.db).toBeDefined();
      expect(typeof res.body.db.readyState).toBe('number');
      expect(typeof res.body.db.status).toBe('string');
    });
  });

  describe('GET / (authenticated EJS layout)', () => {
    it('redirects unauthenticated GET / to /login and renders profile menu when signed in', async () => {
      const unauthRes = await request(app).get('/');
      expect(unauthRes.status).toBe(302);
      expect(unauthRes.headers.location).toMatch(/^\/login/);

      const { agent } = await createEmployeeAgent(app, { name: 'Jordan Lee', email: 'jordan@company.com' });
      const res = await agent.get('/');

      expect(res.status).toBe(HTTP_STATUS.OK);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.text).toContain('profileMenuBtn');
      expect(res.text).toContain('logoutBtn');
      expect(res.text).toContain('Jordan Lee');
      expect(res.text).toContain('System Health');
      expect(res.text).not.toContain('signInAsSelect');
    });
  });

  describe('404 handler', () => {
    it('returns standard JSON error shape for unknown routes', async () => {
      const res = await request(app).get('/api/does-not-exist');

      expect(res.status).toBe(HTTP_STATUS.NOT_FOUND);
      expect(res.body).toEqual({
        error: {
          code: ERROR_CODES.NOT_FOUND,
          message: 'Route not found: GET /api/does-not-exist',
          details: null,
        },
      });
    });
  });

  describe('centralised 500 error handler', () => {
    function createErrorTestApp() {
      const testApp = express();
      testApp.get('/boom', () => {
        throw new Error('Sensitive database connection string leak');
      });
      testApp.use(notFoundHandler);
      testApp.use(errorHandler);
      return testApp;
    }

    it('returns standard 500 JSON without leaking stack traces or internal message in production', async () => {
      const prevNodeEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';

      try {
        const testApp = createErrorTestApp();
        const res = await request(testApp).get('/boom');

        expect(res.status).toBe(HTTP_STATUS.INTERNAL_SERVER_ERROR);
        expect(res.body).toEqual({
          error: {
            code: ERROR_CODES.INTERNAL_ERROR,
            message: 'An unexpected internal server error occurred',
            details: null,
          },
        });
        expect(JSON.stringify(res.body)).not.toContain('Sensitive database');
        expect(JSON.stringify(res.body)).not.toContain('stack');
      } finally {
        process.env.NODE_ENV = prevNodeEnv;
      }
    });
  });
});
