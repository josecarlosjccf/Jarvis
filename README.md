# 🤖 J.A.R.V.I.S. — Assistente Pessoal de Voz

Assistente pessoal de voz em tempo real inspirado no J.A.R.V.I.S., com interface HUD futurista em **Liquid Glass neon**, controle completo do sistema operacional, clima em tempo real, timers integrados ao Relógio do sistema e geração de documentos PDF/DOCX.

* 💻 **Multiplataforma:** Windows e Linux (qualquer distribuição).
* 🎒 **Portátil:** nenhum caminho fixo, nenhuma dependência de OneDrive ou pastas pessoais — tudo resolvido dinamicamente via `process.platform`, `os.homedir()`, variáveis de ambiente e utilitários do sistema.

---

## ✨ Funcionalidades

### 🎙️ Voz e IA (arquitetura híbrida)
* **Gemini Live/API** como provedor principal (voz em tempo real).
* **Fallback silencioso** para Groq e Hugging Face apenas em erro real (`429`/`503`/cota), com reconexão silenciosa rápida e **retomada automática** sem precisar dar `F5`.
* **Voz padronizada (`pt-BR`):** seletor ao vivo no HUD com as vozes do Gemini **`Charon` (Masculina)** e **`Aoede` (Feminina)** — troca instantânea via WebSocket (`set_voice`).
* **Captura de voz aprimorada (STT/VAD):** filtros nativos (`echoCancellation`, `noiseSuppression`, `autoGainControl`), idioma travado em `pt-BR` e fallback silencioso via Groq Whisper.
* Tool Calling registrado em todos os provedores + detecção de intenção no backend (`intentService.js`) como rede de segurança.
* **Imersão:** síntese interna pré-resposta para economizar tokens mantendo a qualidade, e o assistente nunca revela qual modelo está em uso.

### 🖥️ Controle do sistema (Windows e Linux)
* 🌐 **Abrir sites** — sempre no **Brave** (Windows: detecta via `ProgramFiles`/`LOCALAPPDATA`; Linux: `brave-browser`, `brave`, Flatpak, Snap).
* 🚀 **Abrir aplicativos** — mapeamento de apelidos em `JARVIS_Server/config/appsConfig.js` (VS Code, Bloco de Notas, Calculadora, Explorador, Terminal etc.).
* 🪟 **Controle de janelas e guias** — minimizar, maximizar, restaurar, fechar janelas e abrir nova guia (`Ctrl+T`) com **aliases multiplataforma** (`WINDOW_ALIASES` em `appsConfig.js`) para apps nativos do Windows, populares e Linux. Ignora terminais (`cmd`/`powershell`) salvo se pedidos explicitamente.
* 🔊 **Volume e brilho** — ajuste exato ou incremental sem chave de API (Windows: PowerShell/CoreAudio/WMI; Linux: `wpctl`/`pactl`/`amixer` e `brightnessctl`/`light`/`xrandr`).
* 🔋 **Status da bateria real** — porcentagem e leitura precisa de tomada/bateria (`PowerLineStatus` + `BatteryStatus` no Windows; `AC*/online` + `BAT*/status` no Linux).
* 📁 **Pastas pessoais e Lixeira (com segurança)** — acesso à whitelist dinâmica (`Desktop`, `Downloads`, `Documents`, `Pictures`, `Videos`, `Music` e `JARVIS_Workspace/`), bloqueando raiz do usuário e pastas de sistema contra *path traversal* (`../`). **Confirmação obrigatória** antes de apagar qualquer arquivo ou esvaziar a lixeira.
* 📸 **Print / captura de tela** — salva `.png` com data/hora na pasta Imagens do usuário (`JARVIS_Print_AAAA-MM-DD_HH-MM-SS.png`).
* 📋 **Área de transferência** — ler e copiar textos.
* 🔒 **Bloquear tela** — somente quando pedido explicitamente.

### 🌤️ Clima em tempo real
* API gratuita **Open-Meteo** (sem chave de API), com geocodificação em português e cache de 10 minutos.
* Widget flutuante translúcido no HUD com cidade, ícone, temperatura, sensação térmica, umidade, chance de chuva e previsão dos próximos dias. Fecha com `X` e some suavemente.

