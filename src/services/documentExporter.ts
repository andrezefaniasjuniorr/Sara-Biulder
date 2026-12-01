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
  DocumentDiagramSpec,
  DocumentPalette,
  DocumentSlideSpec,
  DocumentThemeCategory,
} from '../types/builder';
import {
  resolveComplexSvgForDiagram,
  svgMarkupToPngDataUrlAsync,
} from './technicalSvgEngine';

async function preRasterizeBlueprintDiagrams(
  blueprint: AdaptiveDocumentBlueprint
): Promise<Map<DocumentDiagramSpec, string>> {
  const map = new Map<DocumentDiagramSpec, string>();
  const specs: Array<{ spec: DocumentDiagramSpec; ctx: string }> = [];

  for (const blk of blueprint.blocks || []) {
    if (blk.type === 'diagram' && blk.diagram) {
      specs.push({ spec: blk.diagram, ctx: `${blueprint.title} ${blk.title || ''}` });
    }
  }
  for (const sl of blueprint.slides || []) {
    if (sl.diagram) {
      specs.push({ spec: sl.diagram, ctx: `${blueprint.title} ${sl.title || ''}` });
    }
  }

  await Promise.all(
    specs.map(async ({ spec, ctx }) => {
      const svg = resolveComplexSvgForDiagram(spec, ctx, blueprint.palette);
      const png = await svgMarkupToPngDataUrlAsync(svg, 1280, 724);
      if (png) {
        map.set(spec, png);
      }
    })
  );

  return map;
}

export interface GeneratedExportArtifact {
  blob: Blob;
  filename: string;
  pageCount?: number;
  slideCount?: number;
  generatedImages: Array<{ caption: string; dataUrl: string }>;
}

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

function mapJsPdfFont(fontFamily?: string): 'times' | 'helvetica' | 'courier' {
  if (fontFamily === 'courier') return 'courier';
  if (fontFamily === 'helvetica' || fontFamily === 'calibri' || fontFamily === 'montserrat') {
    return 'helvetica';
  }
  return 'times';
}

function mapSlideFont(fontFamily?: string): string {
  if (fontFamily === 'montserrat') return 'Montserrat';
  if (fontFamily === 'helvetica') return 'Arial';
  if (fontFamily === 'courier') return 'Courier New';
  if (fontFamily === 'times') return 'Times New Roman';
  return 'Calibri';
}

/**
 * Gera gráficos analíticos nítidos em PNG via Canvas HTML5 (estilo Matplotlib).
 */
export function renderChartToPngDataUrl(
  chart: DocumentChartSpec,
  palette: DocumentPalette
): string | null {
  if (typeof document === 'undefined' || !chart || !Array.isArray(chart.labels) || chart.labels.length === 0) {
    return null;
  }

  const width = 960;
  const height = 480;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  ctx.fillStyle = palette.secondary || '#0F172A';
  ctx.font = 'bold 23px sans-serif';
  ctx.fillText(String(chart.title || 'Gráfico de Análise').slice(0, 58), 36, 44);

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
    const cx = 255;
    const cy = 260;
    const radius = 150;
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

    ctx.beginPath();
    ctx.arc(cx, cy, 58, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    labels.forEach((lbl, i) => {
      const ly = 115 + i * 38;
      if (ly > height - 30) return;
      const val = values[i] ?? 0;
      const pct = Math.round((val / total) * 100);
      ctx.fillStyle = chartColors[i % chartColors.length];
      ctx.fillRect(475, ly - 15, 18, 18);
      ctx.fillStyle = '#1E293B';
      ctx.font = '600 18px sans-serif';
      ctx.fillText(`${String(lbl).slice(0, 24)} — ${val}${chart.unit ? ` ${chart.unit}` : ''} (${pct}%)`, 505, ly);
    });

    return canvas.toDataURL('image/png');
  }

  const padLeft = 88;
  const padRight = 38;
  const padTop = 86;
  const padBottom = 88;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const allVals = seriesList.flatMap((s) => (s.values || []).slice(0, labels.length).map((v) => Number(v) || 0));
  const maxVal = Math.max(1, ...allVals) * 1.15;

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

  ctx.fillStyle = '#334155';
  ctx.font = '600 15px sans-serif';
  ctx.textAlign = 'center';
  labels.forEach((lbl, i) => {
    const x = padLeft + groupW * i + groupW / 2;
    ctx.fillText(String(lbl).slice(0, 14), x, padTop + plotH + 28);
  });
  ctx.textAlign = 'left';

  let lx = padLeft;
  seriesList.slice(0, 3).forEach((s, i) => {
    ctx.fillStyle = chartColors[i % chartColors.length];
    ctx.fillRect(lx, height - 30, 16, 16);
    ctx.fillStyle = '#334155';
    ctx.font = '600 15px sans-serif';
    const labelText = `${s.name}${chart.unit ? ` (${chart.unit})` : ''}`;
    ctx.fillText(labelText, lx + 24, height - 17);
    lx += Math.max(135, labelText.length * 10 + 40);
  });

  return canvas.toDataURL('image/png');
}

/**
 * Gera diagramas técnicos e fluxogramas profissionais (aterramento, quadro elétrico, curva de sobrecarga, fluxograma, arquitetura, ciclo).
 */
export function renderDiagramToPngDataUrl(
  diagram: DocumentDiagramSpec,
  palette: DocumentPalette
): string | null {
  if (typeof document === 'undefined' || !diagram) return null;
  const width = 960;
  const height = 430;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const primary = palette.primary || '#1D4ED8';
  const secondary = palette.secondary || '#0F172A';
  const accent = palette.accent || '#0EA5E9';
  const surface = palette.surface || '#F8FAFC';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  // Barra superior técnica
  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, width, 54);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 21px sans-serif';
  ctx.fillText(String(diagram.title || 'Diagrama Técnico').slice(0, 62), 28, 35);

  const nodes = (diagram.nodes || []).slice(0, 5);
  const count = Math.max(1, nodes.length);

  if (diagram.kind === 'overload_curve') {
    // Curva exponencial inversa tempo x corrente
    const px = 100;
    const py = 95;
    const pw = 480;
    const ph = 260;

    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px, py + ph);
    ctx.lineTo(px + pw, py + ph);
    ctx.stroke();

    ctx.fillStyle = secondary;
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('Tempo de Disparo (s)', px - 65, py - 12);
    ctx.fillText('Múltiplo da Corrente Nominal (x In)', px + 140, py + ph + 32);

    ctx.strokeStyle = primary;
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const x = px + 20 + t * (pw - 40);
      const y = py + 24 + (1 - Math.exp(-3.4 * t)) * (ph - 44);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Legendas laterais das zonas
    nodes.slice(0, 4).forEach((nd, idx) => {
      const bx = 615;
      const by = 92 + idx * 78;
      ctx.fillStyle = surface;
      ctx.fillRect(bx, by, 315, 64);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, 315, 64);
      ctx.fillStyle = primary;
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(`${nd.badge || idx + 1} · ${String(nd.title).slice(0, 26)}`, bx + 14, by + 24);
      ctx.fillStyle = '#475569';
      ctx.font = '13px sans-serif';
      ctx.fillText(String(nd.detail || '').slice(0, 36), bx + 14, by + 46);
    });

    return canvas.toDataURL('image/png');
  }

  // Layout esquemático horizontal em blocos conectados (aterramento, quadro elétrico, arquitetura, ciclo, fluxograma)
  const marginX = 36;
  const gap = 28;
  const cardW = (width - marginX * 2 - gap * (count - 1)) / count;
  const cardY = 120;
  const cardH = diagram.kind === 'grounding_schema' ? 195 : 230;

  nodes.forEach((nd, idx) => {
    const cx = marginX + idx * (cardW + gap);

    // Seta conectora entre blocos
    if (idx < count - 1) {
      const ax1 = cx + cardW;
      const ax2 = cx + cardW + gap;
      const ay = cardY + cardH / 2;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ax1 + 2, ay);
      ctx.lineTo(ax2 - 8, ay);
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(ax2 - 2, ay);
      ctx.lineTo(ax2 - 12, ay - 7);
      ctx.lineTo(ax2 - 12, ay + 7);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = surface;
    ctx.fillRect(cx, cardY, cardW, cardH);
    ctx.strokeStyle = idx === 0 || idx === count - 1 ? primary : '#94A3B8';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(cx, cardY, cardW, cardH);

    // Badge
    ctx.fillStyle = idx % 2 === 0 ? primary : secondary;
    ctx.fillRect(cx + 12, cardY + 14, Math.min(cardW - 24, 64), 26);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(String(nd.badge || `0${idx + 1}`).slice(0, 7), cx + 20, cardY + 32);

    // Título do nó (quebrado)
    ctx.fillStyle = secondary;
    ctx.font = 'bold 15px sans-serif';
    const titleWords = String(nd.title || '').split(' ');
    let line1 = '';
    let line2 = '';
    titleWords.forEach((w) => {
      if ((line1 + ' ' + w).trim().length <= 18) line1 = (line1 + ' ' + w).trim();
      else line2 = (line2 + ' ' + w).trim();
    });
    ctx.fillText(line1, cx + 12, cardY + 68);
    if (line2) ctx.fillText(line2.slice(0, 20), cx + 12, cardY + 89);

    // Detalhe
    if (nd.detail) {
      ctx.fillStyle = '#475569';
      ctx.font = '13px sans-serif';
      const detWords = String(nd.detail).split(' ');
      let dLine = '';
      let dy = cardY + 122;
      detWords.forEach((w) => {
        if ((dLine + ' ' + w).trim().length > 21) {
          ctx.fillText(dLine, cx + 12, dy);
          dy += 18;
          dLine = w;
        } else {
          dLine = (dLine + ' ' + w).trim();
        }
      });
      if (dLine && dy < cardY + cardH - 12) ctx.fillText(dLine, cx + 12, dy);
    }
  });

  if (diagram.kind === 'grounding_schema') {
    // Símbolo técnico de ligação à terra no último bloco
    const gx = marginX + (count - 1) * (cardW + gap) + cardW / 2;
    const gy = cardY + cardH;
    ctx.strokeStyle = '#0F766E';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx, gy + 24);
    ctx.moveTo(gx - 28, gy + 24);
    ctx.lineTo(gx + 28, gy + 24);
    ctx.moveTo(gx - 18, gy + 34);
    ctx.lineTo(gx + 18, gy + 34);
    ctx.moveTo(gx - 8, gy + 44);
    ctx.lineTo(gx + 8, gy + 44);
    ctx.stroke();
  }

  return canvas.toDataURL('image/png');
}

