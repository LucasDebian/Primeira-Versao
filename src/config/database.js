const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const env = require('./env');

function resolverSslConfig() {
    if (!env.DB_SSL) return undefined;
    const ssl = {
        minVersion: 'TLSv1.2',
        rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED
    };
    if (env.DB_SSL_CA) {
        if (env.DB_SSL_CA.includes('BEGIN CERTIFICATE')) {
            ssl.ca = env.DB_SSL_CA.replace(/\\n/g, '\n');
        } else {
            const caPath = path.resolve(env.DB_SSL_CA);
            if (fs.existsSync(caPath)) {
                ssl.ca = fs.readFileSync(caPath, 'utf8');
            }
        }
    }
    return ssl;
}

const sslConfig = resolverSslConfig();

const dbConfig = {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    ...(sslConfig ? { ssl: sslConfig } : {}),
    waitForConnections: true,
    connectionLimit: 10,
    connectTimeout: 15000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    charset: 'utf8mb4',
    // Devolve DATE como 'YYYY-MM-DD' (sem isso o driver converte para Date/UTC
    // e a consulta aparece no dia anterior no fuso do Brasil).
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: false
};

const pool = mysql.createPool(dbConfig);

// TiDB Cloud usa UTC por padrão; ajusta cada conexão do pool para o fuso da clínica (ex.: -03:00).
if (env.DB_TIMEZONE) {
    pool.on('connection', (conn) => {
        conn.query('SET time_zone = ?', [env.DB_TIMEZONE], (err) => {
            if (err) console.warn('⚠️  Não foi possível ajustar time_zone da sessão:', err.message);
        });
    });
}

