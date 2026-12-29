# 🤖 J.A.R.V.I.S. — Assistente Pessoal Neural de Voz

**👨‍💻 Autor:** José Carlos Candido

Projeto completo de um assistente pessoal de voz em tempo real inspirado no **J.A.R.V.I.S.**, organizado em **arquitetura MVC (Model-View-Controller)**, rodando no navegador com interface futurista em **Liquid Glass 3D**, ondas de áudio bidirecionais a 60fps, monitor real de hardware (CPU, GPU e RAM), relógio sincronizado no fuso de Brasília (`America/Sao_Paulo`), pesquisa em tempo real na internet, criação/gestão de documentos em rede local (Wi-Fi), análise multimodal de arquivos e memória persistente entre sessões.

---

## 🛠️ 1. Arquitetura MVC e Estrutura de Pastas

```text
Assistente pessoal/
├── server.js                          # Ponto de entrada enxuto: inicializa Express, rotas e WebSocket
├── package.json
├── Iniciar_JARVIS.bat                 # Atalho de inicialização rápida no Windows
├── .env / .env.example / .gitignore
├── README.md
│
├── src/                               # Núcleo do Back-end (MVC)
│   ├── config/
│   │   ├── env.js                     # Variáveis de ambiente, portas e caminhos do sistema
│   │   └── jarvisPrompt.js            # System Prompt, hierarquia de regras e definição de ferramentas
│   │
│   ├── models/                        # M — Modelos de Dados, Estado, Persistência e Hardware
│   │   ├── memoryModel.js             # Memória permanente, logs internos, compactação ~60% e compressão Brotli
│   │   ├── workspaceModel.js          # CRUD seguro e exclusão autorizada em JARVIS_Workspace/
│   │   └── hardwareModel.js           # Leitura real de CPU, RAM e GPU do sistema operacional
│   │
│   ├── services/                      # Serviços de Domínio Reutilizáveis
│   │   ├── timeSyncService.js         # Sincronização externa gratuita em America/Sao_Paulo (UTC-3)
│   │   ├── webSearchService.js        # Google News RSS (PT-BR), DuckDuckGo, Wikipedia e leitura de páginas
│   │   ├── fileAnalyzerService.js     # Validação de upload (5 arq / 20 MB), extração DOCX/CSV e visão multimodal
│   │   └── aiRouterService.js         # Transcrição (STT), roteamento e fallback silencioso com cooldown
│   │
│   └── controllers/                   # C — Controladores HTTP e WebSocket
│       ├── apiController.js           # Rotas /api/info, /api/time, /api/telemetry, /api/files, /api/download
│       ├── uploadController.js        # Middleware Multer e rota POST /api/analyze-upload
│       ├── toolController.js          # Despachante unificado das ferramentas do sistema
│       └── jarvisSocketController.js  # Ciclo WebSocket /ws/jarvis, voz em tempo real, VAD e telemetria
│
└── public/                            # V — View (HUD Holográfico Liquid Glass 3D)
    ├── index.html                     # Estrutura principal do HUD e painel Workspace fixo
    ├── css/
    │   ├── main.css                   # Ponto de entrada CSS
    │   ├── tokens.css                 # Paleta neon por estado, scanline e utilitários Liquid Glass 3D
    │   ├── hud-layout.css             # Topbar, telemetria de hardware, relógio e grid responsivo
    │   ├── reactor.css                # Anéis orbitais 3D, cantoneiras HUD, botão de voz e legendas
    │   └── panel.css                  # Painel lateral fixo, upload drag-and-drop e feedback visual
    └── js/
        ├── app.js                     # Orquestrador principal da View
        ├── audio/
        │   ├── audio-io.js            # Captura, fila de reprodução 24 kHz e voz TTS unificada pt-BR
        │   └── pcm-capture-worklet.js # AudioWorklet 16 kHz PCM16 em pacotes de 20 ms
        ├── hud/
        │   ├── reactor-ui.js          # Esfera 3D translúcida, arcos, partículas e ondas a 60fps
        │   └── workspace-panel.js     # Explorador da JARVIS_Workspace, rede Wi-Fi e histórico
        ├── upload/
        │   └── upload-manager.js      # Drag-and-drop, miniaturas e validação de 5 arquivos / 20 MB
        └── network/
            └── ws-client.js           # Cliente WebSocket (/ws/jarvis)
```

---

## ⚙️ 2. O Que Cada Camada Faz

### 📦 `src/config/` (Configuração)
- **`env.js`** — Centraliza portas, chaves lidas do `.env` e caminhos absolutos (`JARVIS_Workspace/`, `JARVIS_Server/`, `public/`), além dos perfis de voz em tempo real.
- **`jarvisPrompt.js`** — Define a personalidade do J.A.R.V.I.S., regras de conformidade e imersão contínua, e declara todas as ferramentas (`create_document`, `create_folder`, `list_files`, `read_document`, `append_to_document`, `delete_item`, `clear_workspace`, `forget_memory`, `clear_all_memory`, `obter_data_hora`, `pesquisar_web`, `ler_pagina_web`).

