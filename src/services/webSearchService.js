import * as cheerio from 'cheerio';
import { httpAgent } from './httpDispatcher.js';

const CACHE_TTL_MS = 5 * 60 * 1000;
const SEARCH_TIMEOUT_MS = 5500;
const MAX_PAGE_CHARS = 4500;

const searchCache = new Map();

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7'
};

function decodeDuckDuckGoUrl(rawHref) {
  if (!rawHref) return '';
  try {
    if (rawHref.startsWith('//')) rawHref = 'https:' + rawHref;
    const u = new URL(rawHref, 'https://duckduckgo.com');
    const uddg = u.searchParams.get('uddg');
    return uddg ? decodeURIComponent(uddg) : u.href;
  } catch {
    return rawHref;
  }
}

export function cleanSearchQuery(rawQuery) {
  return String(rawQuery || '')
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
    .replace(/\b(por favor|jarvis|me diga|quais são|quais as|principais|últimas|de hoje|hoje|agora|no dia)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isNewsIntent(query) {
  return /\b(not[íi]cias?|manchetes?|atualidades|acontecimentos|jornal|[úu]ltimas)\b/i.test(
    String(query || '')
  );
}

function formatRssDate(pubDateStr) {
  if (!pubDateStr) return '';
  const d = new Date(pubDateStr);
  if (Number.isNaN(d.getTime())) return pubDateStr;
  return d.toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

async function searchGoogleNewsRss(rawQuery) {
  const cleanedTopic = cleanSearchQuery(rawQuery)
    .replace(/\b(not[íi]cias?|manchetes?|atualidades|acontecimentos|do brasil e do mundo|brasil e mundo|do brasil|no brasil|no mundo)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const rssUrl =
    cleanedTopic.length >= 3
      ? `https://news.google.com/rss/search?q=${encodeURIComponent(cleanedTopic)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`
      : 'https://news.google.com/rss?hl=pt-BR&gl=BR&ceid=BR:pt-419';

  const res = await fetch(rssUrl, {
    headers: BROWSER_HEADERS,
    dispatcher: httpAgent,
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS)
  });
  if (!res.ok) return [];

  const xml = await res.text();
  const $ = cheerio.load(xml, { xmlMode: true });
  const items = [];

  $('item').each((_, el) => {
    if (items.length >= 7) return false;
    const title = $(el).find('title').first().text().replace(/\s+/g, ' ').trim();
    const link = $(el).find('link').first().text().trim();
    const pubDate = formatRssDate($(el).find('pubDate').first().text().trim());
    const source = $(el).find('source').first().text().trim();

    if (title) {
      items.push({
        title,
        url: link,
        snippet: `${source ? `Fonte: ${source}` : 'Notícia'}${pubDate ? ` • Publicado em: ${pubDate}` : ''}`,
        source: 'news'
      });
    }
  });

  return items;
}

async function searchDuckDuckGoHtml(query) {
  const cleaned = cleanSearchQuery(query) || String(query).trim();
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleaned)}`;
  const res = await fetch(url, {
    headers: BROWSER_HEADERS,
    dispatcher: httpAgent,
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS)
  });
  if (!res.ok) return [];

  const html = await res.text();
  const $ = cheerio.load(html);
  const results = [];

  $('.result').each((_, el) => {
    if (results.length >= 7) return false;
    const anchor = $(el).find('a.result__a').first();
    const title = anchor.text().replace(/\s+/g, ' ').trim();
    const href = decodeDuckDuckGoUrl(anchor.attr('href'));
    const snippet = $(el).find('.result__snippet').first().text().replace(/\s+/g, ' ').trim();
    if (title && snippet) {
      results.push({ title, url: href, snippet, source: 'web' });
    }
  });

  return results;
}

async function searchDuckDuckGoInstant(query) {
  try {
    const cleaned = cleanSearchQuery(query) || String(query).trim();
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(cleaned)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      dispatcher: httpAgent,
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const abstract = (data.AbstractText || data.Answer || '').trim();
    if (!abstract) return null;
    return {
      title: data.Heading || cleaned,
      url: data.AbstractURL || '',
      snippet: abstract,
      source: 'instant'
    };
  } catch {
    return null;
  }
}

async function searchWikipediaPt(query) {
  try {
    const cleanTopic = query
      .replace(/^(quem foi|quem é|o que é|significado de|história de|ficha técnica de)\s+/i, '')
      .trim();
    const url = `https://pt.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cleanTopic)}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      dispatcher: httpAgent,
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.extract) return null;
    return {
      title: data.title || cleanTopic,
      url: data.content_urls?.desktop?.page || '',
      snippet: data.extract.slice(0, 900),
      source: 'encyclopedia'
    };
  } catch {
    return null;
  }
}

