/**
 * Pastas pessoais (whitelist), arquivos globais (blacklist), lixeira,
 * abrir caminho local e busca de arquivos.
 * Extraído de systemControlModel.js.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { IS_WIN, IS_LINUX, run, runPs, linuxHas } from './execHelpers.js';
import MediaMethods from './mediaMethods.js';

export default class FileAccessMethods extends MediaMethods {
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

}
