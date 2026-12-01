function errorHandler(err, req, res, next) {
    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ erro: 'JSON inválido.' });
    }
    console.error('❌ Erro:', err);
    res.status(500).json({ erro: 'Erro interno no servidor.' });
}

module.exports = errorHandler;
