#!/usr/bin/env python3
"""Extrai o conteúdo principal de uma página HTML (trafilatura).

stdin : {"html": "<...>", "url": "https://..."}
stdout: {"ok": true, "title": "...", "content": "...", "excerpt": "..."}
       {"ok": false, "error": "..."}
"""
import json
import sys

MAX_CHARS = 60000


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"JSON inválido: {exc}"}))
        return 0

    html = payload.get("html") or ""
    url = payload.get("url") or ""
    if not html:
        print(json.dumps({"ok": False, "error": "Campo 'html' vazio."}))
        return 0

    try:
        import trafilatura
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"trafilatura indisponível: {exc}"}))
        return 0

    try:
        downloaded = trafilatura.fetch_url(url) if url else None
        text = trafilatura.extract(
            html,
            url=url or None,
            include_comments=False,
            include_tables=True,
            favor_recall=True,
            deduplicate=True,
        )
        metadata = trafilatura.extract_metadata(html, default_url=url or None)
        title = (getattr(metadata, "title", None) or "").strip() if metadata else ""
        if not title:
            title = (trafilatura.bare_extraction(html, url=url or None, with_metadata=False) or "")
        if not text and downloaded:
            text = trafilatura.extract(downloaded, url=url or None, favor_recall=True)
        if not text or len(text.strip()) < 80:
            print(json.dumps({"ok": False, "error": "Não foi possível extrair conteúdo principal."}))
            return 0
        content = text.strip()
        if len(content) > MAX_CHARS:
            content = content[:MAX_CHARS] + "\n...[truncado]"
        excerpt = content[:400].replace("\n", " ").strip()
        print(json.dumps({"ok": True, "title": title, "content": content, "excerpt": excerpt}, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)[:300]}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
