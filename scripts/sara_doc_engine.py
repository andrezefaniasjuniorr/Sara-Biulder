#!/usr/bin/env python3
"""
SARA v4.0 - Motor Profissional Python para PDF (ReportLab Platypus + Matplotlib),
Apresentações PowerPoint (python-pptx) e Word (python-docx).
"""
import json
import os
import sys
from datetime import datetime


def check_dependencies():
    modules = {
        "reportlab": "reportlab",
        "weasyprint": "weasyprint",
        "python-pptx": "pptx",
        "pillow": "PIL",
        "matplotlib": "matplotlib",
        "fpdf2": "fpdf",
        "markdown": "markdown",
        "python-docx": "docx",
        "requests": "requests",
        "PyPDF2": "PyPDF2",
        "pdfplumber": "pdfplumber",
    }
    status = {}
    for pkg, mod in modules.items():
        try:
            __import__(mod)
            status[pkg] = True
        except Exception:
            status[pkg] = False
    return {
        "pythonVersion": sys.version.split()[0],
        "packages": status,
        "missing": [k for k, v in status.items() if not v],
        "installCommand": "pip install reportlab weasyprint python-pptx pillow matplotlib fpdf2 markdown python-docx requests PyPDF2 pdfplumber",
    }


def generate_matplotlib_chart(chart_spec, out_path, primary_hex="#1D4ED8", accent_hex="#0EA5E9"):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    ctype = chart_spec.get("type", "bar")
    title = chart_spec.get("title", "Gráfico Analítico")
    labels = [str(x)[:16] for x in (chart_spec.get("labels") or ["A", "B", "C"])]
    series = chart_spec.get("series") or [{"name": "Valores", "values": [10, 20, 30]}]
    unit = chart_spec.get("unit", "")

    fig, ax = plt.subplots(figsize=(7.6, 3.8), dpi=220)
    colors = [primary_hex, accent_hex, "#10B981", "#F59E0B", "#8B5CF6"]

    if ctype == "pie":
        vals = [max(0, float(v or 0)) for v in (series[0].get("values") or [])[: len(labels)]]
        if sum(vals) <= 0:
            vals = [1] * len(labels)
        ax.pie(vals, labels=labels, autopct="%1.1f%%", startangle=90, colors=colors[: len(labels)])
        ax.axis("equal")
    elif ctype == "line":
        for idx, s in enumerate(series[:3]):
            vals = [float(v or 0) for v in (s.get("values") or [])[: len(labels)]]
            ax.plot(labels[: len(vals)], vals, marker="o", linewidth=2.4, label=s.get("name", f"Série {idx+1}"), color=colors[idx % len(colors)])
        ax.grid(axis="y", linestyle="--", alpha=0.45)
        ax.legend(frameon=False)
    else:
        import numpy as np
        x = np.arange(len(labels))
        n_series = min(3, len(series))
        width = 0.72 / max(1, n_series)
        for idx, s in enumerate(series[:n_series]):
            vals = [float(v or 0) for v in (s.get("values") or [])[: len(labels)]]
            offset = (idx - (n_series - 1) / 2.0) * width
            bars = ax.bar(x + offset, vals, width=width * 0.9, label=s.get("name", f"Série {idx+1}"), color=colors[idx % len(colors)])
            for b in bars:
                h = b.get_height()
                ax.annotate(f"{h:g}", xy=(b.get_x() + b.get_width() / 2, h), xytext=(0, 3), textcoords="offset points", ha="center", va="bottom", fontsize=8)
        ax.set_xticks(x)
        ax.set_xticklabels(labels, fontsize=9)
        ax.grid(axis="y", linestyle="--", alpha=0.4)
        if n_series > 1 or unit:
            ax.legend(frameon=False)

    ax.set_title(f"{title}" + (f" ({unit})" if unit else ""), fontsize=11, fontweight="bold", pad=10)
    plt.tight_layout()
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    fig.savefig(out_path, dpi=220)
    plt.close(fig)
    return out_path


