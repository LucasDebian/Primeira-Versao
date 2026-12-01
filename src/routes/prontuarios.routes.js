const { Router } = require('express');
const pacientesController = require('../controllers/pacientes.controller');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

router.put('/:id', asyncHandler(pacientesController.atualizarProntuario));

module.exports = router;