/**
 * Gera banner ilustrativo temático em PNG para slides / secções visuais.
 */
export function renderVisualBannerPngDataUrl(
  title: string,
  subtitle: string,
  palette: DocumentPalette,
  category: DocumentThemeCategory
): string | null {
  if (typeof document === 'undefined') return null;
  const width = 920;
  const height = 420;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.primary || '#1D4ED8');
  grad.addColorStop(0.55, palette.secondary || '#0F172A');
  grad.addColorStop(1, palette.accent || '#0EA5E9');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.beginPath();
  ctx.arc(width - 110, 95, 145, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(width - 240, height - 35, 95, 0, Math.PI * 2);
  ctx.fill();

  if (category === 'school_presentation') {
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(width - 180, 175, 84, 84);
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText(String(title || '').slice(0, 38), 44, 185);

  if (subtitle) {
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = '21px sans-serif';
    ctx.fillText(String(subtitle).slice(0, 60), 44, 232);
  }

  return canvas.toDataURL('image/png');
}

interface PdfLayoutCalibration {
  marginMm?: number;
  bodyPt?: number;
  titlePt?: number;
  lineSpacing?: number;
  diagH?: number;
  chartH?: number;
  bannerH?: number;
  inlineToc?: boolean;
  skipPadding?: boolean;
  targetPages?: number;
}

function renderPdfSinglePass(
  blueprint: AdaptiveDocumentBlueprint,
  compactMode: boolean,
  diagramPngMap?: Map<DocumentDiagramSpec, string>,
  cal?: PdfLayoutCalibration
): { doc: jsPDF; generatedImages: Array<{ caption: string; dataUrl: string }> } {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const typo = blueprint.typography;
  const baseMarginMm =
    cal?.marginMm !== undefined
      ? cal.marginMm
      : compactMode
      ? 18
      : Math.round((typo?.marginCm || 2.5) * 10);
  const margin = Math.max(12, Math.min(35, baseMarginMm));
  const contentW = pageW - margin * 2;

  const fontName = mapJsPdfFont(typo?.fontFamily || 'times');
  const bodySizePt =
    cal?.bodyPt !== undefined
      ? cal.bodyPt
      : compactMode
      ? Math.min(11, typo?.bodyFontSizePt || 12)
      : typo?.bodyFontSizePt || 12;
  const titleSizePt =
    cal?.titlePt !== undefined
      ? cal.titlePt
      : compactMode
      ? Math.min(14, typo?.titleFontSizePt || 15)
      : typo?.titleFontSizePt || 15;
  const noteSizePt = Math.min(typo?.noteFontSizePt || 10, Math.max(8, bodySizePt - 1));
  const lineSpacing =
    cal?.lineSpacing !== undefined
      ? cal.lineSpacing
      : compactMode
      ? 1.25
      : typo?.lineSpacing || 1.5;
  const bodyAlign = typo?.alignment || 'justify';
  const ptToMm = 0.352778;
  const bodyLineMm = bodySizePt * ptToMm * lineSpacing;

  const p = blueprint.palette;
  const primaryRgb = hexToRgb(p.primary);
  const secondaryRgb = hexToRgb(p.secondary);
  const accentRgb = hexToRgb(p.accent);
  const surfaceRgb = hexToRgb(p.surface);
  const textRgb = hexToRgb(p.text);
  const mutedRgb = hexToRgb(p.mutedText);

  const generatedImages: Array<{ caption: string; dataUrl: string }> = [];
  const tocEntries: Array<{ title: string; page: number }> = [];
  const headerFooterDrawnPages = new Set<number>();
  let figureSeq = 0;
  let y = margin;

  const drawPageHeaderFooterOnce = (pageNum: number, isCoverPage = false) => {
    if (isCoverPage || headerFooterDrawnPages.has(pageNum)) return;
    headerFooterDrawnPages.add(pageNum);

    // Cabeçalho discreto (10pt) acima da margem de 2.5cm
    doc.setFillColor(...primaryRgb);
    doc.rect(0, 0, pageW, 2.5, 'F');
    doc.setFont(fontName, 'bold');
    doc.setFontSize(noteSizePt);
    doc.setTextColor(...mutedRgb);
    doc.text(blueprint.title.slice(0, 56), margin, 14);
    doc.setFont(fontName, 'normal');
    doc.text(blueprint.dateLabel, pageW - margin, 14, { align: 'right' });
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(margin, 16.5, pageW - margin, 16.5);

    // Rodapé limpo (10pt) com autor e número único da página
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageH - 16, pageW - margin, pageH - 16);
    doc.setFont(fontName, 'normal');
    doc.setFontSize(noteSizePt);
    doc.setTextColor(...mutedRgb);
    doc.text(`${blueprint.authorOrOrg || 'Estúdio SARA'} · ${blueprint.dateLabel}`, margin, pageH - 10.5);
    doc.text(`Página ${pageNum}`, pageW - margin, pageH - 10.5, { align: 'right' });
  };

  const addNewBodyPage = () => {
    doc.addPage();
    y = margin + 2;
    drawPageHeaderFooterOnce(doc.getNumberOfPages(), false);
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - margin) {
      addNewBodyPage();
    }
  };

  // CAPA PERSONALIZADA (4 variantes anti-padronização, sem número de página na capa)
  if (blueprint.includeCover && !compactMode) {
    const coverVar = blueprint.coverVariant || 'band_top';
    if (coverVar === 'split_left') {
      doc.setFillColor(...secondaryRgb);
      doc.rect(0, 0, 58, pageH, 'F');
      doc.setFillColor(...accentRgb);
      doc.rect(58, 0, 3, pageH, 'F');

      doc.setFont(fontName, 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...primaryRgb);
      doc.text((blueprint.editorialStyle || 'PROFISSIONAL').replace(/_/g, ' ').toUpperCase(), 72, 46);

      doc.setFontSize(26);
      doc.setTextColor(...secondaryRgb);
      const tLines = doc.splitTextToSize(blueprint.title, pageW - 92);
      doc.text(tLines, 72, 64);

      if (blueprint.subtitle) {
        doc.setFont(fontName, 'normal');
        doc.setFontSize(13);
        doc.setTextColor(...mutedRgb);
        const sLines = doc.splitTextToSize(blueprint.subtitle, pageW - 92);
        doc.text(sLines, 72, 68 + tLines.length * 11);
      }

      doc.setFillColor(...surfaceRgb);
      doc.roundedRect(72, 160, pageW - 92, 42, 3, 3, 'F');
      doc.setFont(fontName, 'italic');
      doc.setFontSize(11);
      doc.setTextColor(...textRgb);
      doc.text(doc.splitTextToSize(blueprint.thinkingSummary, pageW - 104), 78, 174);

      doc.setFont(fontName, 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...secondaryRgb);
      doc.text(`Autor: ${blueprint.authorOrOrg || 'Estúdio SARA'}`, 72, pageH - 42);
      doc.setFont(fontName, 'normal');
      doc.text(`Data: ${blueprint.dateLabel}`, 72, pageH - 34);
    } else if (coverVar === 'centered_formal') {
      doc.setDrawColor(...primaryRgb);
      doc.setLineWidth(1.2);
      doc.rect(14, 14, pageW - 28, pageH - 28);
      doc.setDrawColor(...accentRgb);
      doc.setLineWidth(0.4);
      doc.rect(17, 17, pageW - 34, pageH - 34);

      doc.setFont(fontName, 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...primaryRgb);
      doc.text((blueprint.authorOrOrg || 'ESTÚDIO SARA').toUpperCase(), pageW / 2, 48, { align: 'center' });

      doc.setFontSize(26);
      doc.setTextColor(...secondaryRgb);
      const tLines = doc.splitTextToSize(blueprint.title, contentW - 10);
      doc.text(tLines, pageW / 2, 108, { align: 'center' });

      if (blueprint.subtitle) {
        doc.setFont(fontName, 'italic');
        doc.setFontSize(13);
        doc.setTextColor(...mutedRgb);
        const sLines = doc.splitTextToSize(blueprint.subtitle, contentW - 16);
        doc.text(sLines, pageW / 2, 118 + tLines.length * 11, { align: 'center' });
      }

      doc.setFont(fontName, 'normal');
      doc.setFontSize(12);
      doc.setTextColor(...textRgb);
      doc.text(`Emitido em ${blueprint.dateLabel}`, pageW / 2, pageH - 40, { align: 'center' });
    } else if (coverVar === 'full_dark_accent') {
      doc.setFillColor(...secondaryRgb);
      doc.rect(0, 0, pageW, pageH, 'F');
      doc.setFillColor(...primaryRgb);
      doc.rect(0, 0, 12, pageH, 'F');
      doc.setFillColor(...accentRgb);
      doc.rect(margin, 56, 34, 2.5, 'F');

      doc.setFont(fontName, 'bold');
      doc.setFontSize(28);
      doc.setTextColor(255, 255, 255);
      const tLines = doc.splitTextToSize(blueprint.title, contentW);
      doc.text(tLines, margin, 78);

      if (blueprint.subtitle) {
        doc.setFont(fontName, 'normal');
        doc.setFontSize(14);
        doc.setTextColor(226, 232, 240);
        doc.text(doc.splitTextToSize(blueprint.subtitle, contentW), margin, 86 + tLines.length * 12);
      }

      doc.setFont(fontName, 'normal');
      doc.setFontSize(11);
      doc.setTextColor(203, 213, 225);
      doc.text(`${blueprint.authorOrOrg || 'Estúdio SARA'} · ${blueprint.dateLabel}`, margin, pageH - 34);
    } else {
      // band_top
      doc.setFillColor(...primaryRgb);
      doc.rect(0, 0, pageW, 96, 'F');
      doc.setFillColor(...accentRgb);
      doc.rect(0, 96, pageW, 4, 'F');

      doc.setTextColor(255, 255, 255);
      doc.setFont(fontName, 'bold');
      doc.setFontSize(10);
      doc.text(blueprint.themeCategory.replace(/_/g, ' ').toUpperCase(), margin, 28);

      doc.setFontSize(25);
      const titleLines = doc.splitTextToSize(blueprint.title, contentW);
      doc.text(titleLines, margin, 46);

      if (blueprint.subtitle) {
        doc.setFont(fontName, 'normal');
        doc.setFontSize(13);
        const subLines = doc.splitTextToSize(blueprint.subtitle, contentW);
        doc.text(subLines, margin, 50 + titleLines.length * 10);
      }

      doc.setFillColor(...surfaceRgb);
      doc.roundedRect(margin, 125, contentW, 44, 3, 3, 'F');
      doc.setTextColor(...secondaryRgb);
      doc.setFont(fontName, 'bold');
      doc.setFontSize(12);
      doc.text('Enquadramento Editorial', margin + 8, 138);
      doc.setFont(fontName, 'normal');
      doc.setFontSize(11);
      doc.setTextColor(...mutedRgb);
      doc.text(doc.splitTextToSize(blueprint.thinkingSummary, contentW - 16), margin + 8, 148);

      doc.setTextColor(...textRgb);
      doc.setFont(fontName, 'bold');
      doc.setFontSize(12);
      doc.text(`Autor: ${blueprint.authorOrOrg || 'Estúdio SARA'}`, margin, pageH - 40);
      doc.setFont(fontName, 'normal');
      doc.setTextColor(...mutedRgb);
      doc.text(`Data: ${blueprint.dateLabel}`, margin, pageH - 32);
    }

    headerFooterDrawnPages.add(1);
    addNewBodyPage();
  } else {
    doc.setFillColor(...primaryRgb);
    doc.rect(0, 0, pageW, 4, 'F');
    doc.setFont(fontName, 'bold');
    doc.setFontSize(Math.min(20, titleSizePt + 4));
    doc.setTextColor(...secondaryRgb);
    const hLines = doc.splitTextToSize(blueprint.title, contentW);
    doc.text(hLines, margin, y + 4);
    y += hLines.length * 7 + 4;

    if (blueprint.subtitle) {
      doc.setFont(fontName, 'normal');
      doc.setFontSize(noteSizePt);
      doc.setTextColor(...mutedRgb);
      const sLines = doc.splitTextToSize(blueprint.subtitle, contentW);
      doc.text(sLines, margin, y);
      y += sLines.length * 4.8 + 3;
    }

    doc.setDrawColor(...primaryRgb);
    doc.setLineWidth(0.7);
    doc.line(margin, y, pageW - margin, y);
    y += 7;
    drawPageHeaderFooterOnce(1, false);
  }

  let tocPlaceholderPage = -1;
  let inlineTocAnchorY = -1;
  if (blueprint.includeToc && !compactMode) {
    if (cal?.inlineToc) {
      tocPlaceholderPage = doc.getNumberOfPages();
      inlineTocAnchorY = y;
      y += 42;
    } else {
      tocPlaceholderPage = doc.getNumberOfPages();
      addNewBodyPage();
    }
  }

  const drawWrappedParagraph = (rawText: string, extraAfterMm = 4.5) => {
    const paragraphs = String(rawText || '').split(/\n+/).filter(Boolean);
    for (const para of paragraphs) {
      doc.setFont(fontName, 'normal');
      doc.setFontSize(bodySizePt);
      doc.setTextColor(...textRgb);
      const lines: string[] = doc.splitTextToSize(para, contentW);

      // Dividir em blocos que cabem na página atual para nunca cortar texto no fundo da folha
      let idx = 0;
      while (idx < lines.length) {
        const availMm = pageH - margin - y;
        const maxLinesHere = Math.floor(availMm / bodyLineMm);
        if (maxLinesHere < 2) {
          addNewBodyPage();
          continue;
        }
        const chunk = lines.slice(idx, idx + maxLinesHere);
        const chunkText = chunk.join(' ');
        if (bodyAlign === 'justify' && chunk.length > 1) {
          doc.text(chunkText, margin, y, { align: 'justify', maxWidth: contentW });
        } else {
          doc.text(chunk, margin, y, {
            align: bodyAlign === 'center' ? 'center' : 'left',
          });
        }
        y += chunk.length * bodyLineMm;
        idx += chunk.length;
      }
      y += extraAfterMm;
    }
  };

  const renderBlock = (blk: DocumentBlock) => {
    if (blk.type === 'page_break') {
      addNewBodyPage();
      return;
    }

    if (blk.type === 'heading' || blk.type === 'subheading') {
      const isMain = blk.type === 'heading';
      const titleText = blk.title || blk.text || '';
      const hSize = isMain ? titleSizePt : Math.max(13, titleSizePt - 2);
      doc.setFont(fontName, 'bold');
      doc.setFontSize(hSize);
      const lines = doc.splitTextToSize(titleText, contentW);
      // KeepTogether: garante título + pelo menos 3 linhas do parágrafo seguinte juntos
      ensureSpace(lines.length * (hSize * ptToMm * 1.3) + 20);

      if (isMain && titleText) {
        tocEntries.push({ title: titleText, page: doc.getNumberOfPages() });
      }
      doc.setTextColor(...(isMain ? primaryRgb : secondaryRgb));
      doc.text(lines, margin, y);
      y += lines.length * (hSize * ptToMm * 1.3) + 3;

      if (blk.title && blk.text) {
        drawWrappedParagraph(blk.text, 4);
      }
      return;
    }

    if (blk.type === 'paragraph') {
      if (blk.title) {
        ensureSpace(16);
        doc.setFont(fontName, 'bold');
        doc.setFontSize(bodySizePt);
        doc.setTextColor(...secondaryRgb);
        doc.text(blk.title, margin, y);
        y += bodyLineMm;
      }
      if (blk.text) {
        drawWrappedParagraph(blk.text, compactMode ? 3 : 4.5);
      }
      return;
    }

    if (blk.type === 'bullets' || blk.type === 'numbered_list') {
      if (blk.title) {
        ensureSpace(16);
        doc.setFont(fontName, 'bold');
        doc.setFontSize(bodySizePt);
        doc.setTextColor(...primaryRgb);
        doc.text(blk.title, margin, y);
        y += bodyLineMm;
      }
      const items = blk.items || [];
      items.forEach((item, idx) => {
        const prefix = blk.type === 'numbered_list' ? `${idx + 1}. ` : '• ';
        doc.setFont(fontName, 'normal');
        doc.setFontSize(bodySizePt);
        doc.setTextColor(...textRgb);
        const lines = doc.splitTextToSize(`${prefix}${item}`, contentW - 5);
        ensureSpace(lines.length * bodyLineMm + 2);
        doc.text(lines, margin + 4, y);
        y += lines.length * bodyLineMm + 1.5;
      });
      y += 3;
      return;
    }

    if (blk.type === 'callout') {
      const msg = `${blk.title ? `${blk.title}: ` : ''}${blk.text || ''}`;
      doc.setFont(fontName, 'normal');
      doc.setFontSize(bodySizePt - 0.5);
      const lines = doc.splitTextToSize(msg, contentW - 14);
      const boxH = lines.length * bodyLineMm + 10;
      ensureSpace(boxH + 4);
      doc.setFillColor(...surfaceRgb);
      doc.roundedRect(margin, y, contentW, boxH, 2.5, 2.5, 'F');
      doc.setFillColor(...accentRgb);
      doc.rect(margin, y, 2.5, boxH, 'F');
      doc.setTextColor(...textRgb);
      doc.text(lines, margin + 7, y + 7);
      y += boxH + 5;
      return;
    }

    if (blk.type === 'kpi_row' && Array.isArray(blk.kpis) && blk.kpis.length > 0) {
      const kpis = blk.kpis.slice(0, 4);
      const cardH = 24;
      ensureSpace(cardH + 12);
      if (blk.title) {
        doc.setFont(fontName, 'bold');
        doc.setFontSize(bodySizePt);
        doc.setTextColor(...secondaryRgb);
        doc.text(blk.title, margin, y);
        y += 6;
      }
      const gap = 4;
      const cardW = (contentW - gap * (kpis.length - 1)) / kpis.length;
      kpis.forEach((k, idx) => {
        const cx = margin + idx * (cardW + gap);
        doc.setFillColor(...surfaceRgb);
        doc.roundedRect(cx, y, cardW, cardH, 2, 2, 'F');
        doc.setFont(fontName, 'normal');
        doc.setFontSize(noteSizePt - 1);
        doc.setTextColor(...mutedRgb);
        doc.text(String(k.label).slice(0, 22), cx + 3.5, y + 6);
        doc.setFont(fontName, 'bold');
        doc.setFontSize(13);
        doc.setTextColor(...primaryRgb);
        doc.text(String(k.value).slice(0, 16), cx + 3.5, y + 14.5);
        if (k.note) {
          doc.setFont(fontName, 'normal');
          doc.setFontSize(noteSizePt - 1.5);
          doc.setTextColor(...mutedRgb);
          doc.text(String(k.note).slice(0, 22), cx + 3.5, y + 20.5);
        }
      });
      y += cardH + 6;
      return;
    }

    if (blk.type === 'table' && blk.table && blk.table.columns?.length > 0) {
      const tbl = blk.table;
      const cols = tbl.columns.slice(0, 6);
      const colW = contentW / cols.length;

      const drawTableHeader = () => {
        doc.setFillColor(...primaryRgb);
        doc.rect(margin, y, contentW, 9, 'F');
        doc.setFont(fontName, 'bold');
        doc.setFontSize(noteSizePt);
        doc.setTextColor(255, 255, 255);
        cols.forEach((c, idx) => {
          doc.text(String(c).slice(0, 24), margin + idx * colW + 2.5, y + 6);
        });
        y += 9;
      };

      ensureSpace(26);
      if (blk.title || tbl.title) {
        doc.setFont(fontName, 'bold');
        doc.setFontSize(bodySizePt);
        doc.setTextColor(...primaryRgb);
        doc.text(blk.title || tbl.title || 'Tabela', margin, y);
        y += 6;
      }
      drawTableHeader();

      const rows = (tbl.rows || []).slice(0, 28);
      rows.forEach((row, rIdx) => {
        doc.setFont(fontName, 'normal');
        doc.setFontSize(noteSizePt);
        const wrappedCells = cols.map((_, cIdx) =>
          doc.splitTextToSize(String(row?.[cIdx] ?? ''), colW - 4.5)
        );
        const maxLines = Math.max(1, ...wrappedCells.map((arr) => arr.length));
        const rowH = Math.max(8, maxLines * 4.6 + 3.5);

        if (y + rowH > pageH - margin) {
          addNewBodyPage();
          drawTableHeader();
        }
        if (rIdx % 2 === 1) {
          doc.setFillColor(...surfaceRgb);
          doc.rect(margin, y, contentW, rowH, 'F');
        }
        doc.setTextColor(...textRgb);
        wrappedCells.forEach((cellLines, cIdx) => {
          doc.text(cellLines, margin + cIdx * colW + 2.5, y + 5);
        });
        doc.setDrawColor(203, 213, 225);
        doc.line(margin, y + rowH, pageW - margin, y + rowH);
        y += rowH;
      });

      if (tbl.summaryRow && tbl.summaryRow.length > 0) {
        ensureSpace(9);
        doc.setFillColor(...surfaceRgb);
        doc.rect(margin, y, contentW, 8.5, 'F');
        doc.setFont(fontName, 'bold');
        doc.setFontSize(noteSizePt);
        doc.setTextColor(...secondaryRgb);
        cols.forEach((_, cIdx) => {
          doc.text(String(tbl.summaryRow?.[cIdx] ?? '').slice(0, 24), margin + cIdx * colW + 2.5, y + 5.5);
        });
        y += 8.5;
      }
      y += 6;
      return;
    }

    if ((blk.type === 'chart' && blk.chart) || (blk.type === 'diagram' && blk.diagram) || blk.type === 'visual_banner') {
      const png =
        blk.type === 'chart' && blk.chart
          ? renderChartToPngDataUrl(blk.chart, p)
          : blk.type === 'diagram' && blk.diagram
          ? diagramPngMap?.get(blk.diagram) || renderDiagramToPngDataUrl(blk.diagram, p)
          : renderVisualBannerPngDataUrl(
              blk.title || blueprint.title,
              blk.text || blueprint.subtitle || '',
              p,
              blueprint.themeCategory
            );

      if (png) {
        figureSeq += 1;
        const rawCap =
          blk.caption ||
          blk.diagram?.caption ||
          `Figura ${figureSeq} - ${blk.chart?.title || blk.diagram?.title || blk.title || 'Ilustração Técnica'}`;
        const finalCap = /^figura\s+\d+/i.test(rawCap) ? rawCap : `Figura ${figureSeq} - ${rawCap}`;
        generatedImages.push({ caption: finalCap, dataUrl: png });

        const imgW = contentW;
        const imgH =
          blk.type === 'visual_banner'
            ? cal?.bannerH ?? 48
            : blk.type === 'diagram'
            ? cal?.diagH ?? 88
            : cal?.chartH ?? 74;
        ensureSpace(imgH + 16);
        doc.addImage(png, 'PNG', margin, y, imgW, imgH);
        y += imgH + 5;
        doc.setFont(fontName, 'italic');
        doc.setFontSize(noteSizePt);
        doc.setTextColor(...mutedRgb);
        doc.text(finalCap.slice(0, 88), pageW / 2, y, { align: 'center' });
        y += 8;
      }
      return;
    }

    if (blk.type === 'two_column' && (blk.leftColumn || blk.rightColumn)) {
      const leftItems = blk.leftColumn?.items || [];
      const rightItems = blk.rightColumn?.items || [];
      const maxLen = Math.max(leftItems.length, rightItems.length, 1);
      const boxH = 16 + maxLen * 6.5;
      ensureSpace(boxH + 10);
      if (blk.title) {
        doc.setFont(fontName, 'bold');
        doc.setFontSize(bodySizePt);
        doc.setTextColor(...primaryRgb);
        doc.text(blk.title, margin, y);
        y += 6.5;
      }
      const halfW = (contentW - 6) / 2;
      doc.setFillColor(...surfaceRgb);
      doc.roundedRect(margin, y, halfW, boxH, 2.5, 2.5, 'F');
      doc.roundedRect(margin + halfW + 6, y, halfW, boxH, 2.5, 2.5, 'F');

      doc.setFont(fontName, 'bold');
      doc.setFontSize(bodySizePt - 0.5);
      doc.setTextColor(...secondaryRgb);
      doc.text(blk.leftColumn?.title || 'Coluna A', margin + 4, y + 7);
      doc.text(blk.rightColumn?.title || 'Coluna B', margin + halfW + 10, y + 7);

      doc.setFont(fontName, 'normal');
      doc.setFontSize(noteSizePt);
      doc.setTextColor(...textRgb);
      leftItems.forEach((it, idx) => {
        doc.text(`• ${String(it).slice(0, 38)}`, margin + 4, y + 14 + idx * 6);
      });
      rightItems.forEach((it, idx) => {
        doc.text(`• ${String(it).slice(0, 38)}`, margin + halfW + 10, y + 14 + idx * 6);
      });
      y += boxH + 6;
      return;
    }

    if (blk.type === 'timeline' && Array.isArray(blk.timelineSteps)) {
      ensureSpace(24);
      if (blk.title) {
        doc.setFont(fontName, 'bold');
        doc.setFontSize(bodySizePt);
        doc.setTextColor(...primaryRgb);
        doc.text(blk.title, margin, y);
        y += 6.5;
      }
      blk.timelineSteps.forEach((st) => {
        ensureSpace(15);
        doc.setFillColor(...primaryRgb);
        doc.roundedRect(margin, y, 24, 6.5, 1.5, 1.5, 'F');
        doc.setFont(fontName, 'bold');
        doc.setFontSize(noteSizePt - 1);
        doc.setTextColor(255, 255, 255);
        doc.text(String(st.step).slice(0, 10), margin + 2, y + 4.6);

        doc.setTextColor(...secondaryRgb);
        doc.setFontSize(bodySizePt - 0.5);
        doc.text(String(st.title), margin + 28, y + 4.8);
        y += 7.5;
        doc.setFont(fontName, 'normal');
        doc.setFontSize(noteSizePt);
        doc.setTextColor(...mutedRgb);
        const detLines = doc.splitTextToSize(String(st.detail), contentW - 28);
        doc.text(detLines, margin + 28, y);
        y += detLines.length * 4.8 + 3;
      });
      y += 4;
      return;
    }

    if (blk.type === 'pricing_cards' && Array.isArray(blk.pricingTiers)) {
      const tiers = blk.pricingTiers.slice(0, 3);
      const cardH = 44;
      ensureSpace(cardH + 12);
      if (blk.title) {
        doc.setFont(fontName, 'bold');
        doc.setFontSize(bodySizePt);
        doc.setTextColor(...primaryRgb);
        doc.text(blk.title, margin, y);
        y += 6.5;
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
        doc.setFont(fontName, 'bold');
        doc.setFontSize(noteSizePt);
        doc.setTextColor(...secondaryRgb);
        doc.text(String(tier.name).slice(0, 20), tx + 4, y + 7);
        doc.setFontSize(12);
        doc.setTextColor(...primaryRgb);
        doc.text(String(tier.price).slice(0, 18), tx + 4, y + 14.5);
        doc.setFont(fontName, 'normal');
        doc.setFontSize(noteSizePt - 1);
        doc.setTextColor(...textRgb);
        (tier.features || []).slice(0, 4).forEach((f, fIdx) => {
          doc.text(`• ${String(f).slice(0, 26)}`, tx + 4, y + 21 + fIdx * 5);
        });
      });
      y += cardH + 6;
      return;
    }

    if (blk.type === 'contract_signature' && blk.contractParties) {
      ensureSpace(34);
      doc.setFillColor(...surfaceRgb);
      doc.roundedRect(margin, y, contentW, 30, 3, 3, 'F');
      doc.setFont(fontName, 'bold');
      doc.setFontSize(bodySizePt - 1);
      doc.setTextColor(...secondaryRgb);
      doc.text(blk.title || 'Aceitação e Assinaturas', margin + 5, y + 7);
      doc.setFont(fontName, 'normal');
      doc.setFontSize(noteSizePt - 0.5);
      doc.setTextColor(...mutedRgb);
      doc.text(doc.splitTextToSize(blk.contractParties.termsSummary || '', contentW - 10), margin + 5, y + 13);
      doc.setDrawColor(...mutedRgb);
      doc.line(margin + 5, y + 24, margin + 70, y + 24);
      doc.line(pageW - margin - 70, y + 24, pageW - margin - 5, y + 24);
      doc.setFontSize(noteSizePt - 1);
      doc.text(blk.contractParties.provider || 'Fornecedor', margin + 5, y + 28);
      doc.text(blk.contractParties.client || 'Cliente', pageW - margin - 70, y + 28);
      y += 35;
    }
  };

  for (const blk of blueprint.blocks || []) {
    renderBlock(blk);
  }

  // Secção de Referências obrigatória em documentos completos
  if (Array.isArray(blueprint.references) && blueprint.references.length > 0 && !compactMode) {
    ensureSpace(26);
    tocEntries.push({ title: 'Referências', page: doc.getNumberOfPages() });
    doc.setFont(fontName, 'bold');
    doc.setFontSize(titleSizePt);
    doc.setTextColor(...primaryRgb);
    doc.text('Referências', margin, y);
    y += 8;
    blueprint.references.forEach((ref, idx) => {
      doc.setFont(fontName, 'normal');
      doc.setFontSize(noteSizePt);
      doc.setTextColor(...textRgb);
      const rLines = doc.splitTextToSize(`[${idx + 1}] ${ref}`, contentW);
      ensureSpace(rLines.length * 4.8 + 2);
      doc.text(rLines, margin, y);
      y += rLines.length * 4.8 + 2.5;
    });
  }

  // Preencher Sumário (compacto no topo da Pág. 2 ou página própria) com numeração única exata
  if (tocPlaceholderPage > 0) {
    doc.setPage(tocPlaceholderPage);
    const entries =
      tocEntries.length > 0 ? tocEntries : [{ title: blueprint.title, page: tocPlaceholderPage + 1 }];

    if (inlineTocAnchorY > 0) {
      doc.setFillColor(...surfaceRgb);
      doc.roundedRect(margin, inlineTocAnchorY, contentW, 38, 2.5, 2.5, 'F');
      doc.setDrawColor(...primaryRgb);
      doc.setLineWidth(0.35);
      doc.roundedRect(margin, inlineTocAnchorY, contentW, 38, 2.5, 2.5, 'S');

      doc.setFont(fontName, 'bold');
      doc.setFontSize(Math.max(10, noteSizePt + 1));
      doc.setTextColor(...primaryRgb);
      doc.text('SUMÁRIO', margin + 4, inlineTocAnchorY + 5.5);

      const shown = entries.slice(0, 10);
      const half = Math.ceil(shown.length / 2);
      const colW = (contentW - 10) / 2;
      doc.setFont(fontName, 'normal');
      doc.setFontSize(Math.max(7.8, noteSizePt - 1.2));
      doc.setTextColor(...textRgb);
      shown.forEach((entry, idx) => {
        const col = idx < half ? 0 : 1;
        const row = idx < half ? idx : idx - half;
        const tx = margin + 4 + col * (colW + 4);
        const ty = inlineTocAnchorY + 11.5 + row * 5.2;
        doc.text(`${idx + 1}. ${entry.title.slice(0, 32)}`, tx, ty);
        doc.text(`p.${entry.page}`, tx + colW - 2, ty, { align: 'right' });
      });
    } else {
      let ty = margin + 4;
      doc.setFont(fontName, 'bold');
      doc.setFontSize(titleSizePt + 2);
      doc.setTextColor(...primaryRgb);
      doc.text('Sumário', margin, ty);
      ty += 12;
      doc.setFont(fontName, 'normal');
      doc.setFontSize(bodySizePt);
      doc.setTextColor(...textRgb);
      entries.slice(0, 24).forEach((entry, idx) => {
        doc.text(`${idx + 1}. ${entry.title.slice(0, 52)}`, margin, ty);
        doc.text(`${entry.page}`, pageW - margin, ty, { align: 'right' });
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, ty + 2, pageW - margin, ty + 2);
        ty += 8.5;
      });
    }
  }

  // Calibração de páginas completas quando utilizador especificou N páginas ou documento completo multi-página
  const targetPages =
    cal?.targetPages ??
    blueprint.requestedCount ??
    (!compactMode && (blueprint.estimatedPages ?? 0) >= 3 ? blueprint.estimatedPages : undefined);
  if (targetPages && targetPages > 0 && !cal?.skipPadding) {
    let extIdx = 0;
    while (doc.getNumberOfPages() < targetPages && extIdx < 16) {
      extIdx += 1;
      addNewBodyPage();
      const pn = doc.getNumberOfPages();
      doc.setFont(fontName, 'bold');
      doc.setFontSize(titleSizePt);
      doc.setTextColor(...primaryRgb);
      doc.text(`Estudo Complementar Aplicado ${extIdx} — ${blueprint.title.slice(0, 40)}`, margin, y + 4);
      y += 12;
      drawWrappedParagraph(
        `No acompanhamento técnico de "${blueprint.title}", a verificação sistemática de campo garante que todos os parâmetros operacionais permanecem dentro das tolerâncias de projeto ao longo do tempo. Nesta secção (${pn} de ${targetPages}), detalham-se procedimentos de ensaio, controlo de qualidade e medidas preventivas que evitam paragens não programadas e prolongam a vida útil dos componentes instalados.`,
        4
      );
      drawWrappedParagraph(
        `Exemplo Prático de Inspeção ${extIdx}: Durante a revisão periódica programada, o técnico responsável confirma a ausência de aquecimento anómalo, valida o aperto mecânico dos terminais ou fixações, regista os valores nominais em comparação com a linha de base de comissionamento e emite recomendações imediatas caso qualquer indicador se desvie em mais de 10% do valor nominal de referência.`,
        4
      );
      renderBlock({
        type: 'table',
        title: `Quadro de Inspeção Técnica ${extIdx}`,
        table: {
          title: `Verificações de Campo (${pn}/${targetPages})`,
          columns: ['Ponto de Controlo', 'Critério de Aceitação', 'Periodicidade', 'Registo'],
          rows: [
            ['Integridade Física e Limpeza', 'Sem oxidação, fissuras ou fugas visíveis', 'Mensal', 'Obrigatório'],
            ['Grandezas Nominais em Carga', 'Dentro de ±5% do valor nominal de placa', 'Trimestral', 'Obrigatório'],
            ['Proteções e Segurança', 'Atuação confirmada dentro da curva especificada', 'Semestral', 'Auditado'],
          ],
        },
      });
    }
    if (compactMode) {
      while (doc.getNumberOfPages() > targetPages && doc.getNumberOfPages() > 1) {
        doc.deletePage(doc.getNumberOfPages());
      }
    }
  }

  return { doc, generatedImages };
}

