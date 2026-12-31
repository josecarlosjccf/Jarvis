#!/usr/bin/env python3
"""Extrai texto de documentos (PDF via pypdf, DOCX via python-docx).

stdin : {"path": "/abs/arquivo.pdf", "kind": "pdf"|"docx"}
stdout: {"ok": true, "text": "...", "pages": 12}
       {"ok": false, "error": "..."}
"""
import json
import sys

MAX_CHARS = 60000


def extract_pdf(path: str):
    from pypdf import PdfReader

    reader = PdfReader(path)
    parts = []
    pages_with_text = 0
    for page in reader.pages:
        try:
            t = page.extract_text() or ""
        except Exception:
            t = ""
        if t.strip():
            pages_with_text += 1
        parts.append(t)
    text = "\n".join(parts).strip()
    return text, len(reader.pages), pages_with_text


def extract_docx(path: str):
    import docx

    doc = docx.Document(path)
    parts = [p.text for p in doc.paragraphs if p.text and p.text.strip()]
    for table in doc.tables:
        for row in table.rows:
            cells = [c.text.strip() for c in row.cells if c.text and c.text.strip()]
            if cells:
                parts.append(" | ".join(cells))
    return "\n".join(parts).strip(), None, None


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"JSON inválido: {exc}"}))
        return 0

    path = payload.get("path") or ""
    kind = (payload.get("kind") or "").lower()
    if not path:
        print(json.dumps({"ok": False, "error": "Campo 'path' vazio."}))
        return 0

    try:
        if kind == "pdf" or path.lower().endswith(".pdf"):
            text, pages, pages_with_text = extract_pdf(path)
        elif kind == "docx" or path.lower().endswith(".docx"):
            text, pages, pages_with_text = extract_docx(path)
        else:
            print(json.dumps({"ok": False, "error": f"Tipo não suportado: {kind}"}))
            return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)[:300]}))
        return 0

    if len(text) > MAX_CHARS:
        text = text[:MAX_CHARS] + "\n...[truncado]"

    # PDF escaneado (imagem) não tem camada de texto — sinaliza para o Node
    # manter o envio multimodal (base64) em vez de texto vazio.
    scanned = kind == "pdf" and pages_with_text == 0
    print(json.dumps({
        "ok": True,
        "text": text,
        "chars": len(text),
        "pages": pages,
        "scanned": scanned,
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
