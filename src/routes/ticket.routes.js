const express = require('express');
const identityMiddleware = require('../middleware/identity');
const authorize = require('../middleware/authorize');
const { validate, createTicketSchema } = require('../middleware/validate');
const { ACTIONS } = require('../config/permissions');
const ticketController = require('../controllers/ticketController');

const router = express.Router();

router.post(
  '/',
  identityMiddleware,
  authorize.forAction(ACTIONS.RAISE),
  validate(createTicketSchema),
  ticketController.create
);

module.exports = router;
