const env = require('../config/env');

/**
 * Converte telefone brasileiro (ou internacional com +) para o formato E.164 (+5511999999999).
 */
function normalizarTelefoneE164(telefone, codigoPais = env.NOTIFICACAO_COUNTRY_CODE) {
    const bruto = String(telefone || '').trim();
    if (!bruto) return null;

    if (bruto.startsWith('+')) {
        const digitos = bruto.replace(/\D/g, '');
        return digitos.length >= 10 && digitos.length <= 15 ? `+${digitos}` : null;
    }

    const digitos = bruto.replace(/\D/g, '');
    if (!digitos) return null;

    if (digitos.startsWith(codigoPais) && digitos.length >= codigoPais.length + 10 && digitos.length <= 15) {
        return `+${digitos}`;
    }

    if (digitos.length === 10 || digitos.length === 11) {
        return `+${codigoPais}${digitos}`;
    }

    return null;
}

function emailValido(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function formatarDataBR(dataIso) {
    const [ano, mes, dia] = String(dataIso || '').slice(0, 10).split('-');
    return ano && mes && dia ? `${dia}/${mes}/${ano}` : String(dataIso || '');
}

function gerarLinkWhatsApp(telefone, mensagem) {
    const e164 = normalizarTelefoneE164(telefone);
    if (!e164) return null;
    const numeroLimpo = e164.replace(/\D/g, '');
    return `https://wa.me/${numeroLimpo}?text=${encodeURIComponent(String(mensagem || '').trim())}`;
}

function montarAssuntoEmail({ dataConsulta, horario, especialidade }) {
    const dataBR = formatarDataBR(dataConsulta);
    const esp = especialidade ? ` (${especialidade})` : '';
    return `Confirmação de Consulta${esp} — ${dataBR} às ${horario} | ${env.CLINICA_NOME}`;
}

function montarMensagemConsulta({ pacienteNome, dataConsulta, horario, especialidade, tipoAgendamento }) {
    const primeiroNome = String(pacienteNome || 'Paciente').trim().split(/\s+/)[0];
    const dataBR = formatarDataBR(dataConsulta);
    const hora = String(horario || '').trim();
    const detalheConsulta = [especialidade, tipoAgendamento].filter(Boolean).join(' - ');
    const descricao = detalheConsulta ? ` (${detalheConsulta})` : '';

    return `${env.CLINICA_NOME}: Olá, ${primeiroNome}! Sua consulta${descricao} está agendada para ${dataBR} às ${hora}. Em caso de imprevisto, avise-nos.`;
}

function escaparHtml(texto) {
    return String(texto || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function montarHtmlEmail({ pacienteNome, dataConsulta, horario, especialidade, tipoAgendamento, mensagem }) {
    const dataBR = formatarDataBR(dataConsulta);
    return `
    <div style="font-family: Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; color: #1e293b;">
        <div style="background: #2563eb; color: #ffffff; padding: 20px 24px;">
            <h2 style="margin: 0; font-size: 18px;">${escaparHtml(env.CLINICA_NOME)}</h2>
            <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">Confirmação de Agendamento</p>
        </div>
        <div style="padding: 24px; background: #ffffff; line-height: 1.6; font-size: 14px;">
            <p style="margin-top: 0;">${escaparHtml(mensagem).replace(/\n/g, '<br>')}</p>
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; margin: 18px 0;">
                <p style="margin: 4px 0;"><strong>Paciente:</strong> ${escaparHtml(pacienteNome)}</p>
                ${dataConsulta ? `<p style="margin: 4px 0;"><strong>Data:</strong> ${escaparHtml(dataBR)}</p>` : ''}
                ${horario ? `<p style="margin: 4px 0;"><strong>Horário:</strong> ${escaparHtml(horario)}</p>` : ''}
                ${especialidade ? `<p style="margin: 4px 0;"><strong>Especialidade:</strong> ${escaparHtml(especialidade)}</p>` : ''}
                ${tipoAgendamento ? `<p style="margin: 4px 0;"><strong>Tipo:</strong> ${escaparHtml(tipoAgendamento)}</p>` : ''}
            </div>
            <p style="margin-bottom: 0; font-size: 12px; color: #64748b;">Mensagem automática enviada por ${escaparHtml(env.CLINICA_NOME)}.</p>
        </div>
    </div>`.trim();
}

function resolverProvedorEmail() {
    const modo = env.EMAIL_PROVIDER;
    const resendPronto = Boolean(env.RESEND_API_KEY);
    const webhookPronto = Boolean(env.EMAIL_WEBHOOK_URL);

    if (modo === 'resend') return resendPronto ? 'resend' : 'erro-config-resend';
    if (modo === 'webhook') return webhookPronto ? 'webhook' : 'erro-config-webhook';
    if (modo === 'simulacao') return 'simulacao';

    if (resendPronto) return 'resend';
    if (webhookPronto) return 'webhook';
    return 'simulacao';
}

function resolverProvedorWhatsApp() {
    const modo = env.WHATSAPP_PROVIDER;
    const evolutionPronto = Boolean(env.EVOLUTION_API_URL && env.EVOLUTION_API_KEY && env.EVOLUTION_INSTANCE);
    const greenApiPronto = Boolean(env.GREEN_API_INSTANCE_ID && env.GREEN_API_TOKEN);
    const twilioPronto = Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_WHATSAPP_FROM);
    const webhookPronto = Boolean(env.WHATSAPP_WEBHOOK_URL);

    if (modo === 'evolution') return evolutionPronto ? 'evolution' : 'erro-config-evolution';
    if (modo === 'greenapi') return greenApiPronto ? 'greenapi' : 'erro-config-greenapi';
    if (modo === 'twilio') return twilioPronto ? 'twilio' : 'erro-config-twilio';
    if (modo === 'webhook') return webhookPronto ? 'webhook' : 'erro-config-webhook';
    if (modo === 'simulacao') return 'simulacao';

    if (evolutionPronto) return 'evolution';
    if (greenApiPronto) return 'greenapi';
    if (webhookPronto) return 'webhook';
    if (twilioPronto) return 'twilio';
    return 'simulacao';
}

async function enviarEmailViaResend({ para, assunto, mensagem, html }) {
    const remetente = env.EMAIL_FROM || `${env.CLINICA_NOME} <onboarding@resend.dev>`;
    const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${env.RESEND_API_KEY}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            from: remetente,
            to: [para],
            subject: assunto,
            text: mensagem,
            html
        }),
        signal: AbortSignal.timeout(15000)
    });

    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) {
        const msgOriginal = dados.message || dados.error || `Resend respondeu status ${resp.status}`;
        const mSandbox = String(msgOriginal).match(/only send testing emails to your own email address \(([^)]+)\)/i);
        if (mSandbox) {
            throw new Error(
                `Resend sem domínio verificado (onboarding@resend.dev) só entrega para o e-mail da conta (${mSandbox[1]}) ou delivered@resend.dev. Para enviar a qualquer paciente sem domínio, configure EMAIL_WEBHOOK_URL (ex.: Google Apps Script com Gmail).`
            );
        }
        throw new Error(msgOriginal);
    }

    return {
        provedor: 'resend',
        status: 'enviado',
        referencia: dados.id || null
    };
}

