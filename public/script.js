const { createApp, ref, onMounted, computed, nextTick } = Vue;

        // ================= BANCO LOCAL (funciona offline) =================
        const dbLocal = new Dexie("ClinicaGardenDB");
        dbLocal.version(2).stores({
            pacientes: 'id, nome, cpf, idade, historico, sincronizado',
            consultas: 'id, pacienteId, pacienteNome, dataConsulta, horario, especialidade, tipoAgendamento, status, sincronizado'
        });
        dbLocal.version(3).stores({
            pacientes: 'id, nome, cpf, sincronizado',
            consultas: 'id, pacienteId, dataConsulta, status, sincronizado',
            exclusoes: '++key, id' // pacientes apagados offline, pendentes de envio ao servidor
        });

        // ================= UTILITÁRIOS =================
        const dataLocalHoje = () => {
            const d = new Date();
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        };
        const soDigitos = (s) => String(s || '').replace(/\D/g, '');
        const mascararCPF = (v) => soDigitos(v).slice(0, 11)
            .replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
        const mascararTelefone = (v) => {
            const d = soDigitos(v).slice(0, 11);
            if (d.length <= 2) return d;
            if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
            if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
            return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
        };
        const telefoneValido = (tel) => {
            const d = soDigitos(tel);
            return d.length === 0 || d.length === 10 || d.length === 11;
        };
        const emailValido = (email) => {
            const e = String(email || '').trim();
            return e === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
        };
        const cpfValido = (cpf) => {
            const c = soDigitos(cpf);
            if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
            const digito = (n) => {
                let soma = 0;
                for (let i = 0; i < n; i++) soma += Number(c[i]) * (n + 1 - i);
                const r = (soma * 10) % 11;
                return r === 10 ? 0 : r;
            };
            return digito(9) === Number(c[9]) && digito(10) === Number(c[10]);
        };
        const formatarData = (iso) => { const [a, m, d] = String(iso || '').split('-'); return d ? `${d}/${m}/${a}` : ''; };
        const porHorario = (a, b) => String(a.horario).localeCompare(String(b.horario));

        /** Normaliza o campo `historico` (JSON novo, texto livre antigo ou vazio). */
        const lerHistorico = (h) => {
            const vazio = { sintomas: '', evolucao: '', alergias: '', medicamentos: '', historicoFamiliar: '', receita: '', registros: [] };
            if (!h) return vazio;
            let obj = h;
            if (typeof h === 'string') {
                try { obj = JSON.parse(h); } catch (e) { obj = null; }
                if (!obj || typeof obj !== 'object') return { ...vazio, evolucao: String(h) };
            }
            return { ...vazio, ...obj, registros: Array.isArray(obj.registros) ? obj.registros : [] };
        };

        const hashLocal = async (usuario, senha) => {
            if (!window.crypto || !crypto.subtle) return null;
            const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`cgm:${usuario.toLowerCase()}:${senha}`));
            return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
        };

        const tokenValido = (t) => {
            try {
                if (!t || !t.includes('.')) return false;
                let b64 = t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
                while (b64.length % 4) b64 += '=';
                const dados = JSON.parse(atob(b64));
                return Boolean(dados && dados.exp && dados.exp > Date.now());
            } catch { return false; }
        };

        // Servidor: mesma origem quando servido pelo Node; localhost:4000 se abrir o arquivo direto / outro servidor local.
        const localhostOutraPorta = ['localhost', '127.0.0.1'].includes(location.hostname) && location.port && location.port !== '4000';
        const API = (location.protocol.startsWith('http') && !localhostOutraPorta) ? `${location.origin}/api` : 'http://localhost:4000/api';

        createApp({
            setup() {
                // ---------- estado ----------
                const toasts = ref([]);
                let seqToast = 0;
                const avisar = (texto, tipo = 'info') => {
                    const id = ++seqToast;
                    toasts.value.push({ id, texto, tipo });
                    setTimeout(() => { toasts.value = toasts.value.filter(t => t.id !== id); }, tipo === 'erro' ? 6000 : 3500);
                };

                const token = ref(sessionStorage.getItem('cgm_token') || '');
                const usuarioLogado = ref(sessionStorage.getItem('cgm_user') || '');
                const isAuthenticated = ref(!!usuarioLogado.value);
                const credenciaisOffline = ref(null);
                const authView = ref('login');
                const processandoAuth = ref(false);
                const perguntaRecuperacao = ref('');
                const formAuth = ref({ usuario: '', senha: '', perguntaSeguranca: '', respostaSeguranca: '', novaSenha: '', codigoConvite: '' });

                const currentView = ref('dashboard');
                const servidorOnline = ref(false);
                const pendentes = ref(0);
                const hojeISO = ref(dataLocalHoje());

                const buscaPacienteProntuario = ref('');
                const buscaPaciente = ref('');
                const carregandoIA = ref(false);
                const sugestaoIAResultado = ref(null);

                const dataFiltroAgenda = ref(dataLocalHoje());
                const relInicio = ref('');
                const relFim = ref('');

                const menu = [
                    { label: 'Dashboard', view: 'dashboard', icon: 'fa-solid fa-chart-pie' },
                    { label: 'Pacientes', view: 'pacientes', icon: 'fa-solid fa-user-injured' },
                    { label: 'Consultas', view: 'consultas', icon: 'fa-solid fa-calendar-days' },
                    { label: 'Prontuários', view: 'prontuario', icon: 'fa-solid fa-folder-open' },
                    { label: 'Relatórios', view: 'relatorios', icon: 'fa-solid fa-file-invoice-dollar' }
                ];
                const statusOpcoes = ['Agendado', 'Em Espera', 'Em Atendimento', 'Atendido', 'Cancelado'];
                const tiposSanguineos = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
                const especialidades = [
                    { valor: 'Geral', nome: 'Clínico Geral' }, { valor: 'Neurologista', nome: 'Neurologista' },
                    { valor: 'Cardiologista', nome: 'Cardiologista' }, { valor: 'Dermatologista', nome: 'Dermatologista' }
                ];

                const dashboard = ref({ totalConsultasHoje: 0, novosPacientes: 0, naFila: 0, atendidas: 0, consultas: [] });
                const listaPacientes = ref([]);
                const listaConsultas = ref([]);
                const resumoConsultas = ref({});
                const pacienteSelecionado = ref(null);
                const metricas = ref({ mensal: [], especialidades: [], status: [] });

                const prontuarioAtivo = ref({ sintomas: '', evolucao: '', alergias: '', medicamentos: '', historicoFamiliar: '', receita: '' });
                const formPaciente = ref({ id: null, nome: '', cpf: '', telefone: '', email: '', idade: '', tipoSanguineo: '' });
                const novoFormConsulta = () => ({ pacienteId: '', horario: '', dataConsulta: dataLocalHoje(), especialidade: 'Geral', tipoAgendamento: 'Nova Consulta', canalNotificacao: 'whatsapp' });
                const formConsulta = ref(novoFormConsulta());
                const modalNotificacao = ref({ aberto: false, consultaId: null, pacienteId: null, pacienteNome: '', canal: 'whatsapp', telefone: '', email: '', dataConsulta: '', horario: '', especialidade: '', tipoAgendamento: '', assunto: '', mensagem: '' });
                const enviandoNotificacao = ref(false);
                const mostrarHistoricoNotificacoes = ref(false);
                const historicoNotificacoes = ref([]);
                const provedoresNotificacao = ref({ email: 'auto', whatsapp: 'auto' });

                // ---------- derivados ----------
                const pacienteSelecionadoAgenda = computed(() =>
                    listaPacientes.value.find(p => String(p.id) === String(formConsulta.value.pacienteId)) || null);
                const linkWhatsAppModal = computed(() => {
                    const d = soDigitos(modalNotificacao.value.telefone);
                    if (d.length !== 10 && d.length !== 11) return '';
                    return `https://wa.me/55${d}?text=${encodeURIComponent(modalNotificacao.value.mensagem || '')}`;
                });
                const pacientesFiltrados = computed(() => {
                    const termo = buscaPacienteProntuario.value.trim().toLowerCase();
                    if (!termo) return [];
                    const digitos = soDigitos(termo);
                    return listaPacientes.value.filter(p => p.nome.toLowerCase().includes(termo) || (digitos && soDigitos(p.cpf).includes(digitos))).slice(0, 20);
                });
                const pacientesVisiveis = computed(() => {
                    const termo = buscaPaciente.value.trim().toLowerCase();
                    if (!termo) return listaPacientes.value;
                    const digitos = soDigitos(termo);
                    return listaPacientes.value.filter(p => p.nome.toLowerCase().includes(termo) || (digitos && soDigitos(p.cpf).includes(digitos)));
                });
                const registrosPaciente = computed(() =>
                    pacienteSelecionado.value ? [...lerHistorico(pacienteSelecionado.value.historico).registros].reverse() : []);

                // ---------- chamadas à API ----------
                const api = async (caminho, opcoes = {}) => {
                    const { timeoutMs, ...fetchOpcoes } = opcoes;
                    const res = await fetch(API + caminho, {
                        ...fetchOpcoes,
                        ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
                        headers: { 'Content-Type': 'application/json', ...(token.value ? { Authorization: `Bearer ${token.value}` } : {}) }
                    });
                    if (res.status === 401 && !caminho.startsWith('/auth')) {
                        encerrarSessao();
                        avisar('Sessão expirada. Faça login novamente.', 'erro');
                        throw new Error('sessao-expirada');
                    }
                    return res;
                };
                const post = (caminho, corpo, opcoes = {}) => api(caminho, { ...opcoes, method: 'POST', body: JSON.stringify(corpo) });
                const lerJSON = (res) => res.json().catch(() => ({}));

                // ---------- autenticação ----------
                const trocarAuth = (view) => {
                    authView.value = view;
                    perguntaRecuperacao.value = '';
                    formAuth.value = { usuario: formAuth.value.usuario, senha: '', perguntaSeguranca: '', respostaSeguranca: '', novaSenha: '', codigoConvite: '' };
                };

                const iniciarSessao = async (usuario, tokenServidor) => {
                    token.value = tokenServidor || '';
                    usuarioLogado.value = usuario;
                    sessionStorage.setItem('cgm_user', usuario);
                    if (tokenServidor) {
                        sessionStorage.setItem('cgm_token', tokenServidor);
                        localStorage.setItem('cgm_offline_token', tokenServidor);
                        localStorage.setItem('cgm_offline_user', usuario);
                    } else {
                        sessionStorage.removeItem('cgm_token');
                    }
                    isAuthenticated.value = true;
                    formAuth.value.senha = '';
                    currentView.value = 'dashboard';
                    await carregarDashboard();
                };

                const loginOffline = async (usuario, senha) => {
                    const hash = await hashLocal(usuario, senha);
                    const guardados = JSON.parse(localStorage.getItem('cgm_offline_auth') || '{}');
                    if (hash && guardados[usuario.toLowerCase()] === hash) {
                        // Guarda credenciais temporárias em memória para reconexão automática
                        credenciaisOffline.value = { usuario, senha };

                        // Se houver um token anterior ainda válido, reaproveita para sincronizar imediatamente
                        const savedToken = localStorage.getItem('cgm_offline_token');
                        const savedUser = localStorage.getItem('cgm_offline_user');
                        let tokenRecuperado = '';
                        if (savedToken && savedUser && savedUser.toLowerCase() === usuario.toLowerCase() && tokenValido(savedToken)) {
                            tokenRecuperado = savedToken;
                        }

                        await iniciarSessao(usuario, tokenRecuperado);
                        avisar('Servidor indisponível: entrando em modo offline. As alterações serão enviadas automaticamente quando a conexão voltar.');
                    } else {
                        avisar('Servidor indisponível. O acesso offline só funciona para quem já entrou neste aparelho.', 'erro');
                    }
                };

                const efetuarLogin = async () => {
                    const usuario = formAuth.value.usuario.trim(), senha = formAuth.value.senha;
                    if (!usuario || !senha) return avisar('Preencha usuário e senha.', 'erro');
                    if (processandoAuth.value) return;
                    processandoAuth.value = true;
                    try {
                        let res;
                        try { res = await post('/auth/login', { usuario, senha }); }
                        catch (e) { return await loginOffline(usuario, senha); }
                        const dados = await lerJSON(res);
                        if (!res.ok) return avisar(dados.erro || 'Não foi possível entrar.', 'erro');
                        const hash = await hashLocal(usuario, senha);
                        if (hash) {
                            const g = JSON.parse(localStorage.getItem('cgm_offline_auth') || '{}');
                            g[usuario.toLowerCase()] = hash;
                            localStorage.setItem('cgm_offline_auth', JSON.stringify(g));
                        }
                        credenciaisOffline.value = null;
                        await iniciarSessao(dados.usuario, dados.token);
                    } finally { processandoAuth.value = false; }
                };

                const efetuarCadastro = async () => {
                    const f = formAuth.value;
                    if (!f.usuario.trim() || !f.senha) return avisar('Usuário e senha são obrigatórios.', 'erro');
                    if (f.senha.length < 6) return avisar('A senha deve ter pelo menos 6 caracteres.', 'erro');
                    if (!f.perguntaSeguranca.trim() || !f.respostaSeguranca.trim()) return avisar('Informe a pergunta e a resposta de segurança.', 'erro');
                    processandoAuth.value = true;
                    try {
                        const res = await post('/auth/register', { ...f, usuario: f.usuario.trim() });
                        const dados = await lerJSON(res);
                        if (!res.ok) return avisar(dados.erro || 'Não foi possível cadastrar.', 'erro');
                        avisar('Conta cadastrada com sucesso! Faça o login.', 'ok');
                        trocarAuth('login');
                    } catch (e) { avisar('Sem conexão com o servidor para registrar a conta.', 'erro'); }
                    finally { processandoAuth.value = false; }
                };

                const buscarPerguntaRecuperacao = async () => {
                    if (!formAuth.value.usuario.trim()) return avisar('Informe o usuário primeiro.', 'erro');
                    try {
                        const res = await post('/auth/pergunta', { usuario: formAuth.value.usuario.trim() });
                        perguntaRecuperacao.value = (await lerJSON(res)).pergunta || '';
                    } catch (e) { avisar('Sem conexão com o servidor.', 'erro'); }
                };

                const efetuarRecuperacao = async () => {
                    const f = formAuth.value;
                    if (!f.usuario.trim() || !f.respostaSeguranca.trim() || !f.novaSenha) return avisar('Preencha todos os campos.', 'erro');
                    if (f.novaSenha.length < 6) return avisar('A nova senha deve ter pelo menos 6 caracteres.', 'erro');
                    processandoAuth.value = true;
                    try {
                        const res = await post('/auth/recovery', { usuario: f.usuario.trim(), respostaSeguranca: f.respostaSeguranca, novaSenha: f.novaSenha });
                        const dados = await lerJSON(res);
                        if (!res.ok) return avisar(dados.erro || 'Não foi possível redefinir.', 'erro');
                        avisar('Senha atualizada! Entre com a nova senha.', 'ok');
                        trocarAuth('login');
                    } catch (e) { avisar('Sem conexão com o servidor.', 'erro'); }
                    finally { processandoAuth.value = false; }
                };

                const encerrarSessao = () => {
                    token.value = ''; usuarioLogado.value = '';
                    credenciaisOffline.value = null;
                    sessionStorage.removeItem('cgm_token'); sessionStorage.removeItem('cgm_user');
                    localStorage.removeItem('cgm_offline_token'); localStorage.removeItem('cgm_offline_user');
                    isAuthenticated.value = false;
                    servidorOnline.value = false;
                    pacienteSelecionado.value = null;
                    authView.value = 'login';
                };
                const logout = () => { encerrarSessao(); formAuth.value.senha = ''; };

                // ---------- sincronização com o servidor ----------
                let sincronizando = false;
                const sincronizar = async () => {
                    if (!isAuthenticated.value || sincronizando) return;
                    sincronizando = true;
                    try {
                        const saude = await fetch(`${API}/health`, { signal: AbortSignal.timeout(4000) });
                        if (!saude.ok) throw new Error('offline');

                        // Se entrou offline e não tem token, mas há credenciais em memória, tenta autenticar automaticamente
                        if (!token.value && credenciaisOffline.value) {
                            try {
                                const resAuth = await fetch(`${API}/auth/login`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify(credenciaisOffline.value)
                                });
                                if (resAuth.ok) {
                                    const dadosAuth = await resAuth.json();
                                    token.value = dadosAuth.token;
                                    sessionStorage.setItem('cgm_token', dadosAuth.token);
                                    localStorage.setItem('cgm_offline_token', dadosAuth.token);
                                    localStorage.setItem('cgm_offline_user', dadosAuth.usuario);
                                    credenciaisOffline.value = null;
                                    avisar('Conexão restabelecida! Enviando dados ao servidor...', 'ok');
                                }
                            } catch (e) { /* continua aguardando conexão estável */ }
                        }

                        // Servidor respondeu com sucesso ao health check
                        servidorOnline.value = true;

                        // Se mesmo assim ainda não possui token de autorização, não envia ao backend
                        if (!token.value) return;

                        // 1) exclusões feitas offline
                        for (const ex of await dbLocal.exclusoes.toArray()) {
                            const r = await api(`/pacientes/${ex.id}`, { method: 'DELETE' });
                            if (r.ok) await dbLocal.exclusoes.delete(ex.key);
                            else if (r.status === 409) {
                                await dbLocal.exclusoes.delete(ex.key);
                                avisar((await lerJSON(r)).erro || 'O servidor recusou a exclusão de um paciente.', 'erro');
                            }
                        }

                        // 2) pacientes pendentes (a marca só vira "sincronizado" se o registro não mudou durante o envio)
                        for (const p of await dbLocal.pacientes.where('sincronizado').equals(0).toArray()) {
                            const { sincronizado, atualizadoEm, ...dados } = p;
                            const r = await post('/pacientes', dados);
                            if (r.ok) await dbLocal.pacientes.where('id').equals(p.id).modify(reg => { if (reg.atualizadoEm === atualizadoEm) reg.sincronizado = 1; });
                        }

                        // 3) consultas pendentes
                        for (const c of await dbLocal.consultas.where('sincronizado').equals(0).toArray()) {
                            const { sincronizado, atualizadoEm, ...dados } = c;
                            const r = await post('/consultas', dados);
                            if (r.ok) await dbLocal.consultas.where('id').equals(c.id).modify(reg => { if (reg.atualizadoEm === atualizadoEm) reg.sincronizado = 1; });
                        }

                        // 4) traz o que há no servidor (sem sobrescrever alterações locais ainda não enviadas)
                        const rPac = await api('/pacientes');
                        const rCons = await api('/consultas');
                        if (rPac.ok && rCons.ok) {
                            const doServidorP = await rPac.json();
                            const doServidorC = await rCons.json();
                            await dbLocal.transaction('rw', dbLocal.pacientes, dbLocal.consultas, async () => {
                                const idsP = new Set(doServidorP.map(p => String(p.id)));
                                for (const p of doServidorP) {
                                    const local = (await dbLocal.pacientes.get(Number(p.id))) || (await dbLocal.pacientes.get(String(p.id)));
                                    if (local && local.sincronizado === 0) continue;
                                    await dbLocal.pacientes.put({ ...p, id: Number(p.id) || p.id, sincronizado: 1, atualizadoEm: local ? local.atualizadoEm : 0 });
                                }
                                for (const p of await dbLocal.pacientes.where('sincronizado').equals(1).toArray())
                                    if (!idsP.has(String(p.id))) await dbLocal.pacientes.delete(p.id);

                                const idsC = new Set(doServidorC.map(c => String(c.id)));
                                for (const c of doServidorC) {
                                    const local = (await dbLocal.consultas.get(Number(c.id))) || (await dbLocal.consultas.get(String(c.id)));
                                    if (local && local.sincronizado === 0) continue;
                                    await dbLocal.consultas.put({ ...c, id: Number(c.id) || c.id, pacienteId: Number(c.pacienteId) || c.pacienteId, dataConsulta: String(c.dataConsulta).slice(0, 10), sincronizado: 1, atualizadoEm: local ? local.atualizadoEm : 0 });
                                }
                                for (const c of await dbLocal.consultas.where('sincronizado').equals(1).toArray())
                                    if (!idsC.has(String(c.id))) await dbLocal.consultas.delete(c.id);
                            });
                        }
                    } catch (err) {
                        if (err.message !== 'sessao-expirada') servidorOnline.value = false;
                    } finally { sincronizando = false; }
                };

                // ---------- telas ----------
                const renderizar = async () => {
                    const hoje = dataLocalHoje();
                    hojeISO.value = hoje;
                    const [pacs, todas, exclusoes] = await Promise.all([dbLocal.pacientes.toArray(), dbLocal.consultas.toArray(), dbLocal.exclusoes.count()]);
                    pacs.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
                    listaPacientes.value = pacs;
                    listaConsultas.value = todas.filter(c => c.dataConsulta === dataFiltroAgenda.value).sort(porHorario);

                    const doDia = todas.filter(c => c.dataConsulta === hoje).sort(porHorario);
                    const ativas = doDia.filter(c => c.status !== 'Cancelado');
                    dashboard.value = {
                        totalConsultasHoje: ativas.length, novosPacientes: pacs.length, consultas: doDia,
                        naFila: ativas.filter(c => c.status === 'Em Espera').length,
                        atendidas: ativas.filter(c => c.status === 'Atendido').length
                    };

                    const resumo = {};
                    for (const c of todas) {
                        if (c.status === 'Cancelado') continue;
                        const r = resumo[c.pacienteId] || (resumo[c.pacienteId] = { ultima: '', proxima: '' });
                        if (c.dataConsulta >= hoje && c.status !== 'Atendido') { if (!r.proxima || c.dataConsulta < r.proxima) r.proxima = c.dataConsulta; }
                        else if (c.dataConsulta <= hoje && (!r.ultima || c.dataConsulta > r.ultima)) r.ultima = c.dataConsulta;
                    }
                    resumoConsultas.value = resumo;
                    pendentes.value = pacs.filter(p => p.sincronizado === 0).length + todas.filter(c => c.sincronizado === 0).length + exclusoes;
                };
                const carregarDashboard = async () => { await sincronizar(); await renderizar(); };

                const textoConsultaPaciente = (p) => {
                    const r = resumoConsultas.value[p.id];
                    if (r && r.proxima) return `Próxima: ${formatarData(r.proxima)}`;
                    if (r && r.ultima) return `Última: ${formatarData(r.ultima)}`;
                    return 'A agendar';
                };
                const formatarDataExibicao = formatarData;
                const formatarDataHora = (iso) => {
                    const d = new Date(iso);
                    return isNaN(d) ? '' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
                };

                const mudarTela = (view) => {
                    currentView.value = view;
                    if (view === 'dashboard') carregarDashboard();
                    else if (view === 'relatorios') carregarMetricas();
                    else renderizar();
                };

                // ---------- pacientes ----------
                const editarPaciente = (p) => {
                    formPaciente.value = { id: p.id, nome: p.nome, cpf: p.cpf || '', telefone: p.telefone || '', email: p.email || '', idade: p.idade != null ? p.idade : '', tipoSanguineo: p.tipoSanguineo || '' };
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                };
                const cancelarEdicaoPaciente = () => { formPaciente.value = { id: null, nome: '', cpf: '', telefone: '', email: '', idade: '', tipoSanguineo: '' }; };

                const salvarPaciente = async () => {
                    const f = formPaciente.value;
                    const nome = f.nome.trim();
                    if (!nome) return avisar('Informe o nome do paciente.', 'erro');
                    if (!cpfValido(f.cpf)) return avisar('CPF inválido. Confira os 11 dígitos.', 'erro');
                    if (!telefoneValido(f.telefone)) return avisar('Celular/WhatsApp inválido. Informe DDD + 8 ou 9 dígitos.', 'erro');
                    if (!emailValido(f.email)) return avisar('E-mail inválido. Confira o endereço informado.', 'erro');
                    const idade = (f.idade === '' || f.idade === null) ? null : Number(f.idade);
                    if (idade !== null && (!Number.isFinite(idade) || idade < 0 || idade > 130)) return avisar('Idade inválida.', 'erro');
                    const duplicado = listaPacientes.value.find(p => soDigitos(p.cpf) === soDigitos(f.cpf) && p.id !== f.id);
                    if (duplicado) return avisar(`Este CPF já está cadastrado para ${duplicado.nome}.`, 'erro');

                    const agora = Date.now();
                    const emailLimpo = String(f.email || '').trim().toLowerCase() || null;
                    const dados = { nome, cpf: mascararCPF(f.cpf), telefone: f.telefone.trim() ? mascararTelefone(f.telefone) : null, email: emailLimpo, idade, tipoSanguineo: f.tipoSanguineo || null };
                    if (f.id) {
                        await dbLocal.pacientes.update(f.id, { ...dados, sincronizado: 0, atualizadoEm: agora });
                        await dbLocal.consultas.where('pacienteId').equals(f.id).modify({ pacienteNome: nome, sincronizado: 0, atualizadoEm: agora });
                        if (pacienteSelecionado.value && pacienteSelecionado.value.id === f.id) pacienteSelecionado.value = await dbLocal.pacientes.get(f.id);
                        avisar('Cadastro atualizado.', 'ok');
                    } else {
                        await dbLocal.pacientes.put({ id: agora, ...dados, historico: JSON.stringify(lerHistorico('')), sincronizado: 0, atualizadoEm: agora });
                        avisar('Paciente cadastrado.', 'ok');
                    }
                    cancelarEdicaoPaciente();
                    await renderizar();
                    sincronizar().then(renderizar);
                };

                const excluirPaciente = async (p) => {
                    if (await dbLocal.consultas.where('pacienteId').equals(p.id).count() > 0)
                        return avisar('Este paciente possui consultas registradas e não pode ser excluído (o prontuário deve ser preservado).', 'erro');
                    if (!confirm(`Excluir o cadastro de ${p.nome}? Esta ação não pode ser desfeita.`)) return;
                    await dbLocal.pacientes.delete(p.id);
                    await dbLocal.exclusoes.add({ id: p.id });
                    if (pacienteSelecionado.value && pacienteSelecionado.value.id === p.id) pacienteSelecionado.value = null;
                    avisar('Cadastro excluído.', 'ok');
                    await renderizar();
                    sincronizar().then(renderizar);
                };

                // ---------- consultas ----------
                const salvarConsulta = async () => {
                    const f = formConsulta.value;
                    if (!f.pacienteId || !f.dataConsulta || !f.horario) return avisar('Selecione paciente, data e horário.', 'erro');
                    if (f.dataConsulta < dataLocalHoje()) return avisar('Não é possível agendar em uma data passada.', 'erro');
                    const paciente = await dbLocal.pacientes.get(Number(f.pacienteId));
                    if (!paciente) return avisar('Paciente não encontrado.', 'erro');

                    const doDia = (await dbLocal.consultas.where('dataConsulta').equals(f.dataConsulta).toArray()).filter(c => c.status !== 'Cancelado' && c.horario === f.horario);
                    if (doDia.some(c => c.pacienteId === paciente.id)) return avisar('Este paciente já tem consulta neste horário.', 'erro');
                    if (doDia.some(c => c.especialidade === f.especialidade)) return avisar(`Já existe consulta de ${f.especialidade} neste horário. Escolha outro.`, 'erro');

                    const agora = Date.now();
                    const novaConsulta = {
                        id: agora, pacienteId: paciente.id, pacienteNome: paciente.nome, horario: f.horario, dataConsulta: f.dataConsulta,
                        especialidade: f.especialidade, tipoAgendamento: f.tipoAgendamento, status: 'Agendado', sincronizado: 0, atualizadoEm: agora
                    };
                    await dbLocal.consultas.put(novaConsulta);
                    const canalEscolhido = f.canalNotificacao || 'nenhum';
                    formConsulta.value = { ...novoFormConsulta(), dataConsulta: f.dataConsulta };
                    dataFiltroAgenda.value = f.dataConsulta;
                    avisar('Consulta agendada.', 'ok');
                    await renderizar();
                    await sincronizar();
                    await renderizar();

                    if (canalEscolhido !== 'nenhum') {
                        const querWA = canalEscolhido === 'whatsapp' || canalEscolhido === 'ambos';
                        const querEmail = canalEscolhido === 'email' || canalEscolhido === 'ambos';
                        const temWA = Boolean(paciente.telefone);
                        const temEmail = Boolean(paciente.email);
                        let canalFinal = canalEscolhido;
                        if (canalEscolhido === 'ambos') {
                            if (temWA && !temEmail) canalFinal = 'whatsapp';
                            else if (!temWA && temEmail) canalFinal = 'email';
                            else if (!temWA && !temEmail) canalFinal = '';
                        } else if ((querWA && !temWA) || (querEmail && !temEmail)) {
                            canalFinal = '';
                        }

                        if (!servidorOnline.value) {
                            avisar('Consulta salva offline. Conecte ao servidor para enviar a notificação.', 'info');
                        } else if (!canalFinal) {
                            avisar('Consulta agendada, mas o paciente não possui WhatsApp/E-mail cadastrado para o canal escolhido.', 'info');
                        } else {
                            await enviarNotificacaoConsulta({
                                consultaId: novaConsulta.id,
                                pacienteId: paciente.id,
                                pacienteNome: paciente.nome,
                                canal: canalFinal,
                                telefone: paciente.telefone || '',
                                email: paciente.email || '',
                                dataConsulta: novaConsulta.dataConsulta,
                                horario: novaConsulta.horario,
                                especialidade: novaConsulta.especialidade,
                                tipoAgendamento: novaConsulta.tipoAgendamento
                            });
                        }
                    }
                };

                const mudarStatus = async (id, novoStatus) => {
                    if (!novoStatus) return;
                    if (novoStatus === 'Cancelado' && !confirm('Cancelar esta consulta?')) return;
                    await dbLocal.consultas.update(id, { status: novoStatus, sincronizado: 0, atualizadoEm: Date.now() });
                    await renderizar();
                    sincronizar().then(renderizar);
                };

                const obterClasseStatus = (status) => ({
                    'Agendado': 'bg-blue-50 text-blue-700 border border-blue-200',
                    'Em Espera': 'bg-amber-50 text-amber-700 border border-amber-200',
                    'Em Atendimento': 'bg-purple-50 text-purple-700 border border-purple-200',
                    'Atendido': 'bg-emerald-50 text-emerald-700 border border-emerald-200',
                    'Cancelado': 'bg-rose-50 text-rose-700 border border-rose-200'
                }[status] || 'bg-slate-50 text-slate-600 border border-slate-200');

                // ---------- Notificações (E-mail e WhatsApp) ----------
                const textoPadraoNotificacao = ({ pacienteNome, dataConsulta, horario, especialidade, tipoAgendamento }) => {
                    const primeiroNome = String(pacienteNome || 'Paciente').trim().split(/\s+/)[0];
                    const detalhe = [especialidade, tipoAgendamento].filter(Boolean).join(' - ');
                    const desc = detalhe ? ` (${detalhe})` : '';
                    return `Clínica Garden Mansur: Olá, ${primeiroNome}! Sua consulta${desc} está agendada para ${formatarData(dataConsulta)} às ${horario}. Em caso de imprevisto, avise-nos.`;
                };

                const assuntoPadraoEmail = ({ dataConsulta, horario, especialidade }) => {
                    const esp = especialidade ? ` (${especialidade})` : '';
                    return `Confirmação de Consulta${esp} — ${formatarData(dataConsulta)} às ${horario} | Clínica Garden Mansur`;
                };

                const enviarNotificacaoConsulta = async (payload) => {
                    try {
                        const res = await post('/notificacoes/consulta', payload, { timeoutMs: 25000 });
                        const dados = await lerJSON(res);
                        if (!res.ok) {
                            avisar(dados.erro || 'Não foi possível enviar a notificação.', 'erro');
                            return false;
                        }
                        if (payload.consultaId) {
                            await dbLocal.consultas.update(payload.consultaId, { notificacaoStatus: dados.notificacaoStatus || 'Enviado' });
                            if (payload.pacienteId) {
                                const pac = await dbLocal.pacientes.get(payload.pacienteId);
                                if (pac) {
                                    const patch = {};
                                    if (payload.telefone && !pac.telefone) patch.telefone = payload.telefone;
                                    if (payload.email && !pac.email) patch.email = payload.email;
                                    if (Object.keys(patch).length > 0) await dbLocal.pacientes.update(payload.pacienteId, patch);
                                }
                            }
                            await renderizar();
                        }
                        if (dados.parcial && dados.erros?.length) {
                            avisar(`Enviado parcialmente (${dados.erros.join('; ')}).`, 'info');
                        } else if (dados.todosSimulados) {
                            avisar(`Notificação registrada em modo simulação (${dados.notificacaoStatus}).`, 'ok');
                        } else if (dados.algumSimulado) {
                            avisar(`Processado: ${dados.notificacaoStatus}.`, 'ok');
                        } else {
                            avisar(`Notificação enviada (${dados.notificacaoStatus})!`, 'ok');
                        }
                        return true;
                    } catch (err) {
                        if (err.message !== 'sessao-expirada') avisar('Erro de comunicação ao enviar a notificação.', 'erro');
                        return false;
                    }
                };

                const abrirModalNotificacao = async (consulta) => {
                    const pac = await dbLocal.pacientes.get(consulta.pacienteId);
                    const tel = pac && pac.telefone ? pac.telefone : '';
                    const email = pac && pac.email ? pac.email : '';
                    const canalInicial = (tel && email) ? 'ambos' : (email && !tel ? 'email' : 'whatsapp');
                    modalNotificacao.value = {
                        aberto: true,
                        consultaId: consulta.id,
                        pacienteId: consulta.pacienteId,
                        pacienteNome: consulta.pacienteNome,
                        canal: canalInicial,
                        telefone: tel,
                        email,
                        dataConsulta: consulta.dataConsulta,
                        horario: consulta.horario,
                        especialidade: consulta.especialidade,
                        tipoAgendamento: consulta.tipoAgendamento,
                        assunto: assuntoPadraoEmail(consulta),
                        mensagem: textoPadraoNotificacao(consulta)
                    };
                };

                const fecharModalNotificacao = () => { modalNotificacao.value.aberto = false; };

                const confirmarEnvioNotificacao = async () => {
                    if (!servidorOnline.value) return avisar('O envio de notificações precisa de conexão com o servidor.', 'erro');
                    const m = modalNotificacao.value;
                    const querWA = m.canal === 'whatsapp' || m.canal === 'ambos';
                    const querEmail = m.canal === 'email' || m.canal === 'ambos';

                    if (querWA && (!m.telefone.trim() || !telefoneValido(m.telefone))) {
                        return avisar('Informe um celular/WhatsApp válido com DDD (ex.: (11) 99999-9999).', 'erro');
                    }
                    if (querEmail && (!m.email.trim() || !emailValido(m.email))) {
                        return avisar('Informe um endereço de e-mail válido.', 'erro');
                    }
                    if (!m.mensagem.trim()) return avisar('Escreva a mensagem da notificação.', 'erro');

                    enviandoNotificacao.value = true;
                    try {
                        await sincronizar();
                        const ok = await enviarNotificacaoConsulta({
                            consultaId: m.consultaId,
                            pacienteId: m.pacienteId,
                            pacienteNome: m.pacienteNome,
                            canal: m.canal,
                            telefone: querWA ? m.telefone.trim() : '',
                            email: querEmail ? m.email.trim().toLowerCase() : '',
                            dataConsulta: m.dataConsulta,
                            horario: m.horario,
                            especialidade: m.especialidade,
                            tipoAgendamento: m.tipoAgendamento,
                            assuntoCustomizado: querEmail ? m.assunto.trim() : '',
                            mensagemCustomizada: m.mensagem.trim()
                        });
                        if (ok) fecharModalNotificacao();
                    } finally { enviandoNotificacao.value = false; }
                };

                const carregarHistoricoNotificacoes = async () => {
                    if (!servidorOnline.value) return avisar('Conecte-se ao servidor para ver o histórico de notificações.', 'erro');
                    try {
                        const res = await api('/notificacoes/logs');
                        const dados = await lerJSON(res);
                        if (!res.ok) return avisar(dados.erro || 'Não foi possível carregar o histórico de notificações.', 'erro');
                        provedoresNotificacao.value = dados.provedores || { email: 'auto', whatsapp: 'auto' };
                        historicoNotificacoes.value = Array.isArray(dados.logs) ? dados.logs : [];
                        mostrarHistoricoNotificacoes.value = true;
                    } catch (err) {
                        if (err.message !== 'sessao-expirada') avisar('Erro ao buscar histórico de notificações.', 'erro');
                    }
                };

                // ---------- prontuário ----------
                const abrirProntuario = (paciente) => {
                    pacienteSelecionado.value = paciente;
                    sugestaoIAResultado.value = null;
                    const d = lerHistorico(paciente.historico);
                    prontuarioAtivo.value = { sintomas: d.sintomas, evolucao: d.evolucao, alergias: d.alergias, medicamentos: d.medicamentos, historicoFamiliar: d.historicoFamiliar, receita: d.receita };
                    currentView.value = 'prontuario';
                    renderizar();
                };
                const abrirProntuarioPorId = async (id) => {
                    const p = await dbLocal.pacientes.get(id);
                    if (p) abrirProntuario(p); else avisar('Paciente não encontrado.', 'erro');
                };
                const selecionarPacientePorBusca = (paciente) => { buscaPacienteProntuario.value = ''; abrirProntuario(paciente); };

                const novaEvolucao = () => {
                    prontuarioAtivo.value = { ...prontuarioAtivo.value, sintomas: '', evolucao: '', receita: '' };
                    sugestaoIAResultado.value = null;
                };

                const atualizarProntuario = async () => {
                    const p = pacienteSelecionado.value;
                    if (!p) return;
                    const f = prontuarioAtivo.value;
                    const registros = [...lerHistorico(p.historico).registros];
                    const ultimo = registros[registros.length - 1];
                    const temConteudo = f.sintomas.trim() || f.evolucao.trim() || f.receita.trim();
                    const repetido = ultimo && ultimo.sintomas === f.sintomas && ultimo.evolucao === f.evolucao && ultimo.receita === f.receita;
                    if (temConteudo && !repetido)
                        registros.push({ id: Date.now(), data: new Date().toISOString(), sintomas: f.sintomas, evolucao: f.evolucao, receita: f.receita, autor: usuarioLogado.value });

                    const historico = JSON.stringify({ sintomas: f.sintomas, evolucao: f.evolucao, alergias: f.alergias, medicamentos: f.medicamentos, historicoFamiliar: f.historicoFamiliar, receita: f.receita, registros });
                    await dbLocal.pacientes.update(p.id, { historico, sincronizado: 0, atualizadoEm: Date.now() });
                    pacienteSelecionado.value = await dbLocal.pacientes.get(p.id);
                    avisar('Prontuário salvo.', 'ok');
                    await renderizar();
                    sincronizar().then(renderizar);
                };

                const solicitarSugestaoIA = async () => {
                    if (!servidorOnline.value) return avisar('A IA precisa de conexão com o servidor da clínica.', 'erro');
                    const f = prontuarioAtivo.value;
                    if (!f.sintomas || !f.sintomas.trim()) return avisar('Informe os sintomas antes de solicitar a análise.', 'erro');
                    carregandoIA.value = true;
                    sugestaoIAResultado.value = null;
                    try {
                        const res = await post('/ia/sugestao', {
                            sintomas: f.sintomas, evolucao: f.evolucao, alergias: f.alergias, medicamentos: f.medicamentos,
                            historicoFamiliar: f.historicoFamiliar, idade: pacienteSelecionado.value ? pacienteSelecionado.value.idade : null
                        }, { timeoutMs: 180000 });
                        const dados = await lerJSON(res);
                        if (res.ok) sugestaoIAResultado.value = dados;
                        else avisar(dados.erro || 'Falha ao gerar a sugestão.', 'erro');
                    } catch (err) {
                        if (err.name === 'TimeoutError' || err.name === 'AbortError') avisar('A análise da IA demorou mais que o esperado. Tente novamente.', 'erro');
                        else if (err.message !== 'sessao-expirada') avisar('Instabilidade na comunicação com o servidor.', 'erro');
                    } finally { carregandoIA.value = false; }
                };

                const copiarCondutaParaReceita = () => {
                    if (!sugestaoIAResultado.value) return;
                    const bloco = `[Sugestão IA - revisar antes de prescrever]\n${sugestaoIAResultado.value.medicamentos}`;
                    prontuarioAtivo.value.receita = (prontuarioAtivo.value.receita ? prontuarioAtivo.value.receita + '\n\n' : '') + bloco;
                    avisar('Conduta copiada para a prescrição. Revise antes de salvar.');
                };

                // ---------- PDFs ----------
                const exportarReceitaPDF = () => {
                    const p = pacienteSelecionado.value;
                    if (!p || !prontuarioAtivo.value.receita.trim()) return avisar('Escreva a receita antes de gerar o PDF.', 'erro');
                    const { jsPDF } = window.jspdf;
                    const doc = new jsPDF();
                    const larg = doc.internal.pageSize.getWidth();
                    doc.setFontSize(16); doc.text('Clínica Garden Mansur', larg / 2, 20, { align: 'center' });
                    doc.setFontSize(11); doc.text('RECEITUÁRIO MÉDICO', larg / 2, 28, { align: 'center' });
                    doc.line(14, 32, larg - 14, 32);
                    doc.text(`Paciente: ${p.nome}`, 14, 42);
                    doc.text(`CPF: ${p.cpf || '—'}     Idade: ${p.idade != null ? p.idade + ' anos' : '—'}`, 14, 49);
                    doc.text(`Data: ${formatarData(dataLocalHoje())}`, 14, 56);

                    const linhas = doc.splitTextToSize(prontuarioAtivo.value.receita, larg - 28);
                    const porPagina = 40;
                    let y = 70;
                    for (let i = 0; i < linhas.length; i += porPagina) {
                        if (i > 0) { doc.addPage(); y = 20; }
                        const trecho = linhas.slice(i, i + porPagina);
                        doc.text(trecho, 14, y);
                        y += trecho.length * 4.8;
                    }
                    y += 30;
                    if (y > 275) { doc.addPage(); y = 40; }
                    doc.line(larg / 2 - 40, y, larg / 2 + 40, y);
                    doc.setFontSize(9); doc.text('Assinatura e carimbo (CRM)', larg / 2, y + 5, { align: 'center' });
                    doc.save(`receita-${p.nome.replace(/\s+/g, '_')}.pdf`);
                };

                const consultasDoPeriodo = async () =>
                    (await dbLocal.consultas.toArray())
                        .filter(c => (!relInicio.value || c.dataConsulta >= relInicio.value) && (!relFim.value || c.dataConsulta <= relFim.value))
                        .sort((a, b) => a.dataConsulta.localeCompare(b.dataConsulta) || porHorario(a, b));

                const exportarConsultasPDF = async () => {
                    try {
                        const todas = await consultasDoPeriodo();
                        if (todas.length === 0) return avisar('Não há consultas no período selecionado.', 'erro');
                        const { jsPDF } = window.jspdf;
                        const doc = new jsPDF();
                        doc.setFontSize(14); doc.text('Clínica Garden Mansur — Relatório de Agendamentos', 14, 18);
                        doc.setFontSize(9);
                        const periodo = (relInicio.value || relFim.value) ? `Período: ${formatarData(relInicio.value) || 'início'} a ${formatarData(relFim.value) || 'hoje'}` : 'Período: todos os registros';
                        doc.text(`${periodo}   |   Emitido em ${formatarData(dataLocalHoje())}   |   ${todas.length} consulta(s)`, 14, 25);
                        doc.autoTable({
                            startY: 30, styles: { fontSize: 9 }, headStyles: { fillColor: [18, 128, 127] },
                            head: [['Data', 'Horário', 'Paciente', 'Especialidade', 'Tipo', 'Status']],
                            body: todas.map(c => [formatarData(c.dataConsulta), c.horario, c.pacienteNome, c.especialidade, c.tipoAgendamento, c.status])
                        });
                        doc.save('relatorio-agendamentos.pdf');
                    } catch (err) { avisar('Erro ao gerar o PDF.', 'erro'); }
                };

                // ---------- relatórios ----------
                const graficos = {};
                const desenharGrafico = (id, config) => {
                    if (graficos[id]) { graficos[id].destroy(); delete graficos[id]; }
                    const el = document.getElementById(id);
                    if (el && window.Chart) graficos[id] = new Chart(el, config);
                };

                const carregarMetricas = async () => {
                    const todas = await consultasDoPeriodo();
                    const validas = todas.filter(c => c.status !== 'Cancelado');
                    const contar = (lista, chave) => { const m = {}; lista.forEach(c => { const k = chave(c); m[k] = (m[k] || 0) + 1; }); return m; };

                    const porEspec = contar(validas, c => c.especialidade);
                    const porMes = contar(validas, c => c.dataConsulta.slice(0, 7));
                    const porStatus = contar(todas, c => c.status);

                    metricas.value = {
                        especialidades: Object.keys(porEspec).map(k => ({ especialidade: k, total: porEspec[k] })).sort((a, b) => b.total - a.total),
                        mensal: Object.keys(porMes).sort().map(k => ({ mes: `${k.slice(5)}/${k.slice(0, 4)}`, total: porMes[k] })),
                        status: statusOpcoes.filter(s => porStatus[s]).map(s => ({ status: s, total: porStatus[s] }))
                    };

                    await nextTick();
                    const opcoes = { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } };
                    desenharGrafico('graficoEspecialidades', { type: 'bar', data: { labels: metricas.value.especialidades.map(e => e.especialidade), datasets: [{ data: metricas.value.especialidades.map(e => e.total), backgroundColor: '#20b2aa', borderRadius: 6 }] }, options: opcoes });
                    desenharGrafico('graficoMensal', { type: 'bar', data: { labels: metricas.value.mensal.map(m => m.mes), datasets: [{ data: metricas.value.mensal.map(m => m.total), backgroundColor: '#12807f', borderRadius: 6 }] }, options: opcoes });
                };

                // ---------- ciclo de vida ----------
                onMounted(async () => {
                    if (isAuthenticated.value) await carregarDashboard();
                    setInterval(async () => {
                        if (!isAuthenticated.value || document.hidden) return;
                        await sincronizar();
                        await renderizar();
                    }, 10000);
                    window.addEventListener('online', () => sincronizar().then(renderizar));
                });

                return {
                    toasts, isAuthenticated, authView, formAuth, processandoAuth, perguntaRecuperacao, trocarAuth,
                    efetuarLogin, efetuarCadastro, buscarPerguntaRecuperacao, efetuarRecuperacao, logout, usuarioLogado,
                    currentView, menu, mudarTela, servidorOnline, pendentes, hojeISO,
                    dashboard, listaPacientes, listaConsultas, pacienteSelecionado, metricas,
                    statusOpcoes, tiposSanguineos, especialidades,
                    formPaciente, mascararCPF, mascararTelefone, salvarPaciente, editarPaciente, cancelarEdicaoPaciente, excluirPaciente,
                    buscaPaciente, pacientesVisiveis, textoConsultaPaciente,
                    formConsulta, pacienteSelecionadoAgenda, linkWhatsAppModal, salvarConsulta, mudarStatus, obterClasseStatus, dataFiltroAgenda, renderizar, formatarDataExibicao,
                    modalNotificacao, enviandoNotificacao, mostrarHistoricoNotificacoes, historicoNotificacoes, provedoresNotificacao, abrirModalNotificacao, fecharModalNotificacao, confirmarEnvioNotificacao, carregarHistoricoNotificacoes,
                    buscaPacienteProntuario, pacientesFiltrados, selecionarPacientePorBusca, abrirProntuario, abrirProntuarioPorId,
                    prontuarioAtivo, atualizarProntuario, novaEvolucao, registrosPaciente, formatarDataHora,
                    carregandoIA, sugestaoIAResultado, solicitarSugestaoIA, copiarCondutaParaReceita, exportarReceitaPDF,
                    relInicio, relFim, carregarMetricas, exportarConsultasPDF
                };
            }
        }).mount('#app');

        if ('serviceWorker' in navigator) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('./sw.js').catch(err => console.error('PWA Error:', err));
            });
        }
