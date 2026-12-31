import fs from 'node:fs';
import {
  Document as DocxDocument,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  ImageRun,
  ShadingType
} from 'docx';
import { parseContentBlocks, parseInlineRuns } from './contentBlocks.js';
import { renderChartPng } from './chartRenderer.js';

const DOCX_MARGIN_TWIPS = 1440; // 2.5cm

const DOCX_ALIGN = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  justify: AlignmentType.BOTH,
  right: AlignmentType.RIGHT
};

function docxPara(opts, { text, runs, align, heading = false, pageBreak = false, keepNext = false, size, bold, color, spacingAfter = 120 }) {
  return new Paragraph({
    alignment: DOCX_ALIGN[align] || DOCX_ALIGN.justify,
    spacing: {
      line: Math.round(240 * opts.espacamento), // 240 = single; 1.15≈276
      lineRule: 'auto',
      after: spacingAfter
    },
    pageBreakBefore: pageBreak || undefined,
    keepNext: keepNext || undefined,
    children: runs || [new TextRun({
      text,
      bold: bold ?? (heading ? true : opts.negrito),
      italics: opts.italico || undefined,
      size: size ?? (heading ? Math.round(opts.tamPt * 2 * 1.4) : opts.tamPt * 2),
      color: color || '000000',
      font: opts.fonte
    })]
  });
}

function docxInlineRuns(text, opts, size, italic = false) {
  return parseInlineRuns(text).map(
    (r) => new TextRun({
      text: r.text,
      bold: r.bold || opts.negrito,
      italics: italic || opts.italico || undefined,
      size: size ?? opts.tamPt * 2,
      color: '000000',
      font: opts.fonte
    })
  );
}

function docxTable(block, opts) {
  const allRows = [block.header, ...block.rows].filter((r) => r && r.length);
  if (!allRows.length) return null;
  const cols = Math.max(...allRows.map((r) => r.length));
  const border = { style: BorderStyle.SINGLE, size: 4, color: '999999' };
  const borders = {
    top: border, bottom: border, left: border, right: border,
    insideHorizontal: border, insideVertical: border
  };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders,
    rows: allRows.map((cells, ri) =>
      new TableRow({
        cantSplit: true, // nunca corta uma linha de tabela entre páginas
        children: Array.from({ length: cols }, (_, ci) =>
          new TableCell({
            children: [new Paragraph({
              alignment: AlignmentType.LEFT,
              spacing: { line: Math.round(240 * opts.espacamento), after: 40 },
              children: [new TextRun({
                text: String(cells[ci] ?? ''),
                bold: ri === 0,
                size: opts.tamPt * 2,
                color: '000000',
                font: opts.fonte
              })]
            })]
          })
        )
      })
    )
  });
}

/**
 * Gera DOCX: Arial 12pt, títulos pretos centralizados com keepNext,
 * corpo justificado, margens 2.5cm, capa/sumário opcionais, quebras de
 * página reais antes de seções nível 1, tabelas com cabeçalho em negrito,
 * citações recuadas, caixas de destaque e gráficos 300 DPI embutidos.
 */
