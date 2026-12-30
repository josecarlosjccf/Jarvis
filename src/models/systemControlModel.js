import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import QRCode from 'qrcode';
import {
  resolveSiteUrl,
  resolveApp,
  looksLikeUrl,
  resolveWindowCandidates,
  BROWSERS,
  resolveBrowserId,
  extractBrowserOnly
} from '../../JARVIS_Server/config/appsConfig.js';

const execFileAsync = promisify(execFile);
const IS_WIN = process.platform === 'win32';
const IS_LINUX = process.platform === 'linux';

const DEFAULT_TIMEOUT = 9000;

async function run(cmd, args = [], opts = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: opts.timeout || DEFAULT_TIMEOUT,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
      ...opts
    });
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (err) {
    return {
      ok: false,
      stdout: String(err.stdout || ''),
      stderr: String(err.stderr || err.message || ''),
      code: err.code
    };
  }
}

/** Executa um script PowerShell via -EncodedCommand (sem problemas de escape). */
function psEncoded(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

async function runPs(script, timeout = DEFAULT_TIMEOUT) {
  return run(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', psEncoded(script)],
    { timeout }
  );
}

/**
 * Envia teclas de mídia do Windows via WScript.Shell.SendKeys.
 * vk: 173 = mute, 174 = volume down, 175 = volume up.
 */
async function winSendVolumeKeys(vks, timeout = 15000) {
  const body = vks
    .map((vk) => `$ws.SendKeys([string][char]${vk}); Start-Sleep -Milliseconds 70;`)
    .join('\n');
  return runPs(`$ws = New-Object -ComObject WScript.Shell\n${body}\n'OK'`, timeout);
}

/* ------------------------------------------------------------------ */
/* Atalhos de teclado — tabela VK (Win) + nomes (xdotool/Linux)        */
/* ------------------------------------------------------------------ */

const SHORTCUT_MODS = {
  ctrl: { vk: 17, xdo: 'ctrl' },
  control: { vk: 17, xdo: 'ctrl' },
  alt: { vk: 18, xdo: 'alt' },
  shift: { vk: 16, xdo: 'shift' },
  win: { vk: 91, xdo: 'super' },
  windows: { vk: 91, xdo: 'super' },
  super: { vk: 91, xdo: 'super' },
  meta: { vk: 91, xdo: 'super' },
  cmd: { vk: 91, xdo: 'super' },
  command: { vk: 91, xdo: 'super' }
};

const SHORTCUT_KEYS = {
  esc: { vk: 27, xdo: 'Escape' }, escape: { vk: 27, xdo: 'Escape' },
  enter: { vk: 13, xdo: 'Return' }, return: { vk: 13, xdo: 'Return' },
  tab: { vk: 9, xdo: 'Tab' },
  space: { vk: 32, xdo: 'space' }, espaco: { vk: 32, xdo: 'space' },
  backspace: { vk: 8, xdo: 'BackSpace' }, back: { vk: 8, xdo: 'BackSpace' },
  delete: { vk: 46, xdo: 'Delete' }, del: { vk: 46, xdo: 'Delete' },
  insert: { vk: 45, xdo: 'Insert' }, ins: { vk: 45, xdo: 'Insert' },
  home: { vk: 36, xdo: 'Home' }, end: { vk: 35, xdo: 'End' },
  pageup: { vk: 33, xdo: 'Page_Up' }, pgup: { vk: 33, xdo: 'Page_Up' },
  pagedown: { vk: 34, xdo: 'Page_Down' }, pgdn: { vk: 34, xdo: 'Page_Down' },
  page_up: { vk: 33, xdo: 'Page_Up' }, page_down: { vk: 34, xdo: 'Page_Down' },
  up: { vk: 38, xdo: 'Up' }, down: { vk: 40, xdo: 'Down' },
  left: { vk: 37, xdo: 'Left' }, right: { vk: 39, xdo: 'Right' },
  seta_cima: { vk: 38, xdo: 'Up' }, seta_baixo: { vk: 40, xdo: 'Down' },
  seta_esquerda: { vk: 37, xdo: 'Left' }, seta_direita: { vk: 39, xdo: 'Right' },
  printscreen: { vk: 44, xdo: 'Print' }, prtsc: { vk: 44, xdo: 'Print' },
  pause: { vk: 19, xdo: 'Pause' }, break: { vk: 19, xdo: 'Pause' },
  capslock: { vk: 20, xdo: 'Caps_Lock' },
  numlock: { vk: 144, xdo: 'Num_Lock' }, scrolllock: { vk: 145, xdo: 'Scroll_Lock' },
  menu: { vk: 93, xdo: 'Menu' }, apps: { vk: 93, xdo: 'Menu' },
  ';': { vk: 186, xdo: 'semicolon' }, '=': { vk: 187, xdo: 'equal' },
  ',': { vk: 188, xdo: 'comma' }, '-': { vk: 189, xdo: 'minus' },
  '.': { vk: 190, xdo: 'period' }, '/': { vk: 191, xdo: 'slash' },
  '`': { vk: 192, xdo: 'grave' }, '[': { vk: 219, xdo: 'bracketleft' },
  '\\': { vk: 220, xdo: 'backslash' }, ']': { vk: 221, xdo: 'bracketright' },
  "'": { vk: 222, xdo: 'apostrophe' },
  /* símbolos que exigem Shift */
  '!': { vk: 49, xdo: '1', shift: true }, '@': { vk: 50, xdo: '2', shift: true },
  '#': { vk: 51, xdo: '3', shift: true }, '$': { vk: 52, xdo: '4', shift: true },
  '%': { vk: 53, xdo: '5', shift: true }, '^': { vk: 54, xdo: '6', shift: true },
  '&': { vk: 55, xdo: '7', shift: true }, '*': { vk: 56, xdo: '8', shift: true },
  '(': { vk: 57, xdo: '9', shift: true }, ')': { vk: 48, xdo: '0', shift: true },
  '_': { vk: 189, xdo: 'minus', shift: true }, '+': { vk: 187, xdo: 'equal', shift: true },
  '{': { vk: 219, xdo: 'bracketleft', shift: true }, '}': { vk: 221, xdo: 'bracketright', shift: true },
  '|': { vk: 220, xdo: 'backslash', shift: true }, ':': { vk: 186, xdo: 'semicolon', shift: true },
  '"': { vk: 222, xdo: 'apostrophe', shift: true }, '<': { vk: 188, xdo: 'comma', shift: true },
  '>': { vk: 190, xdo: 'period', shift: true }, '?': { vk: 191, xdo: 'slash', shift: true },
  '~': { vk: 192, xdo: 'grave', shift: true }
};

// Letras, dígitos, F1-F24 e numpad
for (let i = 0; i < 26; i++) {
  const ch = String.fromCharCode(97 + i);
  SHORTCUT_KEYS[ch] = { vk: 65 + i, xdo: ch };
}
for (let i = 0; i < 10; i++) {
  SHORTCUT_KEYS[String(i)] = { vk: 48 + i, xdo: String(i) };
  SHORTCUT_KEYS[`numpad${i}`] = { vk: 96 + i, xdo: `KP_${i}` };
  SHORTCUT_KEYS[`f${i + 1}`] = null; // placeholder removido abaixo
}
for (let i = 1; i <= 24; i++) {
  SHORTCUT_KEYS[`f${i}`] = { vk: 111 + i, xdo: `F${i}` };
}
SHORTCUT_KEYS['numpad+'] = { vk: 107, xdo: 'KP_Add' };
SHORTCUT_KEYS['numpad-'] = { vk: 109, xdo: 'KP_Subtract' };
SHORTCUT_KEYS['numpad*'] = { vk: 106, xdo: 'KP_Multiply' };
SHORTCUT_KEYS['numpad/'] = { vk: 111, xdo: 'KP_Divide' };
SHORTCUT_KEYS['numpad.'] = { vk: 110, xdo: 'KP_Delete' };
for (const k of Object.keys(SHORTCUT_KEYS)) {
  if (SHORTCUT_KEYS[k] === null) delete SHORTCUT_KEYS[k];
}

/**
 * Faz parse de combos como 'ctrl+shift+esc', 'alt+f4', 'win+r', 'enter'.
 * Retorna { ok, mods:[{vk,xdo}], key:{vk,xdo}, xdoCombo } ou { ok:false, error }.
 */
export function parseShortcutCombo(raw) {
  const combo = String(raw || '').trim().toLowerCase();
  if (!combo) return { ok: false, error: 'Informe a combinação de teclas (ex.: ctrl+c).' };

  // Aceita '+' ou espaços como separador; nomes compostos com espaço são normalizados.
  const normalized = combo
    .replace(/page\s*up/g, 'pageup').replace(/page\s*down/g, 'pagedown')
    .replace(/print\s*screen/g, 'printscreen').replace(/caps\s*lock/g, 'capslock')
    .replace(/num\s*lock/g, 'numlock').replace(/scroll\s*lock/g, 'scrolllock')
    .replace(/seta\s+cima/g, 'up').replace(/seta\s+baixo/g, 'down')
    .replace(/seta\s+esquerda/g, 'left').replace(/seta\s+direita/g, 'right')
    .replace(/\s+/g, '+');

  const tokens = normalized.split('+').map((t) => t.trim()).filter(Boolean);
  if (tokens.length === 0) return { ok: false, error: 'Combinação vazia.' };

  const mods = [];
  const keys = [];
  const seenMods = new Set();
  let needShift = false;

  for (const token of tokens) {
    if (SHORTCUT_MODS[token]) {
      if (!seenMods.has(token)) {
        seenMods.add(token);
        mods.push(SHORTCUT_MODS[token]);
      }
      continue;
    }
    const k = SHORTCUT_KEYS[token];
    if (!k) return { ok: false, error: `Tecla não reconhecida: "${token}".` };
    if (k.shift) needShift = true;
    keys.push(k);
  }

  if (keys.length !== 1) {
    return { ok: false, error: 'Informe exatamente uma tecla principal (ex.: ctrl+shift+esc).' };
  }
  if (needShift && !mods.some((m) => m.vk === 16)) {
    mods.unshift(SHORTCUT_MODS.shift);
  }

  const key = keys[0];
  const xdoParts = [...mods.map((m) => m.xdo), key.xdo];
  return { ok: true, mods, key, xdoCombo: xdoParts.join('+') };
}

/* ------------------------------------------------------------------ */
/* Detecção de binários no Linux                                       */
/* ------------------------------------------------------------------ */

const linuxCmdCache = new Map();

async function linuxHas(cmd) {
  if (linuxCmdCache.has(cmd)) return linuxCmdCache.get(cmd);
  const safe = /^[\w.+-]+$/.test(cmd) ? cmd : null;
  let found = false;
  if (safe) {
    const r = await run('sh', ['-c', `command -v ${safe}`], { timeout: 4000 });
    found = r.ok && r.stdout.trim().length > 0;
  }
  linuxCmdCache.set(cmd, found);
  return found;
}

async function findLinuxCmd(names) {
  for (const n of names) {
    if (await linuxHas(n)) return n;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Pastas padrão do usuário (multiplataforma)                          */
/* ------------------------------------------------------------------ */

async function resolvePicturesDir() {
  if (IS_WIN) {
    const r = await runPs("[Environment]::GetFolderPath('MyPictures')", 5000);
    const p = r.stdout.trim().split(/\r?\n/).pop()?.trim();
    if (p && p.length > 2) {
      try {
        fs.mkdirSync(p, { recursive: true });
        return p;
      } catch { /* fallback abaixo */ }
    }
  } else if (IS_LINUX) {
    const r = await run('xdg-user-dir', ['PICTURES'], { timeout: 4000 });
    const p = r.stdout.trim().split(/\r?\n/).pop()?.trim();
    if (p && p.startsWith('/')) {
      try {
        fs.mkdirSync(p, { recursive: true });
        return p;
      } catch { /* fallback abaixo */ }
      }
  }
  const candidates = [
    path.join(os.homedir(), 'Pictures'),
    path.join(os.homedir(), 'Imagens'),
    path.join(os.homedir(), 'Imágenes'),
    path.join(os.homedir(), 'OneDrive', 'Pictures'),
    path.join(os.homedir(), 'OneDrive', 'Imagens')
  ];
  for (const c of candidates) {
    try {
      fs.mkdirSync(c, { recursive: true });
      return c;
    } catch { /* tenta próximo */ }
  }
  return os.homedir();
}

/* ------------------------------------------------------------------ */
/* Print / captura de tela → pasta Imagens do usuário                  */
/* ------------------------------------------------------------------ */

function timestampForFile() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

async function winScreenshot(outPath) {
  const script = `
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bmp.Size)
$bmp.Save('${outPath.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
'SAVED'
`;
  const r = await runPs(script, 15000);
  return r.stdout.includes('SAVED');
}

async function linuxScreenshot(outPath) {
  const attempts = [
    ['gnome-screenshot', ['-f', outPath]],
    ['spectacle', ['-b', '-n', '-o', outPath]],
    ['scrot', [outPath]],
    ['grim', [outPath]],
    ['import', ['-window', 'root', outPath]]
  ];
  for (const [cmd, args] of attempts) {
    if (!(await linuxHas(cmd))) continue;
    const r = await run(cmd, args, { timeout: 12000 });
    if (r.ok && fs.existsSync(outPath)) return cmd;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Bateria / Energia                                                   */
/* ------------------------------------------------------------------ */

async function winBattery() {
  const script = `
Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
$lineStatus = $null
try { $lineStatus = [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus.ToString() } catch {}
try {
  $b = Get-CimInstance Win32_Battery -ErrorAction Stop | Select-Object -First 1
  if (-not $b) { 'NO_BATTERY' } else { "$($b.EstimatedChargeRemaining)|$($b.BatteryStatus)|$lineStatus" }
} catch { 'NO_BATTERY' }
`;
  const r = await runPs(script, 8000);
  const line = r.stdout.trim().split(/\r?\n/).pop() || '';
  if (line === 'NO_BATTERY' || !line.includes('|')) return null;
  const [pctStr, statusStr, lineStatus = ''] = line.split('|');
  const percent = parseInt(pctStr, 10);
  const status = parseInt(statusStr, 10);
  if (!Number.isFinite(percent)) return null;

  const acOnline = /Online/i.test(lineStatus)
    ? true
    : /Offline/i.test(lineStatus)
      ? false
      : status === 2 || status === 6 || status === 7 || status === 8 || status === 9;

  const isCharging = acOnline && status !== 3 && percent < 100;
  return {
    percent,
    plugged: acOnline,
    pluggedIn: acOnline,
    charging: isCharging,
    isCharging
  };
}

async function linuxBattery() {
  const base = '/sys/class/power_supply';
  try {
    const entries = fs.readdirSync(base);
    const batDir = entries.find((e) => /^(BAT|battery)/i.test(e));
    if (!batDir) return null;
    const batPath = path.join(base, batDir);
    const percent = parseInt(fs.readFileSync(path.join(batPath, 'capacity'), 'utf8').trim(), 10);
    if (!Number.isFinite(percent)) return null;

    let status = '';
    try {
      status = fs.readFileSync(path.join(batPath, 'status'), 'utf8').trim();
    } catch { /* opcional */ }

    let plugged = null;
    for (const e of entries) {
      if (/^(AC|ADP|ACAD|LINE|charger)/i.test(e)) {
        try {
          const online = fs.readFileSync(path.join(base, e, 'online'), 'utf8').trim();
          if (online === '1') { plugged = true; break; }
          if (online === '0') plugged = false;
        } catch { /* tenta próximo */ }
      }
    }
    if (plugged === null) {
      plugged = /^(charging|full)$/i.test(status);
    }
    const isCharging = /^charging$/i.test(status);
    return { percent, plugged, pluggedIn: plugged, charging: isCharging, isCharging, status };
  } catch {
    const upower = await findLinuxCmd(['upower']);
    if (upower) {
      const r = await run(upower, ['-i', '/org/freedesktop/UPower/devices/battery_BAT0']);
      const pctM = r.stdout.match(/percentage:\s*(\d+)%/);
      const stateM = r.stdout.match(/state:\s*(\w+)/);
      if (pctM) {
        const state = (stateM?.[1] || '').toLowerCase();
        return {
          percent: parseInt(pctM[1], 10),
          plugged: ['charging', 'fully-charged', 'pending-charge'].includes(state),
          charging: state === 'charging',
          status: state
        };
      }
    }
    const acpi = await findLinuxCmd(['acpi']);
    if (acpi) {
      const r = await run(acpi, ['-b']);
      const pctM = r.stdout.match(/(\d+)%/);
      if (pctM) {
        return {
          percent: parseInt(pctM[1], 10),
          plugged: /charging|ac adapter/i.test(r.stdout),
          charging: /charging/i.test(r.stdout),
          status: r.stdout.trim()
        };
      }
    }
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Clipboard                                                           */
/* ------------------------------------------------------------------ */

async function runWithInput(cmd, args, inputText, timeout = 8000) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok, stdout, stderr });
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* noop */ }
      done(false);
    }, timeout);
    const child = spawn(cmd, args, { windowsHide: true });
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', () => done(false));
    child.on('close', (code) => done(code === 0));
    try {
      child.stdin.write(inputText, 'utf8');
      child.stdin.end();
    } catch {
      done(false);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Model                                                               */
/* ------------------------------------------------------------------ */

export class SystemControlModel {
  constructor() {
    this.platform = process.platform;
  }

  /* ---------------- Abertura de sites / aplicativos ---------------- */

  /** Caminhos de executáveis de navegador no Windows (env vars, sem hardcode). */
  static winBrowserExeCandidates(browserId) {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pfx = process.env['ProgramFiles(x86)'] || pf;
    const lad = process.env.LOCALAPPDATA || '';
    switch (browserId) {
      case 'brave':
        return [
          lad && path.join(lad, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
          path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
          path.join(pfx, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
        ].filter(Boolean);
      case 'chrome':
        return [
          lad && path.join(lad, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(pfx, 'Google', 'Chrome', 'Application', 'chrome.exe')
        ].filter(Boolean);
      case 'edge':
        return [
          path.join(pfx, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
          path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
        ];
      case 'firefox':
        return [
          path.join(pf, 'Mozilla Firefox', 'firefox.exe'),
          path.join(pfx, 'Mozilla Firefox', 'firefox.exe')
        ];
      default:
        return [];
    }
  }

  /** Localiza o executável de um navegador no Windows (paths conhecidos + PATH). */
  async findWinBrowserExe(browserId) {
    for (const p of SystemControlModel.winBrowserExeCandidates(browserId)) {
      try {
        if (fs.existsSync(p)) return p;
      } catch { /* tenta próximo */ }
    }
    for (const name of BROWSERS[browserId]?.win || []) {
      const w = await run('where', [name], { timeout: 4000 });
      const exe = w.stdout.trim().split(/\r?\n/).map((s) => s.trim()).find(Boolean);
      if (exe && fs.existsSync(exe)) return exe;
    }
    return null;
  }

  /**
   * Abre uma URL. Ordem: navegador pedido -> Brave -> navegador padrão do SO.
   * `browser` aceita id ('brave'|'chrome'|'edge'|'firefox') ou texto livre.
   */
  async openUrl(url, browser = null) {
    const target = String(url || '').trim();
    if (!target) throw new Error('Nenhum destino informado.');
    const reqBrowser = resolveBrowserId(browser) || (browser ? String(browser).toLowerCase() : null);
    const order = reqBrowser && BROWSERS[reqBrowser] && reqBrowser !== 'brave'
      ? [reqBrowser, 'brave']
      : ['brave'];

    if (IS_WIN) {
      for (const bid of order) {
        const exe = await this.findWinBrowserExe(bid);
        if (exe) {
          try {
            const child = spawn(exe, [target], { detached: true, stdio: 'ignore', windowsHide: false });
            child.unref();
            return { openedWith: path.basename(exe), browser: bid };
          } catch { /* tenta próximo */ }
        }
      }
      // Fallback final: navegador padrão do sistema
      await run('cmd.exe', ['/d', '/s', '/c', 'start', '""', target], { timeout: 6000 });
      return { openedWith: 'navegador padrão do sistema' };
    }

    if (IS_LINUX) {
      for (const bid of order) {
        for (const spec of BROWSERS[bid]?.linux || []) {
          try {
            if (spec.startsWith('flatpak:')) {
              const child = spawn('flatpak', ['run', spec.slice(8), target], { detached: true, stdio: 'ignore' });
              child.unref();
              return { openedWith: `flatpak ${spec.slice(8)}`, browser: bid };
            }
            if (spec.startsWith('snap:')) {
              const child = spawn('snap', ['run', spec.slice(5), target], { detached: true, stdio: 'ignore' });
              child.unref();
              return { openedWith: `snap ${spec.slice(5)}`, browser: bid };
            }
            const bin = await findLinuxCmd([spec]);
            if (bin) {
              const child = spawn(bin, [target], { detached: true, stdio: 'ignore' });
              child.unref();
              return { openedWith: bin, browser: bid };
            }
          } catch { /* tenta próximo */ }
        }
      }
      // Fallback final: navegador padrão do sistema
      try {
        const child = spawn('xdg-open', [target], { detached: true, stdio: 'ignore' });
        child.unref();
        return { openedWith: 'xdg-open (padrão do sistema)' };
      } catch {
        throw new Error('Nenhum navegador encontrado neste sistema.');
      }
    }

    throw new Error(`Plataforma não suportada para abertura de URLs: ${this.platform}`);
  }

  async openAppOrSite(rawTarget) {
    const target = String(rawTarget || '').trim();
    if (!target) throw new Error('Informe o aplicativo ou site a abrir.');

    // Pedido explícito só de navegador ("abre o chrome", "inicia o firefox")
    const browserOnly = extractBrowserOnly(target);
    if (browserOnly) {
      const r = await this.openUrl('about:blank', browserOnly.browserId);
      return { kind: 'browser', browser: browserOnly.browserId, url: 'about:blank', ...r };
    }
    // Navegador mencionado junto do destino ("youtube no firefox")
    const browserHint = resolveBrowserId(target);

    const siteUrl = resolveSiteUrl(target);
    if (siteUrl) {
      const r = await this.openUrl(siteUrl, browserHint);
      return { kind: 'site', url: siteUrl, ...r };
    }

    if (looksLikeUrl(target)) {
      const url = /^https?:\/\//i.test(target) ? target : `https://${target}`;
      const r = await this.openUrl(url, browserHint);
      return { kind: 'url', url, ...r };
    }

    const app = resolveApp(target);
    if (app) {
      const isFileManager = app.id === 'explorador' || app.id === 'arquivos';
      const commands = IS_WIN ? app.win : app.linux;
      const extraArgs = isFileManager ? [os.homedir()] : [];
      if (IS_LINUX) {
        for (const cmd of commands) {
          if (!(await linuxHas(cmd))) continue;
          const args = cmd === 'xdg-open' ? [os.homedir()] : extraArgs;
          try {
            const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
            child.unref();
            return { kind: 'app', app: app.id, openedWith: cmd };
          } catch { /* tenta próximo */ }
        }
        throw new Error(
          `Nenhum comando encontrado para "${target}" no Linux (tentados: ${commands.join(', ')}).`
        );
      }
      const cmd = commands[0];
      try {
        const child = spawn(cmd, extraArgs, {
          detached: true,
          stdio: 'ignore',
          shell: true,
          windowsHide: false
        });
        child.unref();
        return { kind: 'app', app: app.id, openedWith: cmd };
      } catch (err) {
        throw new Error(`Falha ao abrir "${target}": ${err.message}`);
      }
    }

    const url = `https://www.google.com/search?q=${encodeURIComponent(target)}`;
    const r = await this.openUrl(url, browserHint);
    return { kind: 'search', url, ...r };
  }

  /* ---------------------------- Screenshot ------------------------- */

  async takeScreenshot() {
    const picturesDir = await resolvePicturesDir();
    const fileName = `JARVIS_Print_${timestampForFile()}.png`;
    const outPath = path.join(picturesDir, fileName);

    const ok = IS_WIN ? await winScreenshot(outPath) : IS_LINUX ? Boolean(await linuxScreenshot(outPath)) : false;
    if (!ok || !fs.existsSync(outPath)) {
      throw new Error('Falha ao capturar a tela (nenhuma ferramenta de screenshot disponível).');
    }
    return { path: outPath, filename: fileName, dir: picturesDir };
  }

  /* ----------------------------- Bateria --------------------------- */

  async getBattery() {
    return IS_WIN ? winBattery() : IS_LINUX ? linuxBattery() : null;
  }

  /* ---------------------------- Clipboard -------------------------- */

  async readClipboard() {
    if (IS_WIN) {
      const r = await runPs('Get-Clipboard -Raw', 6000);
      if (!r.ok) throw new Error('Falha ao ler a área de transferência.');
      return { text: r.stdout.replace(/\r?\n$/, '') };
    }
    if (IS_LINUX) {
      const wl = await findLinuxCmd(['wl-paste']);
      if (wl) {
        const r = await run(wl, ['--no-newline']);
        if (r.ok) return { text: r.stdout };
      }
      const xclip = await findLinuxCmd(['xclip']);
      if (xclip) {
        const r = await run(xclip, ['-selection', 'clipboard', '-o']);
        if (r.ok) return { text: r.stdout };
      }
      const xsel = await findLinuxCmd(['xsel']);
      if (xsel) {
        const r = await run(xsel, ['-b', '-o']);
        if (r.ok) return { text: r.stdout };
      }
      throw new Error('Nenhuma ferramenta de clipboard encontrada (wl-paste, xclip ou xsel).');
    }
    throw new Error(`Clipboard não suportado em ${this.platform}.`);
  }

  async writeClipboard(text) {
    const value = String(text ?? '');
    if (IS_WIN) {
      const encoded = Buffer.from(value, 'utf8').toString('base64');
      const script = `$t=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'));Set-Clipboard -Value $t`;
      const r = await runPs(script, 6000);
      if (!r.ok) throw new Error('Falha ao copiar para a área de transferência.');
      return { copied: true };
    }
    if (IS_LINUX) {
      const wl = await findLinuxCmd(['wl-copy']);
      if (wl) {
        const r = await runWithInput(wl, [], value);
        if (r.ok) return { copied: true };
      }
      const xclip = await findLinuxCmd(['xclip']);
      if (xclip) {
        const r = await runWithInput(xclip, ['-selection', 'clipboard'], value);
        if (r.ok) return { copied: true };
      }
      const xsel = await findLinuxCmd(['xsel']);
      if (xsel) {
        const r = await runWithInput(xsel, ['-b', '-i'], value);
        if (r.ok) return { copied: true };
      }
      throw new Error('Nenhuma ferramenta de clipboard encontrada (wl-copy, xclip ou xsel).');
    }
    throw new Error(`Clipboard não suportado em ${this.platform}.`);
  }

  /* --------------------------- Bloquear tela ----------------------- */

  async lockScreen() {
    if (IS_WIN) {
      const r = await run('rundll32.exe', ['user32.dll,LockWorkStation'], { timeout: 5000 });
      if (!r.ok) throw new Error('Falha ao bloquear a tela.');
      return { locked: true };
    }
    if (IS_LINUX) {
      const attempts = [
        ['loginctl', ['lock-session']],
        ['xdg-screensaver', ['lock']],
        ['gnome-screensaver-command', ['-l']],
        ['qdbus', ['org.freedesktop.ScreenSaver', '/ScreenSaver', 'Lock']],
        ['busctl', ['--user', 'call', 'org.freedesktop.ScreenSaver', '/ScreenSaver', 'org.freedesktop.ScreenSaver', 'Lock']]
      ];
      for (const [cmd, args] of attempts) {
        if (!(await linuxHas(cmd))) continue;
        const r = await run(cmd, args, { timeout: 6000 });
        if (r.ok) return { locked: true, via: cmd };
      }
      throw new Error('Nenhum método de bloqueio de tela disponível neste sistema.');
    }
    throw new Error(`Bloqueio de tela não suportado em ${this.platform}.`);
  }

  /* ----------------------- Volume (absoluto / +/-) ----------------- */

  async getVolume() {
    if (IS_WIN) {
      const script = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume aev); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }
public class AudioVol {
  static IAudioEndpointVolume Ep() {
    var enumerator = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
    IMMDevice dev = null;
    enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
    IAudioEndpointVolume aev = null;
    var iid = typeof(IAudioEndpointVolume).GUID;
    dev.Activate(ref iid, 23, 0, out aev);
    return aev;
  }
  public static float Get() { float v; Ep().GetMasterVolumeLevelScalar(out v); return v; }
  public static void Set(float v) { Ep().SetMasterVolumeLevelScalar(v, Guid.Empty); }
  public static void Mute(bool m) { Ep().SetMute(m, Guid.Empty); }
}
"@ -ErrorAction SilentlyContinue
[math]::Round([AudioVol]::Get() * 100)
`;
      const r = await runPs(script, 8000);
      const val = parseInt(r.stdout.trim().split(/\r?\n/).pop(), 10);
      if (Number.isFinite(val)) return Math.max(0, Math.min(100, val));
      return null;
    }
    if (IS_LINUX) {
      if (await linuxHas('wpctl')) {
        const r = await run('wpctl', ['get-volume', '@DEFAULT_AUDIO_SINK@']);
        const m = r.stdout.match(/([\d.]+)/);
        if (m) return Math.round(parseFloat(m[1]) * 100);
      }
      if (await linuxHas('pactl')) {
        const r = await run('pactl', ['get-sink-volume', '@DEFAULT_SINK@']);
        const m = r.stdout.match(/(\d+)%/);
        if (m) return parseInt(m[1], 10);
      }
      if (await linuxHas('amixer')) {
        const r = await run('amixer', ['get', 'Master']);
        const m = r.stdout.match(/\[(\d+)%\]/);
        if (m) return parseInt(m[1], 10);
      }
    }
    return null;
  }

  async setVolume(level) {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(level))));
    if (!Number.isFinite(clamped)) throw new Error('Valor de volume inválido.');

    if (IS_WIN) {
      const scalar = (clamped / 100).toFixed(2);
      const script = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume aev); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }
public class AudioVol {
  static IAudioEndpointVolume Ep() {
    var enumerator = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
    IMMDevice dev = null;
    enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
    IAudioEndpointVolume aev = null;
    var iid = typeof(IAudioEndpointVolume).GUID;
    dev.Activate(ref iid, 23, 0, out aev);
    return aev;
  }
  public static void Set(float v) { Ep().SetMasterVolumeLevelScalar(v, Guid.Empty); }
}
"@ -ErrorAction SilentlyContinue
[AudioVol]::Set([single]${scalar})
'OK'
`;
      const r = await runPs(script, 8000);
      if (r.stdout.includes('OK')) return { volume: clamped };

      // Fallback: teclas de volume do Windows (VK_VOLUME_DOWN=174, VK_VOLUME_UP=175)
      const cur = await this.getVolume();
      const base = cur === null ? 50 : cur;
      const diff = clamped - base;
      if (diff === 0) return { volume: clamped, via: 'already' };
      const steps = Math.min(60, Math.max(1, Math.round(Math.abs(diff) / 2)));
      const key = diff > 0 ? 175 : 174;
      await winSendVolumeKeys(Array(steps).fill(key));
      return { volume: clamped, via: 'sendkeys', approximate: true };
    }
    if (IS_LINUX) {
      if (await linuxHas('wpctl')) {
        const r = await run('wpctl', ['set-volume', '@DEFAULT_AUDIO_SINK@', `${clamped}%`]);
        if (r.ok) return { volume: clamped, via: 'wpctl' };
      }
      if (await linuxHas('pactl')) {
        const r = await run('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${clamped}%`]);
        if (r.ok) return { volume: clamped, via: 'pactl' };
      }
      if (await linuxHas('amixer')) {
        const r = await run('amixer', ['set', 'Master', `${clamped}%`]);
        if (r.ok) return { volume: clamped, via: 'amixer' };
      }
      throw new Error('Nenhuma ferramenta de volume encontrada (wpctl, pactl ou amixer).');
    }
    throw new Error(`Volume não suportado em ${this.platform}.`);
  }

  async adjustVolume(delta) {
    const current = await this.getVolume();
    const base = current === null ? 50 : current;
    return this.setVolume(base + Number(delta || 0));
  }

  async setMute(muted) {
    const m = Boolean(muted);
    if (IS_WIN) {
      const script = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume aev); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }
public class AudioVol {
  static IAudioEndpointVolume Ep() {
    var enumerator = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
    IMMDevice dev = null;
    enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
    IAudioEndpointVolume aev = null;
    var iid = typeof(IAudioEndpointVolume).GUID;
    dev.Activate(ref iid, 23, 0, out aev);
    return aev;
  }
  public static void Mute(bool m) { Ep().SetMute(m, Guid.Empty); }
}
"@ -ErrorAction SilentlyContinue
[AudioVol]::Mute($${m})
'OK'
`;
      const r = await runPs(script, 8000);
      if (r.stdout.includes('OK')) return { muted: m };

      // Fallback: VK_VOLUME_MUTE alterna o mudo (estado exato indisponível)
      const k = await winSendVolumeKeys([173], 8000);
      if (k.stdout.includes('OK')) return { muted: m, via: 'sendkeys', toggled: true };
      throw new Error('Falha ao alterar o mudo no Windows.');
    }
    if (IS_LINUX) {
      if (await linuxHas('wpctl')) {
        await run('wpctl', ['set-mute', '@DEFAULT_AUDIO_SINK@', m ? '1' : '0']);
        return { muted: m, via: 'wpctl' };
      }
      if (await linuxHas('pactl')) {
        await run('pactl', ['set-sink-mute', '@DEFAULT_SINK@', m ? '1' : '0']);
        return { muted: m, via: 'pactl' };
      }
      if (await linuxHas('amixer')) {
        await run('amixer', ['set', 'Master', m ? 'mute' : 'unmute']);
        return { muted: m, via: 'amixer' };
      }
    }
    throw new Error(`Controle de mudo não suportado em ${this.platform}.`);
  }

  /* ----------------------- Brilho (absoluto / +/-) ----------------- */

  async getBrightness() {
    if (IS_WIN) {
      const r = await runPs(
        '(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction SilentlyContinue | Select-Object -First 1).CurrentBrightness',
        6000
      );
      const val = parseInt(r.stdout.trim(), 10);
      return Number.isFinite(val) ? Math.max(0, Math.min(100, val)) : null;
    }
    if (IS_LINUX) {
      if (await linuxHas('brightnessctl')) {
        const cur = await run('brightnessctl', ['get']);
        const max = await run('brightnessctl', ['max']);
        const c = parseFloat(cur.stdout.trim());
        const m = parseFloat(max.stdout.trim());
        if (Number.isFinite(c) && Number.isFinite(m) && m > 0) return Math.round((c / m) * 100);
      }
      if (await linuxHas('light')) {
        const r = await run('light', ['-G']);
        const val = parseFloat(r.stdout.trim());
        if (Number.isFinite(val)) return Math.round(val);
      }
    }
    return null;
  }

  async setBrightness(level) {
    const clamped = Math.max(5, Math.min(100, Math.round(Number(level))));
    if (!Number.isFinite(clamped)) throw new Error('Valor de brilho inválido.');

    if (IS_WIN) {
      const script = `$m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1; Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{Timeout=1;Brightness=${clamped}} | Out-Null; 'OK'`;
      const r = await runPs(script, 8000);
      if (r.stdout.includes('OK')) return { brightness: clamped };
      throw new Error('Este monitor não suporta controle de brilho por software.');
    }
    if (IS_LINUX) {
      if (await linuxHas('brightnessctl')) {
        const r = await run('brightnessctl', ['set', `${clamped}%`]);
        if (r.ok) return { brightness: clamped, via: 'brightnessctl' };
      }
      if (await linuxHas('light')) {
        const r = await run('light', ['-S', String(clamped)]);
        if (r.ok) return { brightness: clamped, via: 'light' };
      }
      if (await linuxHas('xrandr')) {
        const out = await run('xrandr', ['--listmonitors']);
        const m = out.stdout.match(/^\s*0:\s+\S+\s+\S+\s+(\S+)/m);
        if (m) {
          const r = await run('xrandr', ['--output', m[1], '--brightness', (clamped / 100).toFixed(2)]);
          if (r.ok) return { brightness: clamped, via: 'xrandr' };
        }
      }
      throw new Error('Nenhuma ferramenta de brilho disponível (brightnessctl, light ou xrandr).');
    }
    throw new Error(`Brilho não suportado em ${this.platform}.`);
  }

  async adjustBrightness(delta) {
    const current = await this.getBrightness();
    const base = current === null ? 60 : current;
    return this.setBrightness(base + Number(delta || 0));
  }

  /* ------------- Pastas Pessoais (Whitelist) e Lixeira ------------- */

  getAllowedPersonalRoots(workspaceDir) {
    const home = os.homedir();
    const names = [
      ['desktop', 'Desktop', 'Área de Trabalho'],
      ['downloads', 'Downloads'],
      ['documents', 'Documents', 'Documentos'],
      ['pictures', 'Pictures', 'Imagens'],
      ['videos', 'Videos', 'Vídeos'],
      ['music', 'Music', 'Música', 'Músicas']
    ];
    const roots = {};
    for (const [key, ...aliases] of names) {
      for (const alias of aliases) {
        const candidate = path.resolve(home, alias);
        if (fs.existsSync(candidate)) {
          roots[key] = candidate;
          break;
        }
      }
      if (!roots[key]) roots[key] = path.resolve(home, aliases[0]);
    }
    if (workspaceDir) roots.workspace = path.resolve(workspaceDir);
    return roots;
  }

  resolveAllowedPersonalPath(folderAlias, relativeItem = '', workspaceDir = '', serverDir = '') {
    const key = String(folderAlias || '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/^area de trabalho$/, 'desktop')
      .replace(/^documentos$/, 'documents')
      .replace(/^imagens$/, 'pictures')
      .replace(/^videos$/, 'videos')
      .replace(/^musicas?$/, 'music')
      .replace(/^jarvis_workspace$/, 'workspace')
      .trim();

    const roots = this.getAllowedPersonalRoots(workspaceDir);
    const rootDir = roots[key];
    if (!rootDir) {
      throw new Error(`Pasta não permitida: "${folderAlias}". Permitidas: Desktop, Downloads, Documents, Pictures, Videos, Music e JARVIS_Workspace.`);
    }

    const cleaned = String(relativeItem || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const resolved = path.resolve(rootDir, cleaned);
    const home = path.resolve(os.homedir());

    // Block user home root, system dirs, and JARVIS_Server
    if (resolved === home) throw new Error('Acesso bloqueado à raiz do usuário.');
    if (serverDir && (resolved === path.resolve(serverDir) || resolved.startsWith(path.resolve(serverDir) + path.sep))) {
      throw new Error('Acesso bloqueado à pasta interna do servidor.');
    }
    const lower = resolved.toLowerCase();
    if (/[\\/](appdata|program files|program files \(x86\)|windows|system32)([\\/]|$)/i.test(lower) ||
        /^\/(etc|usr|root|bin|sbin)(\/|$)/.test(resolved)) {
      throw new Error('Acesso bloqueado a diretório de sistema.');
    }
    if (resolved !== rootDir && !resolved.startsWith(rootDir + path.sep)) {
      throw new Error('Acesso negado: caminho fora da pasta permitida.');
    }
    return { rootDir, resolved, folderKey: key };
  }

  async deletePersonalItem({ folderAlias, relativeItem, workspaceDir, serverDir }) {
    const { rootDir, resolved } = this.resolveAllowedPersonalPath(folderAlias, relativeItem, workspaceDir, serverDir);
    if (resolved === rootDir) throw new Error('Não é permitido apagar a própria pasta pessoal raiz.');
    if (!fs.existsSync(resolved)) throw new Error(`Item "${relativeItem}" não encontrado em ${folderAlias}.`);
    const isDir = fs.statSync(resolved).isDirectory();
    fs.rmSync(resolved, { recursive: isDir, force: true });
    return { deleted: true, path: resolved, type: isDir ? 'folder' : 'file' };
  }

  async emptyTrash() {
    if (IS_WIN) {
      await runPs('Clear-RecycleBin -Force -ErrorAction SilentlyContinue; "OK"', 10000);
      return { emptied: true };
    }
    if (IS_LINUX) {
      if (await linuxHas('gio')) {
        const r = await run('gio', ['trash', '--empty']);
        if (r.ok) return { emptied: true, via: 'gio' };
      }
      if (await linuxHas('trash-empty')) {
        const r = await run('trash-empty', ['-f']);
        if (r.ok) return { emptied: true, via: 'trash-empty' };
      }
      const trashBase = path.join(os.homedir(), '.local', 'share', 'Trash');
      for (const sub of ['files', 'info']) {
        const dir = path.join(trashBase, sub);
        if (fs.existsSync(dir)) {
          for (const entry of fs.readdirSync(dir)) {
            fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
          }
        }
      }
      return { emptied: true, via: 'fs' };
    }
    throw new Error(`Esvaziar lixeira não suportado em ${this.platform}.`);
  }

  /* ------------- Acesso Global a Arquivos (Blacklist) ------------- */

  /**
   * Raízes proibidas para listar/criar/excluir fora das pastas pessoais.
   * `exact: true` bloqueia apenas o próprio diretório (ex.: raiz de C:\Users),
   * `segment` bloqueia qualquer caminho que contenha aquele segmento.
   */
  globalBlacklistEntries() {
    const entries = [];
    if (IS_WIN) {
      const sysRoot = path.parse(os.homedir()).root; // ex.: C:\
      const usersRoot = path.join(sysRoot, 'Users');
      const ownProfile = path.basename(os.homedir()).toLowerCase();
      // Bloqueia o perfil de OUTROS usuários (Public, Default, etc.), exceto o próprio.
      try {
        for (const dirent of fs.readdirSync(usersRoot, { withFileTypes: true })) {
          if (dirent.isDirectory() && dirent.name.toLowerCase() !== ownProfile &&
              !['all users', 'default user', 'usuário padrão', 'usuario padrao', 'todos os usuários', 'todos os usuarios'].includes(dirent.name.toLowerCase())) {
            entries.push({ path: path.join(usersRoot, dirent.name) });
          }
        }
      } catch { /* sem acesso à listagem de Users */ }
      entries.push(
        { path: path.join(sysRoot, 'Windows') },
        { path: path.join(sysRoot, 'Program Files') },
        { path: path.join(sysRoot, 'Program Files (x86)') },
        { path: path.join(sysRoot, 'ProgramData') },
        { path: path.join(sysRoot, 'Users'), exact: true }, // só a raiz de Users
        { path: os.homedir(), exact: true }, // só a raiz do próprio perfil
        { segment: 'appdata' },
        { segment: '$recycle.bin' },
        { segment: 'system volume information' },
        { segment: '.ssh' },
        { segment: '.gnupg' },
        { segment: 'jarvis_server' },
        { basenameEnv: true }
      );
    } else {
      for (const d of ['/bin', '/sbin', '/boot', '/dev', '/etc', '/lib', '/lib64', '/proc', '/root', '/run', '/sys', '/usr', '/var']) {
        entries.push({ path: d });
      }
      entries.push({ path: '/', exact: true }); // só a raiz do filesystem
      const home = os.homedir();
      for (const rel of ['.ssh', '.gnupg', '.config']) {
        entries.push({ path: path.join(home, rel) });
      }
      entries.push({ segment: 'jarvis_server' });
      entries.push({ basenameEnv: true });
    }
    return entries;
  }

  /** Retorna o motivo do bloqueio ou null se o caminho for permitido. */
  globalBlacklistReason(resolvedPath) {
    const rp = path.resolve(resolvedPath).split(path.sep).join('/').toLowerCase();
    const segs = rp.split('/').filter(Boolean);
    const base = path.basename(resolvedPath).toLowerCase();

    for (const e of this.globalBlacklistEntries()) {
      if (e.basenameEnv && /^\.env(\..*)?$/.test(base)) return `arquivo de ambiente "${path.basename(resolvedPath)}"`;
      if (e.segment && segs.includes(e.segment)) return `diretório protegido "${e.segment}"`;
      if (e.path) {
        const bp = path.resolve(e.path).split(path.sep).join('/').toLowerCase();
        const blocked = e.exact ? rp === bp : rp === bp || rp.startsWith(bp === '/' ? bp : bp + '/');
        if (blocked) return path.resolve(e.path);
      }
    }
    return null;
  }

  /**
   * Resolve e valida um caminho absoluto/relativo para operações globais.
   * - relativo → resolve a partir do home do usuário
   * - ~ → home
   * - normaliza ".." via path.resolve e segue symlinks via fs.realpath
   * - aplica blacklist + proteção de JARVIS_Server e arquivos .env
   */
  resolveGlobalPath(inputPath, { serverDir = '' } = {}) {
    let raw = String(inputPath || '').trim().replace(/^["']+|["']+$/g, '');
    if (!raw) throw new Error('Informe o caminho do arquivo ou pasta.');
    raw = raw.replace(/^~(?=$|[\\/])/, os.homedir());
    if (!path.isAbsolute(raw)) {
      // Relativo: tenta home primeiro; se não existir, tenta o diretório do servidor.
      const homeCandidate = path.resolve(os.homedir(), raw);
      const cwdCandidate = path.resolve(process.cwd(), raw);
      raw = fs.existsSync(homeCandidate) || !fs.existsSync(cwdCandidate)
        ? homeCandidate
        : cwdCandidate;
    }
    const resolved = path.resolve(raw);

    // Proteção fixa: pasta interna do servidor
    if (serverDir) {
      const sd = path.resolve(serverDir);
      if (resolved === sd || resolved.startsWith(sd + path.sep)) {
        throw new Error('Acesso bloqueado à pasta interna do servidor (JARVIS_Server).');
      }
    }

    // Resolve symlinks: caminho real se existir; senão, ancestral existente + resto.
    let real = resolved;
    try {
      real = fs.realpathSync(resolved);
    } catch {
      let dir = path.dirname(resolved);
      while (!fs.existsSync(dir)) {
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
      try {
        real = path.join(fs.realpathSync(dir), path.relative(dir, resolved));
      } catch { /* mantém resolved */ }
    }

    for (const candidate of [resolved, real]) {
      const reason = this.globalBlacklistReason(candidate);
      if (reason) {
        throw new Error(`Acesso bloqueado pela blacklist: ${reason}.`);
      }
    }
    return { resolved, real };
  }

  /** Lista o conteúdo de um diretório global permitido. */
  listGlobalDir(inputPath, { serverDir = '' } = {}) {
    const { real } = this.resolveGlobalPath(inputPath, { serverDir });
    if (!fs.existsSync(real)) throw new Error(`Caminho não encontrado: ${real}`);
    const stat = fs.statSync(real);
    if (!stat.isDirectory()) throw new Error(`Não é um diretório: ${real}`);
    const items = fs.readdirSync(real, { withFileTypes: true })
      .map((d) => ({ name: d.name, type: d.isDirectory() ? 'pasta' : 'arquivo' }))
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'pasta' ? -1 : 1))
      .slice(0, 300);
    return { path: real, items, total: items.length };
  }

  /** Cria arquivo de texto ou pasta em caminho global permitido. */
  createGlobalEntry({ caminho, conteudo = '', tipo = 'arquivo' }, { serverDir = '' } = {}) {
    const { real } = this.resolveGlobalPath(caminho, { serverDir });
    const wantsFolder = String(tipo).toLowerCase() === 'pasta' || /[\\/]$/.test(String(caminho));
    if (wantsFolder) {
      fs.mkdirSync(real, { recursive: true });
      return { created: 'pasta', path: real };
    }
    fs.mkdirSync(path.dirname(real), { recursive: true });
    fs.writeFileSync(real, String(conteudo ?? ''), 'utf8');
    return { created: 'arquivo', path: real, bytes: Buffer.byteLength(String(conteudo ?? ''), 'utf8') };
  }

  /** Valida e devolve info para confirmação de exclusão global. */
  previewGlobalDelete(inputPath, { serverDir = '' } = {}) {
    const { real } = this.resolveGlobalPath(inputPath, { serverDir });
    if (!fs.existsSync(real)) throw new Error(`Caminho não encontrado: ${real}`);
    const stat = fs.statSync(real);
    return { path: real, type: stat.isDirectory() ? 'pasta' : 'arquivo' };
  }

  /** Executa a exclusão global (somente após confirmação). Revalida a blacklist. */
  deleteGlobalPath(inputPath, { serverDir = '' } = {}) {
    const { real } = this.resolveGlobalPath(inputPath, { serverDir });
    if (!fs.existsSync(real)) throw new Error(`Caminho não encontrado: ${real}`);
    fs.rmSync(real, { recursive: true, force: true });
    return { deleted: true, path: real };
  }

  /**
   * Move ou copia arquivo/pasta entre locais permitidos.
   * `destino` pode ser uma pasta (mantém o nome) ou caminho completo de destino.
   */
  moveOrCopyGlobal({ origem, destino, modo = 'mover' }, { serverDir = '' } = {}) {
    const src = this.resolveGlobalPath(origem, { serverDir }).real;
    if (!fs.existsSync(src)) throw new Error(`Origem não encontrada: ${src}`);

    const isCopy = String(modo).toLowerCase() === 'copiar' || String(modo).toLowerCase() === 'copy';
    const dstRaw = String(destino || '').trim();
    if (!dstRaw) throw new Error('Informe o destino.');

    // Destino é pasta? (existente, termina com sep, ou sem extensão aparente)
    const dstResolved = this.resolveGlobalPath(dstRaw, { serverDir }).real;
    const dstExists = fs.existsSync(dstResolved);
    const dstIsDir = dstExists && fs.statSync(dstResolved).isDirectory();
    const srcIsDir = fs.statSync(src).isDirectory();
    // Pasta de origem → destino inexistente: o destino É o novo caminho da pasta.
    // Caso contrário (pasta existente ou arquivo): destino é diretário de destino.
    const target = srcIsDir && !dstIsDir && !dstExists
      ? dstResolved
      : (dstIsDir || /[\\/]$/.test(dstRaw) || (!dstExists && !path.extname(path.basename(dstResolved))))
        ? path.join(dstResolved, path.basename(src))
        : dstResolved;

    if (target === src) throw new Error('Origem e destino são o mesmo caminho.');
    // Não permite mover para dentro de si mesmo
    if (fs.statSync(src).isDirectory() && (target === src || target.startsWith(src + path.sep))) {
      throw new Error('Não é possível mover uma pasta para dentro dela mesma.');
    }
    if (fs.existsSync(target)) throw new Error(`Destino já existe: ${target}`);

    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (isCopy) {
      fs.cpSync(src, target, { recursive: true });
      return { copied: true, from: src, to: target };
    }
    try {
      fs.renameSync(src, target);
    } catch (err) {
      if (err.code !== 'EXDEV') throw err;
      // Cross-device (ex.: OneDrive ↔ outro volume): copia e remove.
      fs.cpSync(src, target, { recursive: true });
      fs.rmSync(src, { recursive: true, force: true });
    }
    return { moved: true, from: src, to: target };
  }

  /** Abre um arquivo/pasta local no app padrão do SO. */
  async openLocalPath(resolvedPath) {
    const target = path.resolve(resolvedPath);
    if (IS_WIN) {
      const child = spawn('cmd.exe', ['/d', '/s', '/c', 'start', '""', target], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
      child.unref();
      return { opened: true, path: target };
    }
    if (IS_LINUX) {
      const opener = (await linuxHas('xdg-open')) ? 'xdg-open' : null;
      if (opener) {
        const child = spawn(opener, [target], { detached: true, stdio: 'ignore' });
        child.unref();
        return { opened: true, path: target, via: opener };
      }
    }
    return { opened: false, path: target };
  }

  /**
   * Busca arquivo por nome/extensão dentro das pastas pessoais permitidas
   * (Desktop, Downloads, Documents, Pictures, Videos, Music, Workspace).
   */
  searchPersonalFiles({ nome, extensao = '' } = {}, { workspaceDir = '' } = {}) {
    const query = String(nome || '').trim().toLowerCase();
    if (!query) throw new Error('Informe o nome do arquivo a procurar.');
    const ext = String(extensao || '').trim().toLowerCase().replace(/^\./, '');
    const roots = this.getAllowedPersonalRoots(workspaceDir);
    const results = [];
    const MAX_DEPTH = 4;
    const MAX_SCAN = 6000;
    let scanned = 0;

    const matches = (fileName) => {
      const fn = fileName.toLowerCase();
      if (!fn.includes(query)) return false;
      if (ext && !fn.endsWith(`.${ext}`)) return false;
      return true;
    };

    const walk = (dir, depth) => {
      if (results.length >= 15 || scanned >= MAX_SCAN || depth > MAX_DEPTH) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (scanned >= MAX_SCAN || results.length >= 15) return;
        if (e.name.startsWith('.') || ['node_modules', '$recycle.bin'].includes(e.name.toLowerCase())) continue;
        const full = path.join(dir, e.name);
        scanned++;
        if (e.isDirectory()) {
          walk(full, depth + 1);
        } else if (e.isFile() && matches(e.name)) {
          results.push({ name: e.name, path: full });
        }
      }
    };

    for (const root of Object.values(roots)) {
      if (fs.existsSync(root)) walk(root, 0);
    }
    return { query, extensao: ext || null, results, scanned };
  }

  /* ------------------------- Energia do PC ------------------------- */

  /** desligar | reiniciar | suspender | hibernar (multiplataforma). */
  async systemPower(action = 'desligar') {
    const act = String(action).toLowerCase().trim();
    const map = {
      desligar: IS_WIN ? ['shutdown', ['/s', '/t', '10', '/c', 'Desligamento solicitado pelo J.A.R.V.I.S.']] : ['systemctl', ['poweroff']],
      desliga: IS_WIN ? ['shutdown', ['/s', '/t', '10', '/c', 'Desligamento solicitado pelo J.A.R.V.I.S.']] : ['systemctl', ['poweroff']],
      reiniciar: IS_WIN ? ['shutdown', ['/r', '/t', '10', '/c', 'Reinício solicitado pelo J.A.R.V.I.S.']] : ['systemctl', ['reboot']],
      reinicia: IS_WIN ? ['shutdown', ['/r', '/t', '10', '/c', 'Reinício solicitado pelo J.A.R.V.I.S.']] : ['systemctl', ['reboot']],
      suspender: IS_WIN ? ['rundll32', ['powrprof.dll,SetSuspendState', '0,1,0']] : ['systemctl', ['suspend']],
      suspende: IS_WIN ? ['rundll32', ['powrprof.dll,SetSuspendState', '0,1,0']] : ['systemctl', ['suspend']],
      hibernar: IS_WIN ? ['shutdown', ['/h']] : ['systemctl', ['hibernate']]
    };
    const entry = map[act] || map.desligar;
    const [cmd, args] = entry;
    try {
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
      return { ok: true, action: act, via: cmd };
    } catch (err) {
      throw new Error(`Falha ao executar ação de energia "${act}": ${err.message}`);
    }
  }

  /* ------------------- Atalhos de teclado globais ------------------- */

  /**
   * pressShortcut('ctrl+shift+esc') — envia qualquer combinação de teclas
   * para a janela ativa do SO (Win: keybd_event; Linux: xdotool).
   */
  async pressShortcut(rawCombo) {
    const parsed = parseShortcutCombo(rawCombo);
    if (!parsed.ok) throw new Error(parsed.error);

    if (IS_WIN) return this.#pressShortcutWin(parsed);
    if (IS_LINUX) return this.#pressShortcutLinux(parsed);
    throw new Error('Atalhos de teclado só são suportados em Windows e Linux.');
  }

  async #pressShortcutWin({ mods, key }) {
    const downs = [...mods.map((m) => m.vk), key.vk];
    const script = [
      "Add-Type @'",
      'using System;',
      'using System.Runtime.InteropServices;',
      'public class JrbKbd{',
      ' [DllImport("user32.dll")] public static extern void keybd_event(byte vk,byte scan,uint flags,UIntPtr extra);',
      ' public static void Down(byte vk){keybd_event(vk,0,0,UIntPtr.Zero);}',
      ' public static void Up(byte vk){keybd_event(vk,0,2,UIntPtr.Zero);}',
      ' public static void Tap(byte vk){keybd_event(vk,0,0,UIntPtr.Zero);keybd_event(vk,0,2,UIntPtr.Zero);}',
      '}',
      "'@",
      ...mods.map((m) => `[JrbKbd]::Down(${m.vk}); Start-Sleep -Milliseconds 20;`),
      `[JrbKbd]::Tap(${key.vk}); Start-Sleep -Milliseconds 30;`,
      ...[...mods].reverse().map((m) => `[JrbKbd]::Up(${m.vk}); Start-Sleep -Milliseconds 20;`),
      "'OK'"
    ].join('\n');
    const r = await runPs(script, 10000);
    if (!r.ok || !/OK/.test(r.stdout)) {
      throw new Error(`Falha ao enviar atalho: ${(r.stderr || r.stdout || 'sem saída').slice(0, 160)}`);
    }
    return { ok: true, via: 'keybd_event' };
  }

  async #pressShortcutLinux({ xdoCombo }) {
    const hasXdotool = await linuxHas('xdotool');
    if (!hasXdotool) throw new Error('xdotool não instalado. Instale com: sudo apt install xdotool');
    const r = await run('xdotool', ['key', '--clearmodifiers', xdoCombo], { timeout: 6000 });
    if (!r.ok) throw new Error(`xdotool falhou: ${(r.stderr || 'sem saída').slice(0, 160)}`);
    return { ok: true, via: 'xdotool' };
  }

  /* ------------------------- QR Code ------------------------- */

  /** Credenciais da rede Wi-Fi conectada (SSID + segurança + senha). */
  async getWifiCredentials() {
    if (IS_WIN) {
      // 1) Nome da rede conectada (Get-NetConnectionProfile não exige admin;
      //    netsh wlan show interfaces pode falhar sem serviço de localização).
      let connected = '';
      const ps = await runPs(
        "(Get-NetConnectionProfile | Where-Object {$_.IPv4Connectivity -eq 'Internet'} | Select-Object -First 1).Name",
        8000
      );
      if (ps.ok) connected = (ps.stdout || '').trim();

      // 2) Lista perfis salvos e escolhe o que corresponde à rede conectada.
      const profs = await run('netsh', ['wlan', 'show', 'profiles'], { timeout: 8000 });
      const names = [...profs.stdout.matchAll(/(?:Todos os Perfis de Usuários|All User Profile)\s*:\s*(.+)/gi)]
        .map((m) => m[1].trim()).filter(Boolean);
      if (names.length === 0) throw new Error('Nenhum perfil Wi-Fi encontrado.');

      const lc = connected.toLowerCase();
      const match = names.find((n) => n.toLowerCase() === lc)
        || names.find((n) => lc && (lc.startsWith(n.toLowerCase()) || n.toLowerCase().startsWith(lc)))
        || names[0];

      // 3) Detalhes do perfil: SSID real, autenticação e senha (key=clear).
      // execFile passa o arg inteiro — sem aspas literais (netsh rejeita name="...").
      const prof = await run('netsh', ['wlan', 'show', 'profile', `name=${match}`, 'key=clear'], { timeout: 8000 });
      const out = prof.stdout;
      const ssid = out.match(/Nome SSID\s*:\s*"([^"]+)"/i)?.[1]?.trim() || match;
      // netsh sai em OEM/CP850 — parse por linhas com trechos ASCII estáveis.
      const lines = out.split(/\r?\n/);
      const field = (re) => lines.find((l) => re.test(l))?.split(':').slice(1).join(':').trim() || '';
      const auth = field(/autentica/i) || field(/authentication/i);
      const password = field(/key content/i) || field(/conte.*have/i);

      let security = 'nopass';
      if (/wep/i.test(auth)) security = 'WEP';
      else if (/wpa|wpa2|wpa3|802\.1x/i.test(auth) || password) security = 'WPA';
      if (!password) security = 'nopass';
      return { ssid, security, password: security === 'nopass' ? '' : password };
    }

    if (IS_LINUX) {
      const dev = await run('nmcli', ['-t', '-f', 'ACTIVE,SSID', 'device', 'wifi'], { timeout: 8000 });
      const ssid = dev.stdout.split('\n')
        .map((l) => l.trim())
        .find((l) => l.startsWith('yes:'))?.split(':').slice(1).join(':').trim();
      if (!ssid) throw new Error('Nenhuma rede Wi-Fi conectada no momento.');

      const [pskR, kmR] = await Promise.all([
        run('nmcli', ['-s', '-g', '802-11-wireless-security.psk', 'connection', 'show', ssid], { timeout: 8000 }),
        run('nmcli', ['-s', '-g', '802-11-wireless-security.key-mgmt', 'connection', 'show', ssid], { timeout: 8000 })
      ]);
      const password = (pskR.stdout || '').trim();
      const km = (kmR.stdout || '').trim().toLowerCase();
      let security = 'nopass';
      if (/wep/.test(km)) security = 'WEP';
      else if (/psk|sae|802/.test(km) || password) security = 'WPA';
      if (!password) security = 'nopass';
      return { ssid, security, password: security === 'nopass' ? '' : password };
    }

    throw new Error('Detecção de Wi-Fi só é suportada em Windows e Linux.');
  }

  /**
   * Gera QR Code PNG em JARVIS_Workspace.
   * modo: 'wifi' | 'arquivo' (caminho .txt) | 'texto' (conteudo direto).
   */
  async generateQrCode({ modo, conteudo, caminho } = {}, { workspaceDir = '', serverDir = '' } = {}) {
    const m = String(modo || 'texto').toLowerCase().trim();
    let payload;
    let slug;

    if (m === 'wifi' || m === 'wi-fi' || m === 'rede') {
      const cred = await this.getWifiCredentials();
      const esc = (s) => String(s).replace(/([\\;,:"'])/g, '\\$1');
      payload = cred.security === 'nopass'
        ? `WIFI:T:nopass;S:${esc(cred.ssid)};;`
        : `WIFI:T:${cred.security};S:${esc(cred.ssid)};P:${esc(cred.password)};;`;
      slug = `wifi_${cred.ssid}`;
    } else if (m === 'arquivo' || m === 'arquivo_txt' || m === 'txt') {
      const filePath = String(caminho || conteudo || '').trim();
      if (!filePath) throw new Error('Informe o caminho do arquivo .txt.');
      const { real } = this.resolveGlobalPath(filePath, { serverDir });
      if (!/\.(txt|md|csv|json|log)$/i.test(real)) {
        throw new Error('O QR Code de arquivo aceita apenas .txt/.md/.csv/.json/.log.');
      }
      payload = (await fs.promises.readFile(real, 'utf8')).trim();
      if (!payload) throw new Error('O arquivo está vazio.');
      slug = `arquivo_${path.basename(real, path.extname(real))}`;
    } else {
      payload = String(conteudo || caminho || '').trim();
      if (!payload) throw new Error('Informe o texto ou link para o QR Code.');
      if (payload.length > 2000) throw new Error('Conteúdo longo demais para QR Code (máx. 2000 chars).');
      slug = 'texto';
    }

    const safeSlug = slug.normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'qr';
    const dir = workspaceDir || process.cwd();
    await fs.promises.mkdir(dir, { recursive: true });
    const fileName = `qrcode_${safeSlug}_${Date.now().toString(36)}.png`;
    const filePath = path.join(dir, fileName);
    await QRCode.toFile(filePath, payload, { width: 512, margin: 2, errorCorrectionLevel: 'M' });

    return { ok: true, file: fileName, path: filePath, modo: m };
  }

  get platformInfo() {
    return { platform: this.platform, isWindows: IS_WIN, isLinux: IS_LINUX };
  }

  /* ------------------- Relógio do SO / Notificações ---------------- */

  async openSystemClock() {
    if (IS_WIN) {
      try {
        const child = spawn('cmd.exe', ['/d', '/s', '/c', 'start', '""', 'ms-clock:'], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        });
        child.unref();
        return { opened: true, via: 'ms-clock:' };
      } catch {
        return { opened: false };
      }
    }
    if (IS_LINUX && (await linuxHas('gnome-clocks'))) {
      try {
        const child = spawn('gnome-clocks', [], { detached: true, stdio: 'ignore' });
        child.unref();
        return { opened: true, via: 'gnome-clocks' };
      } catch {
        return { opened: false };
      }
    }
    return { opened: false };
  }

  async closeClockAlarm() {
    if (IS_WIN) {
      await runPs("Get-Process Time,Clock,WindowsClock -ErrorAction SilentlyContinue | Stop-Process -Force", 5000);
      return { closed: true };
    }
    if (IS_LINUX) {
      await run('pkill', ['-f', 'gnome-clocks'], { timeout: 4000 });
      return { closed: true };
    }
    return { closed: false };
  }

  /* ---------------------- Controle de Janelas ---------------------- */

  async controlWindow({ action = 'minimizar', target = '' } = {}) {
    const act = String(action).toLowerCase().trim();
    const rawTarget = String(target || '').trim();

    if (IS_WIN) {
      if (act === 'minimizar_tudo' || act === 'minimize_all') {
        const r = await runPs('(New-Object -ComObject Shell.Application).MinimizeAll(); "OK"', 6000);
        if (r.stdout.includes('OK')) return { ok: true, action: act };
        throw new Error('Falha ao minimizar todas as janelas.');
      }

      const swCode =
        act === 'minimizar' || act === 'minimize'
          ? 6
          : act === 'maximizar' || act === 'maximize'
            ? 3
            : act === 'restaurar' || act === 'restore'
              ? 9
              : -1;

      // MainWindowTitle vem vazio para o Explorer no Win11; complementa com
      // as janelas do shell via COM (Shell.Application.Windows -> HWND + nome).
      const listScript = `
Get-Process | Where-Object { $_.MainWindowTitle -and $_.MainWindowHandle -ne 0 } | ForEach-Object { "$($_.MainWindowHandle)|$($_.ProcessName)|$($_.MainWindowTitle)" }
try {
  $shell = New-Object -ComObject Shell.Application
  foreach ($w in @($shell.Windows())) {
    try { "$($w.HWND)|explorer|$($w.Name)" } catch {}
  }
} catch {}
`;
      const listRes = await runPs(listScript, 8000);
      const windows = listRes.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.includes('|'))
        .map((line) => {
          const [hwnd, proc, ...titleParts] = line.split('|');
          return { hwnd: hwnd.trim(), proc: (proc || '').trim(), title: titleParts.join('|').trim() };
        })
        .filter((w, i, arr) => arr.findIndex((x) => x.hwnd === w.hwnd) === i);

      const { query: q, procs, aliases, wantsShell } = resolveWindowCandidates(rawTarget);
      const filtered = wantsShell
        ? windows
        : windows.filter((w) => !/^(cmd|powershell|pwsh|conhost|windowsterminal)$/i.test(w.proc));

      let match = null;
      if (!q) {
        match = filtered[0] || null;
      } else {
        match =
          filtered.find((w) => procs.includes(w.proc.toLowerCase())) ||
          filtered.find((w) => procs.some((p) => w.proc.toLowerCase().includes(p))) ||
          filtered.find((w) => aliases.some((a) => w.title.toLowerCase().includes(a))) ||
          null;
      }

      if (!match) {
        throw new Error(`Janela "${rawTarget || 'alvo'}" não encontrada entre as janelas abertas.`);
      }

      const actionScript = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class WinUtil {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
}
"@ -ErrorAction SilentlyContinue
$hwnd = [IntPtr]::new([int64]${match.hwnd})
if (${swCode} -ge 0) { [WinUtil]::ShowWindow($hwnd, ${swCode}) | Out-Null; 'OK' }
else { [WinUtil]::PostMessage($hwnd, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null; 'OK' }
`;
      const r = await runPs(actionScript, 8000);
      if (r.stdout.includes('OK')) return { ok: true, action: act, target: `${match.proc} (${match.title})` };
      throw new Error(`Falha ao aplicar "${act}" na janela "${match.title}".`);
    }

    if (IS_LINUX) {
      if (act === 'minimizar_tudo' || act === 'minimize_all') {
        if (await linuxHas('wmctrl')) {
          await run('wmctrl', ['-k', 'on']);
          return { ok: true, action: act, via: 'wmctrl' };
        }
      }
      if (await linuxHas('wmctrl')) {
        const listRes = await run('wmctrl', ['-lpx']);
        const windows = listRes.stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => {
            const parts = l.split(/\s+/);
            return { wid: parts[0], proc: (parts[3] || '').toLowerCase(), title: parts.slice(5).join(' ') };
          });
        const { query: q, procs, aliases, wantsShell } = resolveWindowCandidates(rawTarget);
        const filtered = wantsShell
          ? windows
          : windows.filter((w) => !/(terminal|konsole|xterm|alacritty|kitty)/i.test(w.proc));

        const match = !q
          ? filtered[0]
          : filtered.find((w) => procs.includes(w.proc)) ||
            filtered.find((w) => procs.some((p) => w.proc.includes(p))) ||
            filtered.find((w) => aliases.some((a) => w.title.toLowerCase().includes(a)));

        if (!match) throw new Error(`Janela "${rawTarget || 'alvo'}" não encontrada.`);
        if (act === 'fechar' || act === 'close') await run('wmctrl', ['-ic', match.wid]);
        else if (act === 'maximizar' || act === 'maximize') await run('wmctrl', ['-ir', match.wid, '-b', 'add,maximized_vert,maximized_horz']);
        else if (act === 'restaurar' || act === 'restore') await run('wmctrl', ['-ir', match.wid, '-b', 'remove,maximized_vert,maximized_horz']);
        else if (act === 'minimizar' || act === 'minimize') {
          if (await linuxHas('xdotool')) await run('xdotool', ['windowminimize', match.wid]);
          else await run('wmctrl', ['-ir', match.wid, '-b', 'add,hidden']);
        }
        return { ok: true, action: act, target: `${match.proc} (${match.title})`, via: 'wmctrl' };
      }
      throw new Error('Instale wmctrl para controlar janelas no Linux.');
    }

    throw new Error(`Controle de janelas não suportado em ${this.platform}.`);
  }

  /* ------------------------------ Ping ----------------------------- */

  /**
   * Testa conectividade com um host (padrão 1.1.1.1).
   * Aceita apenas hostname/IPv4 seguros (sem espaços nem metacaracteres).
   */
  async pingTest(target = '1.1.1.1') {
    const host = String(target || '1.1.1.1').trim();
    if (!/^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,252})$/.test(host) || host.includes('..')) {
      throw new Error('Destino de ping inválido.');
    }
    const args = IS_WIN ? ['-n', '4', '-w', '2000', host] : ['-c', '4', '-W', '2', host];
    const r = await run('ping', args, { timeout: 15000 });
    // Saída do ping vem em OEM/CP850 no Windows — normaliza espaços e acentos.
    const flat = r.stdout.replace(/\s+/g, ' ');

    // "Mínimo = Xms, Máximo = Yms, Média = Zms" — o ÚLTIMO "= Nms" é a média.
    const msAll = [...flat.matchAll(/=\s*(\d+)\s*ms/gi)].map((m) => parseInt(m[1], 10));
    const avgMs = msAll.length ? msAll[msAll.length - 1] : null;

    // pt-BR: "Perdidos = 0 (0% de perda)" | en: "Lost = 0 (0% loss)"
    const lossM = flat.match(/\((\d+)%[^)]*(?:perda|loss)/i);
    const recvM = flat.match(/(?:Recebidos|Received)\s*=\s*(\d+)/i);
    const replies = (flat.match(/TTL=/gi) || []).length;
    const received = recvM ? parseInt(recvM[1], 10) : replies;
    const online = received > 0 || /tempo[=<]/i.test(flat) || /time[=<]/i.test(flat);

    return {
      target: host,
      online,
      replies: received,
      avgMs,
      lossPercent: lossM ? parseInt(lossM[1], 10) : (online ? 0 : 100)
    };
  }

  /* ------------------------- Rede / Internet ------------------------ */

  async pingOnce(host = '1.1.1.1') {
    const args = IS_WIN ? ['-n', '1', '-w', '2000', host] : ['-c', '1', '-W', '2', host];
    const r = await run('ping', args, { timeout: 6000 });
    return /ttl=/i.test(r.stdout) || /tempo=/i.test(r.stdout) || /time=/i.test(r.stdout);
  }

  async getNetworkStatus() {
    const online = await this.pingOnce('1.1.1.1');
    let medium = 'desconhecido';
    let ssid = null;
    let ip = null;

    if (IS_WIN) {
      const wlan = await run('netsh', ['wlan', 'show', 'interfaces'], { timeout: 6000 });
      if (wlan.ok) {
        const ssidM = wlan.stdout.match(/^\s*SSID\s*:\s*(.+)$/m);
        if (ssidM && ssidM[1].trim()) {
          ssid = ssidM[1].trim();
          medium = 'wifi';
        }
      }
      if (medium === 'desconhecido' || (medium === 'wifi' && !ssid)) {
        // netsh wlan exige admin; Get-NetConnectionProfile devolve o nome do
        // perfil (geralmente o SSID) sem elevação.
        const prof = await runPs(
          "Get-NetConnectionProfile -ErrorAction SilentlyContinue | Select-Object -First 1 | ForEach-Object { \"$($_.InterfaceAlias)|$($_.Name)\" }",
          7000
        );
        const parts = (prof.stdout.trim().split(/\r?\n/).pop() || '').split('|');
        const alias = (parts[0] || '').trim();
        const profileName = (parts[1] || '').trim();
        if (medium === 'desconhecido' && alias) {
          medium = /wi-?fi|wlan|wireless/i.test(alias) ? 'wifi' : 'cabo';
        }
        if (medium === 'wifi' && !ssid && profileName) ssid = profileName;
      }
      const ipRes = await runPs(
        "(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -match '^\\d+\\.\\d+\\.\\d+\\.\\d+$' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1).IPAddress",
        7000
      );
      const ipVal = (ipRes.stdout.trim().split(/\r?\n/).pop() || '').trim();
      ip = /^\d+\.\d+\.\d+\.\d+$/.test(ipVal) ? ipVal : null;
    } else if (IS_LINUX) {
      const nm = await findLinuxCmd(['nmcli']);
      if (nm) {
        const devs = await run(nm, ['-t', '-f', 'DEVICE,TYPE,STATE', 'device'], { timeout: 5000 });
        const wifiUp = devs.stdout.split(/\r?\n/).some((l) => /wifi|wireless/i.test(l) && /connected/i.test(l));
        const ethUp = devs.stdout.split(/\r?\n/).some((l) => /ethernet|wired/i.test(l) && /connected/i.test(l));
        if (wifiUp) {
          medium = 'wifi';
          const s = await run(nm, ['-t', '-f', 'active,ssid', 'dev', 'wifi'], { timeout: 5000 });
          const line = s.stdout.split(/\r?\n/).map((x) => x.trim()).find((x) => x.startsWith('yes'));
          if (line) {
            const cols = line.split(':');
            ssid = cols.slice(1).join(':').replace(/\\:/g, ':').trim() || null;
          }
        } else if (ethUp) {
          medium = 'cabo';
        }
      }
      if (medium === 'desconhecido') {
        const rt = await run('ip', ['route'], { timeout: 4000 });
        if (/default/.test(rt.stdout)) medium = 'cabo';
      }
      const ipRes = await run('ip', ['-4', '-o', 'addr', 'show', 'scope', 'global'], { timeout: 4000 });
      const ipM = ipRes.stdout.match(/inet\s+(\d+\.\d+\.\d+\.\d+)/);
      ip = ipM ? ipM[1] : null;
    }

    return { online, medium, ssid, ip };
  }

  /* ---------------------- Nova Guia Navegador ---------------------- */

  async newBrowserTab({ browser = 'brave', url = '' } = {}) {
    const useChrome = /chrome/i.test(String(browser));
    if (url && /^https?:\/\//i.test(String(url).trim())) {
      const r = await this.openUrl(url.trim(), browser);
      return { openedWith: r.openedWith, browser: r.browser, url: url.trim() };
    }

    const appTitle = useChrome ? 'Chrome' : 'Brave';
    if (IS_WIN) {
      const script = `
$ws = New-Object -ComObject WScript.Shell
$ok = $ws.AppActivate('${appTitle}')
if ($ok) { Start-Sleep -Milliseconds 120; $ws.SendKeys('^t'); 'OK' } else { 'NOT_RUNNING' }
`;
      const r = await runPs(script, 6000);
      if (r.stdout.includes('OK')) return { openedTab: true, browser: appTitle };
      return this.openUrl('https://www.google.com');
    }

    if (IS_LINUX && (await linuxHas('xdotool'))) {
      const s = await run('xdotool', ['search', '--name', appTitle]);
      const wid = s.stdout.trim().split(/\r?\n/)[0];
      if (wid) {
        await run('xdotool', ['windowactivate', '--sync', wid, 'key', 'ctrl+t']);
        return { openedTab: true, browser: appTitle, via: 'xdotool' };
      }
    }

    return this.openUrl('https://www.google.com');
  }
}
