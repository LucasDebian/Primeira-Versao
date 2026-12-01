const { Router } = require('express');
const authController = require('../controllers/auth.controller');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

router.post('/register', asyncHandler(authController.register));
router.post('/login', asyncHandler(authController.login));
router.post('/pergunta', asyncHandler(authController.getPergunta));
router.post('/recovery', asyncHandler(authController.recovery));

module.exports = router;