export async function writeDocx(targetPath, { title, content, opts }) {
  const blocks = parseContentBlocks(content);
  const children = [];
  let isFirstContent = true;

  // Capa opcional: página própria com o título.
  if (opts.incluirCapa) {
    children.push(
      new Paragraph({
        alignment: DOCX_ALIGN[opts.tituloAlinhamento] || AlignmentType.CENTER,
        spacing: { before: 4000, after: 200 },
        pageBreakBefore: true,
        children: [new TextRun({
          text: title, bold: true, size: (opts.tamPt + 10) * 2,
          color: opts.corTitulo, font: opts.fonte
        })]
      }),
      new Paragraph({ pageBreakBefore: true, children: [new TextRun({ text: '', size: 2 })] })
    );
    isFirstContent = false;
  }

  // Sumário estático (lista de títulos) quando pedido.
  if (opts.incluirSumario) {
    children.push(docxPara(opts, {
      text: 'Sumário', align: opts.tituloAlinhamento,
      pageBreak: !isFirstContent,
      size: Math.round(opts.tamPt * 2 * 1.5), color: '000000'
    }));
    for (const b of blocks) {
      if (b.type === 'heading') {
        children.push(new Paragraph({
          spacing: { after: 60 },
          indent: { left: (b.level - 1) * 360 },
          children: [new TextRun({ text: b.text, size: opts.tamPt * 2, font: opts.fonte, color: '000000' })]
        }));
      }
    }
    children.push(new Paragraph({ pageBreakBefore: true, children: [new TextRun({ text: '', size: 2 })] }));
    isFirstContent = false;
  }

  for (const block of blocks) {
    if (block.type === 'heading') {
      const levelSize = block.level === 1 ? opts.tamPt * 2 * 1.5
        : block.level === 2 ? opts.tamPt * 2 * 1.25 : opts.tamPt * 2 * 1.1;
      children.push(docxPara(opts, {
        text: block.text,
        align: opts.tituloAlinhamento,
        pageBreak: block.level === 1 && !isFirstContent,
        keepNext: true, // título nunca fica órfão no fim da página
        size: levelSize,
        color: '000000',
        spacingAfter: 160
      }));
      isFirstContent = false;
    } else if (block.type === 'table') {
      const t = docxTable(block, opts);
      if (t) children.push(t);
      children.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
      isFirstContent = false;
    } else if (block.type === 'list') {
      block.items.forEach((item, i) => {
        children.push(new Paragraph({
          alignment: DOCX_ALIGN[opts.alinhamento],
          spacing: { line: Math.round(240 * opts.espacamento), after: 60 },
          bullet: block.ordered ? undefined : { level: 0 },
          children: [
            ...(block.ordered
              ? [new TextRun({ text: `${i + 1}. `, bold: true, size: opts.tamPt * 2, font: opts.fonte, color: '000000' })]
              : []),
            ...docxInlineRuns(item, opts)
          ]
        }));
      });
      isFirstContent = false;
    } else if (block.type === 'quote') {
      children.push(new Paragraph({
        alignment: AlignmentType.LEFT,
        indent: { left: 720 },
        spacing: { line: Math.round(240 * opts.espacamento), after: 120 },
        children: docxInlineRuns(block.text, opts, opts.tamPt * 2 - 2, true)
      }));
      isFirstContent = false;
    } else if (block.type === 'destaque') {
      // Caixa de destaque: parágrafos com sombreamento cinza-claro + borda.
      for (const paraText of String(block.text).split(/\r?\n/)) {
        children.push(new Paragraph({
          alignment: DOCX_ALIGN[opts.alinhamento],
          spacing: { line: Math.round(240 * opts.espacamento), after: 60 },
          shading: { type: ShadingType.CLEAR, fill: 'F2F6F9', color: 'auto' },
          border: {
            top: { style: BorderStyle.SINGLE, size: 4, color: 'B9D4E8' },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: 'B9D4E8' },
            left: { style: BorderStyle.SINGLE, size: 12, color: 'B9D4E8' },
            right: { style: BorderStyle.SINGLE, size: 4, color: 'B9D4E8' }
          },
          children: docxInlineRuns(paraText || ' ', opts)
        }));
      }
      isFirstContent = false;
    } else if (block.type === 'chart') {
      const png = await renderChartPng(block.spec);
      if (png) {
        // Aspect ratio preservado; imagem nunca estoura a largura útil.
        const maxW = 600;
        const maxH = 380;
        const scale = Math.min(maxW / png.size.width, maxH / png.size.height, 1);
        children.push(new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 160 },
          children: [new ImageRun({
            data: png.buf,
            transformation: {
              width: Math.round(png.size.width * scale),
              height: Math.round(png.size.height * scale)
            }
          })]
        }));
      }
      isFirstContent = false;
    } else {
      children.push(new Paragraph({
        alignment: DOCX_ALIGN[opts.alinhamento],
        spacing: { line: Math.round(240 * opts.espacamento), after: opts.espacamento > 1.3 ? 160 : 120 },
        children: docxInlineRuns(block.text, opts)
      }));
      isFirstContent = false;
    }
  }

  const doc = new DocxDocument({
    creator: 'J.A.R.V.I.S.',
    title,
    sections: [{
      properties: {
        page: {
          margin: {
            top: DOCX_MARGIN_TWIPS,
            bottom: DOCX_MARGIN_TWIPS,
            left: DOCX_MARGIN_TWIPS,
            right: DOCX_MARGIN_TWIPS
          }
        }
      },
      children
    }]
  });

  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(targetPath, buffer);
}
