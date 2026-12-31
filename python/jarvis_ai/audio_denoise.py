#!/usr/bin/env python3
"""Denoise leve de PCM 16kHz mono (noisereduce) para o STT de fallback.

stdin : {"pcm_b64": "<base64 int16LE>", "sample_rate": 16000}
stdout: {"ok": true, "pcm_b64": "...", "changed": true}
       {"ok": false, "error": "..."}
"""
import base64
import json
import sys


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"JSON inválido: {exc}"}))
        return 0

    try:
        import numpy as np
        import noisereduce as nr
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"noisereduce indisponível: {exc}"}))
        return 0

    try:
        raw = base64.b64decode(payload.get("pcm_b64") or "")
        sr = int(payload.get("sample_rate") or 16000)
        if len(raw) < 3200:  # < 100ms — não vale processar
            print(json.dumps({"ok": True, "pcm_b64": payload.get("pcm_b64"), "changed": False}))
            return 0

        audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        reduced = nr.reduce_noise(
            y=audio,
            sr=sr,
            stationary=False,
            prop_decrease=0.75,
            n_fft=512,
            hop_length=128,
        )
        peak = float(np.max(np.abs(reduced))) if reduced.size else 0.0
        if peak > 0.98:
            reduced = reduced * (0.98 / peak)
        out = np.clip(reduced * 32768.0, -32768, 32767).astype(np.int16)
        b64 = base64.b64encode(out.tobytes()).decode("ascii")
        print(json.dumps({"ok": True, "pcm_b64": b64, "changed": True}, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)[:300]}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