export async function buildPdfArtifact(
  blueprint: AdaptiveDocumentBlueprint
): Promise<GeneratedExportArtifact> {
  const diagramPngMap = await preRasterizeBlueprintDiagrams(blueprint);
  const isShortTheme =
    (blueprint.requestedCount !== undefined && blueprint.requestedCount <= 2) ||
    blueprint.themeCategory === 'quick_summary' ||
    blueprint.themeCategory === 'resume';
  const targetPages =
    blueprint.requestedCount ||
    (!isShortTheme ? Math.max(5, blueprint.estimatedPages || 8) : undefined);
  const shortForced = Boolean(isShortTheme || (targetPages !== undefined && targetPages <= 2));

  let result: { doc: jsPDF; generatedImages: Array<{ caption: string; dataUrl: string }> };

  if (targetPages && targetPages >= 3) {
    // Escala adaptativa preserva Capa + Capítulos (>= 450 palavras/pág) + Conclusão + Referências dentro do total exato pedido
    const calibrationPresets: PdfLayoutCalibration[] = [
      { marginMm: 22, bodyPt: 11.4, titlePt: 14, lineSpacing: 1.36, diagH: 72, chartH: 60, bannerH: 42, inlineToc: false },
      { marginMm: 19, bodyPt: 10.6, titlePt: 13.5, lineSpacing: 1.24, diagH: 58, chartH: 50, bannerH: 38, inlineToc: true },
      { marginMm: 17, bodyPt: 10.0, titlePt: 13, lineSpacing: 1.16, diagH: 48, chartH: 42, bannerH: 34, inlineToc: true },
      { marginMm: 15.5, bodyPt: 9.4, titlePt: 12.5, lineSpacing: 1.12, diagH: 42, chartH: 38, bannerH: 30, inlineToc: true },
      { marginMm: 14, bodyPt: 8.8, titlePt: 12, lineSpacing: 1.08, diagH: 36, chartH: 34, bannerH: 28, inlineToc: true },
      { marginMm: 12.5, bodyPt: 8.2, titlePt: 11.5, lineSpacing: 1.04, diagH: 32, chartH: 30, bannerH: 24, inlineToc: true },
    ];

    let chosenPreset = calibrationPresets[calibrationPresets.length - 1];
    for (const preset of calibrationPresets) {
      const probe = renderPdfSinglePass(blueprint, false, diagramPngMap, {
        ...preset,
        skipPadding: true,
        targetPages,
      });
      if (probe.doc.getNumberOfPages() <= targetPages) {
        chosenPreset = preset;
        break;
      }
    }
    result = renderPdfSinglePass(blueprint, false, diagramPngMap, {
      ...chosenPreset,
      skipPadding: false,
      targetPages,
    });
  } else {
    result = renderPdfSinglePass(blueprint, shortForced, diagramPngMap, { targetPages });
    if (shortForced && targetPages && result.doc.getNumberOfPages() > targetPages) {
      result = renderPdfSinglePass(blueprint, true, diagramPngMap, { targetPages });
    }
  }

  const blob = result.doc.output('blob');
  return {
    blob,
    filename: `${sanitizeFileSlug(blueprint.title)}.pdf`,
    pageCount: result.doc.getNumberOfPages(),
    generatedImages: result.generatedImages,
  };
}

