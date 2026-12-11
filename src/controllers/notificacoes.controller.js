const { pool } = require('../config/database');
const {
    normalizarTelefoneE164,
    emailValido,
    montarAssuntoEmail,
    montarMensagemConsulta,
    montarHtmlEmail,
    enviarEmail,
    enviarWhatsApp,
    resolverProvedorEmail,
    resolverProvedorWhatsApp
} = require('../services/notificacao.service');

async function registrarLog({ consultaId, pacienteId, pacienteNome, canal, destinatario, assunto, mensagem, provedor, status, referencia, erro }) {
    try {
        await pool.query(
            `INSERT INTO notificacoes_logs (consultaId, pacienteId, pacienteNome, canal, destinatario, assunto, mensagem, provedor, status, referencia, erro)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                consultaId || null,
                pacienteId || null,
                pacienteNome || null,
                canal,
                destinatario || '—',
                assunto || null,
                mensagem || '',
                provedor || 'desconhecido',
                status,
                referencia || null,
                erro || null
            ]
        );
    } catch (e) {
        console.warn('⚠️ Falha ao registrar log de notificação:', e.message);
    }
}

async function enviarConsulta(req, res) {
    const {
        consultaId,
        pacienteId,
        pacienteNome,
        canal: canalBruto = 'whatsapp',
        telefone: telefoneInformado,
        email: emailInformado,
        dataConsulta,
        horario,
        especialidade,
        tipoAgendamento,
        assuntoCustomizado,
        mensagemCustomizada
    } = req.body;

    const canal = ['whatsapp', 'email', 'ambos'].includes(String(canalBruto).toLowerCase())
        ? String(canalBruto).toLowerCase()
        : null;

    if (!canal) {
        return res.status(400).json({ erro: 'Canal inválido. Escolha whatsapp, email ou ambos.' });
    }

    const querWhatsApp = canal === 'whatsapp' || canal === 'ambos';
    const querEmail = canal === 'email' || canal === 'ambos';

    let consulta = null;
    if (consultaId) {
        const [rows] = await pool.query('SELECT * FROM consultas WHERE id = ?', [consultaId]);
        consulta = rows[0] || null;
    }

    const idPacienteFinal = pacienteId || consulta?.pacienteId || null;
    let paciente = null;
    if (idPacienteFinal) {
        const [rows] = await pool.query('SELECT id, nome, telefone, email FROM pacientes WHERE id = ?', [idPacienteFinal]);
        paciente = rows[0] || null;
    }

    const nomeFinal = paciente?.nome || pacienteNome || consulta?.pacienteNome || 'Paciente';
    const dataFinal = dataConsulta || consulta?.dataConsulta;
    const horarioFinal = horario || consulta?.horario;
    const especialidadeFinal = especialidade || consulta?.especialidade;
    const tipoFinal = tipoAgendamento || consulta?.tipoAgendamento;
    const telefoneFinal = (telefoneInformado || paciente?.telefone || '').trim();
    const emailFinal = (emailInformado || paciente?.email || '').trim().toLowerCase();

    if (querWhatsApp) {
        if (!telefoneFinal) {
            return res.status(400).json({ erro: 'Este paciente não possui celular/WhatsApp cadastrado.' });
        }
        if (!normalizarTelefoneE164(telefoneFinal)) {
            return res.status(400).json({ erro: 'Número de WhatsApp inválido. Use DDD + número (ex.: (11) 99999-9999).' });
        }
    }

    if (querEmail) {
        if (!emailFinal) {
            return res.status(400).json({ erro: 'Este paciente não possui e-mail cadastrado.' });
        }
        if (!emailValido(emailFinal)) {
            return res.status(400).json({ erro: 'Endereço de e-mail inválido.' });
        }
    }

    if (!mensagemCustomizada && (!dataFinal || !horarioFinal)) {
        return res.status(400).json({ erro: 'Data e horário da consulta são obrigatórios para montar a mensagem.' });
    }

    const mensagem = (mensagemCustomizada && String(mensagemCustomizada).trim())
        || montarMensagemConsulta({
            pacienteNome: nomeFinal,
            dataConsulta: dataFinal,
            horario: horarioFinal,
            especialidade: especialidadeFinal,
            tipoAgendamento: tipoFinal
        });

    const assunto = (assuntoCustomizado && String(assuntoCustomizado).trim())
        || montarAssuntoEmail({
            dataConsulta: dataFinal,
            horario: horarioFinal,
            especialidade: especialidadeFinal
        });

    const metadados = {
        consultaId: consultaId || null,
        pacienteId: idPacienteFinal,
        pacienteNome: nomeFinal,
        dataConsulta: dataFinal,
        horario: horarioFinal,
        especialidade: especialidadeFinal
    };

    const resultados = [];
    const erros = [];
    let whatsappLink = null;

    if (querWhatsApp) {
        try {
            const r = await enviarWhatsApp({ telefone: telefoneFinal, mensagem, metadados });
            whatsappLink = r.whatsappLink || null;
            resultados.push(r);
            await registrarLog({
                consultaId,
                pacienteId: idPacienteFinal,
                pacienteNome: nomeFinal,
                canal: 'whatsapp',
                destinatario: r.destinatario,
                mensagem,
                provedor: r.provedor,
                status: r.status,
                referencia: r.referencia
            });
        } catch (e) {
            erros.push(`WhatsApp: ${e.message}`);
            await registrarLog({
                consultaId,
                pacienteId: idPacienteFinal,
                pacienteNome: nomeFinal,
                canal: 'whatsapp',
                destinatario: telefoneFinal,
                mensagem,
                provedor: resolverProvedorWhatsApp(),
                status: 'falhou',
                erro: e.message
            });
        }
    }

    if (querEmail) {
        try {
            const html = montarHtmlEmail({
                pacienteNome: nomeFinal,
                dataConsulta: dataFinal,
                horario: horarioFinal,
                especialidade: especialidadeFinal,
                tipoAgendamento: tipoFinal,
                mensagem
            });
            const r = await enviarEmail({ email: emailFinal, assunto, mensagem, html, metadados });
            resultados.push(r);
            await registrarLog({
                consultaId,
                pacienteId: idPacienteFinal,
                pacienteNome: nomeFinal,
                canal: 'email',
                destinatario: r.destinatario,
                assunto,
                mensagem,
                provedor: r.provedor,
                status: r.status,
                referencia: r.referencia
            });
        } catch (e) {
            erros.push(`E-mail: ${e.message}`);
            await registrarLog({
                consultaId,
                pacienteId: idPacienteFinal,
                pacienteNome: nomeFinal,
                canal: 'email',
                destinatario: emailFinal,
                assunto,
                mensagem,
                provedor: resolverProvedorEmail(),
                status: 'falhou',
                erro: e.message
            });
        }
    }

    // Atualiza contatos recém-informados no cadastro do paciente
    if (idPacienteFinal) {
        if (querWhatsApp && telefoneInformado && (!paciente || !paciente.telefone)) {
            await pool.query('UPDATE pacientes SET telefone = ? WHERE id = ?', [telefoneFinal, idPacienteFinal]).catch(() => {});
        }
        if (querEmail && emailInformado && (!paciente || !paciente.email)) {
            await pool.query('UPDATE pacientes SET email = ? WHERE id = ?', [emailFinal, idPacienteFinal]).catch(() => {});
        }
    }

    if (resultados.length === 0) {
        if (consultaId) {
            await pool.query('UPDATE consultas SET notificacaoStatus = ? WHERE id = ?', ['Falhou', consultaId]).catch(() => {});
        }
        return res.status(502).json({
            erro: `Não foi possível enviar a notificação (${erros.join(' | ')}).`
        });
    }

    const todosSimulados = resultados.every(r => r.status === 'simulado');
    const algumSimulado = resultados.some(r => r.status === 'simulado');
    const canaisRotulos = resultados.map(r => {
        const nome = r.canal === 'email' ? 'E-mail' : 'WhatsApp';
        return (!todosSimulados && r.status === 'simulado') ? `${nome} (Simulado)` : nome;
    });
    const rotuloConsulta = todosSimulados
        ? `${canaisRotulos.join(' + ')} (Simulado)`
        : canaisRotulos.join(' + ');

    if (consultaId) {
        await pool.query(
            'UPDATE consultas SET notificacaoStatus = ?, notificacaoEnviadoEm = NOW() WHERE id = ?',
            [rotuloConsulta, consultaId]
        );
    }

    const avisos = resultados.map(r => r.aviso).filter(Boolean);
    res.json({
        sucesso: true,
        parcial: erros.length > 0,
        todosSimulados,
        algumSimulado,
        erros,
        notificacaoStatus: rotuloConsulta,
        resultados,
        whatsappLink,
        mensagem,
        assunto: querEmail ? assunto : null,
        aviso: avisos.length > 0 ? avisos.join(' | ') : null
    });
}

async function listarLogs(req, res) {
    const [rows] = await pool.query(
        `SELECT id, consultaId, pacienteId, pacienteNome, canal, destinatario, assunto, mensagem, provedor, status, referencia, erro, criadoEm
           FROM notificacoes_logs
          ORDER BY criadoEm DESC, id DESC
          LIMIT 50`
    );
    res.json({
        provedores: {
            email: resolverProvedorEmail(),
            whatsapp: resolverProvedorWhatsApp()
        },
        logs: rows
    });
}

module.exports = {
    enviarConsulta,
    listarLogs
};
