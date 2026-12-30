/**
 * J.A.R.V.I.S. — Mapeamento central de aplicativos, sites e navegador.
 *
 * Arquivo de configuração dedicado (fora de JARVIS_Workspace/):
 * - Nenhum atalho, script ou lista de apps é criado dentro de JARVIS_Workspace/.
 * - Todos os caminhos são resolvidos dinamicamente por sistema operacional
 *   (Windows e Linux) usando variáveis de ambiente nativas — sem caminhos
 *   fixos de usuário, OneDrive ou máquina específica.
 */

/**
 * Sites conhecidos -> URL canônica.
 * Novos sites podem ser adicionados livremente neste mapa.
 */
export const SITES = {
  youtube: 'https://www.youtube.com',
  'you tube': 'https://www.youtube.com',
  google: 'https://www.google.com',
  gmail: 'https://mail.google.com',
  github: 'https://github.com',
  'git hub': 'https://github.com',
  whatsapp: 'https://web.whatsapp.com',
  instagram: 'https://www.instagram.com',
  facebook: 'https://www.facebook.com',
  twitter: 'https://x.com',
  x: 'https://x.com',
  reddit: 'https://www.reddit.com',
  linkedin: 'https://www.linkedin.com',
  netflix: 'https://www.netflix.com',
  spotify: 'https://open.spotify.com',
  twitch: 'https://www.twitch.tv',
  amazon: 'https://www.amazon.com.br',
  mercado: 'https://www.mercadolivre.com.br',
  'mercado livre': 'https://www.mercadolivre.com.br',
  maps: 'https://maps.google.com',
  'google maps': 'https://maps.google.com',
  translate: 'https://translate.google.com',
  'google tradutor': 'https://translate.google.com',
  drive: 'https://drive.google.com',
  'google drive': 'https://drive.google.com',
  outlook: 'https://outlook.live.com',
  'chat gpt': 'https://chatgpt.com',
  chatgpt: 'https://chatgpt.com',
  claude: 'https://claude.ai',
  gemini: 'https://gemini.google.com',
  'google gemini': 'https://gemini.google.com',
  wikipedia: 'https://pt.wikipedia.org',
  wikipédia: 'https://pt.wikipedia.org',
  stackoverflow: 'https://stackoverflow.com',
  'stack overflow': 'https://stackoverflow.com',
  devin: 'https://devin.ai',
  spotify_web: 'https://open.spotify.com'
};

/**
 * Aplicativos comuns -> comando de execução por plataforma.
 * - win:  string[] passado para spawn/execFile (sem shell quando possível).
 * - linux: string[] idem. O primeiro item existente no PATH é usado;
 *         listas internas tentam cada alternativa em ordem.
 * Edite livremente para adicionar novos programas e apelidos.
 */
export const APPS = {
  vscode: {
    aliases: ['vscode', 'vs code', 'visual studio code', 'editor de codigo', 'editor de código'],
    win: ['code'],
    linux: ['code', 'codium', 'code-insiders']
  },
  bloco_de_notas: {
    aliases: ['bloco de notas', 'notepad', 'editor de texto', 'texto'],
    win: ['notepad'],
    linux: ['gedit', 'xed', 'kate', 'mousepad', 'leafpad', 'featherpad']
  },
  calculadora: {
    aliases: ['calculadora', 'calc', 'calculadora do windows'],
    win: ['calc'],
    linux: ['gnome-calculator', 'kcalc', 'galculator', 'xcalc', 'qalc']
  },
  explorador: {
    aliases: ['explorador', 'explorador de arquivos', 'explorador de arquivos do windows', 'meus arquivos', 'pasta'],
    win: ['explorer'],
    // No Linux, 'xdg-open' recebe o diretório home como argumento (ver systemControlModel).
    linux: ['nautilus', 'dolphin', 'thunar', 'pcmanfm', 'nemo', 'xdg-open']
  },
  arquivos: {
    aliases: ['gerenciador de arquivos', 'navegador de arquivos', 'files'],
    win: ['explorer'],
    linux: ['nautilus', 'dolphin', 'thunar', 'pcmanfm', 'nemo', 'xdg-open']
  },
  terminal: {
    aliases: ['terminal', 'prompt', 'console', 'cmd', 'powershell'],
    win: ['wt'],
    linux: ['gnome-terminal', 'konsole', 'xfce4-terminal', 'alacritty', 'kitty', 'xterm']
  },
  paint: {
    aliases: ['paint', 'pintura', 'desenho'],
    win: ['mspaint'],
    linux: ['gimp', 'kolourpaint', 'mypaint']
  },
  steam: {
    aliases: ['steam'],
    win: ['steam'],
    linux: ['steam']
  },
  spotify_app: {
    aliases: ['spotify'],
    win: ['spotify'],
    linux: ['spotify']
  },
  discord: {
    aliases: ['discord'],
    win: ['discord'],
    linux: ['discord']
  },
  'brave-browser': {
    aliases: ['brave', 'navegador brave'],
    win: ['brave'],
    linux: ['brave-browser', 'brave']
  }
};

