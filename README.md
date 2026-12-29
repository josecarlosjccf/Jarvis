# J.A.R.V.I.S. — Assistente Pessoal de Voz

Assistente pessoal de voz em tempo real inspirado no J.A.R.V.I.S., com interface HUD futurista em Liquid Glass neon, controle do sistema operacional, clima em tempo real, timers persistentes e geração de documentos PDF/DOCX.

**Multiplataforma:** Windows e Linux (qualquer distribuição).
**Portátil:** nenhum caminho fixo, nenhuma dependência de OneDrive ou pastas pessoais — tudo resolvido dinamicamente via `process.platform`, `os.homedir()`, variáveis de ambiente e utilitários do sistema.

---

## Funcionalidades

### Voz e IA (arquitetura híbrida)
- **Gemini Live/API** como provedor principal (voz em tempo real).
- **Fallback silencioso** para Groq e Hugging Face quando o Gemini está indisponível.
- Tool Calling registrado em todos os provedores + detecção de intenção no backend (`intentService.js`) como rede de segurança.
- Imersão: o assistente nunca revela qual modelo está em uso.

### Controle do sistema (Windows e Linux)
- **Abrir sites** — sempre no **Brave** (Windows: detecta via `ProgramFiles`/`LOCALAPPDATA`; Linux: `brave-browser`, `brave`, Flatpak, Snap).
- **Abrir aplicativos** — mapeamento de apelidos em `JARVIS_Server/config/appsConfig.js` (VS Code, Bloco de Notas, Calculadora, Explorador, Terminal etc.).
- **Print / captura de tela** — salva `.png` com data/hora na pasta Imagens do usuário (`JARVIS_Print_AAAA-MM-DD_HH-MM-SS.png`).
- **Status da bateria** — porcentagem e se está na tomada/carregando.
- **Área de transferência** — ler e copiar textos.
- **Bloquear tela** — somente quando pedido explicitamente.

### Clima em tempo real
- API gratuita **Open-Meteo** (sem chave de API), com geocodificação em português e cache de 10 minutos.
- Widget flutuante translúcido no HUD com cidade, ícone, temperatura, sensação térmica, umidade, chance de chuva e previsão dos próximos dias. Fecha com `X` e some suavemente.

### Timers persistentes
- Timers reais em segundos/minutos/horas, salvos em `JARVIS_Server/timers/timers.json` (sobrevivem a reinício do servidor).
- Alerta visual neon + som suave + aviso por voz ao zerar.
- Listar e cancelar timers por voz ou pela API.

### Documentos
- `JARVIS_Workspace/` para tudo que o assistente criar a pedido.
- Formatos: `.txt`, `.md`, `.csv`, `.json`, `.html`, **`.pdf`** (pdfkit) e **`.docx`** (docx) com título, data/hora, formatação e listas.
- A lista do painel lateral atualiza imediatamente.

### Interface (Liquid Glass neon — tema Orquídea)
- Fundo abissal roxo-preto com **aurora neon animada**, grade holográfica, vinheta e orbes de luz flutuantes.
- **Deriva de cor contínua:** violeta → fúcsia → magenta em ciclo de ~40s em toda a UI (via `@property` + variáveis RGB animadas).
- Cards com `backdrop-filter: blur(24px)`, bordas de 1px translúcidas e reflexo especular que varre os painéis.
- **Núcleo wireframe 3D:** icosaedro + octaedro contra-rotativos + emblema hexagonal central, tudo reativo ao áudio (canvas 2D com projeção 3D real).
- Estados com cores próprias: pronto=violeta, ouvindo=esmeralda, pensando=âmbar, consultando=cyan, falando=rosa.
- **Legendas fixas em 2 linhas:** última fala do usuário (`VOCÊ`) e última resposta do J.A.R.V.I.S., sempre visíveis e substituídas a cada novo turno — sem esticar a página.
- Transcrição forçada em **pt-BR** (`languageCodes`) para melhor reconhecimento de nomes próprios; captura de áudio em 16kHz nativo (resample de alta qualidade do navegador).
- Widgets: relógio BRT, clima (canto superior esquerdo, fixo), alerta de timer e indicadores CPU/GPU/RAM.

---

## Estrutura do projeto (MVC)

