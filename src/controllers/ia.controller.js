const fs = require('fs');
const path = require('path');
const env = require('../config/env');

const PROMPT_SISTEMA = `Você é um assistente de apoio à decisão clínica para médicos (Clinical Decision Support).
Analise os dados do paciente e responda de forma direta e concisa SOMENTE com um objeto JSON puro, sem Markdown e sem texto fora do JSON, com exatamente estas chaves (valores em texto corrido, em português do Brasil):
{
  "diagnostico": "principais hipóteses diagnósticas em ordem de probabilidade, cada uma com uma justificativa curta, e sinais de alarme que exijam avaliação urgente.",
  "medicamentos": "proposta terapêutica inicial com doses usuais para adultos, vias, intervalos e alertas de segurança. NUNCA sugira fármaco ou classe a que o paciente seja alérgico, e avise sobre interações com os medicamentos de uso contínuo informados."
}
Seja conservador: se os dados forem insuficientes, diga o que falta avaliar. Responda diretamente no formato JSON solicitado sem cadeia de raciocínio extensa.`;

/**
 * Modelos de contingência ativos na NVIDIA caso o modelo principal esteja indisponível ou sobrecarregado.
 */
const MODELOS_CONTINGENCIA = [
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    'nvidia/nemotron-3.5-bolt-e4b'
];

/**
 * Lê dinamicamente as configurações da NVIDIA para permitir atualização do .env sem reiniciar o servidor.
 */
function obterConfigNVIDIA() {
    let key = process.env.NVIDIA_API_KEY;
    let model = process.env.NVIDIA_MODEL;
    let baseUrl = process.env.NVIDIA_BASE_URL;
    let timeoutMs = process.env.NVIDIA_TIMEOUT_MS;
    let maxTokens = process.env.NVIDIA_MAX_TOKENS;

    try {
        const envPath = path.resolve(__dirname, '../../.env');
        if (fs.existsSync(envPath)) {
            const linhas = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
            for (const l of linhas) {
                const m = l.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
                if (m) {
                    const val = m[2].replace(/^(['"])(.*)\1$/, '$2').trim();
                    if (m[1] === 'NVIDIA_API_KEY' && val) key = val;
                    if (m[1] === 'NVIDIA_MODEL' && val) model = val;
                    if (m[1] === 'NVIDIA_BASE_URL' && val) baseUrl = val;
                    if (m[1] === 'NVIDIA_TIMEOUT_MS' && val) timeoutMs = val;
                    if (m[1] === 'NVIDIA_MAX_TOKENS' && val) maxTokens = val;
                }
            }
        }
    } catch (e) {}

    return {
        apiKey: (key || env.NVIDIA_API_KEY || '').trim(),
        model: (model || env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b').trim(),
        baseUrl: (baseUrl || env.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1').trim(),
        timeoutMs: Number(timeoutMs) || env.NVIDIA_TIMEOUT_MS || 120000,
        maxTokens: Number(maxTokens) || env.NVIDIA_MAX_TOKENS || 16384
    };
}

function extrairJSON(texto) {
    if (!texto) throw new Error('Resposta vazia da IA.');

    let conteudo = String(texto);

    // Se o modelo (ex: Muse Glimmer) incluir canal to=user, isola a resposta final destinada ao usuário
    if (conteudo.includes('to=user')) {
        const partes = conteudo.split('to=user');
        conteudo = partes[partes.length - 1];
    }

    // Remove tags especiais do modelo
    conteudo = conteudo.replace(/<\|.*?\|>/g, '').trim();

    // 1. Tenta extrair JSON delimitado por chaves
    try {
        const limpo = conteudo.replace(/```json|```/gi, '').trim();
        const ini = limpo.indexOf('{');
        const fim = limpo.lastIndexOf('}');
        if (ini !== -1 && fim !== -1 && fim > ini) {
            const parsed = JSON.parse(limpo.slice(ini, fim + 1));
            if (parsed.diagnostico || parsed.medicamentos) {
                return parsed;
            }
        }
    } catch (e) {
        // Fallback para parsing baseado em padrões de texto
    }

    // 2. Fallback caso o modelo responda em texto estruturado
    const diagMatch = conteudo.match(/(?:diagn[oó]stico|hip[oó]teses?)[^:]*:\s*([\s\S]*?)(?=(?:medicamentos?|conduta|tratamento|prescri[cç][aã]o)|$)/i);
    const medMatch = conteudo.match(/(?:medicamentos?|conduta|tratamento|prescri[cç][aã]o)[^:]*:\s*([\s\S]*?)$/i);

    if (diagMatch || medMatch) {
        return {
            diagnostico: diagMatch ? diagMatch[1].trim() : conteudo.trim(),
            medicamentos: medMatch ? medMatch[1].trim() : 'Revisar conduta clínica conforme o quadro clínico.'
        };
    }

    return {
        diagnostico: conteudo.trim(),
        medicamentos: 'Revisar conduta terapêutica e exames complementares antes de prescrever.'
    };
}

const comoTexto = (v) => {
    if (Array.isArray(v)) return v.map((x, i) => `${i + 1}. ${comoTexto(x)}`).join(' ');
    if (v && typeof v === 'object') {
        return Object.entries(v).map(([k, val]) => `${k}: ${comoTexto(val)}`).join('; ');
    }
    return String(v || '').trim();
};

async function chamarNvidia(endpoint, apiKey, model, mensagemUsuario, timeoutMs, maxTokens) {
    return fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'text/event-stream, application/json',
            'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            model,
            messages: [
                { role: 'system', content: PROMPT_SISTEMA },
                { role: 'user', content: mensagemUsuario }
            ],
            temperature: 1,
            top_p: 0.95,
            max_tokens: maxTokens,
            seed: 42,
            chat_template_kwargs: { enable_thinking: true },
            stream: true
        }),
        signal: AbortSignal.timeout(timeoutMs)
    });
}

async function lerRespostaNvidia(resp) {
    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/event-stream') || !resp.body) {
        const dados = await resp.json();
        return dados.choices?.[0]?.message?.content || '';
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const linhas = buffer.split(/\r?\n/);
        buffer = linhas.pop() || '';
        for (const linha of linhas) {
            const limpa = linha.trim();
            if (!limpa.startsWith('data:')) continue;
            const payload = limpa.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
                const chunk = JSON.parse(payload);
                const delta = chunk.choices?.[0]?.delta;
                if (delta && typeof delta.content === 'string') {
                    content += delta.content;
                }
            } catch (e) {
                // Ignora linhas SSE incompletas ou comentários
            }
        }
    }

    return content;
}

