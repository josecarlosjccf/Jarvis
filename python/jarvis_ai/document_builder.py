#!/usr/bin/env python3
"""document_builder.py — monta DOCX (python-docx) e PDF (fpdf2) a partir de
blocos estruturados vindos do Node (parseContentBlocks).

stdin:  {"out_path": "...", "format": "docx|pdf", "title": "...",
        "blocks": [{type, ...}], "opts": {fonte, tamPt, alinhamento,
        tituloAlinhamento, negrito, italico, espacamento, corTitulo,
        incluirCapa, incluirSumario}}
stdout: {"ok": true, "path": "...", "size": N} ou {"ok": false, "error": "..."}
"""
import io
import json
import os
import sys

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stdin.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

from chart_generator import render_chart_png

DOCX_MARGIN_CM = 2.5
PDF_MARGIN_MM = 20  # ~56.7pt — dentro do padrão 50-60pt


def norm_opts(opts):
    o = opts or {}
    return {
        'fonte': str(o.get('fonte') or 'Arial').strip() or 'Arial',
        'tam_pt': float(o.get('tamPt') or o.get('tamanho') or 12),
        'alinhamento': o.get('alinhamento') or 'justify',
        'titulo_alinhamento': o.get('tituloAlinhamento') or 'center',
        'negrito': o.get('negrito') in (True, 'true', 'True', 1),
        'italico': bool(o.get('italico')),
        'espacamento': float(o.get('espacamento') or 1.15),
        'cor_titulo': str(o.get('corTitulo') or '000000').lstrip('#'),
        'incluir_capa': bool(o.get('incluirCapa')),
        'incluir_sumario': bool(o.get('incluirSumario')),
    }


def inline_runs(text):
    """Divide texto em segmentos (texto, bold) por **negrito**."""
    import re
    parts = re.split(r'(\*\*[^*]+\*\*)', str(text or ''))
    return [(p[2:-2], True) if p.startswith('**') and p.endswith('**') and len(p) > 4
            else (p, False) for p in parts if p]


def chart_png(spec):
    try:
        return render_chart_png(spec)
    except Exception:
        return None


# ---------------------------------------------------------------- DOCX ---

