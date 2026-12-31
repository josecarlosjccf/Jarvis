import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { parseContentBlocks, parseInlineRuns } from './contentBlocks.js';
import { renderChartPng } from './chartRenderer.js';

const PAGE_WIDTH = 595.28; // A4 em pontos
const PAGE_HEIGHT = 841.89;
const PDF_MARGIN = 56; // ~2cm — dentro do pedido 50-60pt

/* TTFs disponíveis por plataforma para o PDF (pdfkit só embute Helvetica
   por padrão; Arial real quando existir no SO). */
function arialCandidates() {
  if (process.platform === 'win32') {
    const sysroot = process.env.SystemRoot || 'C:\\Windows';
    return [path.join(sysroot, 'Fonts', 'arial.ttf')];
  }
  return [
    '/usr/share/fonts/truetype/msttcorefonts/Arial.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
  ];
}

const PDF_ALIGN = { left: 'left', center: 'center', justify: 'justify', right: 'right' };

/**
 * Gera PDF A4: margens 56pt, fonte limpa (Arial TTF -> Helvetica fallback),
 * títulos pretos centralizados, corpo justificado, numeração discreta no
 * rodapé (exceto capa), tabelas com bordas, citações recuadas, caixas de
 * destaque e gráficos matplotlib embutidos com aspect ratio preservado.
 */
