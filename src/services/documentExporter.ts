import { jsPDF } from 'jspdf';
import PptxGenJS from 'pptxgenjs';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import type {
  AdaptiveDocumentBlueprint,
  DocumentBlock,
  DocumentChartSpec,
  DocumentPalette,
  DocumentSlideSpec,
  DocumentThemeCategory,
} from '../types/builder';

function sanitizeFileSlug(rawTitle: string): string {
  return (
    String(rawTitle || 'documento-sara')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'documento-sara'
  );
}

function saveBlob(blob: Blob, filename: string): void {
  try {
    saveAs(blob, filename);
  } catch {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
}

function noHash(hex: string, fallback = '1D4ED8'): string {
  const clean = String(hex || '').replace('#', '').trim();
  return /^[0-9a-fA-F]{6}$/.test(clean) ? clean.toUpperCase() : fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = noHash(hex, '1D4ED8');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Gera gráficos reais (barras, linhas ou circular) em PNG nítido 2x via Canvas HTML5
 * para incorporar no PDF, PowerPoint, Word e Preview sem depender de APIs externas.
 */
export function renderChartToPngDataUrl(
  chart: DocumentChartSpec,
  palette: DocumentPalette
): string | null {
  if (typeof document === 'undefined' || !chart || !Array.isArray(chart.labels) || chart.labels.length === 0) {
    return null;
  }

  const width = 920;
  const height = 460;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Fundo limpo
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  // Título do gráfico
  ctx.fillStyle = palette.secondary || '#0F172A';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(String(chart.title || 'Gráfico de Análise').slice(0, 56), 34, 44);

  const seriesList =
    Array.isArray(chart.series) && chart.series.length > 0
      ? chart.series
      : [{ name: 'Valores', values: chart.labels.map((_, i) => (i + 1) * 15) }];

  const chartColors = [
    palette.primary || '#1D4ED8',
    palette.accent || '#0EA5E9',
    '#10B981',
    '#F59E0B',
    '#8B5CF6',
    '#EC4899',
  ];

  const labels = chart.labels.slice(0, 10);

  if (chart.type === 'pie') {
    const values = (seriesList[0]?.values || []).slice(0, labels.length).map((v) => Math.max(0, Number(v) || 0));
    const total = values.reduce((a, b) => a + b, 0) || 1;
    const cx = 250;
    const cy = 255;
    const radius = 145;
    let angle = -Math.PI / 2;

    values.forEach((val, i) => {
      const slice = (val / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, angle, angle + slice);
      ctx.closePath();
      ctx.fillStyle = chartColors[i % chartColors.length];
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.stroke();
      angle += slice;
    });

    // Donut central limpo
    ctx.beginPath();
    ctx.arc(cx, cy, 58, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    // Legenda à direita
    labels.forEach((lbl, i) => {
      const ly = 115 + i * 38;
      if (ly > height - 30) return;
      const val = values[i] ?? 0;
      const pct = Math.round((val / total) * 100);
      ctx.fillStyle = chartColors[i % chartColors.length];
      ctx.fillRect(465, ly - 15, 18, 18);
      ctx.fillStyle = '#1E293B';
      ctx.font = '600 18px sans-serif';
      ctx.fillText(`${String(lbl).slice(0, 24)} — ${val}${chart.unit ? ` ${chart.unit}` : ''} (${pct}%)`, 495, ly);
    });

    return canvas.toDataURL('image/png');
  }

  // Bar / Line chart
  const padLeft = 86;
  const padRight = 36;
  const padTop = 84;
  const padBottom = 86;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const allVals = seriesList.flatMap((s) => (s.values || []).slice(0, labels.length).map((v) => Number(v) || 0));
  const maxVal = Math.max(1, ...allVals) * 1.15;

  // Linhas de grelha horizontais
  ctx.font = '15px sans-serif';
  for (let g = 0; g <= 4; g++) {
    const gy = padTop + plotH - (plotH * g) / 4;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padLeft, gy);
    ctx.lineTo(width - padRight, gy);
    ctx.stroke();

    const tickVal = Math.round((maxVal * g) / 4);
    ctx.fillStyle = '#64748B';
    ctx.textAlign = 'right';
    ctx.fillText(String(tickVal), padLeft - 12, gy + 5);
  }
  ctx.textAlign = 'left';

  const groupW = plotW / Math.max(1, labels.length);

  if (chart.type === 'line') {
    seriesList.slice(0, 3).forEach((s, sIdx) => {
      const color = chartColors[sIdx % chartColors.length];
      const vals = (s.values || []).slice(0, labels.length).map((v) => Number(v) || 0);
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      vals.forEach((v, i) => {
        const x = padLeft + groupW * i + groupW / 2;
        const y = padTop + plotH - (v / maxVal) * plotH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      vals.forEach((v, i) => {
        const x = padLeft + groupW * i + groupW / 2;
        const y = padTop + plotH - (v / maxVal) * plotH;
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
      });
    });
  } else {
    const seriesCount = Math.min(3, seriesList.length);
    const barGap = 8;
    const barGroupInner = Math.min(groupW * 0.72, 92);
    const barW = Math.max(12, (barGroupInner - barGap * (seriesCount - 1)) / seriesCount);

    labels.forEach((_, i) => {
      const groupStartX = padLeft + groupW * i + (groupW - barGroupInner) / 2;
      seriesList.slice(0, seriesCount).forEach((s, sIdx) => {
        const val = Math.max(0, Number(s.values?.[i]) || 0);
        const bh = (val / maxVal) * plotH;
        const bx = groupStartX + sIdx * (barW + barGap);
        const by = padTop + plotH - bh;
        ctx.fillStyle = chartColors[sIdx % chartColors.length];
        ctx.fillRect(bx, by, barW, bh);

        if (labels.length <= 7) {
          ctx.fillStyle = '#334155';
          ctx.font = 'bold 14px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(String(val), bx + barW / 2, Math.max(padTop + 14, by - 7));
          ctx.textAlign = 'left';
        }
      });
    });
  }

  // Etiquetas eixo X
  ctx.fillStyle = '#334155';
  ctx.font = '600 15px sans-serif';
  ctx.textAlign = 'center';
  labels.forEach((lbl, i) => {
    const x = padLeft + groupW * i + groupW / 2;
    ctx.fillText(String(lbl).slice(0, 12), x, padTop + plotH + 28);
  });
  ctx.textAlign = 'left';

  // Legenda inferior
  let lx = padLeft;
  seriesList.slice(0, 3).forEach((s, i) => {
    ctx.fillStyle = chartColors[i % chartColors.length];
    ctx.fillRect(lx, height - 30, 16, 16);
    ctx.fillStyle = '#334155';
    ctx.font = '600 15px sans-serif';
    const labelText = `${s.name}${chart.unit ? ` (${chart.unit})` : ''}`;
    ctx.fillText(labelText, lx + 24, height - 17);
    lx += Math.max(130, labelText.length * 10 + 40);
  });

  return canvas.toDataURL('image/png');
}

/**
 * Gera banner ilustrativo temático (escola, negócio, relatório) em Canvas PNG
 */
export function renderVisualBannerPngDataUrl(
  title: string,
  subtitle: string,
  palette: DocumentPalette,
  category: DocumentThemeCategory
): string | null {
  if (typeof document === 'undefined') return null;
  const width = 880;
  const height = 260;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.primary || '#1D4ED8');
  grad.addColorStop(1, palette.accent || '#0EA5E9');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Formas geométricas modernas adaptadas ao tema
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.arc(width - 90, 65, 110, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(width - 190, height - 20, 75, 0, Math.PI * 2);
  ctx.fill();

  if (category === 'school_presentation') {
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    ctx.fillRect(width - 140, 120, 65, 65);
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(String(title || '').slice(0, 46), 36, 115);

  if (subtitle) {
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = '19px sans-serif';
    ctx.fillText(String(subtitle).slice(0, 72), 36, 158);
  }

  return canvas.toDataURL('image/png');
}

function renderPdfSinglePass(
  blueprint: AdaptiveDocumentBlueprint,
  compactMode: boolean
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const margin = compactMode ? 14 : 18;
  const contentW = pageW - margin * 2;
  const p = blueprint.palette;
  const primaryRgb = hexToRgb(p.primary);
  const secondaryRgb = hexToRgb(p.secondary);
  const accentRgb = hexToRgb(p.accent);
  const surfaceRgb = hexToRgb(p.surface);
  const textRgb = hexToRgb(p.text);
  const mutedRgb = hexToRgb(p.mutedText);

  const tocEntries: Array<{ title: string; page: number }> = [];
  let y = margin;

  const drawPageHeaderFooter = (pageNum: number, skipHeader = false) => {
    if (!skipHeader) {
      doc.setFillColor(...primaryRgb);
      doc.rect(0, 0, pageW, 3.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...mutedRgb);
      doc.text(blueprint.title.slice(0, 64), margin, 10.5);
      doc.text(blueprint.dateLabel, pageW - margin, 10.5, { align: 'right' });
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(margin, 12.5, pageW - margin, 12.5);
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...mutedRgb);
    doc.text(blueprint.authorOrOrg || 'Estúdio SARA', margin, pageH - 8.5);
    doc.text(`Página ${pageNum}`, pageW - margin, pageH - 8.5, { align: 'right' });
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 16) {
      doc.addPage();
      y = margin + 4;
      drawPageHeaderFooter(doc.getNumberOfPages());
    }
  };

  // CAPA OPCIONAL (nunca fixa — só aparece quando a estrutura planeada pede capa)
  if (blueprint.includeCover && !compactMode) {
    doc.setFillColor(...primaryRgb);
    doc.rect(0, 0, pageW, 92, 'F');
    doc.setFillColor(...accentRgb);
    doc.rect(0, 92, pageW, 4, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(blueprint.themeCategory.replace(/_/g, ' ').toUpperCase(), margin, 26);

    doc.setFontSize(26);
    const titleLines = doc.splitTextToSize(blueprint.title, contentW);
    doc.text(titleLines, margin, 44);

    if (blueprint.subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(13);
      const subLines = doc.splitTextToSize(blueprint.subtitle, contentW);
      doc.text(subLines, margin, 44 + titleLines.length * 10 + 4);
    }

    doc.setFillColor(...surfaceRgb);
    doc.roundedRect(margin, 120, contentW, 44, 4, 4, 'F');
    doc.setTextColor(...secondaryRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Síntese Estrutural', margin + 8, 133);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...mutedRgb);
    const thinkLines = doc.splitTextToSize(blueprint.thinkingSummary, contentW - 16);
    doc.text(thinkLines, margin + 8, 142);

    doc.setTextColor(...textRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(`Preparado por: ${blueprint.authorOrOrg || 'Estúdio SARA'}`, margin, pageH - 36);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...mutedRgb);
    doc.text(`Data: ${blueprint.dateLabel}`, margin, pageH - 28);

    doc.addPage();
    y = margin + 4;
    drawPageHeaderFooter(doc.getNumberOfPages());
  } else {
    // Cabeçalho compacto na 1ª página
    doc.setFillColor(...primaryRgb);
    doc.rect(0, 0, pageW, 5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compactMode ? 17 : 20);
    doc.setTextColor(...secondaryRgb);
    const hLines = doc.splitTextToSize(blueprint.title, contentW);
    doc.text(hLines, margin, y + 6);
    y += hLines.length * (compactMode ? 6.5 : 8) + 4;

    if (blueprint.subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(compactMode ? 9.5 : 11);
      doc.setTextColor(...mutedRgb);
      const sLines = doc.splitTextToSize(blueprint.subtitle, contentW);
      doc.text(sLines, margin, y);
      y += sLines.length * 5 + 3;
    }

    doc.setDrawColor(...primaryRgb);
    doc.setLineWidth(0.7);
    doc.line(margin, y, pageW - margin, y);
    y += compactMode ? 5 : 8;
    drawPageHeaderFooter(1, true);
  }

  let tocPlaceholderPage = -1;
  if (blueprint.includeToc && !compactMode) {
    tocPlaceholderPage = doc.getNumberOfPages();
    doc.addPage();
    y = margin + 4;
    drawPageHeaderFooter(doc.getNumberOfPages());
  }

  const renderBlock = (blk: DocumentBlock) => {
    const lineH = compactMode ? 4.4 : 5.4;
    const fontSizeBody = compactMode ? 9.5 : 10.5;

    if (blk.type === 'page_break') {
      doc.addPage();
      y = margin + 4;
      drawPageHeaderFooter(doc.getNumberOfPages());
      return;
    }

    if (blk.type === 'heading' || blk.type === 'subheading') {
      const isMain = blk.type === 'heading';
      const titleText = blk.title || blk.text || '';
      ensureSpace(isMain ? 18 : 13);
      if (isMain && titleText) {
        tocEntries.push({ title: titleText, page: doc.getNumberOfPages() });
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isMain ? (compactMode ? 12.5 : 14.5) : (compactMode ? 11 : 12));
      doc.setTextColor(...(isMain ? primaryRgb : secondaryRgb));
      const lines = doc.splitTextToSize(titleText, contentW);
      doc.text(lines, margin, y);
      y += lines.length * (isMain ? 6.2 : 5.2) + 2;

      if (blk.title && blk.text) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(fontSizeBody);
        doc.setTextColor(...textRgb);
        const bodyLines = doc.splitTextToSize(blk.text, contentW);
        ensureSpace(bodyLines.length * lineH + 4);
        doc.text(bodyLines, margin, y);
        y += bodyLines.length * lineH + 3;
      }
      return;
    }

    if (blk.type === 'paragraph') {
      if (blk.title) {
        ensureSpace(12);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...secondaryRgb);
        doc.text(blk.title, margin, y);
        y += 5.5;
      }
      if (blk.text) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(fontSizeBody);
        doc.setTextColor(...textRgb);
        const lines = doc.splitTextToSize(blk.text, contentW);
        ensureSpace(lines.length * lineH + 4);
        doc.text(lines, margin, y);
        y += lines.length * lineH + (compactMode ? 3 : 5);
      }
      return;
    }

    if (blk.type === 'bullets' || blk.type === 'numbered_list') {
      if (blk.title) {
        ensureSpace(12);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...primaryRgb);
        doc.text(blk.title, margin, y);
        y += 6;
      }
      const items = blk.items || [];
      items.forEach((item, idx) => {
        const prefix = blk.type === 'numbered_list' ? `${idx + 1}. ` : '• ';
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(fontSizeBody);
        doc.setTextColor(...textRgb);
        const lines = doc.splitTextToSize(`${prefix}${item}`, contentW - 4);
        ensureSpace(lines.length * lineH + 2);
        doc.text(lines, margin + 2, y);
        y += lines.length * lineH + 1.5;
      });
      y += compactMode ? 2 : 4;
      return;
    }

    if (blk.type === 'callout') {
      const msg = `${blk.title ? `${blk.title}: ` : ''}${blk.text || ''}`;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(fontSizeBody);
      const lines = doc.splitTextToSize(msg, contentW - 12);
      const boxH = lines.length * lineH + 10;
      ensureSpace(boxH + 4);
      doc.setFillColor(...surfaceRgb);
      doc.roundedRect(margin, y, contentW, boxH, 3, 3, 'F');
      doc.setFillColor(...accentRgb);
      doc.rect(margin, y, 2.5, boxH, 'F');
      doc.setTextColor(...textRgb);
      doc.text(lines, margin + 6, y + 6.5);
      y += boxH + 5;
      return;
    }

    if (blk.type === 'kpi_row' && Array.isArray(blk.kpis) && blk.kpis.length > 0) {
      const kpis = blk.kpis.slice(0, 4);
      const cardH = 22;
      ensureSpace(cardH + 10);
      if (blk.title) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...secondaryRgb);
        doc.text(blk.title, margin, y);
        y += 5.5;
      }
      const gap = 4;
      const cardW = (contentW - gap * (kpis.length - 1)) / kpis.length;
      kpis.forEach((k, idx) => {
        const cx = margin + idx * (cardW + gap);
        doc.setFillColor(...surfaceRgb);
        doc.roundedRect(cx, y, cardW, cardH, 2.5, 2.5, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(...mutedRgb);
        doc.text(String(k.label).slice(0, 22), cx + 3.5, y + 6);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(...primaryRgb);
        doc.text(String(k.value).slice(0, 16), cx + 3.5, y + 14);
        if (k.note) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.5);
          doc.setTextColor(...mutedRgb);
          doc.text(String(k.note).slice(0, 22), cx + 3.5, y + 19.5);
        }
      });
      y += cardH + 6;
      return;
    }

    if (blk.type === 'table' && blk.table && blk.table.columns?.length > 0) {
      const tbl = blk.table;
      ensureSpace(26);
      if (blk.title || tbl.title) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...primaryRgb);
        doc.text(blk.title || tbl.title || 'Tabela', margin, y);
        y += 6;
      }
      const cols = tbl.columns.slice(0, 6);
      const colW = contentW / cols.length;

      // Cabeçalho tabela
      doc.setFillColor(...primaryRgb);
      doc.rect(margin, y, contentW, 8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(255, 255, 255);
      cols.forEach((c, idx) => {
        doc.text(String(c).slice(0, 22), margin + idx * colW + 2.5, y + 5.5);
      });
      y += 8;

      const rows = (tbl.rows || []).slice(0, 24);
      rows.forEach((row, rIdx) => {
        ensureSpace(9);
        if (rIdx % 2 === 1) {
          doc.setFillColor(...surfaceRgb);
          doc.rect(margin, y, contentW, 7.5, 'F');
        }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(...textRgb);
        cols.forEach((_, cIdx) => {
          const val = String(row?.[cIdx] ?? '');
          doc.text(val.slice(0, 28), margin + cIdx * colW + 2.5, y + 5.2);
        });
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y + 7.5, pageW - margin, y + 7.5);
        y += 7.5;
      });

      if (tbl.summaryRow && tbl.summaryRow.length > 0) {
        ensureSpace(9);
        doc.setFillColor(...surfaceRgb);
        doc.rect(margin, y, contentW, 8, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(...secondaryRgb);
        cols.forEach((_, cIdx) => {
          doc.text(String(tbl.summaryRow?.[cIdx] ?? '').slice(0, 28), margin + cIdx * colW + 2.5, y + 5.5);
        });
        y += 8;
      }
      y += 5;
      return;
    }

    if (blk.type === 'chart' && blk.chart) {
      const png = renderChartToPngDataUrl(blk.chart, p);
      if (png) {
        const imgW = contentW;
        const imgH = compactMode ? 62 : 82;
        ensureSpace(imgH + 10);
        if (blk.title) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(11);
          doc.setTextColor(...secondaryRgb);
          doc.text(blk.title, margin, y);
          y += 5;
        }
        doc.addImage(png, 'PNG', margin, y, imgW, imgH);
        y += imgH + 6;
      }
      return;
    }

    if (blk.type === 'visual_banner') {
      const banner = renderVisualBannerPngDataUrl(
        blk.title || blueprint.title,
        blk.text || blueprint.subtitle || '',
        p,
        blueprint.themeCategory
      );
      if (banner) {
        ensureSpace(50);
        doc.addImage(banner, 'PNG', margin, y, contentW, 44);
        y += 49;
      }
      return;
    }

    if (blk.type === 'two_column' && (blk.leftColumn || blk.rightColumn)) {
      const leftItems = blk.leftColumn?.items || [];
      const rightItems = blk.rightColumn?.items || [];
      const maxLen = Math.max(leftItems.length, rightItems.length, 1);
      const boxH = 14 + maxLen * 6;
      ensureSpace(boxH + 8);
      if (blk.title) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...primaryRgb);
        doc.text(blk.title, margin, y);
        y += 6;
      }
      const halfW = (contentW - 6) / 2;
      doc.setFillColor(...surfaceRgb);
      doc.roundedRect(margin, y, halfW, boxH, 2.5, 2.5, 'F');
      doc.roundedRect(margin + halfW + 6, y, halfW, boxH, 2.5, 2.5, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...secondaryRgb);
      doc.text(blk.leftColumn?.title || 'Coluna A', margin + 4, y + 6.5);
      doc.text(blk.rightColumn?.title || 'Coluna B', margin + halfW + 10, y + 6.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...textRgb);
      leftItems.forEach((it, idx) => {
        doc.text(`• ${String(it).slice(0, 42)}`, margin + 4, y + 13 + idx * 5.5);
      });
      rightItems.forEach((it, idx) => {
        doc.text(`• ${String(it).slice(0, 42)}`, margin + halfW + 10, y + 13 + idx * 5.5);
      });
      y += boxH + 6;
      return;
    }

    if (blk.type === 'timeline' && Array.isArray(blk.timelineSteps)) {
      ensureSpace(22);
      if (blk.title) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...primaryRgb);
        doc.text(blk.title, margin, y);
        y += 6;
      }
      blk.timelineSteps.forEach((st) => {
        ensureSpace(14);
        doc.setFillColor(...primaryRgb);
        doc.roundedRect(margin, y, 22, 6.5, 1.5, 1.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(255, 255, 255);
        doc.text(String(st.step).slice(0, 10), margin + 2, y + 4.5);

        doc.setTextColor(...secondaryRgb);
        doc.setFontSize(10);
        doc.text(String(st.title), margin + 26, y + 4.5);
        y += 7;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.2);
        doc.setTextColor(...mutedRgb);
        const detLines = doc.splitTextToSize(String(st.detail), contentW - 26);
        doc.text(detLines, margin + 26, y);
        y += detLines.length * 4.5 + 3;
      });
      y += 3;
      return;
    }

    if (blk.type === 'pricing_cards' && Array.isArray(blk.pricingTiers)) {
      const tiers = blk.pricingTiers.slice(0, 3);
      const cardH = 44;
      ensureSpace(cardH + 12);
      if (blk.title) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...primaryRgb);
        doc.text(blk.title, margin, y);
        y += 6;
      }
      const gap = 4;
      const cw = (contentW - gap * (tiers.length - 1)) / Math.max(1, tiers.length);
      tiers.forEach((tier, idx) => {
        const tx = margin + idx * (cw + gap);
        doc.setFillColor(...surfaceRgb);
        doc.roundedRect(tx, y, cw, cardH, 3, 3, 'F');
        if (tier.highlight) {
          doc.setDrawColor(...primaryRgb);
          doc.setLineWidth(0.7);
          doc.roundedRect(tx, y, cw, cardH, 3, 3, 'S');
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(...secondaryRgb);
        doc.text(String(tier.name).slice(0, 22), tx + 4, y + 7);
        doc.setFontSize(12);
        doc.setTextColor(...primaryRgb);
        doc.text(String(tier.price).slice(0, 20), tx + 4, y + 14);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(...textRgb);
        (tier.features || []).slice(0, 4).forEach((f, fIdx) => {
          doc.text(`• ${String(f).slice(0, 28)}`, tx + 4, y + 21 + fIdx * 5);
        });
      });
      y += cardH + 6;
      return;
    }

    if (blk.type === 'contract_signature' && blk.contractParties) {
      ensureSpace(34);
      doc.setFillColor(...surfaceRgb);
      doc.roundedRect(margin, y, contentW, 30, 3, 3, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...secondaryRgb);
      doc.text(blk.title || 'Aceitação e Assinaturas', margin + 5, y + 7);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(...mutedRgb);
      const terms = doc.splitTextToSize(blk.contractParties.termsSummary || '', contentW - 10);
      doc.text(terms, margin + 5, y + 12.5);
      doc.setDrawColor(...mutedRgb);
      doc.line(margin + 5, y + 24, margin + 75, y + 24);
      doc.line(pageW - margin - 75, y + 24, pageW - margin - 5, y + 24);
      doc.setFontSize(8);
      doc.text(blk.contractParties.provider || 'Fornecedor', margin + 5, y + 28);
      doc.text(blk.contractParties.client || 'Cliente', pageW - margin - 75, y + 28);
      y += 35;
    }
  };

  for (const blk of blueprint.blocks || []) {
    renderBlock(blk);
  }

  // Preencher página do Índice com numeração real
  if (tocPlaceholderPage > 0) {
    doc.setPage(tocPlaceholderPage);
    let ty = margin + 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(...primaryRgb);
    doc.text('Índice de Conteúdos', margin, ty);
    ty += 10;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(...textRgb);
    const entries = tocEntries.length > 0 ? tocEntries : [{ title: blueprint.title, page: tocPlaceholderPage + 1 }];
    entries.slice(0, 26).forEach((entry, idx) => {
      doc.text(`${idx + 1}. ${entry.title.slice(0, 58)}`, margin, ty);
      doc.text(`Pág. ${entry.page}`, pageW - margin, ty, { align: 'right' });
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, ty + 1.8, pageW - margin, ty + 1.8);
      ty += 8;
    });
  }

  // Calibração exata de contagem se utilizador pediu X páginas (ex: "PDF de 2 páginas")
  const targetPages = blueprint.requestedCount;
  if (targetPages && targetPages > 0) {
    while (doc.getNumberOfPages() < targetPages) {
      doc.addPage();
      const pn = doc.getNumberOfPages();
      drawPageHeaderFooter(pn);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(...primaryRgb);
      doc.text(`Secção Complementar (${pn}/${targetPages})`, margin, margin + 10);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10.5);
      doc.setTextColor(...textRgb);
      const summary = doc.splitTextToSize(
        `Notas de acompanhamento e plano de ação relativos a "${blueprint.title}". ${blueprint.thinkingSummary}`,
        contentW
      );
      doc.text(summary, margin, margin + 20);
    }
    while (doc.getNumberOfPages() > targetPages && doc.getNumberOfPages() > 1) {
      doc.deletePage(doc.getNumberOfPages());
    }
  }

  return doc;
}

