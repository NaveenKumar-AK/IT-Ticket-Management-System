const ticketService = require('../services/ticketService');
const asyncHandler = require('../utils/asyncHandler');
const { HTTP_STATUS } = require('../config/constants');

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
  res.status(HTTP_STATUS.OK).json({ ticket });
});

module.exports = {
  create,
  transfer,
};
