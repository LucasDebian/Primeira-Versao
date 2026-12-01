const { Router } = require('express');
const pacientesController = require('../controllers/pacientes.controller');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

router.get('/', asyncHandler(pacientesController.listar));
router.post('/', asyncHandler(pacientesController.salvar));
router.delete('/:id', asyncHandler(pacientesController.excluir));

module.exports = router;