async function enviarViaWebhook(url, token, payload) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const resp = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000)
    });

    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) {
        throw new Error(dados.erro || dados.message || `Webhook respondeu status ${resp.status}`);
    }

    return {
        provedor: 'webhook',
        status: 'enviado',
        referencia: dados.id || dados.referencia || dados.key?.id || null
    };
}

async function enviarWhatsAppViaEvolution(paraE164, mensagem) {
    const numero = paraE164.replace(/\D/g, '');
    const url = `${env.EVOLUTION_API_URL}/message/sendText/${encodeURIComponent(env.EVOLUTION_INSTANCE)}`;
    const resp = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'apikey': env.EVOLUTION_API_KEY
        },
        body: JSON.stringify({
            number: numero,
            text: mensagem
        }),
        signal: AbortSignal.timeout(15000)
    });

    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) {
        throw new Error(dados.message || dados.error || `Evolution API respondeu status ${resp.status}`);
    }

    return {
        provedor: 'evolution',
        status: 'enviado',
        referencia: dados.key?.id || dados.id || null
    };
}

async function enviarWhatsAppViaGreenApi(paraE164, mensagem) {
    const numero = paraE164.replace(/\D/g, '');
    const url = `${env.GREEN_API_URL}/waInstance${encodeURIComponent(env.GREEN_API_INSTANCE_ID)}/sendMessage/${encodeURIComponent(env.GREEN_API_TOKEN)}`;
    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            chatId: `${numero}@c.us`,
            message: mensagem
        }),
        signal: AbortSignal.timeout(15000)
    });

    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) {
        throw new Error(dados.message || dados.error || `Green-API respondeu status ${resp.status}`);
    }

    return {
        provedor: 'greenapi',
        status: 'enviado',
        referencia: dados.idMessage || null
    };
}

async function enviarWhatsAppViaTwilio(paraE164, mensagem) {
    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID)}/Messages.json`;
    const auth = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64');
    const fromFormatado = env.TWILIO_WHATSAPP_FROM.startsWith('whatsapp:')
        ? env.TWILIO_WHATSAPP_FROM
        : `whatsapp:${env.TWILIO_WHATSAPP_FROM}`;
    const body = new URLSearchParams({
        To: `whatsapp:${paraE164}`,
        From: fromFormatado,
        Body: mensagem
    });

    const resp = await fetch(url, {
        method: 'POST',
        headers: {
            'Authorization': `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: body.toString(),
        signal: AbortSignal.timeout(15000)
    });

    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) {
        throw new Error(dados.message || `Twilio WhatsApp respondeu status ${resp.status}`);
    }

    return {
        provedor: 'twilio',
        status: 'enviado',
        referencia: dados.sid || null
    };
}