export function exportDocumentToPdf(blueprint: AdaptiveDocumentBlueprint): void {
  let doc = renderPdfSinglePass(blueprint, Boolean(blueprint.requestedCount && blueprint.requestedCount <= 2));
  if (blueprint.requestedCount && blueprint.requestedCount <= 2 && doc.getNumberOfPages() > blueprint.requestedCount) {
    doc = renderPdfSinglePass(blueprint, true);
  }
  const blob = doc.output('blob');
  saveBlob(blob, `${sanitizeFileSlug(blueprint.title)}.pdf`);
}

function addSlideFooter(slide: PptxGenJS.Slide, title: string, num: number, total: number, mutedHex: string) {
  slide.addText(`${title.slice(0, 48)}`, {
    x: 0.6,
    y: 7.05,
    w: 8.5,
    h: 0.3,
    fontSize: 9,
    color: noHash(mutedHex, '64748B'),
  });
  slide.addText(`${num} / ${total}`, {
    x: 11.4,
    y: 7.05,
    w: 1.3,
    h: 0.3,
    align: 'right',
    fontSize: 9,
    bold: true,
    color: noHash(mutedHex, '64748B'),
  });
}

function renderSinglePptxSlide(
  pptx: PptxGenJS,
  s: DocumentSlideSpec,
  total: number,
  blueprint: AdaptiveDocumentBlueprint
) {
  const slide = pptx.addSlide();
  const p = blueprint.palette;
  const primary = noHash(p.primary, '1D4ED8');
  const secondary = noHash(p.secondary, '0F172A');
  const accent = noHash(p.accent, '0EA5E9');
  const bg = noHash(p.background, 'FFFFFF');
  const surface = noHash(p.surface, 'F8FAFC');
  const text = noHash(p.text, '0F172A');
  const muted = noHash(p.mutedText, '475569');

  if (s.speakerNotes) {
    slide.addNotes(s.speakerNotes);
  }

  if (s.layout === 'hero_cover' || s.layout === 'closing_cta') {
    slide.background = { color: secondary };
    slide.addShape('rect', { x: 0, y: 0, w: 0.35, h: 7.5, fill: { color: accent } });
    slide.addShape('ellipse', { x: 9.8, y: -1.0, w: 4.5, h: 4.5, fill: { color: primary, transparency: 25 } });
    if (s.accentTag) {
      slide.addText(s.accentTag.toUpperCase(), {
        x: 0.95,
        y: 1.3,
        w: 5,
        h: 0.35,
        fontSize: 12,
        bold: true,
        color: accent,
      });
    }
    slide.addText(s.title, {
      x: 0.95,
      y: 1.85,
      w: 11.2,
      h: 1.7,
      fontSize: 34,
      bold: true,
      color: 'FFFFFF',
    });
    if (s.subtitle || s.bodyText) {
      slide.addText(s.subtitle || s.bodyText || '', {
        x: 0.95,
        y: 3.75,
        w: 10.6,
        h: 1.3,
        fontSize: 17,
        color: 'E2E8F0',
      });
    }
    if (s.callout) {
      slide.addShape('roundRect', { x: 0.95, y: 5.4, w: 9.2, h: 0.75, fill: { color: primary } });
      slide.addText(s.callout, {
        x: 1.2,
        y: 5.5,
        w: 8.7,
        h: 0.55,
        fontSize: 14,
        bold: true,
        color: 'FFFFFF',
      });
    }
    addSlideFooter(slide, blueprint.title, s.slideNumber, total, '94A3B8');
    return;
  }

  slide.background = { color: bg };
  slide.addShape('rect', { x: 0, y: 0, w: 13.333, h: 0.14, fill: { color: primary } });

  if (s.accentTag) {
    slide.addText(s.accentTag.toUpperCase(), {
      x: 0.65,
      y: 0.35,
      w: 5,
      h: 0.28,
      fontSize: 10,
      bold: true,
      color: accent,
    });
  }
  slide.addText(s.title, {
    x: 0.65,
    y: 0.65,
    w: 12.0,
    h: 0.65,
    fontSize: 24,
    bold: true,
    color: secondary,
  });
  if (s.subtitle) {
    slide.addText(s.subtitle, {
      x: 0.65,
      y: 1.28,
      w: 11.8,
      h: 0.4,
      fontSize: 13,
      color: muted,
    });
  }

  // Conteúdo variável por layout
  if (s.chart) {
    const png = renderChartToPngDataUrl(s.chart, p);
    if (png) {
      slide.addImage({ data: png, x: 0.65, y: 1.8, w: 7.4, h: 4.5 });
      if (s.bullets && s.bullets.length > 0) {
        slide.addShape('roundRect', { x: 8.3, y: 1.8, w: 4.35, h: 4.5, fill: { color: surface } });
        slide.addText(
          s.bullets.slice(0, 5).map((b) => ({ text: `• ${b}\n`, options: { fontSize: 13, color: text } })),
          { x: 8.55, y: 2.05, w: 3.9, h: 4.0, valign: 'top' }
        );
      }
      addSlideFooter(slide, blueprint.title, s.slideNumber, total, muted);
      return;
    }
  }

  if (s.table && s.table.columns?.length > 0) {
    const cols = s.table.columns.slice(0, 6);
    const tableRows = [
      cols.map((c) => ({
        text: String(c),
        options: { bold: true, color: 'FFFFFF', fill: { color: primary }, fontSize: 12 },
      })),
      ...(s.table.rows || []).slice(0, 8).map((row, idx) =>
        cols.map((_, ci) => ({
          text: String(row?.[ci] ?? ''),
          options: { color: text, fill: { color: idx % 2 === 1 ? surface : 'FFFFFF' }, fontSize: 11 },
        }))
      ),
    ];
    slide.addTable(tableRows, {
      x: 0.65,
      y: 1.85,
      w: 12.0,
      border: { type: 'solid', color: 'CBD5E1', pt: 1 },
    });
    addSlideFooter(slide, blueprint.title, s.slideNumber, total, muted);
    return;
  }

  if (s.kpis && s.kpis.length > 0) {
    const kpis = s.kpis.slice(0, 4);
    const gap = 0.28;
    const cardW = (12.0 - gap * (kpis.length - 1)) / kpis.length;
    kpis.forEach((k, idx) => {
      const kx = 0.65 + idx * (cardW + gap);
      slide.addShape('roundRect', { x: kx, y: 1.85, w: cardW, h: 1.75, fill: { color: surface } });
      slide.addText(k.label, { x: kx + 0.2, y: 2.05, w: cardW - 0.4, h: 0.35, fontSize: 12, color: muted });
      slide.addText(String(k.value), {
        x: kx + 0.2,
        y: 2.45,
        w: cardW - 0.4,
        h: 0.6,
        fontSize: 24,
        bold: true,
        color: primary,
      });
      if (k.note) {
        slide.addText(k.note, { x: kx + 0.2, y: 3.1, w: cardW - 0.4, h: 0.35, fontSize: 11, color: accent });
      }
    });
    if (s.bullets && s.bullets.length > 0) {
      slide.addText(
        s.bullets.slice(0, 4).map((b) => ({ text: `• ${b}\n`, options: { fontSize: 14, color: text } })),
        { x: 0.7, y: 3.95, w: 11.8, h: 2.6, valign: 'top' }
      );
    }
    addSlideFooter(slide, blueprint.title, s.slideNumber, total, muted);
    return;
  }

  if (s.leftColumn || s.rightColumn) {
    slide.addShape('roundRect', { x: 0.65, y: 1.85, w: 5.8, h: 4.7, fill: { color: surface } });
    slide.addShape('roundRect', { x: 6.85, y: 1.85, w: 5.8, h: 4.7, fill: { color: surface } });
    slide.addText(s.leftColumn?.title || 'Coluna 1', {
      x: 0.9,
      y: 2.05,
      w: 5.3,
      h: 0.45,
      fontSize: 16,
      bold: true,
      color: primary,
    });
    slide.addText(
      (s.leftColumn?.items || []).slice(0, 6).map((it) => ({ text: `• ${it}\n`, options: { fontSize: 13, color: text } })),
      { x: 0.9, y: 2.6, w: 5.3, h: 3.7, valign: 'top' }
    );
    slide.addText(s.rightColumn?.title || 'Coluna 2', {
      x: 7.1,
      y: 2.05,
      w: 5.3,
      h: 0.45,
      fontSize: 16,
      bold: true,
      color: accent,
    });
    slide.addText(
      (s.rightColumn?.items || []).slice(0, 6).map((it) => ({ text: `• ${it}\n`, options: { fontSize: 13, color: text } })),
      { x: 7.1, y: 2.6, w: 5.3, h: 3.7, valign: 'top' }
    );
    addSlideFooter(slide, blueprint.title, s.slideNumber, total, muted);
    return;
  }

  if (s.timelineSteps && s.timelineSteps.length > 0) {
    const steps = s.timelineSteps.slice(0, 4);
    const gap = 0.25;
    const sw = (12.0 - gap * (steps.length - 1)) / steps.length;
    steps.forEach((st, idx) => {
      const sx = 0.65 + idx * (sw + gap);
      slide.addShape('roundRect', { x: sx, y: 2.0, w: sw, h: 4.3, fill: { color: surface } });
      slide.addShape('roundRect', { x: sx + 0.2, y: 2.2, w: 1.4, h: 0.4, fill: { color: primary } });
      slide.addText(String(st.step), {
        x: sx + 0.25,
        y: 2.24,
        w: 1.3,
        h: 0.32,
        align: 'center',
        fontSize: 11,
        bold: true,
        color: 'FFFFFF',
      });
      slide.addText(st.title, {
        x: sx + 0.2,
        y: 2.75,
        w: sw - 0.4,
        h: 0.7,
        fontSize: 14,
        bold: true,
        color: secondary,
      });
      slide.addText(st.detail, {
        x: sx + 0.2,
        y: 3.5,
        w: sw - 0.4,
        h: 2.5,
        fontSize: 12,
        color: muted,
        valign: 'top',
      });
    });
    addSlideFooter(slide, blueprint.title, s.slideNumber, total, muted);
    return;
  }

  if (s.pricingTiers && s.pricingTiers.length > 0) {
    const tiers = s.pricingTiers.slice(0, 3);
    const gap = 0.3;
    const tw = (12.0 - gap * (tiers.length - 1)) / tiers.length;
    tiers.forEach((t, idx) => {
      const tx = 0.65 + idx * (tw + gap);
      slide.addShape('roundRect', {
        x: tx,
        y: 1.85,
        w: tw,
        h: 4.7,
        fill: { color: t.highlight ? secondary : surface },
      });
      slide.addText(t.name, {
        x: tx + 0.25,
        y: 2.1,
        w: tw - 0.5,
        h: 0.4,
        fontSize: 16,
        bold: true,
        color: t.highlight ? 'FFFFFF' : secondary,
      });
      slide.addText(t.price, {
        x: tx + 0.25,
        y: 2.6,
        w: tw - 0.5,
        h: 0.5,
        fontSize: 22,
        bold: true,
        color: accent,
      });
      slide.addText(
        (t.features || []).slice(0, 5).map((f) => ({
          text: `✓ ${f}\n`,
          options: { fontSize: 12, color: t.highlight ? 'E2E8F0' : text },
        })),
        { x: tx + 0.25, y: 3.3, w: tw - 0.5, h: 3.0, valign: 'top' }
      );
    });
    addSlideFooter(slide, blueprint.title, s.slideNumber, total, muted);
    return;
  }

  // Padrão visual dividido ou tópicos claros (com banner visual temático)
  const useSplitVisual = s.layout === 'split_visual' || blueprint.themeCategory === 'school_presentation';
  if (useSplitVisual) {
    const banner = renderVisualBannerPngDataUrl(s.title, s.visualCaption || s.subtitle || '', p, blueprint.themeCategory);
    if (banner) {
      slide.addImage({ data: banner, x: 0.65, y: 1.85, w: 4.8, h: 2.6 });
    }
    const items = s.bullets && s.bullets.length > 0 ? s.bullets : s.bodyText ? [s.bodyText] : [];
    slide.addShape('roundRect', { x: 5.75, y: 1.85, w: 6.9, h: 4.7, fill: { color: surface } });
    slide.addText(
      items.slice(0, 6).map((b) => ({ text: `• ${b}\n`, options: { fontSize: 15, color: text } })),
      { x: 6.05, y: 2.15, w: 6.3, h: 4.1, valign: 'top' }
    );
  } else {
    if (s.bodyText) {
      slide.addText(s.bodyText, {
        x: 0.65,
        y: 1.85,
        w: 12.0,
        h: 1.3,
        fontSize: 15,
        color: text,
      });
    }
    if (s.bullets && s.bullets.length > 0) {
      slide.addShape('roundRect', {
        x: 0.65,
        y: s.bodyText ? 3.25 : 1.9,
        w: 12.0,
        h: s.bodyText ? 3.3 : 4.6,
        fill: { color: surface },
      });
      slide.addText(
        s.bullets.slice(0, 7).map((b) => ({ text: `• ${b}\n`, options: { fontSize: 15, color: text } })),
        {
          x: 0.95,
          y: s.bodyText ? 3.45 : 2.15,
          w: 11.4,
          h: s.bodyText ? 2.9 : 4.1,
          valign: 'top',
        }
      );
    }
  }

  addSlideFooter(slide, blueprint.title, s.slideNumber, total, muted);
}

