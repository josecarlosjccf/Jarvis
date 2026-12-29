import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import {
  resolveSiteUrl,
  resolveApp,
  looksLikeUrl,
  resolveWindowCandidates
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
[AudioVol]::Set(${scalar}f)
'OK'
`;
      const r = await runPs(script, 8000);
      if (r.stdout.includes('OK')) return { volume: clamped };
      throw new Error('Falha ao ajustar o volume no Windows.');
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

      const listScript =
        "Get-Process | Where-Object { $_.MainWindowTitle -and $_.MainWindowHandle -ne 0 } | ForEach-Object { \"$($_.MainWindowHandle)|$($_.ProcessName)|$($_.MainWindowTitle)\" }";
      const listRes = await runPs(listScript, 6000);
      const windows = listRes.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.includes('|'))
        .map((line) => {
          const [hwnd, proc, ...titleParts] = line.split('|');
          return { hwnd: hwnd.trim(), proc: (proc || '').trim(), title: titleParts.join('|').trim() };
        });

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

  /* ---------------------- Nova Guia Navegador ---------------------- */

  async newBrowserTab({ browser = 'brave', url = '' } = {}) {
    const useChrome = /chrome/i.test(String(browser));
    if (url && /^https?:\/\//i.test(String(url).trim())) {
      if (!useChrome) return this.openUrl(url.trim());
      if (IS_WIN) {
        const child = spawn('cmd.exe', ['/d', '/s', '/c', 'start', '""', 'chrome', url.trim()], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        });
        child.unref();
        return { openedWith: 'chrome', url: url.trim() };
      }
      if (IS_LINUX) {
        const cmd = await findLinuxCmd(['google-chrome', 'chromium', 'chromium-browser']);
        if (cmd) {
          const child = spawn(cmd, [url.trim()], { detached: true, stdio: 'ignore' });
          child.unref();
          return { openedWith: cmd, url: url.trim() };
        }
      }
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