export async function writePdf(targetPath, { title, content, opts }) {
  const blocks = parseContentBlocks(content);
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: PDF_MARGIN, bottom: PDF_MARGIN + 14, left: PDF_MARGIN, right: PDF_MARGIN },
    info: { Title: title },
    bufferPages: true,
    autoFirstPage: !opts.incluirCapa
  });

  // Fonte: Arial TTF real quando disponível; senão Helvetica (AFM builtin).
  let fontName = 'Helvetica';
  let fontBold = 'Helvetica-Bold';
  for (const cand of arialCandidates()) {
    try {
      if (cand && fs.existsSync(cand)) {
        doc.registerFont('JarvisSans', cand);
        fontName = 'JarvisSans';
        fontBold = 'JarvisSans';
        break;
      }
    } catch { /* tenta próximo */ }
  }
  const bodySize = opts.tamPt;
  const titleSize = Math.min(opts.tamPt + 8, 24);
  const titleAlign = PDF_ALIGN[opts.tituloAlinhamento] || 'center';
  const lineGap = Math.round(bodySize * (opts.espacamento - 1) * 1.6);

  const stream = fs.createWriteStream(targetPath);
  doc.pipe(stream);

  const usableWidth = PAGE_WIDTH - PDF_MARGIN * 2;

  const renderInlinePdf = (text) => {
    for (const run of parseInlineRuns(text)) {
      doc.font(run.bold || opts.negrito ? fontBold : fontName).fontSize(bodySize);
      doc.text(run.text, { continued: true, lineGap });
    }
    doc.text('', { lineGap });
  };

  // Capa opcional: título centralizado em página própria, sem número.
  let coverPageIndex = -1;
  if (opts.incluirCapa) {
    doc.addPage();
    coverPageIndex = doc.bufferedPageRange().count - 1;
    doc.font(fontBold).fontSize(titleSize).fillColor(opts.corTitulo)
      .text(title, PDF_MARGIN, PAGE_HEIGHT / 2 - 40, { width: usableWidth, align: 'center' });
    doc.addPage();
  }

  let firstContentBlock = true;

  const drawTable = (block) => {
    const allRows = [block.header, ...block.rows].filter((r) => r && r.length);
    if (!allRows.length) return;
    const cols = Math.max(...allRows.map((r) => r.length));
    const colW = usableWidth / cols;
    const cellPad = 4;
    const rowHeight = (cells) => {
      let maxLines = 1;
      for (const c of cells) {
        const h = doc.heightOfString(String(c ?? ''), { width: colW - cellPad * 2, lineGap });
        maxLines = Math.max(maxLines, Math.ceil(h / (bodySize * 1.2)));
      }
      return maxLines * (bodySize * 1.35) + cellPad * 2 + 2;
    };
    const drawRow = (cells, isHeader) => {
      // quebra de página se a linha não couber — nunca sobrepõe texto
      const rh = rowHeight(cells);
      if (doc.y + rh > PAGE_HEIGHT - PDF_MARGIN) doc.addPage();
      const y = doc.y;
      doc.rect(PDF_MARGIN, y, usableWidth, rh).lineWidth(0.5).strokeColor('#999999').stroke();
      for (let c = 0; c < cols; c++) {
        const cx = PDF_MARGIN + c * colW;
        if (c > 0) doc.moveTo(cx, y).lineTo(cx, y + rh).lineWidth(0.5).stroke();
        doc.font(isHeader ? fontBold : fontName).fontSize(bodySize - 1).fillColor('#000000')
          .text(String(cells[c] ?? ''), cx + cellPad, y + cellPad, {
            width: colW - cellPad * 2, lineGap
          });
      }
      doc.y = y + rh;
    };
    doc.moveDown(0.4);
    for (const [i, r] of allRows.entries()) drawRow(r, i === 0);
    doc.moveDown(0.4);
  };

  for (const block of blocks) {
    if (block.type === 'heading') {
      // Quebra de página real antes de títulos nível 1 (exceto o 1º conteúdo)
      if (block.level === 1 && !firstContentBlock) doc.addPage();
      firstContentBlock = false;
      doc.moveDown(0.5);
      const size = block.level === 1 ? titleSize - 2 : block.level === 2 ? bodySize + 2 : bodySize;
      doc.font(fontBold).fontSize(size).fillColor('#000000')
        .text(block.text, { width: usableWidth, align: titleAlign === 'center' ? 'center' : 'left', lineGap });
      doc.moveDown(0.3);
    } else if (block.type === 'table') {
      firstContentBlock = false;
      drawTable(block);
    } else if (block.type === 'list') {
      firstContentBlock = false;
      block.items.forEach((item, i) => {
        const marker = block.ordered ? `${i + 1}.` : '•';
        doc.font(fontBold).fontSize(bodySize).fillColor('#000000')
          .text(`${marker}  `, { continued: true, lineGap });
        doc.font(opts.negrito ? fontBold : fontName).fontSize(bodySize).fillColor('#000000')
          .text(item, { lineGap });
      });
      doc.moveDown(0.3);
    } else if (block.type === 'quote') {
      firstContentBlock = false;
      doc.font(fontName).fontSize(bodySize - 0.5).fillColor('#333333')
        .text(block.text, PDF_MARGIN + 24, undefined, { width: usableWidth - 24, align: 'left', lineGap });
      doc.moveDown(0.3);
    } else if (block.type === 'destaque') {
      firstContentBlock = false;
      const txt = block.text;
      const h = doc.heightOfString(txt, { width: usableWidth - 20, lineGap }) + 16;
      if (doc.y + h > PAGE_HEIGHT - PDF_MARGIN) doc.addPage();
      const y = doc.y;
      doc.rect(PDF_MARGIN, y, usableWidth, h).fillAndStroke('#f2f6f9', '#b9d4e8');
      doc.fillColor('#000000').font(fontName).fontSize(bodySize)
        .text(txt, PDF_MARGIN + 10, y + 8, { width: usableWidth - 20, lineGap });
      doc.y = y + h + 8;
    } else if (block.type === 'chart') {
      firstContentBlock = false;
      const png = await renderChartPng(block.spec);
      if (png) {
        const maxW = usableWidth;
        const maxH = 420;
        const scale = Math.min(maxW / png.size.width, maxH / png.size.height, 1);
        const w = png.size.width * scale;
        const h = png.size.height * scale;
        if (doc.y + h > PAGE_HEIGHT - PDF_MARGIN) doc.addPage();
        doc.image(png.buf, PDF_MARGIN + (usableWidth - w) / 2, doc.y, { width: w });
        doc.y += h + 10;
      }
    } else {
      firstContentBlock = false;
      doc.fillColor('#000000').font(opts.negrito ? fontBold : fontName).fontSize(bodySize);
      renderInlinePdf(block.text);
      doc.moveDown(opts.espacamento > 1.3 ? 0.6 : 0.4);
    }
  }

  // Numeração discreta no rodapé — pula a capa.
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    if (i === coverPageIndex) continue;
    doc.switchToPage(i);
    doc.font(fontName).fontSize(8).fillColor('#888888')
      .text(`${i - range.start + (coverPageIndex >= 0 ? 0 : 1)}`, PAGE_WIDTH / 2 - 10, PAGE_HEIGHT - PDF_MARGIN + 4, {
        width: 20, align: 'center', lineBreak: false
      });
  }

  doc.end();
  await new Promise((resolve, reject) => {
    stream.on('finish', resolve);
    stream.on('error', reject);
    doc.on('error', reject);
  });
}