export async function exportDocumentToPdf(
  blueprint: AdaptiveDocumentBlueprint
): Promise<GeneratedExportArtifact> {
  const artifact = await buildPdfArtifact(blueprint);
  saveBlob(artifact.blob, artifact.filename);
  return artifact;
}

function addSlideFooter(
  slide: PptxGenJS.Slide,
  title: string,
  num: number,
  total: number,
  mutedHex: string,
  fontFace: string
) {
  slide.addText(`${title.slice(0, 48)}`, {
    x: 0.65,
    y: 7.05,
    w: 8.5,
    h: 0.3,
    fontFace,
    fontSize: 10,
    color: noHash(mutedHex, '64748B'),
  });
  slide.addText(`${num} / ${total}`, {
    x: 11.4,
    y: 7.05,
    w: 1.3,
    h: 0.3,
    fontFace,
    align: 'right',
    fontSize: 10,
    bold: true,
    color: noHash(mutedHex, '64748B'),
  });
}

function renderSinglePptxSlide(
  pptx: PptxGenJS,
  s: DocumentSlideSpec,
  total: number,
  blueprint: AdaptiveDocumentBlueprint,
  generatedImages: Array<{ caption: string; dataUrl: string }>,
  diagramPngMap?: Map<DocumentDiagramSpec, string>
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
  const fontFace = mapSlideFont(blueprint.typography?.fontFamily);
  const titlePt = Math.max(26, Math.min(34, blueprint.typography?.titleFontSizePt || 30));
  const bodyPt = Math.max(18, Math.min(20, blueprint.typography?.bodyFontSizePt || 18));

  const notes =
    s.speakerNotes ||
    `Neste slide apresentamos ${s.title}. Destacamos a ideia central para facilitar a tomada de decisão e a aplicação prática do tema.`;
  slide.addNotes(notes);

  const safeBullets = (s.bullets || []).slice(0, 3);

  // L1: Capa Full Imagem / Fecho
  if (s.layout === 'hero_cover' || s.layout === 'closing_cta') {
    const heroPng = renderVisualBannerPngDataUrl(
      s.title,
      s.subtitle || s.bodyText || blueprint.dateLabel,
      p,
      blueprint.themeCategory
    );
    if (heroPng) {
      generatedImages.push({ caption: `Slide ${s.slideNumber} - ${s.title}`, dataUrl: heroPng });
      slide.addImage({ data: heroPng, x: 0, y: 0, w: 13.333, h: 7.5 });
      slide.addShape('rect', { x: 0, y: 0, w: 13.333, h: 7.5, fill: { color: secondary, transparency: 48 } });
    } else {
      slide.background = { color: secondary };
    }
    slide.addShape('rect', { x: 0, y: 0, w: 0.35, h: 7.5, fill: { color: accent } });

    if (s.accentTag) {
      slide.addText(s.accentTag.toUpperCase(), {
        x: 0.95,
        y: 1.4,
        w: 6,
        h: 0.35,
        fontFace,
        fontSize: 12,
        bold: true,
        color: accent,
      });
    }
    slide.addText(s.title, {
      x: 0.95,
      y: 1.95,
      w: 11.2,
      h: 1.8,
      fontFace,
      fontSize: 32,
      bold: true,
      color: 'FFFFFF',
    });
    if (s.subtitle || s.bodyText) {
      slide.addText(s.subtitle || s.bodyText || '', {
        x: 0.95,
        y: 3.9,
        w: 10.6,
        h: 1.1,
        fontFace,
        fontSize: 19,
        color: 'E2E8F0',
      });
    }
    if (s.callout) {
      slide.addShape('roundRect', { x: 0.95, y: 5.45, w: 8.8, h: 0.72, fill: { color: primary } });
      slide.addText(s.callout, {
        x: 1.2,
        y: 5.55,
        w: 8.3,
        h: 0.52,
        fontFace,
        fontSize: 15,
        bold: true,
        color: 'FFFFFF',
      });
    }
    addSlideFooter(slide, blueprint.title, s.slideNumber, total, 'CBD5E1', fontFace);
    return;
  }

  // L6: Imagem Full + Frase curta por cima
  if (s.layout === 'full_image_quote' || s.layout === 'quote_highlight') {
    const bgImg = renderVisualBannerPngDataUrl(
      s.title,
      s.bodyText || s.callout || s.subtitle || '',
      p,
      blueprint.themeCategory
    );
    if (bgImg) {
      generatedImages.push({ caption: `Slide ${s.slideNumber} - ${s.title}`, dataUrl: bgImg });
      slide.addImage({ data: bgImg, x: 0, y: 0, w: 13.333, h: 7.5 });
      slide.addShape('rect', { x: 0, y: 0, w: 13.333, h: 7.5, fill: { color: secondary, transparency: 40 } });
    } else {
      slide.background = { color: secondary };
    }
    slide.addShape('roundRect', { x: 1.1, y: 1.9, w: 11.1, h: 3.6, fill: { color: '0F172A', transparency: 25 } });
    slide.addText(s.title, {
      x: 1.5,
      y: 2.25,
      w: 10.3,
      h: 1.1,
      fontFace,
      fontSize: 30,
      bold: true,
      color: 'FFFFFF',
      align: 'center',
    });
    slide.addText(s.bodyText || s.callout || safeBullets[0] || s.subtitle || '', {
      x: 1.6,
      y: 3.5,
      w: 10.1,
      h: 1.5,
      fontFace,
      fontSize: 20,
      color: 'E2E8F0',
      align: 'center',
    });
    addSlideFooter(slide, blueprint.title, s.slideNumber, total, 'CBD5E1', fontFace);
    return;
  }

  // Fundo limpo consistente com bastante espaço em branco
  slide.background = { color: bg };
  slide.addShape('rect', { x: 0, y: 0, w: 13.333, h: 0.14, fill: { color: primary } });

  if (s.accentTag) {
    slide.addText(s.accentTag.toUpperCase(), {
      x: 0.65,
      y: 0.35,
      w: 5.5,
      h: 0.3,
      fontFace,
      fontSize: 11,
      bold: true,
      color: accent,
    });
  }
  slide.addText(s.title, {
    x: 0.65,
    y: 0.68,
    w: 12.0,
    h: 0.72,
    fontFace,
    fontSize: titlePt,
    bold: true,
    color: secondary,
  });

  // L5: Número Grande + Frase de Impacto
  if (s.layout === 'big_number' || s.bigNumber) {
    const bn = s.bigNumber || {
      value: s.kpis?.[0]?.value || '90%',
      label: s.kpis?.[0]?.label || 'Impacto Chave',
      impactPhrase: s.bodyText || s.subtitle || 'Resultado direto comprovado na prática.',
    };
    slide.addShape('roundRect', { x: 0.65, y: 1.85, w: 5.1, h: 4.5, fill: { color: primary } });
    slide.addText(String(bn.value), {
      x: 0.85,
      y: 2.55,
      w: 4.7,
      h: 1.7,
      fontFace,
      fontSize: 64,
      bold: true,
      color: 'FFFFFF',
      align: 'center',
    });
    slide.addText(String(bn.label).toUpperCase(), {
      x: 0.85,
      y: 4.45,
      w: 4.7,
      h: 0.6,
      fontFace,
      fontSize: 16,
      bold: true,
      color: 'E2E8F0',
      align: 'center',
    });

    slide.addShape('roundRect', { x: 6.1, y: 1.85, w: 6.55, h: 4.5, fill: { color: surface } });
    slide.addText(bn.impactPhrase, {
      x: 6.5,
      y: 2.55,
      w: 5.75,
      h: 2.8,
      fontFace,
      fontSize: 22,
      bold: true,
      color: secondary,
      valign: 'middle',
    });
    addSlideFooter(slide, blueprint.title, s.slideNumber, total, muted, fontFace);
    return;
  }

  // L4: Diagrama / Esquema Técnico Complexo central
  if (s.layout === 'diagram_flow' || s.diagram) {
    const diagSpec = s.diagram || {
      kind: 'flowchart' as const,
      title: s.title,
      nodes: [
        { badge: '01', title: 'Entrada', detail: 'Contexto inicial' },
        { badge: '02', title: 'Execução', detail: 'Aplicação estruturada' },
        { badge: '03', title: 'Resultado', detail: 'Valor entregue' },
      ],
    };
    const diagPng = diagramPngMap?.get(diagSpec) || renderDiagramToPngDataUrl(diagSpec, p);
    if (diagPng) {
      generatedImages.push({ caption: `Slide ${s.slideNumber} - ${diagSpec.title}`, dataUrl: diagPng });
      slide.addImage({ data: diagPng, x: 0.65, y: 1.75, w: 12.0, h: 4.9 });
      addSlideFooter(slide, blueprint.title, s.slideNumber, total, muted, fontFace);
      return;
    }
  }

  // Gráfico grande
  if (s.chart) {
    const png = renderChartToPngDataUrl(s.chart, p);
    if (png) {
      generatedImages.push({ caption: `Slide ${s.slideNumber} - ${s.chart.title}`, dataUrl: png });
      slide.addImage({ data: png, x: 0.65, y: 1.75, w: safeBullets.length > 0 ? 7.4 : 11.8, h: 4.7 });
      if (safeBullets.length > 0) {
        slide.addShape('roundRect', { x: 8.3, y: 1.75, w: 4.35, h: 4.7, fill: { color: surface } });
        slide.addText(
          safeBullets.map((b) => ({ text: `• ${b}\n\n`, options: { fontFace, fontSize: bodyPt, color: text } })),
          { x: 8.55, y: 2.1, w: 3.9, h: 4.1, valign: 'top' }
        );
      }
      addSlideFooter(slide, blueprint.title, s.slideNumber, total, muted, fontFace);
      return;
    }
  }

  // Tabela visual
  if (s.table && s.table.columns?.length > 0) {
    const cols = s.table.columns.slice(0, 5);
    const tableRows = [
      cols.map((c) => ({
        text: String(c),
        options: { bold: true, color: 'FFFFFF', fill: { color: primary }, fontFace, fontSize: 15 },
      })),
      ...(s.table.rows || []).slice(0, 6).map((row, idx) =>
        cols.map((_, ci) => ({
          text: String(row?.[ci] ?? ''),
          options: { color: text, fill: { color: idx % 2 === 1 ? surface : 'FFFFFF' }, fontFace, fontSize: 14 },
        }))
      ),
    ];
    slide.addTable(tableRows, {
      x: 0.65,
      y: 1.85,
      w: 12.0,
      border: { type: 'solid', color: 'CBD5E1', pt: 1 },
    });
    addSlideFooter(slide, blueprint.title, s.slideNumber, total, muted, fontFace);
    return;
  }

  // L3: 2 Colunas de Comparação
  if (s.leftColumn || s.rightColumn) {
    slide.addShape('roundRect', { x: 0.65, y: 1.85, w: 5.8, h: 4.7, fill: { color: surface } });
    slide.addShape('roundRect', { x: 6.85, y: 1.85, w: 5.8, h: 4.7, fill: { color: surface } });
    slide.addText(s.leftColumn?.title || 'Coluna 1', {
      x: 0.95,
      y: 2.1,
      w: 5.2,
      h: 0.5,
      fontFace,
      fontSize: 20,
      bold: true,
      color: primary,
    });
    slide.addText(
      (s.leftColumn?.items || []).slice(0, 3).map((it) => ({
        text: `• ${it}\n\n`,
        options: { fontFace, fontSize: bodyPt, color: text },
      })),
      { x: 0.95, y: 2.8, w: 5.2, h: 3.4, valign: 'top' }
    );
    slide.addText(s.rightColumn?.title || 'Coluna 2', {
      x: 7.15,
      y: 2.1,
      w: 5.2,
      h: 0.5,
      fontFace,
      fontSize: 20,
      bold: true,
      color: accent,
    });
    slide.addText(
      (s.rightColumn?.items || []).slice(0, 3).map((it) => ({
        text: `• ${it}\n\n`,
        options: { fontFace, fontSize: bodyPt, color: text },
      })),
      { x: 7.15, y: 2.8, w: 5.2, h: 3.4, valign: 'top' }
    );
    addSlideFooter(slide, blueprint.title, s.slideNumber, total, muted, fontFace);
    return;
  }

  // L2 Padrão: 3 bullets curtos à esquerda + 1 Imagem/Visual grande à direita (SEMPRE tem visual!)
  const visualBanner = renderVisualBannerPngDataUrl(
    s.title,
    s.visualCaption || s.subtitle || blueprint.title,
    p,
    blueprint.themeCategory
  );
  const bulletItems =
    safeBullets.length > 0
      ? safeBullets
      : [s.bodyText || s.subtitle || `Ideia principal sobre ${s.title}`];

  slide.addShape('roundRect', { x: 0.65, y: 1.8, w: 5.9, h: 4.7, fill: { color: surface } });
  slide.addText(
    bulletItems.map((b) => ({ text: `• ${b}\n\n`, options: { fontFace, fontSize: bodyPt, color: text } })),
    { x: 0.95, y: 2.15, w: 5.3, h: 4.1, valign: 'top' }
  );

  if (visualBanner) {
    generatedImages.push({ caption: `Slide ${s.slideNumber} - ${s.title}`, dataUrl: visualBanner });
    slide.addImage({ data: visualBanner, x: 6.85, y: 1.8, w: 5.8, h: 4.7 });
  }

  addSlideFooter(slide, blueprint.title, s.slideNumber, total, muted, fontFace);
}

