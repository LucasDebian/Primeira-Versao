const app = require('./src/app');
const env = require('./src/config/env');
const { garantirEstrutura } = require('./src/config/database');
const { resolverProvedorEmail, resolverProvedorWhatsApp } = require('./src/services/notificacao.service');

(async () => {
    try {
        await garantirEstrutura();
        console.log('🚀 MySQL conectado e estrutura do banco verificada.');
    } catch (e) {
        console.error('❌ Erro ao conectar/preparar o MySQL:', e.message);
        console.error('   Confira DB_HOST, DB_USER, DB_PASSWORD e DB_NAME no arquivo .env.');
    }

    if (!env.NVIDIA_API_KEY) {
        console.log('ℹ️  IA desativada: defina NVIDIA_API_KEY para habilitar o apoio à decisão clínica.');
    } else {
        console.log(`🤖 IA de Apoio Clínico ativa: modelo ${env.NVIDIA_MODEL} (NVIDIA).`);
    }

    console.log(`📧 Notificações E-mail: ${resolverProvedorEmail()} | 💬 WhatsApp: ${resolverProvedorWhatsApp()}.`);

    app.listen(env.PORT, () => {
        console.log(`📡 Clínica Garden Mansur em execução: http://localhost:${env.PORT}`);
    });
})();
