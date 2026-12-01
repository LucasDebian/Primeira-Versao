const path = require('path');
const express = require('express');
const cors = require('cors');

const env = require('./config/env');
const apiRoutes = require('./routes');
const errorHandler = require('./middlewares/error.middleware');

const app = express();
const publicDir = path.resolve(__dirname, '../public');

// Necessário atrás de proxy reverso (ex.: Render) para identificar corretamente req.ip no rate limit
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
});

const origensPermitidas = env.CORS_ORIGIN
    ? env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean)
    : null;

app.use(cors(origensPermitidas ? {
    origin(origin, callback) {
        if (!origin || origensPermitidas.includes(origin)) return callback(null, true);
        return callback(null, false);
    }
} : undefined));

app.use(express.json({ limit: '2mb' }));

// Servir arquivos estáticos do front-end da pasta public
app.use(express.static(publicDir, {
    setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
        }
    }
}));

// Rotas da API
app.use('/api', apiRoutes);

// Fallback para SPA/PWA (serve index.html para requisições de página)
app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(publicDir, 'index.html'));
});

// Middleware central de tratamento de erros
app.use(errorHandler);

module.exports = app;
