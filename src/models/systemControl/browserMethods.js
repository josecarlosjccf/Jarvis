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

  /** Extensões que indicam pedido de arquivo local (nunca ir pro Google). */
  static FILE_EXTS = new Set([
    'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'json',
    'md', 'png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg', 'zip', 'rar',
    '7z', 'mp3', 'mp4', 'wav', 'avi', 'mkv', 'exe', 'msi', 'apk', 'html', 'htm'
  ]);

  /**
   * Tenta resolver `target` como arquivo local existente:
   * 1) caminho absoluto/relativo existente (validado pela blacklist);
   * 2) nome de arquivo dentro de JARVIS_Workspace (match exato/parcial,
   *    case-insensitive, com ou sem extensão);
   * 3) busca em raízes pessoais permitidas.
   * Retorna { path } ou null. Nunca lança exceção de segurança — retorna
   * { blocked: reason } quando a blacklist barra.
   */
  resolveLocalFile(target, { workspaceDir = '', serverDir = '' } = {}) {
    const raw = String(target || '').trim().replace(/^["']+|["']+$/g, '');
    if (!raw) return null;
    const hasExtEarly = path.extname(raw).replace('.', '').toLowerCase();
    // URL explícita nunca é arquivo — a menos que tenha extensão de arquivo
    // conhecida (ex.: "relatorio.pdf" não é URL).
    if (/^(about|https?|file|mailto|tel):/i.test(raw)) return null;
    if (looksLikeUrl(raw) && !BrowserMethods.FILE_EXTS.has(hasExtEarly)) return null;

    const hasExt = hasExtEarly;
    const looksLikeFile = BrowserMethods.FILE_EXTS.has(hasExt) || /[\\/]/.test(raw);
    if (!looksLikeFile && !workspaceDir) return null;

    // 1) Caminho explícito (absoluto ou relativo) — valida blacklist.
    if (/[\\/]/.test(raw) || path.isAbsolute(raw) || fs.existsSync(raw)) {
      try {
        const { real } = this.resolveGlobalPath(raw, { serverDir });
        if (fs.existsSync(real) && fs.statSync(real).isFile()) {
          return { path: real };
        }
      } catch { /* segue para busca por nome */ }
    }

    // 2) Busca por nome dentro de JARVIS_Workspace e raízes pessoais.
    const searchRoots = [];
    if (workspaceDir) searchRoots.push(path.resolve(workspaceDir));
    if (typeof this.getAllowedPersonalRoots === 'function') {
      try {
        const rootsObj = this.getAllowedPersonalRoots(workspaceDir) || {};
        for (const root of Object.values(rootsObj)) {
          if (root && !searchRoots.includes(path.resolve(root)) && fs.existsSync(root)) {
            searchRoots.push(path.resolve(root));
          }
        }
      } catch { /* sem raízes pessoais */ }
    }

    const needle = raw.toLowerCase();
    const needleBase = path.basename(raw).toLowerCase();
    let exact = null;
    let partial = null;
    const MAX_DEPTH = 4;
    const MAX_VISITS = 4000;
    let visited = 0;

    const walk = (dir, depth) => {
      if (visited++ > MAX_VISITS || exact) return;
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (exact || visited > MAX_VISITS) return;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (depth < MAX_DEPTH && !/^(node_modules|\.git|memory|\.deps_ready)$/i.test(e.name)) {
            walk(full, depth + 1);
          }
          continue;
        }
        const lower = e.name.toLowerCase();
        // exato com ou sem extensão
        if (lower === needle || lower === needleBase) { exact = full; return; }
        // parcial: nome pedido é prefixo do arquivo ou vice-versa
        const base = lower.replace(/\.[^.]+$/, '');
        const reqBase = needleBase.replace(/\.[^.]+$/, '');
        if (!partial && (base === reqBase || base.startsWith(reqBase) || reqBase.startsWith(base))) {
          partial = full;
        }
      }
    };
    for (const root of searchRoots) {
      try {
        if (fs.existsSync(root) && fs.statSync(root).isDirectory()) walk(root, 0);
      } catch { /* próximo root */ }
      if (exact) break;
    }
    const found = exact || partial;
    return found ? { path: found, partial: !exact } : null;
  }

  /** Abre um arquivo local no aplicativo padrão do SO. */
  async openLocalFile(filePath) {
    const abs = path.resolve(String(filePath));
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      throw new Error(`Arquivo não encontrado: ${abs}`);
    }
    if (IS_WIN) {
      // start "" "<path>" — aspas duplas protegem espaços no nome.
      const child = spawn('cmd.exe', ['/d', '/s', '/c', 'start', '""', abs], {
        detached: true, stdio: 'ignore', windowsHide: false
      });
      child.unref();
      return { openedWith: 'aplicativo padrão do Windows' };
    }
    if (IS_LINUX) {
      const child = spawn('xdg-open', [abs], { detached: true, stdio: 'ignore' });
      child.unref();
      return { openedWith: 'xdg-open' };
    }
    throw new Error('Plataforma não suportada para abrir arquivos locais.');
  }

  async openAppOrSite(rawTarget, { workspaceDir = '', serverDir = '' } = {}) {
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

    // Arquivo local tem prioridade sobre URL/site: nomes como
    // "relatorio.pdf" parecem TLD para looksLikeUrl, então a checagem
    // precisa vir ANTES dos branches de site/URL. Exceção: algo como
    // "site.com/pagina.html" é URL (domínio com path), não arquivo.
    const earlyExt = path.extname(target).replace('.', '').toLowerCase();
    const hasScheme = /^(about|https?|file|mailto|tel):/i.test(target);
    const hasSlash = /[\\/]/.test(target);
    const firstSeg = hasSlash ? target.split(/[\\/]/)[0] : target;
    const domainPrefix = hasSlash && /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/i.test(firstSeg);
    const earlyLooksLikeFile = !hasScheme && !domainPrefix && (
      BrowserMethods.FILE_EXTS.has(earlyExt) || hasSlash
    );
    if (earlyLooksLikeFile) {
      const localFile = this.resolveLocalFile(target, { workspaceDir, serverDir });
      if (localFile) {
        const r = await this.openLocalFile(localFile.path);
        return { kind: 'file', path: localFile.path, partial: localFile.partial, ...r };
      }
      throw new Error(`Não encontrei o arquivo "${target}" no workspace nem nos caminhos permitidos.`);
    }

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

    // Antes de cair no Google: o alvo pode ser um arquivo local.
    const localFile = this.resolveLocalFile(target, { workspaceDir, serverDir });
    if (localFile) {
      const r = await this.openLocalFile(localFile.path);
      return { kind: 'file', path: localFile.path, partial: localFile.partial, ...r };
    }

    // Se o alvo "parece arquivo" (tem extensão conhecida ou caminho) mas não
    // existe, avisa em vez de pesquisar no Google.
    const ext = path.extname(target).replace('.', '').toLowerCase();
    if (BrowserMethods.FILE_EXTS.has(ext) || /[\\/]/.test(target)) {
      throw new Error(`Não encontrei o arquivo "${target}" no workspace nem nos caminhos permitidos.`);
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