export async function pesquisarWeb(query) {
  const normalized = String(query || '').trim();
  if (!normalized) {
    throw new Error('Informe o termo para pesquisa.');
  }

  const cacheKey = `search:${normalized.toLowerCase()}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return { ...cached.data, cached: true };
  }

  // Motor primário: script Python dedicado (web_search.py) faz TODAS as
  // chamadas de API (DuckDuckGo instant+HTML, Google News RSS, Wikipedia).
  // Se Python/deps falharem, cai no pipeline JS abaixo.
  try {
    const { runPython } = await import('./pythonBridge.js');
    const py = await runPython('web_search.py', { query: normalized }, { timeoutMs: 30000 });
    if (py?.ok && Array.isArray(py.results) && py.results.length > 0) {
      const payload = {
        success: true,
        action: 'pesquisar_web',
        query: normalized,
        results: py.results,
        message: `Encontrados ${py.results.length} resultado(s) para "${normalized}".`,
        engine: 'python-web'
      };
      searchCache.set(cacheKey, { ts: Date.now(), data: payload });
      return { ...payload, cached: false };
    }
  } catch {
    // segue para o pipeline JS
  }

  let combined = [];

  if (isNewsIntent(normalized)) {
    const newsItems = await searchGoogleNewsRss(normalized).catch(() => []);
    combined.push(...newsItems);
    if (combined.length === 0) {
      const ddgNewsFallback = await searchDuckDuckGoHtml(normalized).catch(() => []);
      combined.push(...ddgNewsFallback);
    }
  } else {
    const isConceptOrBio =
      /\b(quem é|quem foi|o que é|significado|definição|história|ficha técnica|biografia)\b/i.test(
        normalized
      );

    const [htmlResults, instantResult, wikiResult] = await Promise.all([
      searchDuckDuckGoHtml(normalized).catch(() => []),
      searchDuckDuckGoInstant(normalized),
      isConceptOrBio ? searchWikipediaPt(normalized) : Promise.resolve(null)
    ]);

    if (instantResult) combined.push(instantResult);
    if (wikiResult) combined.push(wikiResult);
    for (const r of htmlResults) {
      if (combined.length >= 7) break;
      combined.push(r);
    }

    if (combined.length === 0 && !isConceptOrBio) {
      const fallbackWiki = await searchWikipediaPt(normalized);
      if (fallbackWiki) combined.push(fallbackWiki);
    }
  }

  const payload = {
    success: combined.length > 0,
    action: 'pesquisar_web',
    query: normalized,
    results: combined,
    message:
      combined.length > 0
        ? `Encontrados ${combined.length} resultado(s) para "${normalized}".`
        : `Nenhum resultado encontrado para "${normalized}".`
  };

  if (combined.length > 0) {
    searchCache.set(cacheKey, { ts: Date.now(), data: payload });
    if (searchCache.size > 60) {
      const oldestKey = searchCache.keys().next().value;
      searchCache.delete(oldestKey);
    }
  }

  return { ...payload, cached: false };
}

export async function lerPaginaWeb(targetUrl) {
  const url = String(targetUrl || '').trim();
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('URL inválida para leitura.');
  }

  const cacheKey = `page:${url}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return { ...cached.data, cached: true };
  }

  // Motor primário: fetch + extração 100% em Python (fetch_page.py faz a
  // chamada HTTP e o trafilatura extrai o artigo). Fallbacks abaixo mantidos.
  try {
    const { runPython } = await import('./pythonBridge.js');
    const py = await runPython('fetch_page.py', { url }, { timeoutMs: 30000 });
    if (py?.ok && py.content) {
      const payload = {
        success: true,
        action: 'ler_pagina_web',
        url,
        title: py.title || '',
        content: py.content,
        message: `Conteúdo extraído de "${py.title || url}".`,
        engine: 'python-fetch-page'
      };
      searchCache.set(cacheKey, { ts: Date.now(), data: payload });
      return { ...payload, cached: false };
    }
  } catch {
    // segue para os fallbacks JS
  }

  const res = await fetch(url, {
    headers: BROWSER_HEADERS,
    dispatcher: httpAgent,
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS)
  });

  if (!res.ok) {
    throw new Error(`Falha ao acessar página (HTTP ${res.status}).`);
  }

  const html = await res.text();

  // Extrator principal: Python + trafilatura (melhor limpeza de artigo).
  // Se Python/deps não existirem, cai no cheerio abaixo.
  try {
    const { runPython } = await import('./pythonBridge.js');
    const py = await runPython('extract_page.py', { html, url }, { timeoutMs: 25000 });
    if (py?.ok && py.content) {
      const payload = {
        success: true,
        action: 'ler_pagina_web',
        url,
        title: py.title || '',
        content: py.content,
        message: `Conteúdo extraído de "${py.title || url}".`,
        engine: 'python-trafilatura'
      };
      searchCache.set(cacheKey, { ts: Date.now(), data: payload });
      return { ...payload, cached: false };
    }
  } catch {
    // segue para o fallback cheerio
  }

  const $ = cheerio.load(html);
  $('script, style, noscript, iframe, svg, nav, header, footer, aside, .ads, .advertisement').remove();

  const title = $('title').first().text().replace(/\s+/g, ' ').trim();
  const mainEl = $('article, main, [role="main"]').first();
  const rawText = (mainEl.length ? mainEl.text() : $('body').text())
    .replace(/\s+/g, ' ')
    .trim();

  const content =
    rawText.length > MAX_PAGE_CHARS ? rawText.slice(0, MAX_PAGE_CHARS) + '...' : rawText;

  const payload = {
    success: true,
    action: 'ler_pagina_web',
    url,
    title,
    content,
    message: `Conteúdo extraído de "${title || url}".`
  };

  searchCache.set(cacheKey, { ts: Date.now(), data: payload });
  return { ...payload, cached: false };
}

export function shouldSearchWeb(text) {
  const q = String(text || '').trim();
  if (q.length < 4) return false;
  return /\b(pesquise|pesquisa|procure|busque|not[íi]cias?|manchetes?|atualidades|acontecimentos|hoje|agora|atual|atualmente|quanto está|quanto custa|preço|cotação|dólar|euro|bitcoin|ficha técnica|quem é|quem foi|significado de|o que é|clima|previsão do tempo|temperatura|resultado do jogo|placar|lançamento|[úu]ltimas)\b/i.test(
    q
  );
}
