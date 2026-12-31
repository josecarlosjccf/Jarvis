#!/usr/bin/env python3
"""document_parser.py — parsing/normalização de documentos em módulo dedicado.

Cobre txt, md, csv, json, html e (se as libs estiverem instaladas) pdf/docx.
stdin:  {"path": "/abs/arquivo", "kind": "auto|csv|pdf|docx|txt|json|html|md"}
stdout: {"ok": true, "kind": "...", "text": "...", "rows": [[...], ...] (csv),
         "meta": {...}} ou {"ok": false, "error": "..."}
"""
import csv
import io
import json
import os
import re
import sys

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


MAX_CHARS = 60000
MAX_ROWS = 60


def read_bytes(path):
    with open(path, 'rb') as f:
        return f.read(25 * 1024 * 1024)


def decode(raw):
    for enc in ('utf-8', 'utf-8-sig', 'cp1252', 'latin-1'):
        try:
            return raw.decode(enc)
        except Exception:
            continue
    return raw.decode('utf-8', errors='replace')


def strip_html(html):
    html = re.sub(r'(?is)<(script|style|noscript|svg)[^>]*>.*?</\1>', ' ', html)
    html = re.sub(r'(?s)<[^>]+>', ' ', html)
    import html as h
    return re.sub(r'\s+', ' ', h.unescape(html)).strip()


def parse_csv(text):
    sample = io.StringIO(text[:512 * 1024])
    reader = csv.reader(sample)
    rows = []
    try:
        for row in reader:
            if len(rows) >= MAX_ROWS:
                break
            rows.append([c.strip()[:200] for c in row][:12])
    except csv.Error:
        pass
    header = rows[0] if rows else []
    lines = []
    if header:
        lines.append('Colunas: ' + ' | '.join(header))
    for i, row in enumerate(rows[1:21], start=2):
        lines.append(f'L{i}: ' + ' | '.join(row))
    lines.append(f'[CSV: {len(rows)} linhas lidas, {len(header)} colunas]')
    return '\n'.join(lines), rows


def parse_json(text):
    try:
        data = json.loads(text)
        if isinstance(data, (dict, list)):
            pretty = json.dumps(data, ensure_ascii=False, indent=1)
            return pretty[:MAX_CHARS], None
    except Exception:
        pass
    return text[:MAX_CHARS], None


def parse_pdf(path):
    from pypdf import PdfReader
    reader = PdfReader(path)
    parts = []
    for page in reader.pages[:40]:
        try:
            parts.append(page.extract_text() or '')
        except Exception:
            continue
    text = '\n'.join(p for p in parts if p).strip()
    return ('[PDF escaneado ou sem camada de texto]' if not text else text)[:MAX_CHARS], text == ''


def parse_docx(path):
    import docx
    doc = docx.Document(path)
    parts = [p.text for p in doc.paragraphs if p.text.strip()]
    for table in doc.tables:
        for row in table.rows[:30]:
            parts.append(' | '.join(c.text.strip() for c in row.cells))
    return '\n'.join(parts)[:MAX_CHARS], None


def main():
    try:
        payload = json.loads(sys.stdin.read() or '{}')
    except Exception:
        payload = {}
    path = str(payload.get('path') or '').strip()
    kind = str(payload.get('kind') or 'auto').lower()
    if not path or not os.path.isfile(path):
        print(json.dumps({'ok': False, 'error': 'Arquivo não encontrado.'}))
        return

    ext = os.path.splitext(path)[1].lower()
    eff_kind = kind if kind != 'auto' else ext.lstrip('.')

    try:
        if eff_kind in ('pdf',):
            text, scanned = parse_pdf(path)
            print(json.dumps({'ok': True, 'kind': 'pdf', 'text': text, 'scanned': scanned},
                             ensure_ascii=False))
            return
        if eff_kind in ('docx', 'doc'):
            if eff_kind == 'doc':
                print(json.dumps({'ok': False, 'error': 'Formato .doc legado não suportado.'}))
                return
            text, _ = parse_docx(path)
            print(json.dumps({'ok': True, 'kind': 'docx', 'text': text}, ensure_ascii=False))
            return

        raw = read_bytes(path)
        text = decode(raw)

        if eff_kind in ('csv', 'tsv') or ext in ('.csv', '.tsv'):
            if ext == '.tsv':
                text = text.replace('\t', ',')
            parsed, rows = parse_csv(text)
            print(json.dumps({'ok': True, 'kind': 'csv', 'text': parsed,
                              'rows': rows[:MAX_ROWS]}, ensure_ascii=False))
            return
        if eff_kind in ('json',) or ext == '.json':
            out, _ = parse_json(text)
            print(json.dumps({'ok': True, 'kind': 'json', 'text': out}, ensure_ascii=False))
            return
        if eff_kind in ('html', 'htm') or ext in ('.html', '.htm'):
            print(json.dumps({'ok': True, 'kind': 'html', 'text': strip_html(text)[:MAX_CHARS]},
                             ensure_ascii=False))
            return
        # txt/md/xml/código/outros -> texto puro normalizado
        clean = re.sub(r'\r\n?', '\n', text)
        print(json.dumps({'ok': True, 'kind': eff_kind or 'txt', 'text': clean[:MAX_CHARS]},
                         ensure_ascii=False))
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)[:300]}))


if __name__ == '__main__':
    main()