async function infoColuna(tabela, coluna) {
    const [rows] = await pool.query(
        `SELECT DATA_TYPE, CHARACTER_MAXIMUM_LENGTH AS tamanho, EXTRA
           FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [dbConfig.database, tabela, coluna]
    );
    return rows[0] || null;
}

async function tentar(descricao, sql) {
    try {
        await pool.query(sql);
    } catch (e) {
        console.warn(`⚠️  Migração ignorada (${descricao}): ${e.message}`);
    }
}

/** Cria as tabelas que faltam e ajusta colunas de bancos criados em versões antigas. */
async function garantirEstrutura() {
    // Se o banco informado ainda não existir (ex.: cluster TiDB recém-criado), tenta criá-lo antes.
    try {
        await pool.query('SELECT 1');
    } catch (e) {
        if (e.code === 'ER_BAD_DB_ERROR') {
            const { database, ...semDb } = dbConfig;
            const adminConn = await mysql.createConnection(semDb);
            try {
                await adminConn.query(`CREATE DATABASE IF NOT EXISTS \`${database.replace(/`/g, '')}\` CHARACTER SET utf8mb4`);
            } finally {
                await adminConn.end();
            }
        } else {
            throw e;
        }
    }

    await pool.query(`CREATE TABLE IF NOT EXISTS usuarios (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario VARCHAR(60) NOT NULL UNIQUE,
        senha VARCHAR(255) NOT NULL,
        pergunta_seguranca VARCHAR(255) NULL,
        resposta_seguranca VARCHAR(255) NULL,
        perfil VARCHAR(20) NOT NULL DEFAULT 'usuario'
    ) CHARACTER SET utf8mb4`);

    await pool.query(`CREATE TABLE IF NOT EXISTS pacientes (
        id BIGINT NOT NULL PRIMARY KEY,
        nome VARCHAR(150) NOT NULL,
        cpf VARCHAR(20) NULL,
        telefone VARCHAR(20) NULL,
        email VARCHAR(150) NULL,
        idade INT NULL,
        tipoSanguineo VARCHAR(5) NULL,
        historico LONGTEXT NULL,
        INDEX idx_pacientes_nome (nome)
    ) CHARACTER SET utf8mb4`);

    await pool.query(`CREATE TABLE IF NOT EXISTS consultas (
        id BIGINT NOT NULL PRIMARY KEY,
        pacienteId BIGINT NOT NULL,
        pacienteNome VARCHAR(150) NULL,
        dataConsulta DATE NOT NULL,
        horario VARCHAR(10) NOT NULL,
        especialidade VARCHAR(60) NULL,
        tipoAgendamento VARCHAR(30) NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'Agendado',
        notificacaoStatus VARCHAR(50) NULL,
        notificacaoEnviadoEm DATETIME NULL,
        INDEX idx_consultas_data (dataConsulta),
        INDEX idx_consultas_paciente (pacienteId)
    ) CHARACTER SET utf8mb4`);

    await pool.query(`CREATE TABLE IF NOT EXISTS notificacoes_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        consultaId BIGINT NULL,
        pacienteId BIGINT NULL,
        pacienteNome VARCHAR(150) NULL,
        canal VARCHAR(20) NOT NULL,
        destinatario VARCHAR(150) NOT NULL,
        assunto VARCHAR(200) NULL,
        mensagem TEXT NOT NULL,
        provedor VARCHAR(30) NOT NULL,
        status VARCHAR(20) NOT NULL,
        referencia VARCHAR(100) NULL,
        erro TEXT NULL,
        criadoEm TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_notif_consulta (consultaId),
        INDEX idx_notif_criado (criadoEm)
    ) CHARACTER SET utf8mb4`);

    // --- colunas novas em bancos antigos ---
    if (!(await infoColuna('usuarios', 'perfil'))) {
        await tentar('usuarios.perfil', `ALTER TABLE usuarios ADD COLUMN perfil VARCHAR(20) NOT NULL DEFAULT 'usuario'`);
    }
    if (!(await infoColuna('pacientes', 'tipoSanguineo'))) {
        await tentar('pacientes.tipoSanguineo', `ALTER TABLE pacientes ADD COLUMN tipoSanguineo VARCHAR(5) NULL`);
    }
    if (!(await infoColuna('pacientes', 'telefone'))) {
        await tentar('pacientes.telefone', `ALTER TABLE pacientes ADD COLUMN telefone VARCHAR(20) NULL`);
    }
    if (!(await infoColuna('pacientes', 'email'))) {
        await tentar('pacientes.email', `ALTER TABLE pacientes ADD COLUMN email VARCHAR(150) NULL`);
    }
    if (!(await infoColuna('consultas', 'notificacaoStatus'))) {
        await tentar('consultas.notificacaoStatus', `ALTER TABLE consultas ADD COLUMN notificacaoStatus VARCHAR(50) NULL`);
    }
    if (!(await infoColuna('consultas', 'notificacaoEnviadoEm'))) {
        await tentar('consultas.notificacaoEnviadoEm', `ALTER TABLE consultas ADD COLUMN notificacaoEnviadoEm DATETIME NULL`);
    }

    // --- ids gerados com Date.now() não cabem em INT; prontuário em JSON precisa de texto longo ---
    const ehInt = (c) => c && ['int', 'mediumint', 'smallint', 'tinyint'].includes(c.DATA_TYPE);
    for (const [tabela, coluna] of [['pacientes', 'id'], ['consultas', 'id'], ['consultas', 'pacienteId']]) {
        const c = await infoColuna(tabela, coluna);
        if (ehInt(c)) {
            await tentar(`${tabela}.${coluna} → BIGINT`, `ALTER TABLE ${tabela} MODIFY ${coluna} BIGINT NOT NULL`);
        }
    }
    const hist = await infoColuna('pacientes', 'historico');
    if (hist && !['mediumtext', 'longtext', 'json'].includes(hist.DATA_TYPE)) {
        await tentar('pacientes.historico → LONGTEXT', `ALTER TABLE pacientes MODIFY historico LONGTEXT NULL`);
    }

    for (const coluna of ['senha', 'resposta_seguranca', 'pergunta_seguranca']) {
        const c = await infoColuna('usuarios', coluna);
        if (c && c.tamanho && c.tamanho < 255) {
            await tentar(`usuarios.${coluna} → VARCHAR(255)`, `ALTER TABLE usuarios MODIFY ${coluna} VARCHAR(255) NULL`);
        }
    }

    // Garante que exista ao menos um administrador (o usuário mais antigo).
    const [admins] = await pool.query(`SELECT id FROM usuarios WHERE perfil = 'admin' LIMIT 1`);
    if (admins.length === 0) {
        const [primeiro] = await pool.query(`SELECT id FROM usuarios ORDER BY id ASC LIMIT 1`);
        if (primeiro.length) {
            await pool.query(`UPDATE usuarios SET perfil = 'admin' WHERE id = ?`, [primeiro[0].id]);
        }
    }
}

module.exports = {
    pool,
    dbConfig,
    garantirEstrutura
};
