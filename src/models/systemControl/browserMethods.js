/**
 * Métodos de abertura de sites/aplicativos e novas abas.
 * Extraído de systemControlModel.js — elo base da cadeia de herança do model.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  resolveSiteUrl,
  resolveApp,
  looksLikeUrl,
  BROWSERS,
  resolveBrowserId,
  extractBrowserOnly
} from '../../../JARVIS_Server/config/appsConfig.js';
import { IS_WIN, IS_LINUX, run, runPs, findLinuxCmd, linuxHas } from './execHelpers.js';

export default class BrowserMethods {
  constructor() {
    this.platform = process.platform;
  }

  /** Caminhos de executáveis de navegador no Windows (env vars, sem hardcode). */
  winBrowserExeCandidates(browserId) {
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
    for (const p of this.winBrowserExeCandidates(browserId)) {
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
