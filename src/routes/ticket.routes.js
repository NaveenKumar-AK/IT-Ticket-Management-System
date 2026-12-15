const express = require('express');
const identityMiddleware = require('../middleware/identity');
const authorize = require('../middleware/authorize');
const {
  validate,
  createTicketSchema,
  transferTicketSchema,
  changeStatusSchema,
  setPrioritySchema,
  addCommentSchema,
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

router.patch(
  '/:id/status',
  identityMiddleware,
  authorize.forAction(ACTIONS.CHANGE_STATUS),
  validate(changeStatusSchema),
  ticketController.changeStatus
);

router.patch(
  '/:id/priority',
  identityMiddleware,
  authorize.forAction(ACTIONS.SET_PRIORITY),
  validate(setPrioritySchema),
  ticketController.setPriority
);

router.post(
  '/:id/comments',
  identityMiddleware,
  authorize.forAction(ACTIONS.COMMENT),
  validate(addCommentSchema),
  ticketController.addComment
);

module.exports = router;
