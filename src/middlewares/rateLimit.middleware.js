// Limite de tentativas de login/recuperação: 5 falhas por 15 min (por IP + usuário).
const tentativas = new Map();
const JANELA_MS = 15 * 60 * 1000;

function chaveTentativa(req, usuario) {
    return `${req.ip}|${String(usuario || '').toLowerCase()}`;
}

function bloqueado(chave) {
    const lista = (tentativas.get(chave) || []).filter(t => Date.now() - t < JANELA_MS);
    tentativas.set(chave, lista);
    return lista.length >= 5;
}

function registrarFalha(chave) {
    tentativas.set(chave, [...(tentativas.get(chave) || []), Date.now()]);
}

function limparTentativas(chave) {
    tentativas.delete(chave);
}

module.exports = {
    chaveTentativa,
    bloqueado,
    registrarFalha,
    limparTentativas
};
