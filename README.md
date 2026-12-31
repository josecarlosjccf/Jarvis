# 🤖 J.A.R.V.I.S. — Assistente Pessoal de Voz

Assistente pessoal de voz em tempo real inspirado no J.A.R.V.I.S., com HUD futurista **Liquid Glass ultra-dark neon**, controle do sistema operacional, clima, timers, ping e documentos PDF/DOCX.

* 💻 **Multiplataforma:** Windows e Linux (qualquer distro).
* 🎒 **Portátil:** zero caminhos fixos — tudo dinâmico via `process.platform`, `os.homedir()` e variáveis de ambiente.

---

## ✨ Funcionalidades

### 🎙️ Voz e IA (híbrida)
* **Gemini Live/API** principal + **fallback silencioso** para Groq/Hugging Face, com retomada automática sem `F5`.
* **Voz travada e única:** apenas Gemini TTS — `Charon` (masc.) / `Aoede` (fem.) — fonte única `jarvis_voice_cfg` + espelho no servidor; `speechSynthesis`/vozes do navegador **removidas**. No fallback, Groq/HF geram só texto → normalizado (sem markdown/URLs/emojis) e sintetizado pelo Gemini em frases curtas (first-byte rápido).
* Captura em **16kHz nativo** com `echoCancellation`/`noiseSuppression`/`autoGainControl` e idioma travado em `pt-BR`.
* **Baixa latência:** VAD do Gemini Live ajustado (`realtimeInputConfig`: sensibilidade alta, `silenceDurationMs: 400`) + noise gate adaptativo no cliente — resposta começa assim que você termina de falar.
* Tool Calling nos provedores + detecção de intenção local (`intentService.js`) como rede de segurança.

