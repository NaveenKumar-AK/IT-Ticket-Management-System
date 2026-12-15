const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const session = require('express-session');
const { MongoStore } = require('connect-mongo');

const env = require('./config/env');
const { getDBState } = require('./config/db');
const {
  CATEGORIES,
  URGENCY_LEVELS,
  PRIORITY_LEVELS,
  STATUSES,
  STATUS_LIST,
  SORT_OPTIONS,
  UNASSIGNED_FILTER,
  TRANSFER_NOTE,
  FIELD_LIMITS,
  PASSWORD_POLICY,
  SESSION,
  ERROR_CODES,
  HTTP_STATUS,
  ROLES,
  TECHNICIANS,
} = require('./config/constants');
const { createApiRouter } = require('./routes');
const authService = require('./services/authService');
const requestIdMiddleware = require('./middleware/requestId');
const { attachCsrfToken } = require('./middleware/csrf');
const {
  requirePageAuth,
  redirectIfAuthenticated,
  getSafeRedirectPath,
  applyNoCacheHeaders,
} = require('./middleware/identity');
const {
  buildErrorResponse,
  notFoundHandler,
  errorHandler,
} = require('./middleware/errorHandler');

/**
 * Creates a configured Express application instance.
 * Accepts optional sessionStore / authRateLimitMax overrides for isolated tests.
 * @param {object} [options]
 * @param {import('express-session').Store} [options.sessionStore]
 * @param {number} [options.authRateLimitMax]
 * @returns {import('express').Express}
 */
