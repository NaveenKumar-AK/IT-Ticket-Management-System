const dashboardService = require('../services/dashboardService');
const asyncHandler = require('../utils/asyncHandler');
const { HTTP_STATUS } = require('../config/constants');

/**
 * Handles GET /api/dashboard — returns manager analytics via a single $facet aggregation.
 */
const getDashboard = asyncHandler(async (req, res) => {
  const metrics = await dashboardService.getDashboardMetrics({
    thresholdDays: req.query.thresholdDays,
  });
  res.status(HTTP_STATUS.OK).json(metrics);
});

module.exports = {
  getDashboard,
};
