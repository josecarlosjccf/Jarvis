import fs from 'node:fs';
import path from 'node:path';

export const ALLOWED_EXTENSIONS = new Set(['.txt', '.md', '.csv', '.html', '.json']);

/**
 * Model managing all file/folder operations inside JARVIS_Workspace with path-traversal protection.
 */
export class WorkspaceModel {
  constructor(workspaceDir) {
    this.workspaceDir = path.resolve(workspaceDir);
    this.ensureWorkspaceExists();
  }

  ensureWorkspaceExists() {
    if (!fs.existsSync(this.workspaceDir)) {
      fs.mkdirSync(this.workspaceDir, { recursive: true });
    }
  }

  resolveSafePath(relativePath = '') {
    const cleaned = String(relativePath || '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    const resolved = path.resolve(this.workspaceDir, cleaned);
    if (
      resolved !== this.workspaceDir &&
      !resolved.startsWith(this.workspaceDir + path.sep)
    ) {
      throw new Error('Acesso negado: caminho fora da pasta JARVIS_Workspace.');
    }
    return resolved;
  }

  toRelative(absPath) {
    return path.relative(this.workspaceDir, absPath).replace(/\\/g, '/');
  }

  createFolder(folderPath) {
    if (!folderPath || !String(folderPath).trim()) {
      throw new Error('Nome da pasta não informado.');
    }
    const target = this.resolveSafePath(folderPath.trim());
    fs.mkdirSync(target, { recursive: true });
    const rel = this.toRelative(target);
    return {
      success: true,
      action: 'create_folder',
      path: rel,
      message: `Subpasta "${rel}" criada com sucesso.`
    };
  }

  createDocument({ filename, content = '', folder = '' }) {
    if (!filename || !String(filename).trim()) {
      throw new Error('Nome do arquivo não informado.');
    }

    let safeName = path.basename(String(filename).trim());
    const ext = path.extname(safeName).toLowerCase();
    if (!ext) {
      safeName += '.txt';
    } else if (!ALLOWED_EXTENSIONS.has(ext)) {
      throw new Error(
        `Extensão "${ext}" não permitida. Use: ${Array.from(ALLOWED_EXTENSIONS).join(', ')}`
      );
    }

    const targetDir = folder ? this.resolveSafePath(folder) : this.workspaceDir;
    fs.mkdirSync(targetDir, { recursive: true });

    const targetFile = this.resolveSafePath(
      folder ? path.posix.join(folder.replace(/\\/g, '/'), safeName) : safeName
    );

    fs.writeFileSync(targetFile, String(content), 'utf8');
    const rel = this.toRelative(targetFile);
    const stats = fs.statSync(targetFile);

    return {
      success: true,
      action: 'create_document',
      path: rel,
      filename: safeName,
      size: stats.size,
      viewUrl: `/workspace/${encodeURI(rel)}`,
      downloadUrl: `/api/download?path=${encodeURIComponent(rel)}`,
      message: `Documento "${rel}" criado com sucesso (${stats.size} bytes).`
    };
  }

  appendToDocument({ filepath, content = '' }) {
    if (!filepath || !String(filepath).trim()) {
      throw new Error('Caminho do arquivo não informado.');
    }
    const targetFile = this.resolveSafePath(filepath.trim());
    if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
      throw new Error(`Arquivo "${filepath}" não encontrado.`);
    }
    const existing = fs.readFileSync(targetFile, 'utf8');
    const separator = existing.length > 0 && !existing.endsWith('\n') ? '\n' : '';
    fs.writeFileSync(targetFile, existing + separator + String(content), 'utf8');
    const rel = this.toRelative(targetFile);
    const stats = fs.statSync(targetFile);

    return {
      success: true,
      action: 'append_to_document',
      path: rel,
      size: stats.size,
      viewUrl: `/workspace/${encodeURI(rel)}`,
      downloadUrl: `/api/download?path=${encodeURIComponent(rel)}`,
      message: `Conteúdo adicionado ao documento "${rel}".`
    };
  }

