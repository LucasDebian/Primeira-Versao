const crypto = require('crypto');
const { promisify } = require('util');
const env = require('../config/env');

const scrypt = promisify(crypto.scrypt);

async function gerarHash(texto) {
    const sal = crypto.randomBytes(16);
    const chave = await scrypt(texto, sal, 64);
    return `scrypt$${sal.toString('hex')}$${chave.toString('hex')}`;
}

function iguais(a, b) {
    const A = Buffer.from(String(a));
    const B = Buffer.from(String(b));
    return A.length === B.length && crypto.timingSafeEqual(A, B);
}

/** Confere contra hash scrypt; aceita também texto puro de contas antigas (e sinaliza para migrar). */
async function conferirHash(texto, guardado) {
    if (!guardado) return { ok: false, legado: false };
    if (guardado.startsWith('scrypt$')) {
        const [, salHex, chaveHex] = guardado.split('$');
        const chave = await scrypt(texto, Buffer.from(salHex, 'hex'), 64);
        return { ok: crypto.timingSafeEqual(chave, Buffer.from(chaveHex, 'hex')), legado: false };
    }
    return { ok: iguais(texto, guardado), legado: true };
}

const normalizarResposta = (r) => String(r || '').trim().toLowerCase();

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const assinar = (corpo) => crypto.createHmac('sha256', env.JWT_SECRET).update(corpo).digest('base64url');

function criarToken(usuario, perfil) {
    const corpo = b64({ usuario, perfil, exp: Date.now() + env.SESSAO_HORAS * 3600 * 1000 });
    return `${corpo}.${assinar(corpo)}`;
}

function lerToken(token) {
    if (!token || !token.includes('.')) return null;
    const [corpo, assinatura] = token.split('.');
    if (!iguais(assinatura, assinar(corpo))) return null;
    try {
        const dados = JSON.parse(Buffer.from(corpo, 'base64url').toString());
        return dados.exp > Date.now() ? dados : null;
    } catch {
        return null;
    }
}

module.exports = {
    gerarHash,
    iguais,
    conferirHash,
    normalizarResposta,
    criarToken,
    lerToken
};
