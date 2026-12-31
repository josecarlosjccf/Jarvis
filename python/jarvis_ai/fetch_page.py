#!/usr/bin/env python3
"""fetch_page.py — baixa uma URL e extrai o conteúdo principal (trafilatura).

stdin:  {"url": "https://..."}
stdout: {"ok": true, "title": "...", "content": "...", "url": "...", "engine": "python-trafilatura"}
        {"ok": false, "error": "..."}
"""
import json
import sys
import urllib.request
import urllib.error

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


TIMEOUT = 15
MAX_BYTES = 3 * 1024 * 1024

HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
                  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
}


def main():
    try:
        payload = json.loads(sys.stdin.read() or '{}')
    except Exception:
        payload = {}
    url = str(payload.get('url') or '').strip()
    if not url.lower().startswith(('http://', 'https://')):
        print(json.dumps({'ok': False, 'error': 'URL inválida.'}))
        return

    try:
        import trafilatura
    except Exception as e:
        print(json.dumps({'ok': False, 'error': f'trafilatura indisponível: {e}'}))
        return

    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, context=SSL_CONTEXT, timeout=TIMEOUT) as resp:
            ctype = resp.headers.get('Content-Type', '')
            if 'text' not in ctype and 'html' not in ctype and 'xml' not in ctype:
                print(json.dumps({'ok': False, 'error': f'Content-Type não suportado: {ctype}'}))
                return
            raw = resp.read(MAX_BYTES)
        html = raw.decode(resp.headers.get_content_charset() or 'utf-8', errors='replace')
        downloaded = trafilatura.fetch_url(url)
        content = trafilatura.extract(
            html,
            url=url,
            include_comments=False,
            include_tables=True,
            favor_recall=True,
        )
        title = ''
        try:
            title = trafilatura.extract_metadata(html, default_url=url).title or ''
        except Exception:
            pass
        if not content:
            # fallback: extrai texto do HTML baixado pelo trafilatura
            if downloaded:
                content = trafilatura.extract(downloaded, url=url, favor_recall=True) or ''
        if not content:
            print(json.dumps({'ok': False, 'error': 'Não foi possível extrair conteúdo da página.'}))
            return
        print(json.dumps({
            'ok': True,
            'title': title or '',
            'content': content[:12000],
            'url': url,
            'engine': 'python-trafilatura',
        }, ensure_ascii=False))
    except urllib.error.HTTPError as e:
        print(json.dumps({'ok': False, 'error': f'HTTP {e.code}'}))
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)[:300]}))


if __name__ == '__main__':
    main()
