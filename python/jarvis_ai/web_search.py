#!/usr/bin/env python3
"""web_search.py — pesquisa web via DuckDuckGo (instant + HTML), Google News RSS
e Wikipedia pt-BR. Todas as chamadas de API são feitas aqui em Python.

stdin:  {"query": "..."}
stdout: {"ok": true, "results": [{"title","url","snippet","source"}, ...]}
        {"ok": false, "results": []}
"""
import json
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

# Windows: stdout cp1252 não imprime emoji/acentos; SSL do urllib precisa do certifi.
try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass
try:
    import ssl as _ssl
    import certifi as _certifi
    SSL_CONTEXT = _ssl.create_default_context(cafile=_certifi.where())
except Exception:
    SSL_CONTEXT = None


TIMEOUT = 8
MAX_RESULTS = 7

HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
                  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
}

NEWS_RE = re.compile(r'\b(noticias?|manchetes?|atualidades|acontecimentos|jornal|ultimas)\b', re.I)
CLEAN_RE = re.compile(
    r'\b\d{1,2}/\d{1,2}(?:/\d{2,4})?\b|'
    r'\b(por favor|jarvis|me diga|quais são|quais as|principais|últimas|de hoje|hoje|agora|no dia)\b',
    re.I,
)
CONCEPT_RE = re.compile(r'\b(quem é|quem foi|o que é|significado|definição|história|ficha técnica|biografia)\b', re.I)
WIKI_PREFIX_RE = re.compile(r'^(quem foi|quem é|o que é|significado de|história de|ficha técnica de)\s+', re.I)


def http_get(url, headers=None, timeout=TIMEOUT):
    req = urllib.request.Request(url, headers=headers or HEADERS)
    with urllib.request.urlopen(req, context=SSL_CONTEXT, timeout=timeout) as resp:
        charset = resp.headers.get_content_charset() or 'utf-8'
        return resp.read(2 * 1024 * 1024).decode(charset, errors='replace')


def clean_query(q):
    return re.sub(r'\s+', ' ', CLEAN_RE.sub(' ', q)).strip()


def decode_ddg_url(href):
    if not href:
        return ''
    if href.startswith('//'):
        href = 'https:' + href
    try:
        u = urllib.parse.urlparse(href)
        qs = urllib.parse.parse_qs(u.query)
        uddg = qs.get('uddg', [''])[0]
        return urllib.parse.unquote(uddg) if uddg else urllib.parse.urlunparse(u)
    except Exception:
        return href


def strip_tags(s):
    return re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', s or '')).strip()


def ddg_instant(query):
    try:
        url = ('https://api.duckduckgo.com/?q=' + urllib.parse.quote(query) +
               '&format=json&no_html=1&skip_disambig=1')
        data = json.loads(http_get(url, {'Accept': 'application/json'}, 4))
        abstract = (data.get('AbstractText') or data.get('Answer') or '').strip()
        if not abstract:
            return None
        return {
            'title': data.get('Heading') or query,
            'url': data.get('AbstractURL') or '',
            'snippet': abstract,
            'source': 'instant',
        }
    except Exception:
        return None


def ddg_html(query):
    try:
        url = 'https://html.duckduckgo.com/html/?q=' + urllib.parse.quote(query)
        html = http_get(url)
        results = []
        # cada resultado: <a class="result__a" href="...">titulo</a> ... <a class="result__snippet">snippet</a>
        blocks = re.split(r'<div class="result results_links', html)
        for block in blocks[1:]:
            if len(results) >= MAX_RESULTS:
                break
            m_title = re.search(r'class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', block, re.S)
            m_snip = re.search(r'class="result__snippet"[^>]*>(.*?)</a>', block, re.S)
            if not m_title:
                m_title = re.search(r'class="result__a"[^>]*>(.*?)</a>', block, re.S)
            if m_title and m_snip:
                title = strip_tags(m_title.group(2) if m_title.lastindex and m_title.lastindex >= 2 else m_title.group(1))
                href_m = re.search(r'href="([^"]+)"', m_title.group(0))
                href = decode_ddg_url(href_m.group(1)) if href_m else ''
                snippet = strip_tags(m_snip.group(1))
                if title and snippet:
                    results.append({'title': title, 'url': href, 'snippet': snippet, 'source': 'web'})
        return results
    except Exception:
        return []


def google_news_rss(query):
    try:
        topic = re.sub(
            r'\b(noticias?|manchetes?|atualidades|acontecimentos|do brasil e do mundo|brasil e mundo|do brasil|no brasil|no mundo)\b',
            ' ', query, flags=re.I).strip()
        rss = ('https://news.google.com/rss/search?q=' + urllib.parse.quote(topic) +
               '&hl=pt-BR&gl=BR&ceid=BR:pt-419') if len(topic) >= 3 else \
              'https://news.google.com/rss?hl=pt-BR&gl=BR&ceid=BR:pt-419'
        xml = http_get(rss, {'Accept': 'application/rss+xml,application/xml,*/*'}, 6)
        root = ET.fromstring(xml)
        items = []
        for item in root.iter('item'):
            if len(items) >= MAX_RESULTS:
                break
            title = (item.findtext('title') or '').strip()
            link = (item.findtext('link') or '').strip()
            pub = (item.findtext('pubDate') or '').strip()
            source_el = item.find('source')
            source = (source_el.text or '').strip() if source_el is not None else ''
            if title:
                items.append({
                    'title': title,
                    'url': link,
                    'snippet': f'Fonte: {source}' if source else 'Notícia',
                    'source': 'news',
                })
        return items
    except Exception:
        return []


def wikipedia_pt(query):
    try:
        topic = clean_query(WIKI_PREFIX_RE.sub('', query)) or query
        url = ('https://pt.wikipedia.org/api/rest_v1/page/summary/' +
               urllib.parse.quote(topic))
        data = json.loads(http_get(url, {'Accept': 'application/json'}, 5))
        extract = (data.get('extract') or '').strip()
        if not extract:
            return None
        return {
            'title': data.get('title') or topic,
            'url': (data.get('content_urls') or {}).get('desktop', {}).get('page', ''),
            'snippet': extract[:900],
            'source': 'encyclopedia',
        }
    except Exception:
        return None


def main():
    try:
        payload = json.loads(sys.stdin.read() or '{}')
    except Exception:
        payload = {}
    query = str(payload.get('query') or '').strip()
    if not query:
        print(json.dumps({'ok': False, 'error': 'Informe o termo para pesquisa.', 'results': []}))
        return

    cleaned = clean_query(query) or query
    results = []

    if NEWS_RE.search(query):
        results = google_news_rss(cleaned)
        if not results:
            results = ddg_html(cleaned)
    else:
        instant = ddg_instant(cleaned)
        wiki = wikipedia_pt(cleaned) if CONCEPT_RE.search(query) else None
        html_results = ddg_html(cleaned)
        if instant:
            results.append(instant)
        if wiki:
            results.append(wiki)
        for r in html_results:
            if len(results) >= MAX_RESULTS:
                break
            results.append(r)
        if not results and not CONCEPT_RE.search(query):
            fb = wikipedia_pt(cleaned)
            if fb:
                results.append(fb)

    print(json.dumps({
        'ok': True,
        'results': results[:MAX_RESULTS],
        'engine': 'python-web',
    }, ensure_ascii=False))


if __name__ == '__main__':
    main()
