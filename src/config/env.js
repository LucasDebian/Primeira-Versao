const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Carrega o arquivo .env da raiz do projeto (sem depender de bibliotecas externas).
const envPath = path.resolve(__dirname, '../../.env');
try {
    if (fs.existsSync(envPath)) {
        for (const linha of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
            const m = linha.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
            if (m && process.env[m[1]] === undefined) {
                process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
            }
        }
    }
} catch (e) {
    /* sem .env: valem os padrões abaixo */
}

const dbHost = (process.env.DB_HOST || 'localhost').trim();
const isTiDBCloud = /\.tidbcloud\.com$/i.test(dbHost);
const dbSslEnv = String(process.env.DB_SSL || '').trim().toLowerCase();

const env = {
    PORT: Number(process.env.PORT) || 4000,
    CORS_ORIGIN: (process.env.CORS_ORIGIN || '').trim(),
    DB_HOST: dbHost,
    DB_PORT: Number(process.env.DB_PORT) || (isTiDBCloud ? 4000 : 3306),
    DB_USER: (process.env.DB_USER || 'root').trim(),
    DB_PASSWORD: process.env.DB_PASSWORD || 'suasenha',
    DB_NAME: (process.env.DB_NAME || 'clinica_garden_mansur').trim(),
    DB_SSL: dbSslEnv === '' ? isTiDBCloud : dbSslEnv === 'true',
    DB_SSL_REJECT_UNAUTHORIZED: String(process.env.DB_SSL_REJECT_UNAUTHORIZED || 'true').toLowerCase() !== 'false',
    DB_SSL_CA: (process.env.DB_SSL_CA || '').trim(),
    DB_TIMEZONE: (process.env.DB_TIMEZONE || '-03:00').trim(),
    JWT_SECRET: process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex'),
    CODIGO_CONVITE: process.env.CODIGO_CONVITE || '',
    SESSAO_HORAS: 12,
    NVIDIA_API_KEY: process.env.NVIDIA_API_KEY || '',
    NVIDIA_MODEL: process.env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    NVIDIA_BASE_URL: process.env.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1',
    NVIDIA_TIMEOUT_MS: Number(process.env.NVIDIA_TIMEOUT_MS) || 120000,
    NVIDIA_MAX_TOKENS: Number(process.env.NVIDIA_MAX_TOKENS) || 16384,
    CLINICA_NOME: (process.env.CLINICA_NOME || 'Clínica Garden Mansur').trim(),
    NOTIFICACAO_COUNTRY_CODE: (process.env.NOTIFICACAO_COUNTRY_CODE || '55').replace(/\D/g, '') || '55',

    EMAIL_PROVIDER: (process.env.EMAIL_PROVIDER || 'auto').trim().toLowerCase(),
    EMAIL_FROM: (process.env.EMAIL_FROM || '').trim(),
    RESEND_API_KEY: (process.env.RESEND_API_KEY || '').trim(),
    EMAIL_WEBHOOK_URL: (process.env.EMAIL_WEBHOOK_URL || '').trim(),
    EMAIL_WEBHOOK_TOKEN: (process.env.EMAIL_WEBHOOK_TOKEN || '').trim(),

    WHATSAPP_PROVIDER: (process.env.WHATSAPP_PROVIDER || 'auto').trim().toLowerCase(),
    EVOLUTION_API_URL: (process.env.EVOLUTION_API_URL || '').trim().replace(/\/+$/, ''),
    EVOLUTION_API_KEY: (process.env.EVOLUTION_API_KEY || '').trim(),
    EVOLUTION_INSTANCE: (process.env.EVOLUTION_INSTANCE || '').trim(),
    GREEN_API_URL: (process.env.GREEN_API_URL || 'https://api.green-api.com').trim().replace(/\/+$/, ''),
    GREEN_API_INSTANCE_ID: (process.env.GREEN_API_INSTANCE_ID || '').trim(),
    GREEN_API_TOKEN: (process.env.GREEN_API_TOKEN || '').trim(),
    TWILIO_ACCOUNT_SID: (process.env.TWILIO_ACCOUNT_SID || '').trim(),
    TWILIO_AUTH_TOKEN: (process.env.TWILIO_AUTH_TOKEN || '').trim(),
    TWILIO_WHATSAPP_FROM: (process.env.TWILIO_WHATSAPP_FROM || '').trim(),
    WHATSAPP_WEBHOOK_URL: (process.env.WHATSAPP_WEBHOOK_URL || '').trim(),
    WHATSAPP_WEBHOOK_TOKEN: (process.env.WHATSAPP_WEBHOOK_TOKEN || '').trim()
};

module.exports = env;
