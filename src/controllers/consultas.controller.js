const { pool } = require('../config/database');

async function listar(req, res) {
    const filtro = req.query.data;
    const [rows] = filtro
        ? await pool.query('SELECT * FROM consultas WHERE dataConsulta = ? ORDER BY horario ASC', [filtro])
        : await pool.query('SELECT * FROM consultas ORDER BY dataConsulta DESC, horario ASC');
    res.json(rows);
}

async function salvar(req, res) {
    const { id, pacienteId, pacienteNome, dataConsulta, horario, especialidade, tipoAgendamento, status } = req.body;
    if (!id || !pacienteId || !dataConsulta || !horario) {
        return res.status(400).json({ erro: 'Paciente, data e horário são obrigatórios.' });
    }
    await pool.query(
        `INSERT INTO consultas (id, pacienteId, pacienteNome, dataConsulta, horario, especialidade, tipoAgendamento, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE pacienteId = VALUES(pacienteId), pacienteNome = VALUES(pacienteNome),
             dataConsulta = VALUES(dataConsulta), horario = VALUES(horario), especialidade = VALUES(especialidade),
             tipoAgendamento = VALUES(tipoAgendamento), status = VALUES(status)`,
        [
            id,
            pacienteId,
            pacienteNome,
            String(dataConsulta).slice(0, 10),
            horario,
            especialidade,
            tipoAgendamento,
            status || 'Agendado'
        ]
    );
    res.json({ sucesso: true });
}

module.exports = {
    listar,
    salvar
};
