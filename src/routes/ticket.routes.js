const express = require('express');
const identityMiddleware = require('../middleware/identity');
const authorize = require('../middleware/authorize');
const { validate, createTicketSchema, transferTicketSchema } = require('../middleware/validate');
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

router.patch(
  '/:id/transfer',
  identityMiddleware,
  authorize.forAction(ACTIONS.TRANSFER),
  validate(transferTicketSchema),
  ticketController.transfer
);

module.exports = router;
