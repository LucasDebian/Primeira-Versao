const { Router } = require('express');
const { autenticar } = require('../middlewares/auth.middleware');
const { pool } = require('../config/database');

const authRoutes = require('./auth.routes');
const dashboardRoutes = require('./dashboard.routes');
const pacientesRoutes = require('./pacientes.routes');
const prontuariosRoutes = require('./prontuarios.routes');
const consultasRoutes = require('./consultas.routes');
const relatoriosRoutes = require('./relatorios.routes');
const iaRoutes = require('./ia.routes');
const notificacoesRoutes = require('./notificacoes.routes');

const router = Router();

// Rota de saúde pública (verifica também a conexão com o MySQL para o Health Check do Render)
router.get('/health', async (req, res) => {
    try {
        await pool.query('SELECT 1');
        res.json({ ok: true, db: true });
    } catch (e) {
        res.status(503).json({ ok: false, db: false });
    }
});

// Rotas de autenticação (públicas)
router.use('/auth', authRoutes);

// Demais rotas da API (protegidas por token/sessão)
router.use('/dashboard', autenticar, dashboardRoutes);
router.use('/pacientes', autenticar, pacientesRoutes);
router.use('/prontuarios', autenticar, prontuariosRoutes);
router.use('/consultas', autenticar, consultasRoutes);
router.use('/relatorios', autenticar, relatoriosRoutes);
router.use('/ia', autenticar, iaRoutes);
router.use('/notificacoes', autenticar, notificacoesRoutes);

// Tratamento de rotas de API não encontradas
router.use((req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));

module.exports = router;