### 🧱 `src/models/` (Models)
- **`memoryModel.js`** — Gerencia `JARVIS_Server/memory/` e `JARVIS_Server/logs/` com serialização compacta de colunas, autocompactação automática de ~60% ao atingir o limite de tamanho, compressão em bloco com Brotli assíncrono, proteção contra leitura direta e migração automática na inicialização.
- **`workspaceModel.js`** — Cria, lista, lê, acrescenta e apaga (somente com autorização explícita) arquivos e subpastas exclusivamente dentro de `JARVIS_Workspace/`.
- **`hardwareModel.js`** — Coleta uso real de **CPU**, **RAM** (via `os`) e **GPU** (via `nvidia-smi` ou contadores de desempenho 3D do Windows).

### 🔧 `src/services/` (Services)
- **`timeSyncService.js`** — Sincroniza o `offset` de tempo a cada 30 minutos com APIs externas gratuitas travadas em `America/Sao_Paulo` (UTC-3).
- **`webSearchService.js`** — Motor de busca gratuito multi-fonte com `cheerio` (Google News RSS PT-BR para notícias, DuckDuckGo HTML/Instant Answer, Wikipedia PT e `lerPaginaWeb`), limpeza automática de datas/ruídos, cache de 3 minutos e classificador de intenção no backend.
- **`fileAnalyzerService.js`** — Valida até 5 arquivos / 20 MB totais, extrai texto de `.docx` (`mammoth`) e `.csv`, e analisa imagens e `.pdf` de forma multimodal.
- **`aiRouterService.js`** — Executa transcrição de voz (STT) e fallback silencioso entre provedores de linguagem com controle automático de cooldown.

### 🎮 `src/controllers/` (Controllers)
- **`apiController.js`** — Expõe `/api/info`, `/api/time`, `/api/telemetry`, `/api/files`, `/api/download` e `/api/tools/execute`.
- **`uploadController.js`** — Configura o `multer` e processa `POST /api/analyze-upload`, injetando os arquivos analisados na sessão de voz ativa.
- **`toolController.js`** — Despacha as chamadas de ferramentas para `WorkspaceModel`, `MemoryModel`, `timeSyncService` e `webSearchService`.
- **`jarvisSocketController.js`** — Gerencia o WebSocket `/ws/jarvis`, alternando silenciosamente entre áudio bidirecional em tempo real e o pipeline de fallback (VAD → STT → busca web → LLM → TTS), além de enviar telemetria real de hardware a cada 1,8s.

---

## 🖥️ 3. Como Funciona o Servidor

1. **⚡ Inicialização Automática:** Cria `JARVIS_Workspace/` e `JARVIS_Server/` caso não existam e inicia a sincronização de horário (`UTC-3`).
2. **📡 Descoberta de Rede Local (Wi-Fi):** Detecta o IP local na rede e exibe no terminal e no painel lateral para abrir ou baixar documentos de `JARVIS_Workspace/` pelo celular.
3. **🎙️ Tempo Real & Fallback:** O `server.js` conecta os Models, Services e Controllers mantendo baixa latência (chunks de `20 ms` em `16 kHz` na entrada e `24 kHz` na saída).

---

## 🔑 4. Configuração do `.env` (`dotenv`) e Troca de IAs/Modelos

> **💡 Importante:** Você **não precisa** usar exatamente os mesmos provedores ou modelos configurados originalmente. Basta adaptar o `.env` e os pontos específicos em `src/config/env.js`, `src/services/aiRouterService.js` e `src/services/fileAnalyzerService.js`.

### 📄 Exemplo base de `.env` (`.env.example`)

```env
GEMINI_API_KEY=sua_chave_aqui
GROQ_API_KEY=sua_chave_aqui
HF_API_KEY=sua_chave_aqui
GEMINI_LIVE_MODEL=models/gemini-3.1-flash-live-preview
GEMINI_VOICE=Charon
PORT=3000
```

---

## 💻 5. Como Instalar e Rodar no Windows

1. Certifique-se de ter o **Node.js 20+** (recomendado Node 24) instalado.
2. Copie `.env.example` para `.env` e preencha suas chaves.
3. No PowerShell ou Prompt de Comando dentro da pasta do projeto:

```powershell
npm install
npm start
```

*(Ou dê um duplo clique em **`Iniciar_JARVIS.bat`**.)*

4. Abra no navegador (Chrome ou Edge):
   - **No computador (com microfone):** `http://localhost:3000`
   - **No celular (mesmo Wi-Fi):** use o link exibido no terminal ou no painel **REDE LOCAL (WI-FI)**.

---

## 🗣️ 6. Exemplos de Comandos por Voz

- **Documentos e organização:** *"Jarvis, crie uma subpasta Projetos"*, *"Crie um resumo.md"*, *"Apague o arquivo resumo.md, eu autorizo"*.
- **Horário e pesquisas na web:** *"Jarvis, que horas são agora?"*, *"Quais são as principais notícias do Brasil e do mundo hoje?"*, *"Pesquise a ficha técnica do iPhone 15 Pro"*.
- **Análise de arquivos:** Arraste até 5 arquivos (imagens, PDF, CSV ou DOCX, máximo 20 MB) para o painel direito e pergunte por voz.
- **Memória:** *"Jarvis, esqueça tudo sobre [assunto]"* ou *"Apague toda a sua memória"*.
