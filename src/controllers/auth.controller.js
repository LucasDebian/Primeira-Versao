const { pool } = require('../config/database');
const env = require('../config/env');
const {
    gerarHash,
    conferirHash,
    iguais,
    normalizarResposta,
    criarToken
} = require('../utils/security');
const {
    chaveTentativa,
    bloqueado,
    registrarFalha,
    limparTentativas
} = require('../middlewares/rateLimit.middleware');

async function register(req, res) {
    const { usuario, senha, perguntaSeguranca, respostaSeguranca, codigoConvite } = req.body;
    if (!usuario || !senha) return res.status(400).json({ erro: 'Usuário e senha são obrigatórios.' });
    if (String(senha).length < 6) return res.status(400).json({ erro: 'A senha deve ter pelo menos 6 caracteres.' });
    if (!perguntaSeguranca || !respostaSeguranca) {
        return res.status(400).json({ erro: 'Informe a pergunta e a resposta de segurança (usadas na recuperação de senha).' });
    }

    const [[{ total }]] = await pool.query('SELECT COUNT(*) AS total FROM usuarios');
    // A primeira conta vira administradora; depois disso o cadastro exige o código de convite.
    if (total > 0 && !(env.CODIGO_CONVITE && iguais(codigoConvite || '', env.CODIGO_CONVITE))) {
        return res.status(403).json({ erro: 'Cadastro restrito. Informe o código de convite fornecido pelo administrador.' });
    }

    try {
        await pool.query(
            `INSERT INTO usuarios (usuario, senha, pergunta_seguranca, resposta_seguranca, perfil) VALUES (?, ?, ?, ?, ?)`,
            [
                String(usuario).trim(),
                await gerarHash(senha),
                perguntaSeguranca,
                await gerarHash(normalizarResposta(respostaSeguranca)),
                total === 0 ? 'admin' : 'usuario'
            ]
        );
        res.json({ mensagem: 'Conta registrada com sucesso!' });
    } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') return res.status(400).json({ erro: 'Este usuário já existe.' });
        throw e;
    }
}

async function login(req, res) {
    const { usuario, senha } = req.body;
    const chave = chaveTentativa(req, usuario);
    if (bloqueado(chave)) {
        return res.status(429).json({ erro: 'Muitas tentativas. Aguarde 15 minutos e tente novamente.' });
    }

    const [rows] = await pool.query('SELECT * FROM usuarios WHERE usuario = ?', [usuario || '']);
    const conta = rows[0];
    const { ok, legado } = conta ? await conferirHash(String(senha || ''), conta.senha) : { ok: false };
    if (!ok) {
        registrarFalha(chave);
        return res.status(401).json({ erro: 'Usuário ou senha incorretos.' });
    }

    limparTentativas(chave);
    if (legado) {
        await pool.query('UPDATE usuarios SET senha = ? WHERE id = ?', [await gerarHash(senha), conta.id]);
    }

    res.json({
        mensagem: 'Autenticado com sucesso',
        usuario: conta.usuario,
        perfil: conta.perfil,
        token: criarToken(conta.usuario, conta.perfil)
    });
}

async function getPergunta(req, res) {
    const [rows] = await pool.query('SELECT pergunta_seguranca FROM usuarios WHERE usuario = ?', [req.body.usuario || '']);
    // Resposta genérica quando o usuário não existe, para não revelar quais contas existem.
    res.json({ pergunta: (rows[0] && rows[0].pergunta_seguranca) || 'Responda à pergunta de segurança cadastrada.' });
}

async function recovery(req, res) {
    const { usuario, respostaSeguranca, novaSenha } = req.body;
    if (!usuario || !respostaSeguranca || !novaSenha) return res.status(400).json({ erro: 'Preencha todos os campos.' });
    if (String(novaSenha).length < 6) return res.status(400).json({ erro: 'A nova senha deve ter pelo menos 6 caracteres.' });

    const chave = chaveTentativa(req, usuario);
    if (bloqueado(chave)) {
        return res.status(429).json({ erro: 'Muitas tentativas. Aguarde 15 minutos e tente novamente.' });
    }

    const [rows] = await pool.query('SELECT * FROM usuarios WHERE usuario = ?', [usuario]);
    const conta = rows[0];
    const { ok } = conta && conta.resposta_seguranca
        ? await conferirHash(normalizarResposta(respostaSeguranca), conta.resposta_seguranca)
        : { ok: false };

    // Contas antigas guardavam a resposta sem normalizar: tenta também o texto original.
    const okLegado = conta && conta.resposta_seguranca && !conta.resposta_seguranca.startsWith('scrypt$')
        && iguais(normalizarResposta(respostaSeguranca), normalizarResposta(conta.resposta_seguranca));

    if (!ok && !okLegado) {
        registrarFalha(chave);
        return res.status(400).json({ erro: 'Usuário ou resposta de segurança incorretos.' });
    }

    limparTentativas(chave);
    await pool.query('UPDATE usuarios SET senha = ?, resposta_seguranca = ? WHERE id = ?',
        [await gerarHash(novaSenha), await gerarHash(normalizarResposta(respostaSeguranca)), conta.id]);
    res.json({ mensagem: 'Senha redefinida com sucesso!' });
}

module.exports = {
    register,
    login,
    getPergunta,
    recovery
};
