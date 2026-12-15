const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');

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
  ERROR_CODES,
  HTTP_STATUS,
  ROLES,
  TECHNICIANS,
} = require('./config/constants');
const apiRoutes = require('./routes');
const requestIdMiddleware = require('./middleware/requestId');
const {
  buildErrorResponse,
  notFoundHandler,
  errorHandler,
} = require('./middleware/errorHandler');

const app = express();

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

// Same-origin CORS by default; optionally allow origins from CORS_ORIGIN
const allowedOrigins = env.CORS_ORIGIN
  ? env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : [];

app.use(
  cors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : false,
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

// Rate limiting on /api routes
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (req, res, _next, options) => {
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

// Ops health check route (excluded from the 8 domain API endpoints)
app.get('/health', (req, res) => {
  const db = getDBState();
  res.status(HTTP_STATUS.OK).json({
    status: 'ok',
    service: 'it-helpdesk-ticketing',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    db,
  });
});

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

// Primary EJS pages
app.get('/', renderTicketsPage);
app.get('/tickets', renderTicketsPage);

app.get('/raise', (req, res) => {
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

app.get('/dashboard', (req, res) => {
  res.render('dashboard', {
    pageTitle: 'Manager Dashboard',
    activeNav: 'dashboard',
    roles: ROLES,
    technicians: TECHNICIANS,
    ageingThresholdDays: env.AGEING_THRESHOLD_DAYS,
    timezone: env.TIMEZONE,
  });
});

app.get('/tickets/:id', (req, res) => {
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
app.use('/api', apiRoutes);

// 404 & centralised error handler
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