export async function buildPowerPointArtifact(
  blueprint: AdaptiveDocumentBlueprint
): Promise<GeneratedExportArtifact> {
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

  const diagramPngMap = await preRasterizeBlueprintDiagrams(blueprint);
  const generatedImages: Array<{ caption: string; dataUrl: string }> = [];
  slides.forEach((s) => renderSinglePptxSlide(pptx, s, slides.length, blueprint, generatedImages, diagramPngMap));
  const blob = (await pptx.write({ outputType: 'blob' })) as Blob;
  return {
    blob,
    filename: `${sanitizeFileSlug(blueprint.title)}.pptx`,
    slideCount: slides.length,
    generatedImages,
  };
}

export async function exportDocumentToPowerPoint(
  blueprint: AdaptiveDocumentBlueprint
): Promise<GeneratedExportArtifact> {
  const artifact = await buildPowerPointArtifact(blueprint);
  saveBlob(artifact.blob, artifact.filename);
  return artifact;
}

export async function buildWordArtifact(
  blueprint: AdaptiveDocumentBlueprint
): Promise<GeneratedExportArtifact> {
  const p = blueprint.palette;
  const primaryHex = noHash(p.primary, '1D4ED8');
  const secondaryHex = noHash(p.secondary, '0F172A');
  const surfaceHex = noHash(p.surface, 'F8FAFC');
  const typo = blueprint.typography;
  const docxFont =
    typo?.fontFamily === 'helvetica'
      ? 'Arial'
      : typo?.fontFamily === 'calibri'
      ? 'Calibri'
      : typo?.fontFamily === 'montserrat'
      ? 'Montserrat'
      : typo?.fontFamily === 'courier'
      ? 'Courier New'
      : 'Times New Roman';
  const bodyHalfPt = Math.round((typo?.bodyFontSizePt || 12) * 2);
  const titleHalfPt = Math.round((typo?.titleFontSizePt || 15) * 2);
  const lineSpacingTwip = Math.round((typo?.lineSpacing || 1.5) * 240);
  const marginTwips = Math.round((typo?.marginCm || 2.5) * 567);
  const generatedImages: Array<{ caption: string; dataUrl: string }> = [];
  const diagramPngMap = await preRasterizeBlueprintDiagrams(blueprint);

  const children: Array<Paragraph | Table> = [];

  children.push(
    new Paragraph({
      spacing: { after: 140 },
      children: [
        new TextRun({
          text: blueprint.title,
          bold: true,
          font: docxFont,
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
            font: docxFont,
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
          font: docxFont,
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
            text: `Enquadramento: ${blueprint.thinkingSummary}`,
            font: docxFont,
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
          type: s.table ? 'table' : s.diagram ? 'diagram' : s.chart ? 'chart' : 'bullets',
          title: s.title,
          text: s.bodyText,
          items: s.bullets,
          table: s.table,
          chart: s.chart,
          diagram: s.diagram,
          leftColumn: s.leftColumn,
          rightColumn: s.rightColumn,
          timelineSteps: s.timelineSteps,
          pricingTiers: s.pricingTiers,
          kpis: s.kpis,
        }));

  let figCount = 0;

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
              font: docxFont,
              size: blk.type === 'heading' ? titleHalfPt : Math.max(24, titleHalfPt - 2),
              color: blk.type === 'heading' ? primaryHex : secondaryHex,
            }),
          ],
        })
      );
      if (blk.title && blk.text) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { line: lineSpacingTwip, after: 140 },
            children: [new TextRun({ text: blk.text, font: docxFont, size: bodyHalfPt })],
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
            children: [new TextRun({ text: blk.title, bold: true, font: docxFont, size: bodyHalfPt, color: secondaryHex })],
          })
        );
      }
      if (blk.text) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { line: lineSpacingTwip, after: 140 },
            ...(blk.type === 'callout' ? { shading: { type: ShadingType.CLEAR, fill: surfaceHex } } : {}),
            children: [new TextRun({ text: blk.text, font: docxFont, size: bodyHalfPt })],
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
            children: [new TextRun({ text: blk.title, bold: true, font: docxFont, size: bodyHalfPt, color: primaryHex })],
          })
        );
      }
      blk.items.forEach((it, idx) => {
        children.push(
          new Paragraph({
            spacing: { line: lineSpacingTwip, after: 80 },
            children: [
              new TextRun({
                text: blk.type === 'numbered_list' ? `${idx + 1}. ${it}` : `• ${it}`,
                font: docxFont,
                size: bodyHalfPt,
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
                font: docxFont,
                size: bodyHalfPt,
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
                    children: [new TextRun({ text: String(c), bold: true, font: docxFont, color: 'FFFFFF', size: 20 })],
                  }),
                ],
              })
          ),
        }),
        ...(blk.table.rows || []).map(
          (r, rIdx) =>
            new TableRow({
              children: cols.map(
                (_, ci) =>
                  new TableCell({
                    ...(rIdx % 2 === 1 ? { shading: { type: ShadingType.CLEAR, fill: surfaceHex } } : {}),
                    children: [
                      new Paragraph({
                        children: [new TextRun({ text: String(r?.[ci] ?? ''), font: docxFont, size: 20 })],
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

    if ((blk.type === 'chart' && blk.chart) || (blk.type === 'diagram' && blk.diagram)) {
      const pngUrl =
        blk.type === 'chart' && blk.chart
          ? renderChartToPngDataUrl(blk.chart, p)
          : blk.diagram
          ? diagramPngMap.get(blk.diagram) || renderDiagramToPngDataUrl(blk.diagram, p)
          : null;
      if (pngUrl) {
        figCount += 1;
        const caption =
          blk.caption ||
          blk.diagram?.caption ||
          `Figura ${figCount} - ${blk.chart?.title || blk.diagram?.title || blk.title || 'Ilustração'}`;
        generatedImages.push({ caption, dataUrl: pngUrl });
        const bytes = dataUrlToUint8Array(pngUrl);
        children.push(
          new Paragraph({
            spacing: { before: 160, after: 80 },
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({
                data: bytes,
                transformation: { width: 520, height: 250 },
                type: 'png',
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 160 },
            children: [new TextRun({ text: caption, italics: true, font: docxFont, size: 20, color: '475569' })],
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
            children: [new TextRun({ text: blk.title, bold: true, font: docxFont, size: bodyHalfPt, color: primaryHex })],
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
                        children: [new TextRun({ text: col?.title || '', bold: true, font: docxFont, size: 22, color: secondaryHex })],
                      }),
                      ...(col?.items || []).map(
                        (it) =>
                          new Paragraph({
                            children: [new TextRun({ text: `• ${it}`, font: docxFont, size: 20 })],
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
            children: [new TextRun({ text: blk.title, bold: true, font: docxFont, size: bodyHalfPt, color: primaryHex })],
          })
        );
      }
      blk.timelineSteps.forEach((st) => {
        children.push(
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({ text: `[${st.step}] ${st.title}: `, bold: true, font: docxFont, size: 22, color: secondaryHex }),
              new TextRun({ text: st.detail, font: docxFont, size: 22 }),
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
            children: [new TextRun({ text: blk.title, bold: true, font: docxFont, size: bodyHalfPt, color: primaryHex })],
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
                        children: [new TextRun({ text: `${t.name} — ${t.price}`, bold: true, font: docxFont, size: 22, color: primaryHex })],
                      }),
                      ...(t.features || []).map(
                        (f) =>
                          new Paragraph({
                            children: [new TextRun({ text: `✓ ${f}`, font: docxFont, size: 20 })],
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
                      new Paragraph({ children: [new TextRun({ text: k.label, font: docxFont, size: 18, color: '64748B' })] }),
                      new Paragraph({ children: [new TextRun({ text: String(k.value), bold: true, font: docxFont, size: 28, color: primaryHex })] }),
                      ...(k.note ? [new Paragraph({ children: [new TextRun({ text: k.note, font: docxFont, size: 18 })] })] : []),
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
            new TextRun({ text: `${blk.title || 'Aceitação e Contrato'}\n`, bold: true, font: docxFont, size: bodyHalfPt }),
            new TextRun({
              text: `${blk.contractParties.termsSummary}\n\nFornecedor: ______________________   Cliente: ______________________`,
              font: docxFont,
              size: 20,
            }),
          ],
        })
      );
    }
  }

  if (Array.isArray(blueprint.references) && blueprint.references.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 240, after: 100 },
        children: [new TextRun({ text: 'Referências', bold: true, font: docxFont, size: titleHalfPt, color: primaryHex })],
      })
    );
    blueprint.references.forEach((ref, i) => {
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [new TextRun({ text: `[${i + 1}] ${ref}`, font: docxFont, size: 20 })],
        })
      );
    });
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: marginTwips,
              bottom: marginTwips,
              left: marginTwips,
              right: marginTwips,
            },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ text: blueprint.title, font: docxFont, size: 20, color: '94A3B8' })],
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
                  new TextRun({ text: `${blueprint.dateLabel} · Página `, font: docxFont, size: 20, color: '94A3B8' }),
                  new TextRun({ children: [PageNumber.CURRENT], font: docxFont, size: 20, color: '94A3B8' }),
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
  return {
    blob,
    filename: `${sanitizeFileSlug(blueprint.title)}.docx`,
    generatedImages,
  };
}

export async function exportDocumentToWord(blueprint: AdaptiveDocumentBlueprint): Promise<GeneratedExportArtifact> {
  const artifact = await buildWordArtifact(blueprint);
  saveBlob(artifact.blob, artifact.filename);
  return artifact;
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

export function buildExcelArtifact(blueprint: AdaptiveDocumentBlueprint): GeneratedExportArtifact {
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
  return {
    blob,
    filename: `${sanitizeFileSlug(blueprint.title)}.xlsx`,
    generatedImages: [],
  };
}

export function exportDocumentToExcel(blueprint: AdaptiveDocumentBlueprint): GeneratedExportArtifact {
  const artifact = buildExcelArtifact(blueprint);
  saveBlob(artifact.blob, artifact.filename);
  return artifact;
}

export async function generateDocumentBinaryArtifact(
  blueprint: AdaptiveDocumentBlueprint
): Promise<GeneratedExportArtifact> {
  if (blueprint.format === 'slides') {
    return buildPowerPointArtifact(blueprint);
  }
  if (blueprint.format === 'word') {
    return buildWordArtifact(blueprint);
  }
  if (blueprint.format === 'excel') {
    return buildExcelArtifact(blueprint);
  }
  return buildPdfArtifact(blueprint);
}
