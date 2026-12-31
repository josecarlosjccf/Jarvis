#!/usr/bin/env python3
"""Tradução offline via Argos Translate (sem API, sem internet após instalar
os pacotes de idioma).

stdin : {"text": "...", "target": "en|es|pt|...", "source": "pt|auto"}
stdout: {"ok": true, "translated": "...", "from": "pt", "to": "en"}
       {"ok": false, "error": "..."}
"""
import json
import sys


def normalize_lang(code: str) -> str:
    code = (code or "").strip().lower()
    aliases = {
        "ingles": "en", "inglês": "en", "english": "en",
        "espanhol": "es", "spanish": "es",
        "portugues": "pt", "português": "pt", "portuguese": "pt",
        "frances": "fr", "francês": "fr", "french": "fr",
        "alemao": "de", "alemão": "de", "german": "de", "deutsch": "de",
        "italiano": "it", "italian": "it",
    }
    return aliases.get(code, code[:2] if len(code) >= 2 else code)


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"JSON inválido: {exc}"}))
        return 0

    text = (payload.get("text") or "").strip()
    target = normalize_lang(payload.get("target") or "en")
    source = normalize_lang(payload.get("source") or "auto")
    if source == "auto":
        source = ""
    if not text:
        print(json.dumps({"ok": False, "error": "Texto vazio."}))
        return 0

    # Workaround: torch>=2.6 exige weights_only=True e quebra os checkpoints
    # antigos do stanza usados pelo Argos. Modelos oficiais = fonte confiável.
    try:
        import torch
        import torch.serialization

        def _wrap_load(fn):
            def _load_trusted(*args, **kwargs):
                kwargs["weights_only"] = False
                return fn(*args, **kwargs)
            return _load_trusted

        torch.load = _wrap_load(torch.load)
        torch.serialization.load = _wrap_load(torch.serialization.load)
    except Exception:
        pass

    try:
        from argostranslate import package, translate
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"argostranslate indisponível: {exc}"}))
        return 0

    try:
        installed = {(p.from_code, p.to_code) for p in package.get_installed_packages()}
        # Se o par exato não existir, tenta pt->alvo ou origem detectada depois.
        if (source, target) not in installed and source:
            # tenta descobrir o idioma de origem via pacotes instalados a partir de pt
            pass
        if source and (source, target) not in installed:
            # fallback: assume pt como origem (caso de uso principal: clipboard pt)
            if ("pt", target) in installed:
                source = "pt"
            else:
                print(json.dumps({
                    "ok": False,
                    "error": f"Par de idiomas não instalado: {source}->{target}. Instale com argospm.",
                }))
                return 0

        if not source:
            # Descobre origem provando cada pacote instalado com destino=target
            candidates = sorted({f for (f, t) in installed if t == target})
            chosen = None
            sample = text[:500]
            for cand in candidates:
                try:
                    result = translate.translate(sample, cand, target)
                    if result and result.strip():
                        chosen = cand
                        break
                except Exception:
                    continue
            if not chosen:
                print(json.dumps({"ok": False, "error": f"Não foi possível detectar o idioma de origem para '{target}'."}))
                return 0
            source = chosen

        full = translate.translate(text, source, target)
        print(json.dumps({
            "ok": True,
            "translated": full,
            "from": source,
            "to": target,
        }, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)[:300]}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
