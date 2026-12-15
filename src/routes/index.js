const express = require('express');
const ticketRoutes = require('./ticket.routes');
const dashboardRoutes = require('./dashboard.routes');

const router = express.Router();

router.use('/tickets', ticketRoutes);
router.use('/dashboard', dashboardRoutes);

module.exports = router;
