/**
 * Informações de plataforma, relógio do SO e controle de janelas.
 * Extraído de systemControlModel.js.
 */
import { spawn } from 'node:child_process';
import { resolveWindowCandidates } from '../../../JARVIS_Server/config/appsConfig.js';
import { IS_WIN, IS_LINUX, run, runPs, linuxHas } from './execHelpers.js';
import WifiQrMethods from './wifiQrMethods.js';

export default class WindowClockMethods extends WifiQrMethods {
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

}
