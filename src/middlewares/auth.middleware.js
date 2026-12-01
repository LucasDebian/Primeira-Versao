const { lerToken } = require('../utils/security');

function autenticar(req, res, next) {
    const cabecalho = req.headers.authorization || '';
    const sessao = lerToken(cabecalho.startsWith('Bearer ') ? cabecalho.slice(7) : '');
    if (!sessao) {
        return res.status(401).json({ erro: 'Sessão expirada ou inválida. Faça login novamente.' });
    }
    req.sessao = sessao;
    next();
}

module.exports = {
    autenticar
};