async function sugestao(req, res) {
    const { sintomas, evolucao, historicoFamiliar, alergias, medicamentos, idade } = req.body;
    if (!sintomas || !sintomas.trim()) {
        return res.status(400).json({ erro: 'A descrição dos sintomas é obrigatória para a análise clínica.' });
    }

    const { apiKey, model, baseUrl, timeoutMs, maxTokens } = obterConfigNVIDIA();

    if (!apiKey) {
        return res.status(503).json({
            erro: 'Módulo de IA não configurado no servidor. Defina a variável de ambiente NVIDIA_API_KEY no arquivo .env.'
        });
    }

    if (apiKey.includes('*')) {
        return res.status(400).json({
            erro: 'A chave NVIDIA_API_KEY no .env contém asteriscos (ex: nvapi-**********qes). A tabela do site da NVIDIA mascara a chave por segurança. No build.nvidia.com, gere uma nova chave ("Generate Key") e copie a chave completa antes de fechar o diálogo.'
        });
    }

    const mensagemUsuario = [
        '--- DADOS DO CASO CLÍNICO ---',
        `Idade: ${idade || 'não informada'}`,
        `Sintomas / queixa principal: ${sintomas}`,
        `Evolução / exame físico: ${evolucao || 'não informado'}`,
        `Alergias conhecidas: ${alergias || 'nenhuma informada'}`,
        `Medicamentos em uso contínuo: ${medicamentos || 'nenhum informado'}`,
        `Histórico familiar / comorbidades: ${historicoFamiliar || 'nenhum informado'}`,
        '',
        'Responda SOMENTE o objeto JSON puro com as chaves "diagnostico" e "medicamentos":'
    ].join('\n');

    const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;

    // Lista de modelos a testar (modelo principal configurado primeiro, seguido pelos de contingência)
    const modelosParaTentar = [model, ...MODELOS_CONTINGENCIA.filter(m => m !== model)];

    let resultadoJson = null;
    let modeloComSucesso = model;
    let ultimoErro = null;
    let ultimoStatus = null;

    for (let i = 0; i < modelosParaTentar.length; i++) {
        const modeloAtual = modelosParaTentar[i];
        const tempoLimite = (i === 0) ? timeoutMs : 45000;

        try {
            console.log(`🤖 Solicitando análise à IA (${modeloAtual})...`);
            const tentativa = await chamarNvidia(endpoint, apiKey, modeloAtual, mensagemUsuario, tempoLimite, maxTokens);

            if (!tentativa.ok) {
                const status = tentativa.status;
                const corpo = await tentativa.text().catch(() => '');
                console.warn(`⚠️ Modelo ${modeloAtual} respondeu status ${status}: ${corpo}`);

                // Se for erro de autorização (401/403), a chave é inválida para qualquer modelo
                if (status === 401 || status === 403) {
                    return res.status(403).json({
                        erro: 'Erro de autorização na NVIDIA (403 Forbidden). A chave de API não é válida ou expirou. Acesse build.nvidia.com, gere uma nova chave em "Generate Key" e atualize NVIDIA_API_KEY no arquivo .env.'
                    });
                }

                ultimoStatus = status;
                ultimoErro = `Status ${status}: ${corpo}`;
                continue;
            }

            const conteudo = await lerRespostaNvidia(tentativa);
            resultadoJson = extrairJSON(conteudo);
            modeloComSucesso = modeloAtual;
            break;
        } catch (e) {
            console.warn(`⚠️ Tentativa com modelo ${modeloAtual} falhou (${e.message}).`);
            ultimoStatus = null;
            ultimoErro = e.message;
        }
    }

    if (!resultadoJson) {
        console.error('Todas as tentativas com modelos da NVIDIA falharam. Último erro:', ultimoErro);
        const modeloIndisponivel = ultimoStatus === 404 || ultimoStatus === 410;
        return res.status(502).json({
            erro: modeloIndisponivel
                ? 'Os modelos de IA configurados não estão disponíveis no catálogo da NVIDIA no momento (erro 404/410). Verifique NVIDIA_MODEL no arquivo .env.'
                : 'Não foi possível obter resposta da IA da NVIDIA no momento. Os servidores da NVIDIA podem estar temporariamente em manutenção ou com fila alta. Tente novamente em alguns instantes.'
        });
    }

    console.log(`✅ Análise clínica gerada com sucesso pelo modelo ${modeloComSucesso}!`);
    res.json({
        diagnostico: comoTexto(resultadoJson.diagnostico),
        medicamentos: comoTexto(resultadoJson.medicamentos)
    });
}

module.exports = {
    sugestao
};
