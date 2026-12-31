#!/usr/bin/env python3
"""chart_generator.py — gráficos PNG 300 DPI para embutir em DOCX/PDF.

stdin:  {"spec": {"type": "bar|line|pie|scatter", "title": "...",
        "labels": [...], "values": [...], "values2": [...](opcional),
        "x": [...], "y": [...] (scatter)}}
stdout: {"ok": true, "png_b64": "..."} ou {"ok": false, "error": "..."}

Também expõe render_chart_png(spec) -> bytes PNG para reuso por
document_builder.py (import direto, mesmo diretório).
"""
import base64
import io
import json
import sys

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stdin.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

# Cores sóbrias para gráficos institucionais
PALETTE = ['#2E5E8C', '#4A7BA6', '#7FA8C9', '#B8CFDF', '#3D6B4F', '#8A9A5B', '#A66B4F', '#6B5B7A']


def render_chart_png(spec):
    """Gera PNG 300 DPI do gráfico. Retorna bytes ou levanta exceção."""
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt

    ctype = str((spec or {}).get('type') or 'bar').lower()
    title = str(spec.get('title') or '').strip()

    plt.rcParams.update({
        'font.family': 'DejaVu Sans',
        'axes.edgecolor': '#666666',
        'axes.labelcolor': '#222222',
        'xtick.color': '#444444',
        'ytick.color': '#444444',
        'figure.facecolor': 'white',
        'axes.facecolor': 'white',
    })
    fig, ax = plt.subplots(figsize=(8, 4.5), dpi=100)

    try:
        if ctype == 'pie':
            labels = spec.get('labels') or []
            values = [float(v) for v in (spec.get('values') or [])]
            ax.pie(values, labels=labels, autopct='%1.1f%%',
                   colors=PALETTE[:len(values)] or None,
                   textprops={'fontsize': 10})
            ax.set_aspect('equal')
        elif ctype == 'line':
            labels = spec.get('labels') or []
            values = [float(v) for v in (spec.get('values') or [])]
            values2 = spec.get('values2')
            x = list(range(len(labels))) if labels else list(range(len(values)))
            ax.plot(x, values, marker='o', color=PALETTE[0], linewidth=2, label='Série 1')
            if values2:
                ax.plot(x, [float(v) for v in values2], marker='s', color=PALETTE[1], linewidth=2, label='Série 2')
                ax.legend(fontsize=9)
            if labels:
                ax.set_xticks(x)
                ax.set_xticklabels([str(l)[:18] for l in labels], rotation=30, ha='right', fontsize=9)
            ax.grid(axis='y', linestyle='--', alpha=0.4)
        elif ctype == 'scatter':
            xs = [float(v) for v in (spec.get('x') or spec.get('labels') or [])]
            ys = [float(v) for v in (spec.get('y') or spec.get('values') or [])]
            ax.scatter(xs, ys, color=PALETTE[0], s=45, alpha=0.85)
            ax.grid(linestyle='--', alpha=0.4)
        else:  # bar (padrão)
            labels = spec.get('labels') or []
            values = [float(v) for v in (spec.get('values') or [])]
            values2 = spec.get('values2')
            x = list(range(len(labels)))
            w = 0.38 if values2 else 0.6
            ax.bar([i - w / 2 for i in x] if values2 else x, values, width=w,
                   color=PALETTE[0], label='Série 1')
            if values2:
                ax.bar([i + w / 2 for i in x], [float(v) for v in values2], width=w,
                       color=PALETTE[1], label='Série 2')
                ax.legend(fontsize=9)
            if labels:
                ax.set_xticks(x)
                ax.set_xticklabels([str(l)[:18] for l in labels], rotation=30, ha='right', fontsize=9)
            ax.grid(axis='y', linestyle='--', alpha=0.4)

        if title:
            ax.set_title(title, fontsize=12, fontweight='bold', color='#111111', pad=10)
        ax.set_ylabel(str(spec.get('ylabel') or ''), fontsize=9)
        ax.set_xlabel(str(spec.get('xlabel') or ''), fontsize=9)
        for s in ('top', 'right'):
            ax.spines[s].set_visible(False)

        fig.tight_layout()
        buf = io.BytesIO()
        fig.savefig(buf, format='png', dpi=300, bbox_inches='tight', facecolor='white')
        return buf.getvalue()
    finally:
        plt.close(fig)


def main():
    try:
        payload = json.loads(sys.stdin.read() or '{}')
    except Exception:
        payload = {}
    spec = payload.get('spec') or payload
    try:
        png = render_chart_png(spec)
        print(json.dumps({'ok': True, 'png_b64': base64.b64encode(png).decode('ascii')}))
    except Exception as e:
        try:
            import matplotlib.pyplot as plt
            plt.close('all')
        except Exception:
            pass
        print(json.dumps({'ok': False, 'error': str(e)[:300]}))


if __name__ == '__main__':
    main()
