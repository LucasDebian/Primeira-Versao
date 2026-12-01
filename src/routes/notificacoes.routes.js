const { Router } = require('express');
const notificacoesController = require('../controllers/notificacoes.controller');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

router.post('/consulta', asyncHandler(notificacoesController.enviarConsulta));
router.get('/logs', asyncHandler(notificacoesController.listarLogs));

module.exports = router;
