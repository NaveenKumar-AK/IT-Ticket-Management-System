const express = require('express');
const identityMiddleware = require('../middleware/identity');
const authorize = require('../middleware/authorize');
const {
  validate,
  createTicketSchema,
  transferTicketSchema,
  listTicketsQuerySchema,
} = require('../middleware/validate');
const { ACTIONS } = require('../config/permissions');
const ticketController = require('../controllers/ticketController');

const router = express.Router();

router.get(
  '/',
  identityMiddleware,
  authorize.forAction(ACTIONS.VIEW),
  validate(listTicketsQuerySchema, 'query'),
  ticketController.list
);

router.get(
  '/:id',
  identityMiddleware,
  authorize.forAction(ACTIONS.VIEW),
  ticketController.getById
);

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
