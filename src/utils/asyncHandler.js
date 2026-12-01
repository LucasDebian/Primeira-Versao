/**
 * Wrapper para rotas assíncronas do Express, encaminhando erros para o middleware de erro.
 */
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = asyncHandler;