def build_docx(out_path, title, blocks, opts):
    from docx import Document
    from docx.shared import Pt, Cm, RGBColor
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.enum.table import WD_TABLE_ALIGNMENT
    from docx.oxml.ns import qn
    from docx.oxml import OxmlElement

    ALIGN = {'left': WD_ALIGN_PARAGRAPH.LEFT, 'center': WD_ALIGN_PARAGRAPH.CENTER,
             'justify': WD_ALIGN_PARAGRAPH.JUSTIFY, 'right': WD_ALIGN_PARAGRAPH.RIGHT}
    body_align = ALIGN.get(opts['alinhamento'], WD_ALIGN_PARAGRAPH.JUSTIFY)
    title_align = ALIGN.get(opts['titulo_alinhamento'], WD_ALIGN_PARAGRAPH.CENTER)
    line_spacing = min(max(opts['espacamento'], 1.0), 3.0)

    doc = Document()
    for section in doc.sections:
        section.top_margin = Cm(DOCX_MARGIN_CM)
        section.bottom_margin = Cm(DOCX_MARGIN_CM)
        section.left_margin = Cm(DOCX_MARGIN_CM)
        section.right_margin = Cm(DOCX_MARGIN_CM)

    # Estilo Normal: Arial 12, justificado, entrelinha configurável
    normal = doc.styles['Normal']
    normal.font.name = opts['fonte']
    normal.font.size = Pt(opts['tam_pt'])
    normal.font.color.rgb = RGBColor(0, 0, 0)
    pf = normal.paragraph_format
    pf.alignment = body_align
    pf.line_spacing = line_spacing
    pf.space_after = Pt(6)

    def shade_paragraph(p, fill='F2F6F9'):
        pPr = p._p.get_or_add_pPr()
        shd = OxmlElement('w:shd')
        shd.set(qn('w:val'), 'clear')
        shd.set(qn('w:fill'), fill)
        pPr.append(shd)

    def border_paragraph(p, color='B9D4E8'):
        pPr = p._p.get_or_add_pPr()
        pBdr = OxmlElement('w:pBdr')
        for side, sz in (('top', 4), ('bottom', 4), ('left', 12), ('right', 4)):
            el = OxmlElement(f'w:{side}')
            el.set(qn('w:val'), 'single')
            el.set(qn('w:sz'), str(sz))
            el.set(qn('w:color'), color)
            pBdr.append(el)
        pPr.append(pBdr)

    def add_runs(p, text, size=None, bold_base=None, italic_base=False):
        for seg, is_bold in inline_runs(text):
            r = p.add_run(seg)
            r.font.name = opts['fonte']
            r.font.size = Pt(size or opts['tam_pt'])
            r.bold = (is_bold or opts['negrito']) if bold_base is None else (is_bold or bold_base)
            r.italic = italic_base or opts['italico']
            r.font.color.rgb = RGBColor(0, 0, 0)

    def add_heading(text, level):
        sizes = {1: opts['tam_pt'] * 1.5, 2: opts['tam_pt'] * 1.25, 3: opts['tam_pt'] * 1.1,
                 4: opts['tam_pt'] * 1.0}
        p = doc.add_paragraph()
        p.alignment = title_align
        p.paragraph_format.keep_with_next = True
        p.paragraph_format.space_before = Pt(10)
        p.paragraph_format.space_after = Pt(8)
        p.paragraph_format.line_spacing = line_spacing
        if level == 1:
            p.paragraph_format.page_break_before = True
        run = p.add_run(str(text))
        run.bold = True
        run.font.name = opts['fonte']
        run.font.size = Pt(sizes.get(level, opts['tam_pt']))
        run.font.color.rgb = RGBColor(int(opts['cor_titulo'][0:2], 16),
                                      int(opts['cor_titulo'][2:4], 16),
                                      int(opts['cor_titulo'][4:6], 16))
        return p

    # Capa opcional
    if opts['incluir_capa']:
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(200)
        r = p.add_run(title)
        r.bold = True
        r.font.name = opts['fonte']
        r.font.size = Pt(opts['tam_pt'] + 10)
        r.font.color.rgb = RGBColor(int(opts['cor_titulo'][0:2], 16),
                                    int(opts['cor_titulo'][2:4], 16),
                                    int(opts['cor_titulo'][4:6], 16))
        doc.add_paragraph().paragraph_format.page_break_before = True

    # Sumário estático
    if opts['incluir_sumario']:
        p = doc.add_paragraph()
        p.alignment = title_align
        p.paragraph_format.page_break_before = True
        r = p.add_run('Sumário')
        r.bold = True
        r.font.size = Pt(opts['tam_pt'] * 1.5)
        for b in blocks:
            if b.get('type') == 'heading':
                hp = doc.add_paragraph()
                hp.paragraph_format.left_indent = Cm((b.get('level', 1) - 1) * 0.6)
                hp.paragraph_format.space_after = Pt(2)
                hr = hp.add_run(str(b.get('text', '')))
                hr.font.size = Pt(opts['tam_pt'])
                hr.font.name = opts['fonte']
        doc.add_paragraph().paragraph_format.page_break_before = True

    first_h1_done = False
    for b in blocks:
        t = b.get('type')
        if t == 'heading':
            lvl = int(b.get('level') or 1)
            if lvl == 1 and first_h1_done:
                # page_break_before já aplicado em add_heading
                pass
            add_heading(b.get('text', ''), lvl)
            if lvl == 1:
                first_h1_done = True
        elif t == 'paragraph':
            p = doc.add_paragraph()
            p.alignment = body_align
            add_runs(p, b.get('text', ''))
        elif t == 'list':
            ordered = bool(b.get('ordered'))
            for i, item in enumerate(b.get('items') or []):
                p = doc.add_paragraph()
                p.alignment = body_align
                p.paragraph_format.left_indent = Cm(0.6)
                label = f'{i + 1}. ' if ordered else '• '
                r = p.add_run(label)
                r.bold = True
                r.font.size = Pt(opts['tam_pt'])
                add_runs(p, item)
        elif t == 'table':
            rows = [b.get('header') or []] + (b.get('rows') or [])
            rows = [r for r in rows if r]
            if not rows:
                continue
            cols = max(len(r) for r in rows)
            table = doc.add_table(rows=len(rows), cols=cols)
            table.style = 'Table Grid'
            table.alignment = WD_TABLE_ALIGNMENT.CENTER
            for ri, row in enumerate(rows):
                for ci in range(cols):
                    cell = table.cell(ri, ci)
                    cell.text = ''
                    cp = cell.paragraphs[0]
                    cp.paragraph_format.line_spacing = line_spacing
                    add_runs(cp, str(row[ci] if ci < len(row) else ''),
                             bold_base=(ri == 0))
        elif t == 'quote':
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            p.paragraph_format.left_indent = Cm(1.0)
            add_runs(p, b.get('text', ''), italic_base=True)
        elif t == 'destaque':
            for para in str(b.get('text', '')).split('\n'):
                p = doc.add_paragraph()
                p.alignment = body_align
                shade_paragraph(p)
                border_paragraph(p)
                add_runs(p, para or ' ')
        elif t == 'chart':
            png = chart_png(b.get('spec') or {})
            if png:
                p = doc.add_paragraph()
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                run = p.add_run()
                run.add_picture(io.BytesIO(png), width=Cm(15))

    doc.save(out_path)


