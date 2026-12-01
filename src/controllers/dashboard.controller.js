const { pool } = require('../config/database');

async function getDashboard(req, res) {
    const [consultasHoje] = await pool.query(
        `SELECT * FROM consultas WHERE dataConsulta = CURDATE() ORDER BY horario ASC`
    );
    const [[{ total }]] = await pool.query('SELECT COUNT(*) AS total FROM pacientes');
    res.json({
        totalConsultasHoje: consultasHoje.length,
        totalPacientes: total,
        consultasHoje
    });
}

module.exports = {
    getDashboard
};
