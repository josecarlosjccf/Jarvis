/**
 * Energia do PC (desligar/reiniciar/suspender/hibernar) e atalhos de teclado.
 * Extraído de systemControlModel.js.
 */
import { spawn } from 'node:child_process';
import { parseShortcutCombo } from './keyboardShortcuts.js';
import { IS_WIN, IS_LINUX, run, runPs, linuxHas } from './execHelpers.js';
import FileAccessMethods from './fileAccessMethods.js';

async function pressShortcutWin({ mods, key }) {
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
async function pressShortcutLinux({ xdoCombo }) {
  const hasXdotool = await linuxHas('xdotool');
  if (!hasXdotool) throw new Error('xdotool não instalado. Instale com: sudo apt install xdotool');
  const r = await run('xdotool', ['key', '--clearmodifiers', xdoCombo], { timeout: 6000 });
  if (!r.ok) throw new Error(`xdotool falhou: ${(r.stderr || 'sem saída').slice(0, 160)}`);
  return { ok: true, via: 'xdotool' };
}

export default class PowerShortcutMethods extends FileAccessMethods {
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

    if (IS_WIN) return pressShortcutWin(parsed);
    if (IS_LINUX) return pressShortcutLinux(parsed);
    throw new Error('Atalhos de teclado só são suportados em Windows e Linux.');
  }
}
