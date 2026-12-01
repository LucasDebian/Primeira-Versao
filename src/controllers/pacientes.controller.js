const { pool } = require('../config/database');

const textoOuNulo = (v) => (v === undefined || v === null || v === '' ? null : String(v));
const numeroOuNulo = (v) => (v === undefined || v === null || v === '' || isNaN(Number(v)) ? null : Number(v));

async function listar(req, res) {
    const [rows] = await pool.query('SELECT * FROM pacientes ORDER BY nome ASC');
    res.json(rows);
}

async function salvar(req, res) {
    const { id, nome, cpf, telefone, email, idade, tipoSanguineo, historico } = req.body;
    if (!id || !nome) {
        return res.status(400).json({ erro: 'Identificador e nome do paciente são obrigatórios.' });
    }
    const hist = historico && typeof historico === 'object' ? JSON.stringify(historico) : textoOuNulo(historico);
    await pool.query(
        `INSERT INTO pacientes (id, nome, cpf, telefone, email, idade, tipoSanguineo, historico) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE nome = VALUES(nome), cpf = VALUES(cpf), telefone = VALUES(telefone), email = VALUES(email),
                                 idade = VALUES(idade), tipoSanguineo = VALUES(tipoSanguineo), historico = VALUES(historico)`,
        [id, nome, textoOuNulo(cpf), textoOuNulo(telefone), textoOuNulo(email), numeroOuNulo(idade), textoOuNulo(tipoSanguineo), hist]
    );
    res.json({ sucesso: true });
}

async function atualizarProntuario(req, res) {
    const [r] = await pool.query('UPDATE pacientes SET historico = ? WHERE id = ?', [
        JSON.stringify(req.body),
        req.params.id
    ]);
    if (r.affectedRows === 0) {
        return res.status(404).json({ erro: 'Paciente não encontrado.' });
    }
    res.json({ sucesso: true });
}

async function excluir(req, res) {
    const [[{ total }]] = await pool.query('SELECT COUNT(*) AS total FROM consultas WHERE pacienteId = ?', [req.params.id]);
    if (total > 0) {
        return res.status(409).json({ erro: 'Este paciente possui consultas registradas e não pode ser excluído.' });
    }
    await pool.query('DELETE FROM pacientes WHERE id = ?', [req.params.id]);
    res.json({ sucesso: true });
}

module.exports = {
    listar,
    salvar,
    atualizarProntuario,
    excluir
};
