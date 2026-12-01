-- Referência da estrutura. O server.js já cria/ajusta tudo isso sozinho ao iniciar;
-- use este arquivo só se preferir criar o banco manualmente.
CREATE DATABASE IF NOT EXISTS clinica_garden_mansur CHARACTER SET utf8mb4;
USE clinica_garden_mansur;

CREATE TABLE IF NOT EXISTS usuarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  usuario VARCHAR(60) NOT NULL UNIQUE,
  senha VARCHAR(255) NOT NULL,              -- hash scrypt
  pergunta_seguranca VARCHAR(255) NULL,
  resposta_seguranca VARCHAR(255) NULL,     -- hash scrypt
  perfil VARCHAR(20) NOT NULL DEFAULT 'usuario'
) CHARACTER SET utf8mb4;

CREATE TABLE IF NOT EXISTS pacientes (
  id BIGINT NOT NULL PRIMARY KEY,           -- gerado no navegador (Date.now()), por isso BIGINT
  nome VARCHAR(150) NOT NULL,
  cpf VARCHAR(20) NULL,
  telefone VARCHAR(20) NULL,
  email VARCHAR(150) NULL,
  idade INT NULL,
  tipoSanguineo VARCHAR(5) NULL,
  historico LONGTEXT NULL,                  -- JSON do prontuário + histórico de atendimentos
  INDEX idx_pacientes_nome (nome)
) CHARACTER SET utf8mb4;

CREATE TABLE IF NOT EXISTS consultas (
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
) CHARACTER SET utf8mb4;

CREATE TABLE IF NOT EXISTS notificacoes_logs (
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
) CHARACTER SET utf8mb4;
