const { Router } = require('express');
const dashboardController = require('../controllers/dashboard.controller');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

router.get('/', asyncHandler(dashboardController.getDashboard));

module.exports = router;
