const express = require('express');
const identityMiddleware = require('../middleware/identity');
const authorize = require('../middleware/authorize');
const { validate, dashboardQuerySchema } = require('../middleware/validate');
const { ACTIONS } = require('../config/permissions');
const dashboardController = require('../controllers/dashboardController');

const router = express.Router();

router.get(
  '/',
  identityMiddleware,
  authorize.forAction(ACTIONS.DASHBOARD),
  validate(dashboardQuerySchema, 'query'),
  dashboardController.getDashboard
);

module.exports = router;