  readDocument(filepath) {
    if (!filepath || !String(filepath).trim()) {
      throw new Error('Caminho do arquivo não informado.');
    }
    const targetFile = this.resolveSafePath(filepath.trim());
    if (!fs.existsSync(targetFile)) {
      throw new Error(`Arquivo "${filepath}" não encontrado.`);
    }
    const stat = fs.statSync(targetFile);
    if (stat.isDirectory()) {
      throw new Error(`"${filepath}" é uma pasta, não um arquivo.`);
    }

    const content = fs.readFileSync(targetFile, 'utf8');
    const rel = this.toRelative(targetFile);
    const maxChars = 24000;
    const truncated = content.length > maxChars;

    return {
      success: true,
      action: 'read_document',
      path: rel,
      size: stat.size,
      truncated,
      content: truncated ? content.slice(0, maxChars) + '\n...[conteúdo truncado]' : content,
      message: `Documento "${rel}" lido com sucesso.`
    };
  }

  listFiles(folder = '') {
    const targetDir = this.resolveSafePath(folder);
    if (!fs.existsSync(targetDir)) {
      return {
        success: true,
        action: 'list_files',
        folder: folder || '/',
        items: [],
        message: 'A pasta está vazia ou ainda não existe.'
      };
    }

    const items = [];
    const walk = (dir) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      entries.sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
        return a.name.localeCompare(b.name, 'pt-BR');
      });

      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        const rel = this.toRelative(full);
        const stat = fs.statSync(full);

        if (entry.isDirectory()) {
          items.push({
            type: 'folder',
            name: entry.name,
            path: rel,
            modifiedAt: stat.mtime.toISOString()
          });
          walk(full);
        } else {
          items.push({
            type: 'file',
            name: entry.name,
            path: rel,
            ext: path.extname(entry.name).toLowerCase(),
            size: stat.size,
            modifiedAt: stat.mtime.toISOString(),
            viewUrl: `/workspace/${encodeURI(rel)}`,
            downloadUrl: `/api/download?path=${encodeURIComponent(rel)}`
          });
        }
      }
    };

    walk(targetDir);
    return {
      success: true,
      action: 'list_files',
      folder: folder || '/',
      count: items.length,
      items,
      message: `Encontrados ${items.length} item(ns) em ${folder || 'JARVIS_Workspace'}.`
    };
  }

  deleteItem({ targetPath, authorized }) {
    if (authorized !== true) {
      throw new Error('Autorização explícita do José necessária para apagar itens de JARVIS_Workspace.');
    }
    if (!targetPath || !String(targetPath).trim()) {
      throw new Error('Informe o arquivo ou subpasta que deseja apagar.');
    }
    const target = this.resolveSafePath(String(targetPath).trim());
    if (target === this.workspaceDir) {
      throw new Error('Para limpar toda a pasta, use clear_workspace com autorização.');
    }
    if (!fs.existsSync(target)) {
      throw new Error(`Item "${targetPath}" não encontrado em JARVIS_Workspace.`);
    }

    const isDir = fs.statSync(target).isDirectory();
    const rel = this.toRelative(target);
    fs.rmSync(target, { recursive: isDir, force: true });

    return {
      success: true,
      action: 'delete_item',
      path: rel,
      type: isDir ? 'folder' : 'file',
      message: `${isDir ? 'Subpasta' : 'Documento'} "${rel}" apagado(a) com sucesso.`
    };
  }

  clearWorkspace({ authorized }) {
    if (authorized !== true) {
      throw new Error('Autorização explícita do José necessária para limpar JARVIS_Workspace.');
    }
    this.ensureWorkspaceExists();
    const entries = fs.readdirSync(this.workspaceDir, { withFileTypes: true });
    let removedCount = 0;
    for (const entry of entries) {
      fs.rmSync(path.join(this.workspaceDir, entry.name), { recursive: true, force: true });
      removedCount++;
    }
    return {
      success: true,
      action: 'clear_workspace',
      removedCount,
      message: `Conteúdo de JARVIS_Workspace limpo (${removedCount} item(ns) removido(s)).`
    };
  }
}
