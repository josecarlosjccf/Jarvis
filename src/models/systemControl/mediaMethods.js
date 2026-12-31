/**
 * Screenshot, bateria, clipboard, bloqueio de tela, volume e brilho.
 * Extraído de systemControlModel.js.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  IS_WIN,
  IS_LINUX,
  run,
  runPs,
  runWithInput,
  winSendVolumeKeys,
  resolvePicturesDir,
  timestampForFile,
  winScreenshot,
  linuxScreenshot,
  winBattery,
  linuxBattery,
  findLinuxCmd,
  linuxHas
} from './execHelpers.js';
import BrowserMethods from './browserMethods.js';

export default class MediaMethods extends BrowserMethods {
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

}
