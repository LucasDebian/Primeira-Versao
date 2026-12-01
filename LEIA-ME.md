# Clínica Garden Mansur

Sistema de gestão clínica (PWA) — Vue + Tailwind no navegador, Express + MySQL no servidor,
IndexedDB para funcionar offline e sincronizar depois.

## Estrutura do Projeto

O código-fonte foi organizado e modularizado por responsabilidades:

```text
clinica-garden-mansur/
├── public/                       # Arquivos estáticos servidos ao cliente (Front-end PWA)
│   ├── index.html                # Estrutura visual HTML
│   ├── script.js                 # Lógica Vue 3, IndexedDB (Dexie) e regras de front-end
│   ├── sw.js                     # Service Worker PWA (cache offline)
│   ├── manifest.json             # Manifesto PWA
│   └── icone*.png                # Ícones da aplicação
│
├── src/                          # Código-fonte do Back-end (Express)
│   ├── app.js                    # Configuração da aplicação Express, CORS e arquivos estáticos
│   ├── config/
│   │   ├── env.js                # Carregamento e leitura das variáveis de ambiente (.env)
│   │   └── database.js           # Conexão com MySQL e migração automática de tabelas
│   ├── controllers/              # Lógica de negócio e manipulação dos dados
│   │   ├── auth.controller.js
│   │   ├── consultas.controller.js
│   │   ├── dashboard.controller.js
│   │   ├── ia.controller.js
│   │   ├── pacientes.controller.js
│   │   └── relatorios.controller.js
│   ├── middlewares/              # Interceptadores de requisições
│   │   ├── auth.middleware.js    # Validação de sessão/token JWT
│   │   ├── error.middleware.js   # Tratamento central de erros
│   │   └── rateLimit.middleware.js # Proteção contra força bruta (login/recuperação)
│   ├── routes/                   # Definição e divisão de rotas da API
│   │   ├── index.js              # Roteador principal (/api/*)
│   │   ├── auth.routes.js        # /api/auth
│   │   ├── consultas.routes.js   # /api/consultas
│   │   ├── dashboard.routes.js   # /api/dashboard
│   │   ├── ia.routes.js          # /api/ia
│   │   ├── pacientes.routes.js   # /api/pacientes
│   │   ├── prontuarios.routes.js # /api/prontuarios
│   │   └── relatorios.routes.js  # /api/relatorios
│   └── utils/                    # Utilitários compartilhados
│       ├── asyncHandler.js       # Wrapper para tratamento de rotas assíncronas
│       └── security.js           # Criptografia scrypt, geração e validação de tokens
│
├── .env                          # Variáveis de ambiente e credenciais
├── package.json
├── server.js                     # Ponto de entrada do servidor
└── iniciar.bat                   # Atalho de inicialização rápida no Windows
```

## Como rodar
1. Extraia o ZIP em uma pasta e abra essa pasta no VS Code.
2. Abra o arquivo `.env` e confira `DB_PASSWORD` (senha do seu MySQL). O `JWT_SECRET` e o `CODIGO_CONVITE` já vêm preenchidos.
3. No terminal do VS Code: `npm install`
4. `npm start` (no Windows, também dá para dar duplo clique em `iniciar.bat`)
5. Abra **http://localhost:4000** (não abra o `index.html` com duplo clique: o PWA e o login precisam do servidor).

Requisitos: Node.js 18 ou mais novo e o MySQL ligado. O banco `clinica_garden_mansur` deve existir
(`CREATE DATABASE clinica_garden_mansur;`); as tabelas o servidor cria sozinho.

Na primeira inicialização o servidor cria as tabelas que faltarem e ajusta colunas antigas
(ids para BIGINT, `historico` para LONGTEXT, `tipoSanguineo`, `perfil`).

## Contas
- A primeira conta criada vira **administradora**. Em bancos que já têm usuários, o mais antigo é promovido.
- Depois disso, criar conta exige o `CODIGO_CONVITE` que está no `.env`.
- Senhas antigas (texto puro) são convertidas para hash automaticamente no próximo login.

## IA (Apoio à Decisão Clínica)
O sistema utiliza a API da NVIDIA com o modelo **nvidia/nemotron-3.5-super-vl-120b-a12b** (`https://integrate.api.nvidia.com/v1`) e contingência automática para outros modelos Nemotron ativos.
A chave `NVIDIA_API_KEY` já está configurada no `.env`.
A sugestão serve como apoio à decisão médica: cabe sempre ao médico revisar hipóteses, alertas e doses antes de prescrever.

## Instalar no celular/computador
Acesse pelo navegador e use "Instalar app". Em rede local, use HTTPS ou `localhost` (exigência dos navegadores para PWA).
