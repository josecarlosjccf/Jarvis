/**
 * Helpers de execução de processos e detecção de plataforma.
 * Extraído de systemControlModel.js — uso interno dos módulos systemControl/*.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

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

export {
  IS_WIN,
  IS_LINUX,
  DEFAULT_TIMEOUT,
  run,
  runPs,
  winSendVolumeKeys,
  linuxHas,
  findLinuxCmd,
  resolvePicturesDir,
  timestampForFile,
  winScreenshot,
  linuxScreenshot,
  winBattery,
  linuxBattery,
  runWithInput
};
