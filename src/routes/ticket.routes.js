const express = require('express');
const identityMiddleware = require('../middleware/identity');
const authorize = require('../middleware/authorize');
const { verifyCsrf } = require('../middleware/csrf');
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
  verifyCsrf,
  authorize.forAction(ACTIONS.RAISE),
  validate(createTicketSchema),
  ticketController.create
);

router.patch(
  '/:id/transfer',
  identityMiddleware,
  verifyCsrf,
  authorize.forAction(ACTIONS.TRANSFER),
  validate(transferTicketSchema),
  ticketController.transfer
);

router.patch(
  '/:id/status',
  identityMiddleware,
  verifyCsrf,
  authorize.forAction(ACTIONS.CHANGE_STATUS),
  validate(changeStatusSchema),
  ticketController.changeStatus
);

router.patch(
  '/:id/priority',
  identityMiddleware,
  verifyCsrf,
  authorize.forAction(ACTIONS.SET_PRIORITY),
  validate(setPrioritySchema),
  ticketController.setPriority
);

router.post(
  '/:id/comments',
  identityMiddleware,
  verifyCsrf,
  authorize.forAction(ACTIONS.COMMENT),
  validate(addCommentSchema),
  ticketController.addComment
);

module.exports = router;
