import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import {
  resolveSiteUrl,
  resolveApp,
  looksLikeUrl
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
  const r = await runPs(
    "try { $b = Get-CimInstance Win32_Battery -ErrorAction Stop; if (-not $b) { 'NO_BATTERY' } else { \"$($b.EstimatedChargeRemaining)|$($b.BatteryStatus)\" } } catch { 'NO_BATTERY' }",
    8000
  );
  const line = r.stdout.trim().split(/\r?\n/).pop() || '';
  if (line === 'NO_BATTERY' || !line.includes('|')) return null;
  const [pctStr, statusStr] = line.split('|');
  const pct = parseInt(pctStr, 10);
  const status = parseInt(statusStr, 10);
  const plugged = status === 2;
  if (!Number.isFinite(pct)) return null;
  return { percent: pct, plugged, charging: plugged && pct < 100 };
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
      plugged = /charging|full|not charging/i.test(status);
    }
    return { percent, plugged, charging: /charging/i.test(status), status };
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

  async openUrl(url) {
    const target = String(url || '').trim();
    if (!target) throw new Error('Nenhum destino informado.');

    if (IS_WIN) {
      const candidates = [
        process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
        process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
        process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
      ].filter(Boolean);

      for (const bravePath of candidates) {
        if (fs.existsSync(bravePath)) {
          try {
            const child = spawn(bravePath, [target], { detached: true, stdio: 'ignore', windowsHide: false });
            child.unref();
            return { openedWith: 'brave.exe', path: bravePath };
          } catch { /* tenta próximo */ }
        }
      }
      await run('cmd.exe', ['/d', '/s', '/c', 'start', '""', 'brave', target], { timeout: 6000 });
      return { openedWith: 'start brave' };
    }

    if (IS_LINUX) {
      const order = [
        ['brave-browser', [target]],
        ['brave', [target]],
        ['flatpak', ['run', 'com.brave.Browser', target]],
        ['snap', ['run', 'brave', target]]
      ];
      for (const [cmd, args] of order) {
        const bin = cmd === 'flatpak' || cmd === 'snap' ? cmd : await findLinuxCmd([cmd]);
        if (!bin) continue;
        try {
          const child = spawn(bin, args, { detached: true, stdio: 'ignore' });
          child.unref();
          return { openedWith: bin };
        } catch { /* tenta próximo */ }
      }
      try {
        const child = spawn('xdg-open', [target], { detached: true, stdio: 'ignore' });
        child.unref();
        return { openedWith: 'xdg-open' };
      } catch {
        throw new Error('Navegador Brave não encontrado neste sistema.');
      }
    }

    throw new Error(`Plataforma não suportada para abertura de URLs: ${this.platform}`);
  }

  async openAppOrSite(rawTarget) {
    const target = String(rawTarget || '').trim();
    if (!target) throw new Error('Informe o aplicativo ou site a abrir.');

    const siteUrl = resolveSiteUrl(target);
    if (siteUrl) {
      const r = await this.openUrl(siteUrl);
      return { kind: 'site', url: siteUrl, ...r };
    }

    if (looksLikeUrl(target)) {
      const url = /^https?:\/\//i.test(target) ? target : `https://${target}`;
      const r = await this.openUrl(url);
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
    const r = await this.openUrl(url);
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

  get platformInfo() {
    return { platform: this.platform, isWindows: IS_WIN, isLinux: IS_LINUX };
  }
}
