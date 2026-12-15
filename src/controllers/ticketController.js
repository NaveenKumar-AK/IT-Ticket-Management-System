const ticketService = require('../services/ticketService');
const asyncHandler = require('../utils/asyncHandler');
const { ROLES, HTTP_STATUS } = require('../config/constants');

/**
 * Handles GET /api/tickets — returns filtered, sorted, paginated tickets.
 */
const list = asyncHandler(async (req, res) => {
  const result = await ticketService.listTickets(req.query, req.user);
  res.status(HTTP_STATUS.OK).json(result);
});

/**
 * Handles GET /api/tickets/:id — returns full ticket detail with comments and history.
 */
const getById = asyncHandler(async (req, res) => {
  const ticket = await ticketService.getTicketById(req.params.id, req.user);
  const payload = { ticket };
  if (req.user && req.user.role === ROLES.TECHNICIAN) {
    payload.technicianWorkload = await ticketService.getTechnicianWorkloadSummary();
  }
  res.status(HTTP_STATUS.OK).json(payload);
});

/**
 * Handles POST /api/tickets — creates a new ticket and returns 201 with the full ticket.
 */
const create = asyncHandler(async (req, res) => {
  const ticket = await ticketService.createTicket(req.body, req.user);
  res.status(HTTP_STATUS.CREATED).json({ ticket });
});

/**
 * Handles PATCH /api/tickets/:id/transfer — transfers an open ticket to another technician.
 */
const transfer = asyncHandler(async (req, res) => {
  const ticket = await ticketService.transferTicket(req.params.id, req.body, req.user);
  const technicianWorkload = await ticketService.getTechnicianWorkloadSummary();
  res.status(HTTP_STATUS.OK).json({ ticket, technicianWorkload });
});

/**
 * Handles PATCH /api/tickets/:id/status — enforces status transitions and conditional notes.
 */
const changeStatus = asyncHandler(async (req, res) => {
  const ticket = await ticketService.changeTicketStatus(req.params.id, req.body, req.user);
  res.status(HTTP_STATUS.OK).json({ ticket });
});

/**
 * Handles PATCH /api/tickets/:id/priority — updates technician-assessed priority.
 */
const setPriority = asyncHandler(async (req, res) => {
  const ticket = await ticketService.setTicketPriority(req.params.id, req.body, req.user);
  res.status(HTTP_STATUS.OK).json({ ticket });
});

/**
 * Handles POST /api/tickets/:id/comments — appends a comment and returns 201 with the new comment.
 */
const addComment = asyncHandler(async (req, res) => {
  const result = await ticketService.addComment(req.params.id, req.body, req.user);
  res.status(HTTP_STATUS.CREATED).json(result);
});

module.exports = {
  list,
  getById,
  create,
  transfer,
  changeStatus,
  setPriority,
  addComment,
};
