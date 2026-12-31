/**
 * Estrutura canônica de documentos acadêmicos/trabalhos do J.A.R.V.I.S.
 * Usada pelo documentJobService para ordenar seções, deduplicar títulos
 * e garantir que Referências seja sempre a última seção.
 *
 * Regra: cada seção recebe um `order` — quanto menor, mais cedo no doc.
 * Seções não reconhecidas ficam no meio (order 50), mantendo ordem relativa.
 */
export const DOC_SECTION_ORDER = [
  // --- Preliminares (antes da introdução) ---
  { key: 'capa',         pattern: /\bcapa\b|ficha catalogr|ep[ií]grafe|dediicat/i, order: 1 },
  { key: 'resumo',       pattern: /\bresumo\b|abstract|palavras[- ]chave/i,      order: 5 },
  { key: 'sumario',      pattern: /sum[aá]rio/i,                                  order: 6 },
  { key: 'agradecimentos', pattern: /agradec/i,                                  order: 8 },
  // --- Corpo principal ---
  { key: 'introducao',   pattern: /introdu/i,                                     order: 10 },
  { key: 'contexto',     pattern: /contextualiz|problema|justificativa|relev/i,   order: 15 },
  { key: 'fundamentacao',pattern: /fundamenta|referencial|revis[aã]o|estado da arte|conceitos|base te[oó]rica|pressupostos/i, order: 20 },
  { key: 'desenvolvimento', pattern: /desenvolvimento|metodologia|m[eé]todos?|resultados?|an[aá]lise|implementa|discuss[aã]o|arquitetura|modelagem/i, order: 30 },
  { key: 'cronograma',   pattern: /cronograma|prazos/i,                           order: 40 },
  { key: 'custos',       pattern: /custos?|or[cç]amento|financeir|investiment/i,  order: 45 },
  // --- Fechamento ---
  { key: 'conclusao',    pattern: /conclus/i,                                     order: 80 },
  { key: 'referencias',  pattern: /refer[eê]ncia/i,                               order: 90 },
  { key: 'anexos',       pattern: /anexos?|ap[eê]ndices?/i,                        order: 95 },
];

/** Retorna o `order` canônico de um título de seção (50 = não mapeado). */
export function sectionOrder(headingText) {
  const t = String(headingText || '');
  for (const s of DOC_SECTION_ORDER) {
    if (s.pattern.test(t)) return s.order;
  }
  return 50;
}

/** Normaliza título para deduplicação (minúsculas, sem números/pontuação). */
export function normalizeHeading(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/^#+\s*/, '')
    .replace(/^\d+(\.\d+)*[.)]?\s*/, '')
    .replace(/[^a-zà-ú0-9 ]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Ordena partes "heading\n\nbody" pela estrutura canônica e remove
 * seções duplicadas (mesmo título normalizado — fica a primeira).
 * Referências sempre termina o documento.
 */
export function orderAndDedupeSections(parts) {
  const seen = new Set();
  const decorated = [];
  for (const part of parts) {
    const heading = (part.match(/^#+\s*(.+)$/m) || [])[1] || '';
    const key = normalizeHeading(heading);
    if (key && seen.has(key)) continue; // duplicata -> descarta
    if (key) seen.add(key);
    decorated.push({ part, heading, order: sectionOrder(heading) });
  }
  // Ordenação estável: canônico primeiro; não-mapeados (50) mantêm ordem.
  decorated.sort((a, b) => a.order - b.order);
  return decorated.map((d) => d.part);
}

/**
 * Ordena um documento markdown COMPLETO (não só partes por seção):
 * divide em preâmbulo + seções por headings, ordena pela estrutura
 * canônica e remove títulos duplicados. Usado em TODOS os modos de
 * geração (seções, monolítico, raw-fallback) — garante que nada saia
 * invertido independente do caminho que o conteúdo tomou.
 */
export function orderMarkdownSections(markdown) {
  const text = String(markdown || '');
  if (!text.trim()) return text;
  const lines = text.split(/\r?\n/);
  const preamble = [];
  const sections = [];
  let cur = null;
  for (const line of lines) {
    const h = line.match(/^(#{1,4})\s+(.+)/);
    if (h) {
      cur = { heading: h[2], lines: [line] };
      sections.push(cur);
    } else if (cur) {
      cur.lines.push(line);
    } else {
      preamble.push(line);
    }
  }
  if (!sections.length) return text; // sem headings -> não mexe

  const seen = new Set();
  const decorated = [];
  for (const s of sections) {
    const key = normalizeHeading(s.heading);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    decorated.push({ ...s, order: sectionOrder(s.heading) });
  }
  decorated.sort((a, b) => a.order - b.order);
  const out = [...preamble];
  for (const s of decorated) out.push(...s.lines);
  return out.join('\n');
}

/** Texto de contexto injetado no prompt do outline com a ordem canônica. */
export const CANONICAL_STRUCTURE_NOTE =
  'ORDEM CANÔNICA OBRIGATÓRIA das seções: Capa -> Resumo/Abstract -> Sumário -> ' +
  'Agradecimentos -> Introdução -> Contextualização/Problema -> ' +
  'Fundamentação/Referencial -> Desenvolvimento/Metodologia -> Cronograma -> Custos -> ' +
  'Conclusão -> Referências Bibliográficas -> Anexos/Apêndices. ' +
  'Inclua APENAS as seções que fizerem sentido para o pedido (capa/sumário como ' +
  'elementos do documento, não como seção de texto). ' +
  'Numere as seções na ordem (1., 1.1, 2., 2.1...) e não repita títulos.';