/**
 * Normaliza um texto de entrada (minúsculas, sem acentos, espaços simples)
 * para comparação com apelidos e nomes de sites.
 */
export function normalizeKey(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Resolve um nome/apelido para a URL de um site conhecido.
 * Retorna null se não houver correspondência.
 */
export function resolveSiteUrl(rawName) {
  const key = normalizeKey(rawName);
  if (!key) return null;
  if (SITES[key]) return SITES[key];
  // Correspondência por palavra inteira: "site youtube", "abre youtube",
  // "google maps" etc. Evita falsos positivos (ex.: "táxi" ~ "x").
  for (const [alias, url] of Object.entries(SITES)) {
    const re = new RegExp(`(^|\\s)${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`);
    if (re.test(key)) return url;
  }
  return null;
}

/**
 * Resolve um nome/apelido para a entrada de aplicativo.
 * Retorna null se não houver correspondência.
 */
export function resolveApp(rawName) {
  const key = normalizeKey(rawName);
  if (!key) return null;
  for (const [appId, app] of Object.entries(APPS)) {
    const hit = app.aliases.some((a) => {
      const alias = normalizeKey(a);
      if (!alias) return false;
      const re = new RegExp(`(^|\\s)${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`);
      return re.test(key);
    });
    if (hit) return { id: appId, ...app };
  }
  return null;
}

/**
 * Detecta se o texto parece uma URL ou domínio (ex: "youtube.com", "github.com/x").
 */
export function looksLikeUrl(raw) {
  const s = String(raw || '').trim();
  return /^https?:\/\//i.test(s) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s);
}

/**
 * Lista todos os apelidos de sites e apps para uso no prompt/intent detection.
 */
export function listKnownTargets() {
  return {
    sites: Object.keys(SITES),
    apps: Object.values(APPS).flatMap((a) => a.aliases)
  };
}

/**
 * Navegadores conhecidos -> comandos de execução por plataforma.
 * - win: nomes tentados via `where`/App Paths; caminhos completos são
 *   resolvidos dinamicamente em systemControlModel (env vars, sem hardcode).
 * - linux: comandos do PATH; prefixos especiais:
 *   'flatpak:<app-id>' e 'snap:<nome>' são expandidos na execução.
 * Ordem de fallback global: navegador pedido -> Brave -> navegador padrão do SO.
 */
export const BROWSERS = {
  brave: {
    aliases: ['brave', 'navegador brave', 'brave browser'],
    win: ['brave'],
    linux: ['brave-browser', 'brave', 'flatpak:com.brave.Browser', 'snap:brave']
  },
  chrome: {
    aliases: ['chrome', 'google chrome', 'navegador chrome'],
    win: ['chrome', 'google-chrome'],
    linux: ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']
  },
  edge: {
    aliases: ['edge', 'microsoft edge', 'navegador edge'],
    win: ['msedge'],
    linux: ['microsoft-edge', 'microsoft-edge-stable', 'microsoft-edge-dev']
  },
  firefox: {
    aliases: ['firefox', 'navegador firefox'],
    win: ['firefox'],
    linux: ['firefox']
  }
};

/**
 * Resolve um nome de navegador para seu id ('brave'|'chrome'|'edge'|'firefox').
 * Retorna null se o texto não mencionar navegador específico.
 * "navegador" sozinho => null (usa o padrão Brave -> SO).
 */
export function resolveBrowserId(raw) {
  const key = normalizeKey(raw);
  if (!key) return null;
  for (const [id, b] of Object.entries(BROWSERS)) {
    const hit = b.aliases.some((a) => {
      const alias = normalizeKey(a);
      if (!alias) return false;
      const re = new RegExp(`(^|\\s)${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`);
      return re.test(key);
    });
    if (hit) return id;
  }
  return null;
}

/**
 * Detecta se o texto é APENAS um pedido de navegador ("abre o chrome",
 * "inicia o firefox") sem site/app — retorna { browserId } ou null.
 */
export function extractBrowserOnly(raw) {
  const key = normalizeKey(raw);
  const bid = resolveBrowserId(key);
  if (!bid) return null;
  const b = BROWSERS[bid];
  let rest = ` ${key} `;
  for (const a of b.aliases) {
    const alias = normalizeKey(a).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    rest = rest.replace(new RegExp(`\\b${alias}\\b`, 'g'), ' ');
  }
  rest = rest
    .replace(/\b(navegador|browser|navegadores|internet|por favor|pf|ai|o|a|os|as|um|uma|pra|para|no|na)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Sobras como "abre", "inicia", verbos de abertura são ignoradas
  const verbs = /^(abre|abrir|abra|open|inicia|iniciar|executa|executar|roda|rode|lança|lanca|coloca|bota|dispara|quero|pode|poderia)?$/;
  const leftover = rest.split(' ').filter(Boolean);
  if (leftover.length === 0 || leftover.every((w) => verbs.test(w))) {
    return { browserId: bid };
  }
  return null;
}

/**
 * Mapa case-insensitive de apelidos para busca precisa de janelas abertas (Win & Linux).
 */
export const WINDOW_ALIASES = [
  { aliases: ['explorador', 'gerenciador de arquivos', 'pastas', 'arquivos', 'explorer'], procs: ['explorer', 'nautilus', 'dolphin', 'thunar', 'nemo', 'pcmanfm'] },
  { aliases: ['bloco de notas', 'notas', 'notepad', 'editor de texto', 'texto'], procs: ['notepad', 'gedit', 'gnome-text-editor', 'kate', 'mousepad', 'xed'] },
  { aliases: ['calculadora', 'calc'], procs: ['calculatorapp', 'calc', 'gnome-calculator', 'kcalc'] },
  { aliases: ['configuracoes', 'configurações', 'ajustes', 'settings'], procs: ['systemsettings', 'gnome-control-center'] },
  { aliases: ['gerenciador de tarefas', 'tarefas', 'monitor', 'taskmgr'], procs: ['taskmgr', 'gnome-system-monitor', 'ksysguard', 'htop'] },
  { aliases: ['edge', 'navegador edge'], procs: ['msedge'] },
  { aliases: ['paint', 'desenho', 'pintura'], procs: ['mspaint', 'gimp', 'kolourpaint', 'mypaint'] },
  { aliases: ['relogio', 'relógio', 'alarme', 'clock'], procs: ['time', 'windowsclock', 'gnome-clocks'] },
  { aliases: ['terminal', 'cmd', 'prompt', 'powershell', 'console'], procs: ['windowsterminal', 'cmd', 'powershell', 'pwsh', 'gnome-terminal', 'konsole', 'xfce4-terminal', 'kitty', 'alacritty'], isShell: true },
  { aliases: ['chrome', 'google chrome', 'google-chrome'], procs: ['chrome', 'google-chrome', 'chromium'] },
  { aliases: ['brave', 'navegador brave', 'brave-browser'], procs: ['brave', 'brave-browser'] },
  { aliases: ['firefox'], procs: ['firefox'] },
  { aliases: ['vscode', 'vs code', 'code', 'visual studio code'], procs: ['code', 'codium'] },
  { aliases: ['discord'], procs: ['discord'] },
  { aliases: ['spotify'], procs: ['spotify'] },
  { aliases: ['whatsapp'], procs: ['whatsapp'] },
  { aliases: ['telegram'], procs: ['telegram', 'telegram-desktop'] },
  { aliases: ['word'], procs: ['winword'] },
  { aliases: ['excel'], procs: ['excel'] },
  { aliases: ['powerpoint'], procs: ['powerpnt'] },
  { aliases: ['obs'], procs: ['obs64', 'obs'] },
  { aliases: ['steam'], procs: ['steam'] },
  { aliases: ['vlc'], procs: ['vlc'] },
  { aliases: ['notion'], procs: ['notion'] },
  { aliases: ['antigravity'], procs: ['antigravity'] }
];

export function resolveWindowCandidates(rawTarget) {
  const q = normalizeKey(rawTarget);
  if (!q) return { query: '', procs: [], wantsShell: false };
  const group = WINDOW_ALIASES.find(
    (g) => g.aliases.some((a) => normalizeKey(a) === q || q.includes(normalizeKey(a))) || g.procs.some((p) => p === q)
  );
  if (group) {
    return {
      query: q,
      procs: group.procs,
      aliases: group.aliases.map(normalizeKey),
      wantsShell: Boolean(group.isShell)
    };
  }
  return {
    query: q,
    procs: [q],
    aliases: [q],
    wantsShell: /\b(cmd|prompt|powershell|pwsh|conhost|terminal|windowsterminal|bash|zsh|konsole)\b/i.test(q)
  };
}