export async function exportDocumentToPowerPoint(
  blueprint: AdaptiveDocumentBlueprint
): Promise<void> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = blueprint.authorOrOrg || 'Estúdio SARA';
  pptx.title = blueprint.title;

  const slides =
    blueprint.slides && blueprint.slides.length > 0
      ? blueprint.slides
      : [
          {
            slideNumber: 1,
            layout: 'hero_cover' as const,
            title: blueprint.title,
            subtitle: blueprint.subtitle || blueprint.thinkingSummary,
          },
        ];

  slides.forEach((s) => renderSinglePptxSlide(pptx, s, slides.length, blueprint));
  const blob = (await pptx.write({ outputType: 'blob' })) as Blob;
  saveBlob(blob, `${sanitizeFileSlug(blueprint.title)}.pptx`);
}

export async function exportDocumentToWord(blueprint: AdaptiveDocumentBlueprint): Promise<void> {
  const p = blueprint.palette;
  const primaryHex = noHash(p.primary, '1D4ED8');
  const secondaryHex = noHash(p.secondary, '0F172A');
  const surfaceHex = noHash(p.surface, 'F8FAFC');
  const children: Array<Paragraph | Table> = [];

  // Título / Capa
  children.push(
    new Paragraph({
      spacing: { after: 140 },
      children: [
        new TextRun({
          text: blueprint.title,
          bold: true,
          size: 40,
          color: primaryHex,
        }),
      ],
    })
  );

  if (blueprint.subtitle) {
    children.push(
      new Paragraph({
        spacing: { after: 160 },
        children: [
          new TextRun({
            text: blueprint.subtitle,
            size: 24,
            color: '475569',
          }),
        ],
      })
    );
  }

  children.push(
    new Paragraph({
      spacing: { after: 280 },
      children: [
        new TextRun({
          text: `Preparado por: ${blueprint.authorOrOrg || 'Estúdio SARA'} · ${blueprint.dateLabel}`,
          italics: true,
          size: 20,
          color: '64748B',
        }),
      ],
    })
  );

  if (blueprint.includeCover) {
    children.push(
      new Paragraph({
        spacing: { after: 200 },
        shading: { type: ShadingType.CLEAR, fill: surfaceHex },
        children: [
          new TextRun({
            text: `Estrutura adaptada: ${blueprint.thinkingSummary}`,
            size: 20,
            color: secondaryHex,
          }),
        ],
      }),
      new Paragraph({ children: [new PageBreak()] })
    );
  }

  const blocks: DocumentBlock[] =
    blueprint.blocks && blueprint.blocks.length > 0
      ? blueprint.blocks
      : (blueprint.slides || []).map((s): DocumentBlock => ({
          type: s.table ? 'table' : s.chart ? 'chart' : 'bullets',
          title: s.title,
          text: s.bodyText,
          items: s.bullets,
          table: s.table,
          chart: s.chart,
          leftColumn: s.leftColumn,
          rightColumn: s.rightColumn,
          timelineSteps: s.timelineSteps,
          pricingTiers: s.pricingTiers,
          kpis: s.kpis,
        }));

  for (const blk of blocks) {
    if (blk.type === 'page_break') {
      children.push(new Paragraph({ children: [new PageBreak()] }));
      continue;
    }

    if (blk.type === 'heading' || blk.type === 'subheading') {
      children.push(
        new Paragraph({
          heading: blk.type === 'heading' ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2,
          spacing: { before: 240, after: 120 },
          children: [
            new TextRun({
              text: blk.title || blk.text || '',
              bold: true,
              color: blk.type === 'heading' ? primaryHex : secondaryHex,
            }),
          ],
        })
      );
      if (blk.title && blk.text) {
        children.push(
          new Paragraph({
            spacing: { after: 140 },
            children: [new TextRun({ text: blk.text, size: 22 })],
          })
        );
      }
      continue;
    }

    if (blk.type === 'paragraph' || blk.type === 'callout') {
      if (blk.title) {
        children.push(
          new Paragraph({
            spacing: { before: 160, after: 80 },
            children: [new TextRun({ text: blk.title, bold: true, size: 24, color: secondaryHex })],
          })
        );
      }
      if (blk.text) {
        children.push(
          new Paragraph({
            spacing: { after: 140 },
            ...(blk.type === 'callout'
              ? { shading: { type: ShadingType.CLEAR, fill: surfaceHex } }
              : {}),
            children: [new TextRun({ text: blk.text, size: 22 })],
          })
        );
      }
      continue;
    }

    if ((blk.type === 'bullets' || blk.type === 'numbered_list') && blk.items) {
      if (blk.title) {
        children.push(
          new Paragraph({
            spacing: { before: 160, after: 80 },
            children: [new TextRun({ text: blk.title, bold: true, size: 24, color: primaryHex })],
          })
        );
      }
      blk.items.forEach((it, idx) => {
        children.push(
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: blk.type === 'numbered_list' ? `${idx + 1}. ${it}` : `• ${it}`,
                size: 22,
              }),
            ],
          })
        );
      });
      continue;
    }

    if (blk.type === 'table' && blk.table && blk.table.columns?.length > 0) {
      if (blk.title || blk.table.title) {
        children.push(
          new Paragraph({
            spacing: { before: 180, after: 80 },
            children: [
              new TextRun({
                text: blk.title || blk.table.title || 'Tabela',
                bold: true,
                size: 24,
                color: primaryHex,
              }),
            ],
          })
        );
      }
      const cols = blk.table.columns;
      const rows: TableRow[] = [
        new TableRow({
          children: cols.map(
            (c) =>
              new TableCell({
                shading: { type: ShadingType.CLEAR, fill: primaryHex },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: String(c), bold: true, color: 'FFFFFF', size: 20 })],
                  }),
                ],
              })
          ),
        }),
        ...(blk.table.rows || []).map(
          (r) =>
            new TableRow({
              children: cols.map(
                (_, ci) =>
                  new TableCell({
                    children: [
                      new Paragraph({
                        children: [new TextRun({ text: String(r?.[ci] ?? ''), size: 20 })],
                      }),
                    ],
                  })
              ),
            })
        ),
      ];
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            left: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            right: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
            insideVertical: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
          },
          rows,
        })
      );
      children.push(new Paragraph({ spacing: { after: 140 }, children: [] }));
      continue;
    }

    if (blk.type === 'chart' && blk.chart) {
      const pngUrl = renderChartToPngDataUrl(blk.chart, p);
      if (pngUrl) {
        const bytes = dataUrlToUint8Array(pngUrl);
        children.push(
          new Paragraph({
            spacing: { before: 160, after: 160 },
            children: [
              new ImageRun({
                data: bytes,
                transformation: { width: 520, height: 260 },
                type: 'png',
              }),
            ],
          })
        );
      }
      continue;
    }

    if (blk.type === 'two_column' && (blk.leftColumn || blk.rightColumn)) {
      if (blk.title) {
        children.push(
          new Paragraph({
            spacing: { before: 160, after: 80 },
            children: [new TextRun({ text: blk.title, bold: true, size: 24, color: primaryHex })],
          })
        );
      }
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [blk.leftColumn, blk.rightColumn].map(
                (col) =>
                  new TableCell({
                    shading: { type: ShadingType.CLEAR, fill: surfaceHex },
                    children: [
                      new Paragraph({
                        children: [new TextRun({ text: col?.title || '', bold: true, size: 22, color: secondaryHex })],
                      }),
                      ...(col?.items || []).map(
                        (it) =>
                          new Paragraph({
                            children: [new TextRun({ text: `• ${it}`, size: 20 })],
                          })
                      ),
                    ],
                  })
              ),
            }),
          ],
        })
      );
      continue;
    }

    if (blk.type === 'timeline' && blk.timelineSteps) {
      if (blk.title) {
        children.push(
          new Paragraph({
            spacing: { before: 160, after: 80 },
            children: [new TextRun({ text: blk.title, bold: true, size: 24, color: primaryHex })],
          })
        );
      }
      blk.timelineSteps.forEach((st) => {
        children.push(
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({ text: `[${st.step}] ${st.title}: `, bold: true, size: 22, color: secondaryHex }),
              new TextRun({ text: st.detail, size: 21 }),
            ],
          })
        );
      });
      continue;
    }

    if (blk.type === 'pricing_cards' && blk.pricingTiers) {
      if (blk.title) {
        children.push(
          new Paragraph({
            spacing: { before: 160, after: 80 },
            children: [new TextRun({ text: blk.title, bold: true, size: 24, color: primaryHex })],
          })
        );
      }
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: blk.pricingTiers.map(
                (t) =>
                  new TableCell({
                    shading: { type: ShadingType.CLEAR, fill: surfaceHex },
                    children: [
                      new Paragraph({
                        children: [new TextRun({ text: `${t.name} — ${t.price}`, bold: true, size: 22, color: primaryHex })],
                      }),
                      ...(t.features || []).map(
                        (f) =>
                          new Paragraph({
                            children: [new TextRun({ text: `✓ ${f}`, size: 20 })],
                          })
                      ),
                    ],
                  })
              ),
            }),
          ],
        })
      );
      continue;
    }

    if (blk.type === 'kpi_row' && blk.kpis) {
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: blk.kpis.map(
                (k) =>
                  new TableCell({
                    shading: { type: ShadingType.CLEAR, fill: surfaceHex },
                    children: [
                      new Paragraph({ children: [new TextRun({ text: k.label, size: 18, color: '64748B' })] }),
                      new Paragraph({ children: [new TextRun({ text: String(k.value), bold: true, size: 28, color: primaryHex })] }),
                      ...(k.note ? [new Paragraph({ children: [new TextRun({ text: k.note, size: 18 })] })] : []),
                    ],
                  })
              ),
            }),
          ],
        })
      );
      continue;
    }

    if (blk.type === 'contract_signature' && blk.contractParties) {
      children.push(
        new Paragraph({
          spacing: { before: 220, after: 100 },
          shading: { type: ShadingType.CLEAR, fill: surfaceHex },
          children: [
            new TextRun({ text: `${blk.title || 'Aceitação e Contrato'}\n`, bold: true, size: 24 }),
            new TextRun({
              text: `${blk.contractParties.termsSummary}\n\nFornecedor: ______________________   Cliente: ______________________`,
              size: 20,
            }),
          ],
        })
      );
    }
  }

  const doc = new Document({
    sections: [
      {
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ text: blueprint.title, size: 16, color: '94A3B8' })],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({ text: 'Página ', size: 16, color: '94A3B8' }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '94A3B8' }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  saveBlob(blob, `${sanitizeFileSlug(blueprint.title)}.docx`);
}