```
Assistente pessoal/
├── server.js                  # Bootstrap: Express + WebSocket + sessionHub
├── package.json
├── .env                       # Chaves de API (NUNCA commitar)
├── .env.example
├── Iniciar_JARVIS.bat         # Atalho Windows
├── Iniciar_JARVIS.sh          # Atalho Linux
├── JARVIS_Server/             # Dados e configurações internas (ignorado no git)
│   ├── config/
│   │   └── appsConfig.js      # Mapeamento de apps, sites e caminhos do Brave (Win/Linux)
│   ├── memory/                # Memória persistente do assistente
│   ├── timers/timers.json     # Timers ativos persistidos
│   └── logs/
├── JARVIS_Workspace/          # Documentos gerados a pedido (ignorado no git)
├── public/                    # View
│   ├── index.html
│   └── css/ js/
└── src/
    ├── config/
    │   ├── env.js             # Carrega .env e resolve caminhos
    │   └── jarvisPrompt.js    # System prompt unificado + TOOL_SPECS
    ├── models/                # Regras de dados, persistência, APIs externas
    │   ├── documentModel.js   # PDF/DOCX/TXT/MD/CSV/JSON/HTML
    │   ├── hardwareModel.js
    │   ├── memoryModel.js
    │   ├── systemControlModel.js  # apps, sites/Brave, print, bateria, clipboard, lock
    │   ├── timerModel.js      # timers persistentes
    │   ├── weatherModel.js    # Open-Meteo + cache
    │   └── workspaceModel.js
    ├── controllers/           # Orquestração (rotas/WS/tool calling → models)
    │   ├── documentController.js
    │   ├── jarvisSocketController.js
    │   ├── systemController.js
    │   ├── timerController.js
    │   ├── toolController.js  # Dispatcher único de tools
    │   └── weatherController.js
    ├── routes/
    │   ├── apiRoutes.js       # /api/info, /api/timers, /api/download, /api/tools/*
    │   └── uploadRoutes.js    # Upload/análise de arquivos
    └── services/
        ├── aiRouterService.js     # Gemini → Groq → Hugging Face
        ├── fileAnalyzerService.js
        ├── intentService.js       # Detecção de intenção (fallback)
        ├── sessionHub.js          # Broadcast de eventos via WebSocket
        ├── timeSyncService.js
        └── webSearchService.js
```

---

## Instalação e execução

### Pré-requisitos (ambos os sistemas)
- **Node.js 18+** (recomendado 20+)
- Navegador **Brave** instalado (para abrir sites por voz; se ausente, sites caem no navegador padrão via `xdg-open`/`start brave`)
- Chaves de API no `.env` (veja `.env.example`) — pelo menos uma para o Gemini; Groq/Hugging Face são opcionais e servem de fallback

### Windows
```bat
:: 1. Clone ou copie o projeto para qualquer pasta
:: 2. Instale as dependências
npm install

:: 3. Configure o .env
copy .env.example .env
:: edite .env com suas chaves

:: 4. Execute
npm start
:: ou dê dois cliques em Iniciar_JARVIS.bat
```
Abra `http://localhost:3000` no navegador.

### Linux
```bash
# 1. Pré-requisitos do sistema
sudo apt update   # Debian/Ubuntu — ajuste para sua distro
sudo apt install -y nodejs npm git curl

# Pacotes opcionais (melhoram print, clipboard e bloqueio de tela):
sudo apt install -y wl-clipboard xclip scrot upower
# Wayland/GNOME também aceita: grim, gnome-screenshot

# 2. Instale o projeto
cd "Assistente pessoal"
npm install

# 3. Configure o .env
cp .env.example .env
nano .env   # adicione suas chaves

# 4. Execute
npm start
# ou: ./Iniciar_JARVIS.sh   (depois de: chmod +x Iniciar_JARVIS.sh)
```
Abra `http://localhost:3000` no navegador.

> **Dica:** em distros baseadas em Arch/Fedora use o gerenciador nativo (`pacman`, `dnf`) — os nomes dos pacotes são equivalentes. Todos os comandos de sistema têm detecção automática com fallbacks; se uma ferramenta opcional não existir, o assistente avisa e segue funcionando.

---

## Configuração

### `.env`
```
GEMINI_API_KEY=...        # provedor principal
GROQ_API_KEY=...          # fallback
HF_TOKEN=...              # fallback (opcional)
PORT=3000
```

### Adicionar sites/aplicativos
Edite `JARVIS_Server/config/appsConfig.js`:
- `SITES` — apelidos → URLs (sempre abrem no Brave)
- `APPS` — apelidos → comandos Windows (`win`) e Linux (`linux`)

Exemplo:
```js
{ id: 'meuapp', aliases: ['meu app'],
  win: ['start', '""', 'C:\\...\\app.exe'],
  linux: ['meuapp'] }
```

---

## Segurança

- **Nenhuma chave de API está hardcoded** no código — tudo via `process.env`/`.env`.
- `.env`, `JARVIS_Server/` (memória, logs, timers, chaves internas) e `JARVIS_Workspace/` estão no `.gitignore` e nunca devem ser commitados.
- `appsConfig.js` é versionado (não contém segredos) — é o único arquivo de `JARVIS_Server/` permitido no git.
- Não salve atalhos, scripts ou listas de apps dentro de `JARVIS_Workspace/` — esse diretório é exclusivo para documentos gerados.

---

## API REST (uso interno / testes)

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/info` | Status do servidor e sistema |
| GET | `/api/timers` | Lista timers ativos |
| POST | `/api/tools/execute` | Executa uma tool (`{name, args}`) |
| GET | `/api/download?path=...` | Baixa arquivo do Workspace |
| POST | `/api/upload` | Upload de arquivo para análise |
| WS | `/` | Canal de voz/sessão em tempo real |

---

## Notas

- O servidor antigo na porta 3000 pode conflitar — encerre processos `node` anteriores antes de subir a nova versão.
- Timers persistem em `JARVIS_Server/timers/timers.json`.
- Logs em `JARVIS_Server/logs/`.