# ----------------------------------------------------------------- PDF ---

def _pdf_font_path():
    if os.name == 'nt':
        c = os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'Fonts', 'arial.ttf')
        if os.path.exists(c):
            return c
    for c in ('/usr/share/fonts/truetype/msttcorefonts/Arial.ttf',
              '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
              '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'):
        if os.path.exists(c):
            return c
    return None


def _pdf_bold_font_path():
    if os.name == 'nt':
        c = os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'Fonts', 'arialbd.ttf')
        if os.path.exists(c):
            return c
    return None


def build_pdf(out_path, title, blocks, opts):
    from fpdf import FPDF
    from fpdf.fonts import FontFace
    import html as html_mod

    body_pt = opts['tam_pt']
    title_pt = min(body_pt + 8, 24)

    class _DocPDF(FPDF):
        def footer(self):
            # Numeração discreta — pula a capa.
            if cover_page and self.page_no() == 1:
                return
            self.set_y(-PDF_MARGIN_MM + 2)
            self.set_font(F, '', 8)
            self.set_text_color(140, 140, 140)
            self.cell(0, 5, str(self.page_no()), align='C')

    pdf = _DocPDF(unit='mm', format='A4')
    pdf.set_auto_page_break(True, margin=PDF_MARGIN_MM + 5)
    pdf.set_margins(PDF_MARGIN_MM, PDF_MARGIN_MM, PDF_MARGIN_MM)

    font_path = _pdf_font_path()
    bold_path = _pdf_bold_font_path()
    has_ttf = font_path is not None
    if has_ttf:
        pdf.add_font('DocFont', '', font_path)
        pdf.add_font('DocFont', 'B', bold_path or font_path)
        pdf.add_font('DocFont', 'I', font_path)
        pdf.add_font('DocFont', 'BI', bold_path or font_path)
    F = 'DocFont' if has_ttf else 'helvetica'

    usable_w = pdf.w - pdf.l_margin - pdf.r_margin
    line_h = body_pt * 0.3528 * 1.55  # pt -> mm, entrelinha ~1.15-1.5
    cover_page = opts['incluir_capa']

    def font(size, style=''):
        pdf.set_font(F, style, size)
        pdf.set_text_color(0, 0, 0)

    def body_text(text):
        """Parágrafo justificado — texto puro (markdown ** removido) para
        garantir que nada sobreponha; negrito inline fica só no DOCX."""
        import re as _re
        plain = _re.sub(r'\*\*([^*]+)\*\*', r'\1', str(text or ''))
        font(body_pt)
        pdf.multi_cell(usable_w, line_h, plain, align='J')

    def draw_table(block):
        rows = [block.get('header') or []] + (block.get('rows') or [])
        rows = [[str(c) for c in r] for r in rows if r]
        if not rows:
            return
        cols = max(len(r) for r in rows)
        col_w = usable_w / cols
        # altura estimada por célula
        font(body_pt - 1)
        for ri, row in enumerate(rows):
            # quebra de página se não couber
            max_lines = 1
            for ci in range(cols):
                cell = row[ci] if ci < len(row) else ''
                n = pdf.multi_cell(col_w - 3, line_h * 0.8, cell, dry_run=True,
                                   output='LINES') if False else None
            # estimativa simples por comprimento
            est_h = 0
            for ci in range(cols):
                cell = row[ci] if ci < len(row) else ''
                per_line = max(8, int((col_w - 3) / (body_pt * 0.5 * 0.3528)))
                lines = max(1, -(-len(cell) // per_line))
                est_h = max(est_h, lines)
            rh = est_h * line_h * 0.8 + 3
            if pdf.get_y() + rh > pdf.h - PDF_MARGIN_MM - 5:
                pdf.add_page()
            y0 = pdf.get_y()
            x0 = pdf.l_margin
            pdf.set_draw_color(150, 150, 150)
            pdf.set_line_width(0.2)
            pdf.rect(x0, y0, usable_w, rh)
            for ci in range(cols):
                cx = x0 + ci * col_w
                if ci > 0:
                    pdf.line(cx, y0, cx, y0 + rh)
                cell = row[ci] if ci < len(row) else ''
                pdf.set_xy(cx + 1.5, y0 + 1.5)
                font(body_pt - 1, 'B' if ri == 0 else '')
                pdf.multi_cell(col_w - 3, line_h * 0.8, cell)
            pdf.set_xy(x0, y0 + rh)

    first_content = True
    pdf.add_page()
    if cover_page:
        pdf.set_font(F, 'B', title_pt)
        pdf.set_text_color(*[int(opts['cor_titulo'][i:i+2], 16) for i in (0, 2, 4)])
        pdf.multi_cell(usable_w, title_pt * 0.3528 * 1.4, title, align='C')
        pdf.add_page()
        first_content = True

    for b in blocks:
        t = b.get('type')
        if t == 'heading':
            lvl = int(b.get('level') or 1)
            if lvl == 1 and not first_content:
                pdf.add_page()
            first_content = False
            size = title_pt - 2 if lvl == 1 else (body_pt + 2 if lvl == 2 else body_pt)
            font(size, 'B')
            align = 'C' if opts['titulo_alinhamento'] == 'center' else 'L'
            pdf.ln(4)
            pdf.multi_cell(usable_w, size * 0.3528 * 1.3, str(b.get('text', '')), align=align)
            pdf.ln(2)
        elif t == 'paragraph':
            first_content = False
            body_text(b.get('text', ''))
            pdf.ln(1.5)
        elif t == 'list':
            first_content = False
            ordered = bool(b.get('ordered'))
            for i, item in enumerate(b.get('items') or []):
                marker = f'{i + 1}.' if ordered else '•'
                font(body_pt, 'B')
                pdf.write(line_h, marker + '  ')
                body_text(item)
            pdf.ln(1.5)
        elif t == 'table':
            first_content = False
            draw_table(b)
            pdf.ln(3)
        elif t == 'quote':
            first_content = False
            x_save = pdf.get_x()
            pdf.set_x(pdf.l_margin + 8)
            font(body_pt - 0.5, 'I')
            pdf.set_text_color(60, 60, 60)
            pdf.multi_cell(usable_w - 8, line_h, str(b.get('text', '')), align='L')
            pdf.set_text_color(0, 0, 0)
            pdf.set_x(x_save)
            pdf.ln(1.5)
        elif t == 'destaque':
            first_content = False
            txt = str(b.get('text', ''))
            font(body_pt)
            h = pdf.multi_cell(usable_w - 6, line_h, txt, dry_run=True, output='HEIGHT') if hasattr(pdf, 'multi_cell') else 20
            try:
                h = pdf.multi_cell(usable_w - 6, line_h, txt, dry_run=True, output='HEIGHT')
            except Exception:
                h = 20
            if pdf.get_y() + h + 6 > pdf.h - PDF_MARGIN_MM - 5:
                pdf.add_page()
            y0 = pdf.get_y()
            pdf.set_fill_color(242, 246, 249)
            pdf.set_draw_color(185, 212, 232)
            pdf.rect(pdf.l_margin, y0, usable_w, h + 4, style='FD')
            pdf.set_xy(pdf.l_margin + 3, y0 + 2)
            font(body_pt)
            pdf.multi_cell(usable_w - 6, line_h, txt)
            pdf.set_y(y0 + h + 8)
        elif t == 'chart':
            first_content = False
            png = chart_png(b.get('spec') or {})
            if png:
                try:
                    # aspect ratio: PNG 8x4.5pol -> ratio ~1.78; limita altura
                    img_w = usable_w
                    img_h = img_w * 0.55
                    if pdf.get_y() + img_h > pdf.h - PDF_MARGIN_MM - 5:
                        pdf.add_page()
                    x = pdf.l_margin + (usable_w - img_w) / 2
                    pdf.image(io.BytesIO(png), x=x, y=pdf.get_y(), w=img_w)
                    pdf.set_y(pdf.get_y() + img_h + 4)
                except Exception:
                    pass

    pdf.output(out_path)
    return pdf.pages_count()


def _estimate_docx_pages(blocks, opts):
    """Estimativa de páginas DOCX: quebras explícitas + ~500 palavras/pág
    (Arial 12, A4, margens 2.5cm, justificado)."""
    words = 0
    breaks = 0
    for b in blocks:
        t = b.get('type')
        if t == 'paragraph':
            words += len(str(b.get('text', '')).split())
        elif t == 'list':
            for it in b.get('items') or []:
                words += len(str(it).split())
        elif t == 'quote' or t == 'destaque':
            words += len(str(b.get('text', '')).split())
        elif t == 'heading' and int(b.get('level') or 1) == 1:
            breaks += 1  # page_break_before em H1
    est = max(1, breaks + int(words / 500) + 1)
    return est


def main():
    try:
        payload = json.loads(sys.stdin.read() or '{}')
    except Exception as e:
        print(json.dumps({'ok': False, 'error': f'JSON inválido: {e}'}))
        return
    out_path = str(payload.get('out_path') or '').strip()
    fmt = str(payload.get('format') or 'docx').lower()
    title = str(payload.get('title') or 'Documento')
    blocks = payload.get('blocks') or []
    opts = norm_opts(payload.get('opts'))

    if not out_path:
        print(json.dumps({'ok': False, 'error': 'out_path ausente.'}))
        return
    try:
        os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
        pages = None
        if fmt == 'pdf':
            pages = build_pdf(out_path, title, blocks, opts)
        else:
            build_docx(out_path, title, blocks, opts)
            pages = _estimate_docx_pages(blocks, opts)
        size = os.path.getsize(out_path)
        print(json.dumps({'ok': True, 'path': out_path, 'size': size, 'pages': pages}))
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)[:400]}))


if __name__ == '__main__':
    main()