function coerceSpreadsheetCell(val: string | number): string | number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const s = String(val ?? '').trim();
  if (/^-?\d+([.,]\d+)?$/.test(s)) {
    const n = Number(s.replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }
  return s;
}

export function exportDocumentToExcel(blueprint: AdaptiveDocumentBlueprint): void {
  const wb = XLSX.utils.book_new();
  const sheets =
    blueprint.sheets && blueprint.sheets.length > 0
      ? blueprint.sheets
      : [
          {
            name: 'Resumo',
            subtitle: blueprint.title,
            columns: ['Secção', 'Conteúdo'],
            rows: (blueprint.blocks || []).map((b, idx) => [
              b.title || `Item ${idx + 1}`,
              b.text || (b.items || []).join('; ') || '',
            ]),
          },
        ];

  sheets.forEach((sheet, idx) => {
    const safeName =
      String(sheet.name || `Folha ${idx + 1}`)
        .replace(/[\\/?*[\]:]/g, '')
        .trim()
        .slice(0, 30) || `Folha ${idx + 1}`;

    const aoa: Array<Array<string | number>> = [];
    aoa.push([blueprint.title]);
    if (sheet.subtitle) aoa.push([sheet.subtitle]);
    aoa.push([]);
    aoa.push(sheet.columns);

    const parsedRows = (sheet.rows || []).map((r) =>
      sheet.columns.map((_, ci) => coerceSpreadsheetCell(r?.[ci] ?? ''))
    );
    aoa.push(...parsedRows);

    if (sheet.highlightTotals && parsedRows.length > 0) {
      const totalsRow: Array<string | number> = sheet.columns.map((_, ci) => {
        if (ci === 0) return 'TOTAL';
        const numericVals = parsedRows
          .map((r) => r[ci])
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        if (numericVals.length >= Math.max(2, Math.floor(parsedRows.length / 2))) {
          return Number(numericVals.reduce((a, b) => a + b, 0).toFixed(2));
        }
        return '';
      });
      if (totalsRow.some((v, i) => i > 0 && v !== '')) {
        aoa.push(totalsRow);
      }
    }

    if (sheet.summaryNote) {
      aoa.push([]);
      aoa.push([sheet.summaryNote]);
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = sheet.columns.map((col, ci) => {
      const maxCell = Math.max(
        String(col).length,
        ...parsedRows.map((r) => String(r?.[ci] ?? '').length)
      );
      return { wch: Math.min(48, Math.max(14, maxCell + 4)) };
    });

    XLSX.utils.book_append_sheet(wb, ws, safeName);
  });

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  saveBlob(blob, `${sanitizeFileSlug(blueprint.title)}.xlsx`);
}