### ⏱️ Timers no Relógio do Sistema
* Timers gerenciados **em memória** (`Map` + `setTimeout` real via `endsAt`), descartados automaticamente ao encerrar o servidor (`SIGINT`/`SIGTERM`).
* Abre e inicia o timer direto no app **Relógio** do sistema (`ms-clock:` no Windows / `gnome-clocks` no Linux).
* Ao zerar, fecha o alarme automaticamente e dispara o aviso prioritário no HUD e pela voz unificada (`sessionHub`): *"O timer terminou. Deseja algo mais?"*.
* Listar e cancelar timers por voz ou pela API.

### 📄 Documentos
* `JARVIS_Workspace/` exclusivo para tudo que o assistente criar a pedido.
* Formatos: `.txt`, `.md`, `.csv`, `.json`, `.html`, **`.pdf`** (`pdfkit`) e **`.docx`** (`docx`) com título, data/hora, formatação e listas.
* A lista do painel lateral atualiza imediatamente.

### 🎨 Interface (Liquid Glass neon — tema Orquídea)
* Fundo abissal roxo-preto com **aurora neon animada**, grade holográfica, vinheta e orbes de luz flutuantes.
* **Deriva de cor contínua:** violeta → fúcsia → magenta em ciclo de ~40s em toda a UI (via `@property` + variáveis RGB animadas).
* Cards com `backdrop-filter: blur(24px)`, bordas de 1px translúcidas e reflexo especular que varre os painéis.
* **Núcleo wireframe 3D:** icosaedro + octaedro contra-rotativos + emblema hexagonal central, tudo reativo ao áudio (canvas 2D com projeção 3D real).
* **Estados com cores próprias:** pronto = violeta | ouvindo = esmeralda | pensando = âmbar | consultando = cyan | falando = rosa.
* **Legendas fixas em 2 linhas:** última fala do usuário (`VOCÊ`) e última resposta do J.A.R.V.I.S., sempre visíveis e substituídas a cada novo turno — sem esticar a página.
* **Card de Configuração de Voz:** troca rápida entre `Charon` e `Aoede` salva em `localStorage` (`jarvis_voice_cfg`) sem precisar reiniciar o servidor.
* Widgets: relógio BRT, clima (canto superior esquerdo, fixo), alerta de timer e indicadores CPU/GPU/RAM.

---

## 🏗️ Estrutura do projeto (MVC)

```text
Assistente pessoal/
├── server.js                  # Bootstrap: Express + WebSocket + sessionHub
├── package.json
├── .env                       # Chaves de API (NUNCA commitar)
├── .env.example
├── Iniciar_JARVIS.bat         # Atalho Windows
├── Iniciar_JARVIS.sh          # Atalho Linux
├── JARVIS_Server/             # Dados e configurações internas (ignorado no git)
│   ├── config/
│   │   └── appsConfig.js      # Mapeamento de apps, aliases de janelas, sites e Brave
│   ├── memory/                # Memória persistente assíncrona do assistente
│   └── logs/
├── JARVIS_Workspace/          # Documentos gerados a pedido (ignorado no git)
├── public/                    # View
│   ├── index.html
│   └── css/ js/
└── src/
    ├── config/
    │   ├── env.js             # Carrega .env e resolve caminhos
    │   └── jarvisPrompt.js    # System prompt enxuto + TOOL_SPECS
    ├── models/                # Regras de dados, persistência, APIs externas
    │   ├── documentModel.js   # PDF/DOCX/TXT/MD/CSV/JSON/HTML
    │   ├── hardwareModel.js
    │   ├── memoryModel.js     # Gravação assíncrona com debounce
    │   ├── systemControlModel.js  # apps, janelas, volume/brilho, bateria, lixeira, pastas
    │   ├── timerModel.js      # Timers reais em memória
    │   ├── weatherModel.js    # Open-Meteo + cache
    │   └── workspaceModel.js
    ├── controllers/           # Orquestração (rotas/WS/tool calling → models)
    │   ├── documentController.js
    │   ├── jarvisSocketController.js
    │   ├── systemController.js
    │   ├── timerController.js
    │   ├── toolController.js  # Dispatcher único de tools + pendingConfirmation
    │   └── weatherController.js
    ├── routes/
    │   ├── apiRoutes.js       # /api/info, /api/timers, /api/download, /api/tools/*
    │   └── uploadRoutes.js    # Upload/análise de arquivos
    └── services/
        ├── aiRouterService.js # Gemini → Groq → Hugging Face (HTTP keep-alive)
        ├── fileAnalyzerService.js
        ├── intentService.js   # Detecção de intenção (fallback)
        ├── sessionHub.js      # Broadcast e fala prioritária via WebSocket
        ├── timeSyncService.js
        └── webSearchService.js

```

