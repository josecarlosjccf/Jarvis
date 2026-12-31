import path from 'node:path';

/** Remove marcações markdown simples (**bold**, *itálico*, `code`) para texto puro. */
export function stripMarkdown(text) {
  return String(text || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

/** Divide um parágrafo em segmentos {text, bold} respeitando **negrito**. */
export function parseInlineRuns(text) {
  text = String(text ?? '');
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

function isTableRow(line) {
  // Aceita "| a | b |" e também "a | b" (LLM às vezes omite pipes externos).
  const t = String(line || '').trim();
  if (!t.includes('|')) return false;
  if (/^\|.*\|\s*$/.test(t)) return true;
  // Sem pipes externos: exige >=2 pipes e nada que pareça prosa longa.
  return (t.match(/\|/g) || []).length >= 2 && t.length < 400;
}
function isTableSep(line) {
  const t = String(line || '').trim();
  // Separador markdown: |---|---| ou ---|---|--- (com ou sem pipes externos)
  return /^[\s|:-]*-[\s|:-]*$/.test(t) && t.includes('-');
}
function splitTableRow(line) {
  return line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
}

/**
 * Converte conteúdo em texto (markdown-lite) em blocos estruturados:
 * heading (h1-h4), list, table, quote, destaque, chart e paragraph.
 * Blocos ```grafico {...json...} viram { type:'chart', spec }.
 */
export function parseContentBlocks(content) {
  const blocks = [];
  let list = null;
  let inChart = false;
  let chartBuf = [];
  let inDestaque = false;
  let destaqueBuf = [];
  const flushList = () => {
    if (list && list.items.length > 0) blocks.push(list);
    list = null;
  };
  const flushDestaque = () => {
    if (inDestaque) {
      blocks.push({ type: 'destaque', text: destaqueBuf.join('\n').trim() });
      inDestaque = false;
      destaqueBuf = [];
    }
  };
  const closeTable = (block) => {
    block.type = 'table';
    block.header = block.rows[0] || [];
    block.rows = block.rows.slice(1);
  };

  for (const rawLine of String(content || '').split(/\r?\n/)) {
    const line = rawLine.trim();

    // Bloco de gráfico: ```grafico {json}``` (abre com ```grafico, fecha com ```)
    if (/^```\s*grafico/i.test(line)) {
      flushList(); flushDestaque();
      inChart = true; chartBuf = [];
      const rest = line.replace(/^```\s*grafico\s*/i, '');
      if (rest) chartBuf.push(rest);
      continue;
    }
    if (inChart) {
      if (/^```\s*$/.test(line)) {
        inChart = false;
        const specText = chartBuf.join('\n').trim();
        try {
          const spec = JSON.parse(specText);
          if (spec && spec.type) blocks.push({ type: 'chart', spec });
        } catch { /* JSON inválido -> ignora bloco */ }
        chartBuf = [];
      } else {
        chartBuf.push(line);
      }
      continue;
    }

    // Caixa de destaque: :::destaque ... :::
    if (/^:::\s*destaque/i.test(line)) { flushList(); inDestaque = true; continue; }
    if (inDestaque) {
      if (/^:::\s*$/.test(line)) { flushDestaque(); continue; }
      destaqueBuf.push(line);
      continue;
    }
    if (/^:::\s*$/.test(line)) { flushList(); continue; }

    if (!line) {
      flushList();
      const prev = blocks[blocks.length - 1];
      if (prev?.type === 'table_start') closeTable(prev);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) { flushList(); continue; }

    const heading = line.match(/^(#{1,4})\s+(.+)/);
    if (heading) {
      flushList(); flushDestaque();
      blocks.push({ type: 'heading', level: heading[1].length, text: stripMarkdown(heading[2]) });
      continue;
    }
    // Continuação de tabela: a linha anterior abriu table_start —
    // consome separador e linhas de dados ANTES de abrir tabela nova.
    const lastBlock = blocks[blocks.length - 1];
    if (lastBlock?.type === 'table_start') {
      if (isTableSep(line)) continue;
      if (isTableRow(line)) { lastBlock.rows.push(splitTableRow(line)); continue; }
      closeTable(lastBlock);
    }

    // Tabela markdown: primeira linha de dados (| a | b | ou a | b)
    if (isTableRow(line) && !isTableSep(line)) {
      flushList(); flushDestaque();
      blocks.push({ type: 'table_start', rows: [splitTableRow(line)] });
      continue;
    }

    const quote = line.match(/^>\s?(.*)/);
    if (quote) {
      flushList(); flushDestaque();
      blocks.push({ type: 'quote', text: stripMarkdown(quote[1]) });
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
  flushList(); flushDestaque();
  const tail = blocks[blocks.length - 1];
  if (tail?.type === 'table_start') closeTable(tail);
  return blocks;
}

export function defaultTitle(filename) {
  const base = path.basename(filename, path.extname(filename));
  return base
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase()) || 'Documento';
}

const PT_ALIGN = {
  esquerda: 'left', centro: 'center', centro_: 'center',
  justificad: 'justify', direita: 'right'
};

/**
 * Normaliza opções de formatação vindas do Node (JSON -> campos nulos viram
 * defaults seguros). Retorna sempre um objeto completo e válido.
 */
export function normOpts(opts = {}) {
  const fonte = String(opts.fonte || 'Arial').trim() || 'Arial';
  const tam = parseInt(opts.tamanho, 10);
  const strip = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const alinhamento = PT_ALIGN[strip(opts.alinhamento)] || 'justify';
  const tituloAlinhamento = PT_ALIGN[strip(opts.tituloAlinhamento || opts.titulo_alinhamento)] || 'center';
  const corRaw = String(opts.corTitulo || opts.cor_titulo || '');
  const corTitulo = /^#?[0-9a-fA-F]{6}$/.test(corRaw) ? corRaw.replace('#', '') : '000000';
  const espRaw = parseFloat(String(opts.espacamento || '').replace(',', '.'));
  const espacamento = Number.isFinite(espRaw) ? Math.min(Math.max(espRaw, 1), 3) : 1.15;
  const truthy = (v) => v === true || v === 'true';
  return {
    fonte,
    tamPt: Number.isFinite(tam) && tam >= 8 && tam <= 24 ? tam : 12,
    alinhamento,
    tituloAlinhamento,
    negrito: truthy(opts.negrito), // corpo NÃO é bold por padrão — só **trechos** e títulos
    italico: truthy(opts.italico),
    espacamento,
    corTitulo,
    incluirCapa: truthy(opts.incluirCapa) || opts.capa === true || opts.capa === 'true',
    incluirSumario: truthy(opts.incluirSumario) || opts.sumario === true || opts.sumario === 'true'
  };
}
