const { pool } = require('../config/database');

async function estatisticas(req, res) {
    const [especialidades] = await pool.query(
        `SELECT especialidade, COUNT(*) AS total FROM consultas
          WHERE status <> 'Cancelado' GROUP BY especialidade ORDER BY total DESC`
    );
    const [mensal] = await pool.query(
        `SELECT DATE_FORMAT(dataConsulta, '%m/%Y') AS mes, COUNT(*) AS total FROM consultas
          WHERE status <> 'Cancelado'
          GROUP BY DATE_FORMAT(dataConsulta, '%Y-%m'), DATE_FORMAT(dataConsulta, '%m/%Y')
          ORDER BY DATE_FORMAT(dataConsulta, '%Y-%m') ASC`
    );
    const [status] = await pool.query(`SELECT status, COUNT(*) AS total FROM consultas GROUP BY status`);
    res.json({ especialidades, mensal, status });
}

module.exports = {
    estatisticas
};