def generate_pdf_reportlab(blueprint, out_pdf_path, images_dir):
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import cm
    from reportlab.platypus import (
        BaseDocTemplate,
        Frame,
        Image,
        KeepTogether,
        PageBreak,
        PageTemplate,
        Paragraph,
        Spacer,
        Table,
        TableStyle,
    )
    from reportlab.platypus.tableofcontents import TableOfContents

    typo = blueprint.get("typography") or {}
    margin_cm = float(typo.get("marginCm") or 2.5)
    margin = margin_cm * cm
    body_pt = float(typo.get("bodyFontSizePt") or 12)
    title_pt = float(typo.get("titleFontSizePt") or 15)
    note_pt = float(typo.get("noteFontSizePt") or 10)
    spacing = float(typo.get("lineSpacing") or 1.5)

    palette = blueprint.get("palette") or {}
    primary = colors.HexColor(palette.get("primary") or "#1D4ED8")
    secondary = colors.HexColor(palette.get("secondary") or "#0F172A")
    surface = colors.HexColor(palette.get("surface") or "#F8FAFC")

    doc_title = blueprint.get("title") or "Documento SARA v4.0"
    date_label = blueprint.get("dateLabel") or datetime.now().strftime("%d/%m/%Y")

    class SaraDocTemplate(BaseDocTemplate):
        def afterFlowable(self, flowable):
            if isinstance(flowable, Paragraph):
                style_name = flowable.style.name
                if style_name == "SaraH1":
                    self.notify("TOCEntry", (0, flowable.getPlainText(), self.page))
                elif style_name == "SaraH2":
                    self.notify("TOCEntry", (1, flowable.getPlainText(), self.page))

    def draw_cover(canvas, doc_obj):
        canvas.saveState()
        canvas.setFillColor(primary)
        canvas.rect(0, A4[1] - 7 * cm, A4[0], 7 * cm, fill=1, stroke=0)
        canvas.restoreState()

    def draw_body_hf(canvas, doc_obj):
        canvas.saveState()
        canvas.setFont("Times-Roman", note_pt)
        canvas.setFillColor(colors.HexColor("#64748B"))
        canvas.drawString(margin, A4[1] - 1.4 * cm, doc_title[:70])
        canvas.drawRightString(A4[0] - margin, A4[1] - 1.4 * cm, date_label)
        canvas.setStrokeColor(colors.HexColor("#CBD5E1"))
        canvas.line(margin, A4[1] - 1.6 * cm, A4[0] - margin, A4[1] - 1.6 * cm)
        canvas.drawString(margin, 1.2 * cm, blueprint.get("authorOrOrg") or "Estúdio SARA")
        canvas.drawRightString(A4[0] - margin, 1.2 * cm, f"Página {doc_obj.page}")
        canvas.restoreState()

    os.makedirs(os.path.dirname(out_pdf_path), exist_ok=True)
    doc = SaraDocTemplate(out_pdf_path, pagesize=A4, leftMargin=margin, rightMargin=margin, topMargin=margin, bottomMargin=margin)
    frame = Frame(margin, margin, A4[0] - 2 * margin, A4[1] - 2 * margin, id="normal")
    doc.addPageTemplates([
        PageTemplate(id="Cover", frames=[frame], onPage=draw_cover),
        PageTemplate(id="Body", frames=[frame], onPage=draw_body_hf),
    ])

    styles = getSampleStyleSheet()
    s_body = ParagraphStyle("SaraBody", parent=styles["Normal"], fontName="Times-Roman", fontSize=body_pt, leading=body_pt * spacing, alignment=TA_JUSTIFY, spaceAfter=8)
    s_h1 = ParagraphStyle("SaraH1", parent=styles["Heading1"], fontName="Times-Bold", fontSize=title_pt, leading=title_pt * 1.3, textColor=primary, spaceBefore=14, spaceAfter=8)
    s_h2 = ParagraphStyle("SaraH2", parent=styles["Heading2"], fontName="Times-Bold", fontSize=max(13, title_pt - 2), leading=(title_pt - 2) * 1.3, textColor=secondary, spaceBefore=10, spaceAfter=6)
    s_caption = ParagraphStyle("SaraCaption", parent=styles["Normal"], fontName="Times-Italic", fontSize=note_pt, alignment=TA_CENTER, textColor=colors.HexColor("#475569"), spaceBefore=4, spaceAfter=12)

    story = []
    if blueprint.get("includeCover", True):
        story.append(Spacer(1, 3 * cm))
        story.append(Paragraph(doc_title, ParagraphStyle("CoverT", fontName="Times-Bold", fontSize=24, leading=28, textColor=colors.white)))
        if blueprint.get("subtitle"):
            story.append(Spacer(1, 0.5 * cm))
            story.append(Paragraph(blueprint["subtitle"], ParagraphStyle("CoverS", fontName="Times-Roman", fontSize=13, leading=17, textColor=colors.whitesmoke)))
        story.append(Spacer(1, 9 * cm))
        story.append(Paragraph(f"Autor: {blueprint.get('authorOrOrg') or 'Estúdio SARA'}", s_body))
        story.append(Paragraph(f"Data: {date_label}", s_body))
        from reportlab.platypus import NextPageTemplate
        story.append(NextPageTemplate("Body"))
        story.append(PageBreak())

    if blueprint.get("includeToc", True):
        story.append(Paragraph("Sumário", s_h1))
        toc = TableOfContents()
        toc.levelStyles = [
            ParagraphStyle(fontName="Times-Bold", fontSize=11, name="TOCH1", leftIndent=0, spaceBefore=4),
            ParagraphStyle(fontName="Times-Roman", fontSize=10, name="TOCH2", leftIndent=16, spaceBefore=2),
        ]
        story.append(toc)
        story.append(PageBreak())

    fig_idx = 0
    for blk in blueprint.get("blocks") or []:
        btype = blk.get("type")
        if btype == "page_break":
            story.append(PageBreak())
        elif btype in ("heading", "subheading"):
            st = s_h1 if btype == "heading" else s_h2
            items = [Paragraph(blk.get("title") or blk.get("text") or "", st)]
            if blk.get("title") and blk.get("text"):
                items.append(Paragraph(blk["text"], s_body))
            story.append(KeepTogether(items))
        elif btype in ("paragraph", "callout"):
            if blk.get("title"):
                story.append(Paragraph(f"<b>{blk['title']}</b>", s_body))
            if blk.get("text"):
                story.append(Paragraph(blk["text"], s_body))
        elif btype in ("bullets", "numbered_list"):
            if blk.get("title"):
                story.append(Paragraph(f"<b>{blk['title']}</b>", s_body))
            for i, it in enumerate(blk.get("items") or []):
                prefix = f"{i+1}. " if btype == "numbered_list" else "• "
                story.append(Paragraph(f"{prefix}{it}", s_body))
        elif btype == "table" and blk.get("table"):
            tbl = blk["table"]
            cols = tbl.get("columns") or []
            rows = [cols] + (tbl.get("rows") or [])
            if len(rows) > 0 and len(cols) > 0:
                t_obj = Table([[Paragraph(str(c), ParagraphStyle("TC", fontName="Times-Roman", fontSize=10, alignment=TA_LEFT)) for c in r[: len(cols)]] for r in rows], repeatRows=1)
                t_obj.setStyle(TableStyle([
                    ("BACKGROUND", (0, 0), (-1, 0), primary),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, surface]),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]))
                story.append(KeepTogether([t_obj, Spacer(1, 0.3 * cm)]))
        elif btype == "chart" and blk.get("chart"):
            fig_idx += 1
            chart_path = os.path.join(images_dir, f"figura_{fig_idx}.png")
            generate_matplotlib_chart(blk["chart"], chart_path, palette.get("primary") or "#1D4ED8", palette.get("accent") or "#0EA5E9")
            cap = blk.get("caption") or f"Figura {fig_idx} - {blk['chart'].get('title') or blk.get('title') or 'Diagrama Analítico'}"
            story.append(KeepTogether([Image(chart_path, width=14.5 * cm, height=7.2 * cm), Paragraph(cap, s_caption)]))

    doc.multiBuild(story)
    return out_pdf_path


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "--check":
        print(json.dumps(check_dependencies(), ensure_ascii=False))
        sys.exit(0)
    if len(sys.argv) >= 4 and sys.argv[1] == "--pdf":
        with open(sys.argv[2], "r", encoding="utf-8") as f:
            bp = json.load(f)
        out = generate_pdf_reportlab(bp, sys.argv[3], sys.argv[4] if len(sys.argv) > 4 else os.path.dirname(sys.argv[3]))
        print(json.dumps({"ok": True, "path": out}))
