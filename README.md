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
* 🎙️ **Push-to-Talk** (toque no `ESPAÇO` alterna, segurar fala) e 🔇 **modo silencioso** (respostas só na legenda).

### 🌤️ Clima · ⏱️ Timers · 📄 Documentos
* **Clima:** Open-Meteo (sem chave) + widget flutuante no HUD com previsão de dias.
* **Timers:** em tempo real, lista/cancela por voz, alerta visual + som + aviso por voz ao zerar.
* **Documentos:** `.txt .md .csv .json .html .pdf .docx` reais em `JARVIS_Workspace/`.

### 🎨 Interface (Liquid Glass Ultra-Dark Neon)
* Fundo `#020206`–`#05030b` com **aurora/orbes pulsantes** e deriva de cor lenta (**64s**: ciano → violeta → magenta → azul → esmeralda) via `@property`.
* Vidro com `blur(28px) saturate(160%)`, bordas 1px especulares e reflexos internos.
* **Núcleo 3D wireframe:** icosaedro + octaedro contra-rotativos + emblema hexagonal/pentagonal + anel de ticks e partículas orbitais reativas ao áudio — `pronto` pulso lento, `ouvindo` ondas do mic, `pensando`/`consultando` giro acelerado + radar, `falando` vibrato.
* Legendas fixas em 2 linhas (última fala de cada um), sem esticar a página.

---

## 🏗️ Estrutura (MVC)

```text
Assistente pessoal/
├── server.js                  # Bootstrap Express + WebSocket
├── JARVIS_Server/config/appsConfig.js  # apps, sites, BROWSERS, aliases de janela
├── JARVIS_Server/{memory,timers,logs}/ # dados internos (gitignored)
├── JARVIS_Workspace/          # documentos gerados (gitignored)
├── public/                    # View (HUD)
└── src/
    ├── config/    env.js, jarvisPrompt.js (prompt + TOOL_SPECS)
    ├── models/    document, hardware, memory, systemControl, timer, weather, workspace
    ├── controllers/ document, jarvisSocket, system, timer, tool, weather
    ├── routes/    apiRoutes.js, uploadRoutes.js
    └── services/  aiRouter, fileAnalyzer, intentService, sessionHub, timeSync, webSearch
```

---

## ⚙️ Instalação

### Pré-requisitos
* **Node.js 18+** (recomendado 20+)
* Navegador **Brave** (recomendado; sem ele usa o padrão do SO)
* Chaves no `.env` — veja `.env.example` (pelo menos Gemini; Groq/HF opcionais)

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