async function enviarEmail({ email, assunto, mensagem, html, metadados = {} }) {
    const destino = String(email || '').trim().toLowerCase();
    if (!emailValido(destino)) {
        throw new Error('E-mail inválido. Informe um endereço válido (ex.: paciente@email.com).');
    }

    const texto = String(mensagem || '').trim();
    if (!texto) {
        throw new Error('A mensagem do e-mail não pode estar vazia.');
    }

    const provedor = resolverProvedorEmail();
    if (provedor === 'erro-config-resend') {
        throw new Error('EMAIL_PROVIDER=resend, mas RESEND_API_KEY não foi definida.');
    }
    if (provedor === 'erro-config-webhook') {
        throw new Error('EMAIL_PROVIDER=webhook, mas EMAIL_WEBHOOK_URL não foi definido.');
    }

    if (provedor === 'resend') {
        const res = await enviarEmailViaResend({ para: destino, assunto, mensagem: texto, html });
        return { ...res, canal: 'email', destinatario: destino };
    }

    if (provedor === 'webhook') {
        const res = await enviarViaWebhook(env.EMAIL_WEBHOOK_URL, env.EMAIL_WEBHOOK_TOKEN, {
            canal: 'email',
            email: destino,
            assunto,
            mensagem: texto,
            html,
            ...metadados
        });
        return { ...res, canal: 'email', destinatario: destino };
    }

    console.log(`📧 [E-MAIL SIMULADO] Para: ${destino} | Assunto: "${assunto}" | Mensagem: "${texto}"`);
    return {
        canal: 'email',
        provedor: 'simulacao',
        status: 'simulado',
        referencia: `sim_email_${Date.now()}`,
        destinatario: destino,
        aviso: 'E-mail registrado em modo simulação. Configure RESEND_API_KEY + EMAIL_FROM ou EMAIL_WEBHOOK_URL para envio real.'
    };
}

async function enviarWhatsApp({ telefone, mensagem, metadados = {} }) {
    const destino = normalizarTelefoneE164(telefone);
    if (!destino) {
        throw new Error('Número de WhatsApp inválido. Informe DDD + número (ex.: (11) 99999-9999).');
    }

    const texto = String(mensagem || '').trim();
    if (!texto) {
        throw new Error('A mensagem do WhatsApp não pode estar vazia.');
    }

    const whatsappLink = gerarLinkWhatsApp(destino, texto);
    const provedor = resolverProvedorWhatsApp();

    if (provedor === 'erro-config-evolution') {
        throw new Error('WHATSAPP_PROVIDER=evolution, mas EVOLUTION_API_URL, EVOLUTION_API_KEY ou EVOLUTION_INSTANCE não foram definidos.');
    }
    if (provedor === 'erro-config-greenapi') {
        throw new Error('WHATSAPP_PROVIDER=greenapi, mas GREEN_API_INSTANCE_ID ou GREEN_API_TOKEN não foram definidos.');
    }
    if (provedor === 'erro-config-twilio') {
        throw new Error('WHATSAPP_PROVIDER=twilio, mas TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN ou TWILIO_WHATSAPP_FROM não foram definidos.');
    }
    if (provedor === 'erro-config-webhook') {
        throw new Error('WHATSAPP_PROVIDER=webhook, mas WHATSAPP_WEBHOOK_URL não foi definido.');
    }

    if (provedor === 'evolution') {
        const res = await enviarWhatsAppViaEvolution(destino, texto);
        return { ...res, canal: 'whatsapp', destinatario: destino, whatsappLink };
    }

    if (provedor === 'greenapi') {
        const res = await enviarWhatsAppViaGreenApi(destino, texto);
        return { ...res, canal: 'whatsapp', destinatario: destino, whatsappLink };
    }

    if (provedor === 'twilio') {
        const res = await enviarWhatsAppViaTwilio(destino, texto);
        return { ...res, canal: 'whatsapp', destinatario: destino, whatsappLink };
    }

    if (provedor === 'webhook') {
        const res = await enviarViaWebhook(env.WHATSAPP_WEBHOOK_URL, env.WHATSAPP_WEBHOOK_TOKEN, {
            canal: 'whatsapp',
            telefone: destino,
            numero: destino.replace(/\D/g, ''),
            mensagem: texto,
            ...metadados
        });
        return { ...res, canal: 'whatsapp', destinatario: destino, whatsappLink };
    }

    console.log(`💬 [WHATSAPP SIMULADO] Para: ${destino} | Mensagem: "${texto}"`);
    return {
        canal: 'whatsapp',
        provedor: 'simulacao',
        status: 'simulado',
        referencia: `sim_wa_${Date.now()}`,
        destinatario: destino,
        whatsappLink,
        aviso: 'WhatsApp registrado em modo simulação (use "Abrir no WhatsApp Web" ou configure Evolution API / Green-API / Webhook).'
    };
}

module.exports = {
    normalizarTelefoneE164,
    emailValido,
    gerarLinkWhatsApp,
    montarAssuntoEmail,
    montarMensagemConsulta,
    montarHtmlEmail,
    enviarEmail,
    enviarWhatsApp,
    resolverProvedorEmail,
    resolverProvedorWhatsApp
};
