import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import {
  Document as DocxDocument,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType
} from 'docx';
import { getBrasiliaNow } from '../services/timeSyncService.js';

const RICH_FORMATS = new Set(['.pdf', '.docx']);
const PAGE_WIDTH = 595.28; // A4 em pontos
const MARGIN = 56;

/** Remove marcações markdown simples (**bold**, *itálico*, `code`) para texto puro. */
function stripMarkdown(text) {
  return String(text || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

/** Divide um parágrafo em segmentos {text, bold} respeitando **negrito**. */
function parseInlineRuns(text) {
  const runs = [];
  const re = /(\*\*[^*]+\*\*)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) runs.push({ text: text.slice(last, m.index), bold: false });
    runs.push({ text: m[0].slice(2, -2), bold: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) runs.push({ text: text.slice(last), bold: false });
  return runs.filter((r) => r.text.length > 0);
}

/**
 * Converte conteúdo em texto (markdown-lite) em blocos estruturados:
 * heading (h1-h3), list e paragraph.
 */
export function parseContentBlocks(content) {
  const blocks = [];
  let list = null;
  const flushList = () => {
    if (list && list.items.length > 0) blocks.push(list);
    list = null;
  };

  for (const rawLine of String(content || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      flushList();
      continue;
    }
    const heading = line.match(/^(#{1,3})\s+(.+)/);
    if (heading) {
      flushList();
      blocks.push({ type: 'heading', level: heading[1].length, text: stripMarkdown(heading[2]) });
      continue;
    }
    const bullet = line.match(/^[-*•▪◦]\s+(.+)/);
    if (bullet) {
      if (!list) list = { type: 'list', items: [] };
      list.items.push(stripMarkdown(bullet[1]));
      continue;
    }
    const numbered = line.match(/^\d+[.)]\s+(.+)/);
    if (numbered) {
      if (!list) list = { type: 'list', items: [], ordered: true };
      list.items.push(stripMarkdown(numbered[1]));
      continue;
    }
    flushList();
    blocks.push({ type: 'paragraph', text: stripMarkdown(line) });
  }
  flushList();
  return blocks;
}

function defaultTitle(filename) {
  const base = path.basename(filename, path.extname(filename));
  return base
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase()) || 'Documento';
}

/* ------------------------------------------------------------------ */
/* PDF (pdfkit)                                                        */
/* ------------------------------------------------------------------ */

async function writePdf(targetPath, { title, content, subtitle }) {
  const blocks = parseContentBlocks(content);
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
    info: { Title: title, Author: 'J.A.R.V.I.S.', Creator: 'J.A.R.V.I.S. Assistente' },
    bufferPages: false
  });

  const stream = fs.createWriteStream(targetPath);
  doc.pipe(stream);

  // Cabeçalho
  doc.fillColor('#00b4d8').font('Helvetica-Bold').fontSize(22).text(title, { align: 'center' });
  doc.moveDown(0.2);
  doc.fillColor('#7f8c9b').font('Helvetica').fontSize(9.5).text(subtitle, { align: 'center' });
  doc.moveDown(0.6);
  doc.strokeColor('#2aa7c9').lineWidth(1).moveTo(MARGIN, doc.y).lineTo(PAGE_WIDTH - MARGIN, doc.y).stroke();
  doc.moveDown(0.8);

  const renderInline = (text, baseSize = 11) => {
    const runs = parseInlineRuns(text);
    for (const run of runs) {
      doc.font(run.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(baseSize);
      doc.text(run.text, { continued: true });
    }
    doc.text('');
  };

  for (const block of blocks) {
    if (block.type === 'heading') {
      doc.moveDown(0.35);
      const size = block.level === 1 ? 16 : block.level === 2 ? 13.5 : 11.5;
      doc.fillColor('#123f5e').font('Helvetica-Bold').fontSize(size).text(block.text);
      doc.moveDown(0.25);
    } else if (block.type === 'list') {
      block.items.forEach((item, i) => {
        const marker = block.ordered ? `${i + 1}.` : '•';
        doc.fillColor('#00b4d8').font('Helvetica-Bold').fontSize(11)
          .text(`${marker}  `, { continued: true });
        doc.fillColor('#1c2833').font('Helvetica').fontSize(11).text(item);
      });
      doc.moveDown(0.3);
    } else {
      doc.fillColor('#1c2833').font('Helvetica').fontSize(11);
      renderInline(block.text, 11);
      doc.moveDown(0.45);
    }
  }

  // Rodapé discreto
  const pages = doc.bufferedPageRange();
  for (let i = pages.start; i < pages.start + pages.count; i++) {
    doc.switchToPage(i);
    doc.font('Helvetica').fontSize(8).fillColor('#9fb3c8')
      .text(`J.A.R.V.I.S. • ${title} • Página ${i + 1} de ${pages.count}`, MARGIN, 820, {
        align: 'center',
        width: PAGE_WIDTH - MARGIN * 2
      });
  }

  doc.end();
  await new Promise((resolve, reject) => {
    stream.on('finish', resolve);
    stream.on('error', reject);
    doc.on('error', reject);
  });
}

/* ------------------------------------------------------------------ */
/* DOCX (docx)                                                         */
/* ------------------------------------------------------------------ */

function docxInlineRuns(text, baseSize = 22) {
  return parseInlineRuns(text).map(
    (r) => new TextRun({ text: r.text, bold: r.bold, size: baseSize })
  );
}

async function writeDocx(targetPath, { title, content, subtitle }) {
  const blocks = parseContentBlocks(content);
  const children = [];

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: title, bold: true, size: 44, color: '00B4D8' })]
    })
  );
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: subtitle, size: 18, color: '7F8C9B', italics: true })]
    })
  );
  children.push(new Paragraph({ text: '' }));

  for (const block of blocks) {
    if (block.type === 'heading') {
      const level = block.level === 1 ? HeadingLevel.HEADING_1 : block.level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3;
      children.push(
        new Paragraph({ heading: level, children: docxInlineRuns(block.text, block.level === 1 ? 30 : 26) })
      );
    } else if (block.type === 'list') {
      block.items.forEach((item, i) => {
        const label = block.ordered ? `${i + 1}. ` : '• ';
        children.push(
          new Paragraph({
            bullet: block.ordered ? undefined : { level: 0 },
            children: [
              ...(block.ordered ? [new TextRun({ text: label, bold: true, size: 22 })] : []),
              ...docxInlineRuns(item)
            ]
          })
        );
      });
    } else {
      children.push(new Paragraph({ children: docxInlineRuns(block.text) }));
    }
  }

  const doc = new DocxDocument({
    creator: 'J.A.R.V.I.S.',
    title,
    description: `Documento gerado por J.A.R.V.I.S. em ${getBrasiliaNow().isoSaoPaulo}`,
    sections: [{ children }]
  });

  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(targetPath, buffer);
}

