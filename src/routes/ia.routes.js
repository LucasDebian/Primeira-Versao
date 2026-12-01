const { Router } = require('express');
const iaController = require('../controllers/ia.controller');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

router.post('/sugestao', asyncHandler(iaController.sugestao));

module.exports = router;
