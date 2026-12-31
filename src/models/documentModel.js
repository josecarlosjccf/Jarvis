import fs from 'node:fs';
import path from 'node:path';
import { defaultTitle, normOpts } from './document/contentBlocks.js';
import { writePdf } from './document/pdfWriter.js';
import { writeDocx } from './document/docxWriter.js';

/**
 * DocumentModel — orquestra a criação de documentos (.pdf/.docx/texto)
 * dentro de JARVIS_Workspace. A geração rica vive em ./document/*:
 * contentBlocks (parser markdown-lite), pdfWriter (pdfkit),
 * docxWriter (docx) e chartRenderer (matplotlib via Python).
 */
export class DocumentModel {
  constructor({ workspaceModel }) {
    this.workspace = workspaceModel;
  }

  resolveTarget({ filename, folder = '' }) {
    if (!filename || !String(filename).trim()) {
      throw new Error('Nome do arquivo não informado.');
    }
    let safeName = path.basename(String(filename).trim());
    const ext = path.extname(safeName).toLowerCase();
    if (!ext) safeName += '.txt';

    const targetDir = folder ? this.workspace.resolveSafePath(folder) : this.workspace.workspaceDir;
    fs.mkdirSync(targetDir, { recursive: true });

    const rel = folder
      ? path.posix.join(String(folder).replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''), safeName)
      : safeName;
    const targetPath = this.workspace.resolveSafePath(rel);
    return { targetPath, rel: this.workspace.toRelative(targetPath), ext: path.extname(safeName).toLowerCase(), safeName };
  }

  async createDocument({ filename, content = '', folder = '', format = '', title = '', opts = {}, charts = [] }) {
    // Se um formato rico foi pedido sem extensão no nome, anexa a extensão.
    let effectiveFilename = filename;
    const fmtRaw = String(format || '').toLowerCase().replace(/^\./, '');
    if (fmtRaw && !path.extname(String(filename || ''))) {
      effectiveFilename = `${filename}.${fmtRaw}`;
    }
    const { targetPath, ext, safeName } = this.resolveTarget({ filename: effectiveFilename, folder });
    const fmt = fmtRaw;
    const docTitle = String(title || '').trim() || defaultTitle(safeName);
    // Sanitização: NFC (UTF-8 estrito), campos nulos viram string vazia.
    const body = String(content ?? '').normalize('NFC');
    const options = normOpts(opts);

    if (fmt === 'pdf' || ext === '.pdf' || fmt === 'docx' || ext === '.docx') {
      const effectiveExt = ext === '.pdf' || ext === '.docx' ? ext : `.${fmt}`;
      const finalPath = effectiveExt === ext ? targetPath : targetPath.replace(/\.[^.]+$/, effectiveExt);
      if (effectiveExt === '.pdf') {
        await writePdf(finalPath, { title: docTitle, content: body, opts: options });
      } else {
        await writeDocx(finalPath, { title: docTitle, content: body, opts: options });
      }
      const stats = fs.statSync(finalPath);
      const finalRel = this.workspace.toRelative(finalPath);
      return {
        success: true,
        action: 'criar_documento',
        path: finalRel,
        filename: path.basename(finalPath),
        format: effectiveExt.slice(1),
        size: stats.size,
        viewUrl: `/workspace/${encodeURI(finalRel)}`,
        downloadUrl: `/api/download?path=${encodeURIComponent(finalRel)}`,
        message: `Documento "${finalRel}" criado com sucesso (${(stats.size / 1024).toFixed(1)} KB).`
      };
    }

    // Formatos textuais delegados ao WorkspaceModel
    const result = await this.workspace.createDocument({ filename, content: body, folder });
    return { ...result, action: 'criar_documento' };
  }
}