function createApp({ sessionStore, authRateLimitMax } = {}) {
  const app = express();

  // Trust reverse-proxy headers (Vercel -> Render -> Express) for secure cookies and rate limiting
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(requestIdMiddleware);

  // Security headers (configured for self-hosted CSS/JS assets)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          upgradeInsecureRequests: null,
        },
      },
    })
  );

  // Same-origin CORS by default; optionally allow origins from CORS_ORIGIN (supports exact origins and https://*.domain wildcards)
  const allowedOrigins = env.CORS_ORIGIN
    ? env.CORS_ORIGIN.split(',')
        .map((origin) => origin.trim().replace(/\/+$/, ''))
        .filter(Boolean)
    : [];

  function isOriginAllowed(requestOrigin) {
    if (!requestOrigin) return true;
    const normalized = requestOrigin.replace(/\/+$/, '');
    return allowedOrigins.some((pattern) => {
      if (pattern === '*') return true;
      if (pattern === normalized) return true;
      const wildcardIdx = pattern.indexOf('*.');
      if (wildcardIdx > 0) {
        const prefix = pattern.slice(0, wildcardIdx);
        const suffix = pattern.slice(wildcardIdx + 1);
        return (
          normalized.startsWith(prefix) &&
          normalized.endsWith(suffix) &&
          normalized.length > prefix.length + suffix.length
        );
      }
      return false;
    });
  }

  app.use(
    cors({
      origin:
        allowedOrigins.length > 0
          ? (origin, callback) => callback(null, isOriginAllowed(origin))
          : false,
      credentials: allowedOrigins.length > 0,
      methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Accept', 'X-CSRF-Token'],
    })
  );

  // Body parsing with strict payload size limits
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  // HTTP request logging (suppressed in test runs)
  if (!env.IS_TEST) {
    app.use(morgan(env.IS_PRODUCTION ? 'combined' : 'dev'));
  }

  // Static assets & EJS view engine
  app.use(express.static(path.join(__dirname, 'public')));
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));

  // Ops health check route (stateless; excluded from sessions & 8 domain endpoints)
  app.get('/health', (_req, res) => {
    const db = getDBState();
    const isHealthy = env.IS_TEST || db.readyState === 1;
    res
      .status(isHealthy ? HTTP_STATUS.OK : HTTP_STATUS.SERVICE_UNAVAILABLE)
      .json({
        status: isHealthy ? 'ok' : 'degraded',
        service: 'it-helpdesk-ticketing',
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
        db,
      });
  });

  // Server-side session store (MongoStore in dev/prod; MemoryStore or explicit store in test)
  const resolvedStore =
    sessionStore ||
    (env.IS_TEST
      ? new session.MemoryStore()
      : mongoose.connection.readyState === 1
        ? MongoStore.create({
            client: mongoose.connection.getClient(),
            collectionName: SESSION.COLLECTION_NAME,
            ttl: SESSION.TTL_SECONDS,
            stringify: true,
          })
        : MongoStore.create({
            mongoUrl: env.MONGO_URI,
            collectionName: SESSION.COLLECTION_NAME,
            ttl: SESSION.TTL_SECONDS,
            stringify: true,
          }));

  app.use(
    session({
      name: SESSION.COOKIE_NAME,
      secret: env.SESSION_SECRET,
      store: resolvedStore,
      resave: false,
      saveUninitialized: false,
      rolling: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.IS_PRODUCTION,
      },
    })
  );

  app.use(attachCsrfToken);

  // Rate limiting on /api routes
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res, _next, options) => {
      res
        .status(options.statusCode)
        .json(
          buildErrorResponse(
            ERROR_CODES.RATE_LIMITED,
            'Too many API requests, please try again later.'
          )
        );
    },
  });

  app.use('/api', apiLimiter);

  // Public Auth EJS Pages
  app.get('/login', redirectIfAuthenticated, (req, res) => {
    const nextUrl = getSafeRedirectPath(req.query && req.query.next, '');
    res.render('login', {
      pageTitle: 'Sign In',
      nextUrl,
      passwordMin: PASSWORD_POLICY.MIN_LENGTH,
    });
  });

  app.get('/register', redirectIfAuthenticated, (_req, res) => {
    res.render('register', {
      pageTitle: 'Create Employee Account',
      fieldLimits: FIELD_LIMITS,
      passwordPolicy: PASSWORD_POLICY,
    });
  });

  app.get('/activate', async (req, res) => {
    applyNoCacheHeaders(res);
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    let invitedUser = null;
    let inviteError = null;

    if (!token) {
      inviteError = 'An invitation token is required to activate a technician or manager account.';
    } else {
      try {
        invitedUser = await authService.inspectInviteToken(token);
      } catch (err) {
        inviteError = err.message || 'This invitation link is invalid or has expired.';
      }
    }

    res.render('activate', {
      pageTitle: 'Activate Account',
      token,
      invitedUser,
      inviteError,
      passwordPolicy: PASSWORD_POLICY,
    });
  });

  // Protected Application EJS Pages
  function renderTicketsPage(req, res) {
    res.render('tickets', {
      pageTitle: 'Ticket Queue',
      activeNav: 'tickets',
      roles: ROLES,
      technicians: TECHNICIANS,
      statuses: STATUS_LIST,
      sortOptions: SORT_OPTIONS,
      unassignedFilter: UNASSIGNED_FILTER,
      ageingThresholdDays: env.AGEING_THRESHOLD_DAYS,
    });
  }

  app.get('/', requirePageAuth, renderTicketsPage);
  app.get('/tickets', requirePageAuth, renderTicketsPage);

  app.get('/raise', requirePageAuth, (_req, res) => {
    res.render('raise', {
      pageTitle: 'Raise Ticket',
      activeNav: 'raise',
      roles: ROLES,
      technicians: TECHNICIANS,
      categories: CATEGORIES,
      urgencyLevels: URGENCY_LEVELS,
      fieldLimits: FIELD_LIMITS,
    });
  });

  app.get('/dashboard', requirePageAuth, (_req, res) => {
    res.render('dashboard', {
      pageTitle: 'Manager Dashboard',
      activeNav: 'dashboard',
      roles: ROLES,
      technicians: TECHNICIANS,
      ageingThresholdDays: env.AGEING_THRESHOLD_DAYS,
      timezone: env.TIMEZONE,
    });
  });

  app.get('/tickets/:id', requirePageAuth, (req, res) => {
    res.render('ticketDetail', {
      pageTitle: 'Ticket Detail',
      activeNav: 'tickets',
      ticketId: req.params.id,
      roles: ROLES,
      technicians: TECHNICIANS,
      statuses: STATUSES,
      priorityLevels: PRIORITY_LEVELS,
      transferNote: TRANSFER_NOTE,
      fieldLimits: FIELD_LIMITS,
    });
  });

  // Mount API routes
  app.use('/api', createApiRouter({ authRateLimitMax }));

  // 404 & centralised error handler
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createApp();
app.createApp = createApp;

module.exports = app;