### 🖥️ Controle do sistema (Win & Linux)
* 🌐 **Sites** no **Brave** por padrão → fallback para o **navegador padrão do SO**; Chrome/Edge/Firefox sob demanda ("youtube no chrome").
* 🚀 **Apps** via apelidos em `appsConfig.js` (VS Code, Bloco de Notas, Calculadora, Explorador, Terminal...).
* 🪟 **Janelas e guias** — minimizar/maximizar/restaurar/fechar com aliases multiplataforma; Explorer do Win11 resolvido via COM `Shell.Application`.
* 🔊 **Volume** (absoluto/relativo + mudo) — COM/C# `IAudioEndpointVolume` + fallback `SendKeys` no Windows; `wpctl`/`pactl`/`amixer` no Linux.
* 📶 **`status_rede`** — online (ping `1.1.1.1`), Wi-Fi/cabo, SSID e IP.
* 🧪 **`teste_ping`** — latência média e perda para qualquer host/IP.
* 💻 **`status_hardware`** — CPU%, RAM GB/%, GPU/temp e uptime em uma frase.
* 🔋 **Bateria**, 📋 **clipboard**, 🔒 **bloquear tela**, 📸 **print** na pasta Imagens, 🗑️ **pastas pessoais + lixeira** com confirmação obrigatória.
* 🗂️ **Acesso global a arquivos** — listar/criar/excluir/**mover/copiar** em qualquer pasta permitida (blacklist de dirs de sistema, outros perfis de usuário, `AppData`, `.ssh`, `.env`, `JARVIS_Server`); exclusão sempre com confirmação verbal.
* 📝 **Notas rápidas** (`JARVIS_Server/notes.json`), 🔎 **buscar arquivo** por nome/extensão e abrir, 🌐 **clipboard traduzir/corrigir** via IA.
* 🔌 **`pressionar_atalho`** — qualquer combinação de teclas do SO (`ctrl+c`, `ctrl+shift+esc`, `alt+tab`, `win+r`, `f5`...): Win via `keybd_event`, Linux via `xdotool`.
* ➕ **Microextras** — 🧮 **calculadora** (matemática segura, sem `eval`), 🌍 **hora em outras cidades** (fusos do mundo), 🎲 **aleatório** (dado/moeda/número), 💬 **frase do dia** e 🔌 **energia do PC** (desligar/reiniciar/suspender/hibernar — sempre com confirmação).
* 🐍 **Núcleo Python de IA** (`python/jarvis_ai/`) — buscas web, leitura de páginas, clima, parsing de documentos, calculadora científica, tradução offline Argos e denoise do STT. **100% opcional:** sem Python o J.A.R.V.I.S. funciona normal via fallbacks JS.
* 🎙️ **Push-to-Talk** (toque no `ESPAÇO` alterna, segurar fala) e 🔇 **modo silencioso** (respostas só na legenda).

### 🌤️ Clima · ⏱️ Timers · 📄 Documentos
* **Clima:** Open-Meteo (sem chave) + widget flutuante no HUD com previsão de dias.
* **Timers:** em tempo real, lista/cancela por voz, alerta visual + som + aviso por voz ao zerar.
* **Documentos:** `.txt .md .csv .json .html .pdf .docx` reais em `JARVIS_Workspace/` — PDF/DOCX têm texto extraído localmente via Python (pypdf/python-docx), economizando tokens; PDF escaneado cai no multimodal do Gemini.
* **Geração DOCX/PDF limpa:** sem cabeçalho/rodapé com "Gerado por Jarvis" ou data — o documento começa direto no conteúdo. Padrão: Arial 12pt, títulos pretos centralizados (`keepNext`), corpo justificado (espaçamento 1.15), margens 2.5cm (DOCX) / 56pt (PDF), numeração de página discreta (PDF, exceto capa). Opcionais: `fonte`, `tamanho`, `alinhamento`, `tituloAlinhamento`, `espacamento`, `corTitulo`, `incluirCapa`, `incluirSumario`. Tabelas markdown com bordas + `cantSplit`, citações `>` recuadas, caixas `:::destaque` e gráficos ```` ```grafico ```` (matplotlib 300 DPI) embutidos.
* **Abertura de arquivos locais:** "abre o relatório.pdf" resolve o nome em `JARVIS_Workspace/` (match exato/parcial, case-insensitive) ou caminho permitido → abre no app padrão do SO (`start`/`xdg-open`). Arquivo inexistente vira aviso por voz — **nunca** cai na busca do Google.
* **Criação assíncrona de documentos:** `criar_documento` retorna ACK na hora ("vou elaborar com calma") → backend redige o conteúdo completo via LLM de texto (Gemini `generatePlainText`, `max_tokens` alto, fallback Groq/HF) → `document_builder.py` monta DOCX (python-docx) ou PDF (fpdf2 + Arial TTF) com tabelas, citações, caixas de destaque e gráficos matplotlib 300 DPI → evento `jarvis_state` + fala proativa avisando que ficou pronto. Durante `criando_arquivo` o **microfone fica bloqueado** (sem barge-in) e o núcleo mostra estado âmbar `#ffb000` com cadeado 🔒 no botão.

### 🐍 Python — onde ele atua (e onde não atua)
| Recurso | Script | Lib | Ganho real |
|---|---|---|---|
| `pesquisar_web` | `web_search.py` | DuckDuckGo (instant+HTML), Google News RSS, Wikipedia — **todas as chamadas de API em Python** | Pipeline de busca completo fora do JS |
| `ler_pagina_web` | `fetch_page.py` | urllib + trafilatura | Fetch HTTP + extração do artigo principal num único script |
| `consultar_clima` | `weather_api.py` | Open-Meteo (geocoding + previsão) | Chamada de API + parsing WMO→pt-BR em Python, resultado JSON pronto |
| Upload PDF/DOCX/CSV/etc | `document_parser.py` | pypdf, python-docx, csv/json/html stdlib | Parsing/normalização de documentos em módulo dedicado |
| `calcular` (complexo) | `calc_engine.py` | `ast` (stdlib) | Funções científicas: `sen/cos/tan`, `ln/log`, `fatorial`, `perm/comb`, constantes `pi/e` — sem `eval`; primário p/ expressões com funções |
| `processar_clipboard` (traduzir) | `translate_offline.py` | argostranslate | Tradução **offline** pt↔en/es; fallback pro LLM se par ausente |
| STT do modo fallback | `audio_denoise.py` | noisereduce | Denoise no PCM antes do Groq — transcrição melhor com ruído |
| Gráficos em DOCX/PDF | `chart_generator.py` | matplotlib (+pandas) | Barras/linhas/pizza/dispersão em **300 DPI**, `bbox_inches="tight"`, fundo branco, rótulos pt-BR, cores sóbrias — embutidos com aspect ratio preservado |
| Montagem DOCX/PDF | `document_builder.py` | python-docx + fpdf2 | Recebe blocos JSON do Node e monta o arquivo final: Arial 12, títulos pretos/centralizados, corpo justificado, capa/sumário, tabelas, citações, destaques e gráficos inline |

> ⚠️ **Tudo tem fallback:** se Python ou as deps não existirem, o `pythonBridge.js` retorna `null` e o fluxo JS original assume. O servidor nunca depende do Python.
> 📦 **Auto-instalação:** `Iniciar_JARVIS.bat`/`.sh` instalam `python/jarvis_ai/requirements.txt` + pacotes de idioma Argos na primeira execução (marker `.deps_ready`).

### 🎨 Interface (Liquid Glass Ultra-Dark Neon)
* Fundo `#010409`–`#020610` com **aurora/orbes pulsantes** e deriva de cor lenta (**64s**: ciano → azul elétrico → ciano gelo → azure) via `@property`.
* **Glassmorphism:** botões e painéis com blur, bordas arredondadas suaves (`8–22px`), sombras internas (`--glass-inset`) e base ciano neon que fica **elétrica** no hover.
* **Painéis de informação** semi-transparentes em **grade responsiva** (`auto-fit minmax`).
* **Abertura de janelas** (widget de clima, alerta de timer) com transição `ease-in-out` mais lenta (~1s).
* **Núcleo 3D wireframe:** icosaedro + octaedro contra-rotativos + emblema hexagonal/pentagonal + anel de ticks e partículas orbitais reativas ao áudio — `pronto` pulso lento, `ouvindo` ondas do mic, `pensando`/`consultando` giro acelerado + radar, `falando` vibrato.
* Legendas fixas em 2 linhas (última fala de cada um), sem esticar a página.

---

## 🏗️ Estrutura (MVC)

```text
Assistente pessoal/
├── server.js                  # Bootstrap Express + WebSocket
├── Iniciar_JARVIS.bat/.sh     # Boot + auto-install deps Node E Python
├── python/jarvis_ai/          # Núcleo Python de IA (scripts JSON stdin→stdout)
│   ├── web_search.py          #   DuckDuckGo+News RSS+Wikipedia — buscas web
│   ├── fetch_page.py          #   urllib+trafilatura — fetch+extração de página
│   ├── weather_api.py         #   Open-Meteo — clima estruturado em JSON
│   ├── document_parser.py     #   pdf/docx/csv/json/html/txt — parsing de docs
│   ├── calc_engine.py         #   calculadora AST (funções científicas)
│   ├── audio_denoise.py       #   noisereduce — PCM p/ STT do fallback
│   ├── translate_offline.py   #   argostranslate — tradução offline
│   ├── extract_page.py        #   trafilatura — fallback de extração p/ HTML já baixado
│   ├── chart_generator.py     #   matplotlib — gráficos 300 DPI p/ DOCX/PDF
│   ├── document_builder.py    #   python-docx+fpdf2 — monta DOCX/PDF dos blocos JSON
│   └── requirements.txt       #   deps (auto-install nos scripts de boot)
├── JARVIS_Server/config/appsConfig.js  # apps, sites, BROWSERS, aliases de janela
├── JARVIS_Server/{memory,timers,logs}/ # dados internos (gitignored)
├── JARVIS_Workspace/          # documentos gerados (gitignored)
├── public/                    # View (HUD)
└── src/
    ├── config/    env.js, jarvisPrompt.js (prompt), toolSpecs.js (+ toolSpecs/)
    ├── models/    document, hardware, memoryModel(+memory/), systemControlModel(+systemControl/), timer, weather, workspace
    ├── controllers/ document, jarvisSocketController(+jarvisSocket/), system, timer, tool, weather
    ├── routes/    apiRoutes.js, uploadRoutes.js
    └── services/  aiRouter, fileAnalyzer, intentService, pythonBridge, sessionHub, timeSync, webSearch
```

---

## ⚙️ Instalação

### Pré-requisitos
* **Node.js 18+** (recomendado 20+)
* Navegador **Brave** (recomendado; sem ele usa o padrão do SO)
* Chaves no `.env` — veja `.env.example` (pelo menos Gemini; Groq/HF opcionais)
* **Python 3.10+** *(opcional)* — habilita o núcleo de IA em `python/jarvis_ai/`; `Iniciar_JARVIS.bat`/`.sh` instalam as dependências automaticamente na primeira execução

### 🪟 Windows
```bat
npm install
copy .env.example .env   :: edite com suas chaves
npm start                :: ou Iniciar_JARVIS.bat
```
Abra `http://localhost:3000`.

> 📱 **Celular (voz incluída):** o microfone exige HTTPS. O servidor sobe também em **`https://IP-DO-PC:3443`** (cert autoassinado gerado na hora) — abra no celular, aceite o aviso do certificado 1x e fale normalmente. Imagens/arquivos também funcionam.

### 🐧 Linux
```bash
sudo apt install -y nodejs npm git curl
sudo apt install -y wl-clipboard xclip scrot upower wmctrl xdotool  # opcionais
cd "Assistente pessoal" && npm install
cp .env.example .env     # edite com suas chaves
npm start                # ou ./Iniciar_JARVIS.sh
```

> 💡 Todos os comandos de sistema têm detecção + fallbacks; pacotes ausentes só desativam o recurso correspondente.

---

## ⚙️ Configuração

### `.env`
```env
GEMINI_API_KEY=...
GROQ_API_KEY=...
HF_TOKEN=...
PORT=3000
JARVIS_HTTPS_PORT=3443   # HTTPS p/ celular (cert autoassinado)
```

### `appsConfig.js`
* `SITES` — apelidos → URLs
* `APPS` — apelidos → comandos Win/Linux
* `BROWSERS` — brave/chrome/edge/firefox por plataforma
* `WINDOW_ALIASES` — processos/títulos para controle de janelas

---

## 🔒 Segurança
* Nenhuma chave hardcoded — tudo via `process.env`/`.env` (ambos gitignored).
* `JARVIS_Server/` e `JARVIS_Workspace/` nunca são commitados.
* Ações destrutivas exigem confirmação explícita (`pendingConfirmation`).

## 🌐 API
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/info` | Status do servidor |
| `GET` | `/api/timers` | Timers ativos |
| `POST` | `/api/tools/execute` | Executa tool `{name, args}` |
| `GET` | `/api/download?path=` | Download do Workspace |
| `POST` | `/api/upload` | Upload p/ análise |
| `WS` | `/` | Voz/sessão em tempo real |

---

## 📝 Notas
* Porta `3000` ocupada? Encerre `node` antigos antes de subir.
* Timers são **em memória** — encerram com o servidor.
