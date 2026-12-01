const { Router } = require('express');
const relatoriosController = require('../controllers/relatorios.controller');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

router.get('/estatisticas', asyncHandler(relatoriosController.estatisticas));

module.exports = router;
