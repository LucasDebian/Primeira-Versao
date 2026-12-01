const { Router } = require('express');
const consultasController = require('../controllers/consultas.controller');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

router.get('/', asyncHandler(consultasController.listar));
router.post('/', asyncHandler(consultasController.salvar));

module.exports = router;