/* ------------------------------------------------------------------ */
/* Model                                                               */
/* ------------------------------------------------------------------ */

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

  async createDocument({ filename, content = '', folder = '', format = '', title = '' }) {
    // Se um formato rico foi pedido sem extensão no nome, anexa a extensão.
    let effectiveFilename = filename;
    const fmtRaw = String(format || '').toLowerCase().replace(/^\./, '');
    if (fmtRaw && !path.extname(String(filename || ''))) {
      effectiveFilename = `${filename}.${fmtRaw}`;
    }
    const { targetPath, rel, ext, safeName } = this.resolveTarget({ filename: effectiveFilename, folder });
    const fmt = fmtRaw;
    const now = getBrasiliaNow();
    const docTitle = String(title || '').trim() || defaultTitle(safeName);
    const subtitle = `Gerado por J.A.R.V.I.S. • ${now.dateStr} • ${now.timeWithSeconds} (Brasília UTC-3)`;

    if (fmt === 'pdf' || ext === '.pdf' || fmt === 'docx' || ext === '.docx') {
      const effectiveExt = ext === '.pdf' || ext === '.docx' ? ext : `.${fmt}`;
      const finalPath = effectiveExt === ext ? targetPath : targetPath.replace(/\.[^.]+$/, effectiveExt);
      if (effectiveExt === '.pdf') {
        await writePdf(finalPath, { title: docTitle, content, subtitle });
      } else {
        await writeDocx(finalPath, { title: docTitle, content, subtitle });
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
    const result = await this.workspace.createDocument({ filename, content, folder });
    return { ...result, action: 'criar_documento' };
  }
}
