const express = require('express');
const ticketRoutes = require('./ticket.routes');
const dashboardRoutes = require('./dashboard.routes');
const authRoutes = require('./auth.routes');
const { createAuthRouter } = require('./auth.routes');

function createApiRouter(options = {}) {
  const router = express.Router();
  router.use('/auth', options.authRateLimitMax ? createAuthRouter(options) : authRoutes);
  router.use('/tickets', ticketRoutes);
  router.use('/dashboard', dashboardRoutes);
  return router;
}

module.exports = createApiRouter();
module.exports.createApiRouter = createApiRouter;