---

## ⚙️ Instalação e execução

### 📋 Pré-requisitos (ambos os sistemas)

* **Node.js 18+** (recomendado 20+)
* Navegador **Brave** instalado (para abrir sites por voz; se ausente, cai no navegador padrão via `xdg-open`/`start brave`)
* Chaves de API no `.env` (veja `.env.example`) — pelo menos uma para o Gemini; Groq/Hugging Face são opcionais e servem de fallback

### 🪟 Windows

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

### 🐧 Linux

```bash
# 1. Pré-requisitos do sistema
sudo apt update   # Debian/Ubuntu — ajuste para sua distro
sudo apt install -y nodejs npm git curl

# Pacotes opcionais (melhoram janelas, áudio, print, clipboard e bloqueio de tela):
sudo apt install -y wl-clipboard xclip scrot upower wmctrl xdotool
# Wayland/GNOME também aceita: grim, gnome-screenshot, gnome-clocks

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

> 💡 **Dica:** em distros baseadas em Arch/Fedora use o gerenciador nativo (`pacman`, `dnf`) — os nomes dos pacotes são equivalentes. Todos os comandos de sistema têm detecção automática com fallbacks; se uma ferramenta opcional não existir, o assistente avisa e segue funcionando.

---

## 🔧 Configuração

### 🔑 `.env`

```env
GEMINI_API_KEY=...        # provedor principal
GROQ_API_KEY=...          # fallback e Whisper STT
HF_TOKEN=...              # fallback (opcional)
PORT=3000

```

### 🧩 Adicionar sites, aplicativos e aliases de janelas

Edite `JARVIS_Server/config/appsConfig.js`:

* `SITES` — apelidos → URLs (sempre abrem no Brave)
* `APPS` — apelidos → comandos Windows (`win`) e Linux (`linux`)
* `WINDOW_ALIASES` — grupos de processos/títulos para controle preciso de janelas abertas

Exemplo:

```js
{ id: 'meuapp', aliases: ['meu app'],
  win: ['start', '""', 'C:\\...\\app.exe'],
  linux: ['meuapp'] }

```

---

## 🔒 Segurança

* **Nenhuma chave de API está hardcoded** no código — tudo via `process.env`/`.env`.
* `.env`, `node_modules/`, `JARVIS_Server/` (memória, logs, dados internos) e `JARVIS_Workspace/` estão no `.gitignore` e nunca devem ser commitados.
* Ações destrutivas (apagar arquivos pessoais e esvaziar a lixeira) exigem **confirmação explícita em memória** (`pendingConfirmation`).
* Não salve atalhos, scripts ou listas de apps dentro de `JARVIS_Workspace/` — esse diretório é exclusivo para documentos gerados.

---

## 🌐 API REST (uso interno / testes)

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/api/info` | Status do servidor e sistema |
| `GET` | `/api/timers` | Lista timers ativos em memória |
| `POST` | `/api/tools/execute` | Executa uma tool (`{name, args}`) |
| `GET` | `/api/download?path=...` | Baixa arquivo do Workspace |
| `POST` | `/api/upload` | Upload de arquivo para análise |
| `WS` | `/` | Canal de voz/sessão em tempo real |

---

## 📝 Notas

* O servidor antigo na porta `3000` pode conflitar — encerre processos `node` anteriores antes de subir a nova versão.
* Timers funcionam **exclusivamente em memória** e são encerrados ao fechar o servidor.
* Logs e memória criptografada em `JARVIS_Server/` usam gravação **assíncrona** com *debounce*.
