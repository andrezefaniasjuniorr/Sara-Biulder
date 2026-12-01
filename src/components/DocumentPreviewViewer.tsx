import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  X,
  ChevronLeft,
  ChevronRight,
  FileText,
  Presentation,
  FileSpreadsheet,
  FileType2,
  Loader2,
  Sparkles,
  MessageSquareText,
  CheckCircle2,
  FolderOpen,
} from 'lucide-react';
import type {
  AdaptiveDocumentBlueprint,
  DocumentBlock,
  DocumentSlideSpec,
  DocumentVersionSnapshot,
} from '../types/builder';
import {
  exportDocumentToExcel,
  exportDocumentToPdf,
  exportDocumentToPowerPoint,
  exportDocumentToWord,
  renderChartToPngDataUrl,
  renderDiagramToPngDataUrl,
  renderVisualBannerPngDataUrl,
} from '../services/documentExporter';
import { resolveComplexSvgForDiagram, svgMarkupToDataUrl } from '../services/technicalSvgEngine';

interface DocumentPreviewViewerProps {
  doc: AdaptiveDocumentBlueprint;
  onClose: () => void;
  onOpenStorageList?: () => void;
  versions?: DocumentVersionSnapshot[];
  onSelectVersion?: (bp: AdaptiveDocumentBlueprint) => void;
  isLiveDraft?: boolean;
}

function getColumnLetter(idx: number): string {
  let s = '';
  let n = idx;
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

const SlideCanvasView: React.FC<{
  slide: DocumentSlideSpec;
  totalSlides: number;
  doc: AdaptiveDocumentBlueprint;
}> = ({ slide, totalSlides, doc }) => {
  const p = doc.palette;
  const chartUrl = useMemo(
    () => (slide.chart ? renderChartToPngDataUrl(slide.chart, p) : null),
    [slide.chart, p]
  );
  const diagramUrl = useMemo(() => {
    if (!slide.diagram && slide.layout !== 'diagram_flow') return null;
    const spec = slide.diagram || {
      kind: 'flowchart' as const,
      title: slide.title,
      nodes: [
        { badge: '01', title: 'Entrada', detail: 'Contexto inicial' },
        { badge: '02', title: 'Execução', detail: 'Aplicação prática' },
        { badge: '03', title: 'Resultado', detail: 'Valor gerado' },
      ],
    };
    const svg = resolveComplexSvgForDiagram(spec, `${doc.title} ${slide.title}`, p);
    return svgMarkupToDataUrl(svg) || renderDiagramToPngDataUrl(spec, p);
  }, [slide.diagram, slide.layout, slide.title, doc.title, p]);
  const bannerUrl = useMemo(
    () =>
      slide.layout === 'split_visual' ||
      slide.layout === 'full_image_quote' ||
      slide.layout === 'quote_highlight' ||
      doc.themeCategory === 'school_presentation'
        ? renderVisualBannerPngDataUrl(
            slide.title,
            slide.visualCaption || slide.subtitle || '',
            p,
            doc.themeCategory
          )
        : null,
    [slide.layout, slide.title, slide.visualCaption, slide.subtitle, p, doc.themeCategory]
  );

  const isHeroOrClose = slide.layout === 'hero_cover' || slide.layout === 'closing_cta';

  if (isHeroOrClose) {
    return (
      <div
        className="relative w-full aspect-[16/9] rounded-xl overflow-hidden shadow-2xl border border-white/10 p-6 sm:p-10 flex flex-col justify-between"
        style={{ backgroundColor: p.secondary, color: '#FFFFFF' }}
      >
        <div
          className="absolute left-0 top-0 bottom-0 w-2.5"
          style={{ backgroundColor: p.accent }}
        />
        <div
          className="absolute -top-16 -right-16 w-56 h-56 rounded-full opacity-25 pointer-events-none"
          style={{ backgroundColor: p.primary }}
        />

        <div className="space-y-3 relative z-10 pl-3">
          {slide.accentTag && (
            <span
              className="inline-block text-[11px] font-bold uppercase tracking-widest px-2.5 py-1 rounded"
              style={{ backgroundColor: `${p.accent}30`, color: p.accent }}
            >
              {slide.accentTag}
            </span>
          )}
          <h3 className="text-xl sm:text-3xl font-extrabold leading-tight text-white">
            {slide.title}
          </h3>
          {(slide.subtitle || slide.bodyText) && (
            <p className="text-xs sm:text-base text-slate-200 max-w-2xl leading-relaxed">
              {slide.subtitle || slide.bodyText}
            </p>
          )}
        </div>

        <div className="relative z-10 pl-3 flex items-center justify-between gap-4 pt-3 border-t border-white/15">
          <div className="text-[11px] text-slate-300 truncate">
            {slide.callout || `${doc.authorOrOrg || 'Documento Técnico'} · ${doc.dateLabel}`}
          </div>
          <div className="text-[11px] font-mono text-slate-300 shrink-0">
            Slide {slide.slideNumber} / {totalSlides}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative w-full aspect-[16/9] rounded-xl overflow-hidden shadow-2xl border border-slate-300/60 p-5 sm:p-7 flex flex-col justify-between"
      style={{ backgroundColor: p.background, color: p.text }}
    >
      <div
        className="absolute top-0 left-0 right-0 h-2"
        style={{ backgroundColor: p.primary }}
      />

      <div className="space-y-1.5 pt-1">
        <div className="flex items-center justify-between gap-2">
          {slide.accentTag && (
            <span
              className="text-[10px] font-bold uppercase tracking-wider"
              style={{ color: p.accent }}
            >
              {slide.accentTag}
            </span>
          )}
          <span className="text-[10px] font-mono opacity-60 ml-auto">
            {slide.layout.replace(/_/g, ' ')}
          </span>
        </div>
        <h3
          className="text-lg sm:text-2xl font-extrabold leading-snug"
          style={{ color: p.secondary }}
        >
          {slide.title}
        </h3>
        {slide.subtitle && (
          <p className="text-xs sm:text-sm" style={{ color: p.mutedText }}>
            {slide.subtitle}
          </p>
        )}
      </div>

      <div className="flex-1 min-h-0 py-3 overflow-y-auto sara-scroll">
        {slide.layout === 'big_number' || slide.bigNumber ? (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-stretch h-full">
            <div
              className="sm:col-span-5 rounded-xl p-5 flex flex-col items-center justify-center text-white text-center"
              style={{ backgroundColor: p.primary }}
            >
              <div className="text-4xl sm:text-5xl font-black">
                {slide.bigNumber?.value || '90%'}
              </div>
              <div className="text-xs font-bold uppercase tracking-wider mt-2 opacity-90">
                {slide.bigNumber?.label || 'Indicador Chave'}
              </div>
            </div>
            <div
              className="sm:col-span-7 rounded-xl p-5 flex items-center text-base sm:text-xl font-bold leading-snug"
              style={{ backgroundColor: p.surface, color: p.secondary }}
            >
              {slide.bigNumber?.impactPhrase || slide.bodyText || slide.subtitle}
            </div>
          </div>
        ) : diagramUrl ? (
          <div className="flex flex-col items-center justify-center h-full">
            <img
              src={diagramUrl}
              alt={slide.diagram?.title || slide.title}
              className="w-full max-h-[260px] rounded-lg border border-slate-200 object-contain"
            />
          </div>
        ) : (slide.layout === 'full_image_quote' || slide.layout === 'quote_highlight') && bannerUrl ? (
          <div className="relative w-full h-full rounded-xl overflow-hidden flex items-center justify-center p-6 text-center text-white">
            <img src={bannerUrl} alt={slide.title} className="absolute inset-0 w-full h-full object-cover" />
            <div className="relative z-10 bg-slate-950/70 px-5 py-4 rounded-xl max-w-xl">
              <p className="text-sm sm:text-base font-semibold">
                {slide.bodyText || slide.callout || slide.bullets?.[0] || slide.subtitle}
              </p>
            </div>
          </div>
        ) : chartUrl ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center h-full">
            <div className="md:col-span-7">
              <img
                src={chartUrl}
                alt={slide.chart?.title || 'Gráfico'}
                className="w-full rounded-lg border border-slate-200 object-contain"
              />
            </div>
            {slide.bullets && slide.bullets.length > 0 && (
              <div
                className="md:col-span-5 p-3 rounded-lg space-y-1.5"
                style={{ backgroundColor: p.surface }}
              >
                {slide.bullets.slice(0, 3).map((b, i) => (
                  <div key={i} className="text-xs leading-snug flex items-start gap-1.5">
                    <span style={{ color: p.primary }}>•</span>
                    <span>{b}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : slide.table && slide.table.columns?.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr style={{ backgroundColor: p.primary, color: '#FFFFFF' }}>
                  {slide.table.columns.map((c, idx) => (
                    <th key={idx} className="px-2.5 py-2 font-bold">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(slide.table.rows || []).slice(0, 6).map((row, ri) => (
                  <tr
                    key={ri}
                    style={{ backgroundColor: ri % 2 === 1 ? p.surface : '#FFFFFF' }}
                  >
                    {slide.table!.columns.map((_, ci) => (
                      <td key={ci} className="px-2.5 py-1.5 border-t border-slate-200">
                        {String(row?.[ci] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : slide.kpis && slide.kpis.length > 0 ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {slide.kpis.slice(0, 4).map((k, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl border border-slate-200/80"
                  style={{ backgroundColor: p.surface }}
                >
                  <div className="text-[11px]" style={{ color: p.mutedText }}>
                    {k.label}
                  </div>
                  <div
                    className="text-lg sm:text-xl font-extrabold mt-0.5"
                    style={{ color: p.primary }}
                  >
                    {k.value}
                  </div>
                  {k.note && (
                    <div className="text-[10px] font-semibold mt-0.5" style={{ color: p.accent }}>
                      {k.note}
                    </div>
                  )}
                </div>
              ))}
            </div>
            {slide.bullets && slide.bullets.length > 0 && (
              <ul className="space-y-1 text-xs sm:text-sm">
                {slide.bullets.map((b, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="font-bold" style={{ color: p.primary }}>
                      •
                    </span>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : slide.leftColumn || slide.rightColumn ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 h-full">
            {[slide.leftColumn, slide.rightColumn].map((col, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-xl border border-slate-200/80 space-y-2"
                style={{ backgroundColor: p.surface }}
              >
                <div
                  className="text-xs sm:text-sm font-bold"
                  style={{ color: idx === 0 ? p.primary : p.accent }}
                >
                  {col?.title || `Coluna ${idx + 1}`}
                </div>
                <ul className="space-y-1 text-xs">
                  {(col?.items || []).map((it, ii) => (
                    <li key={ii}>• {it}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : slide.timelineSteps && slide.timelineSteps.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {slide.timelineSteps.slice(0, 4).map((st, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl border border-slate-200/80 space-y-1.5"
                style={{ backgroundColor: p.surface }}
              >
                <span
                  className="inline-block px-2 py-0.5 rounded text-[10px] font-bold text-white"
                  style={{ backgroundColor: p.primary }}
                >
                  {st.step}
                </span>
                <div className="text-xs font-bold" style={{ color: p.secondary }}>
                  {st.title}
                </div>
                <div className="text-[11px] leading-snug" style={{ color: p.mutedText }}>
                  {st.detail}
                </div>
              </div>
            ))}
          </div>
        ) : slide.pricingTiers && slide.pricingTiers.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {slide.pricingTiers.slice(0, 3).map((t, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-xl border space-y-2"
                style={{
                  backgroundColor: t.highlight ? p.secondary : p.surface,
                  color: t.highlight ? '#FFFFFF' : p.text,
                  borderColor: t.highlight ? p.accent : '#CBD5E1',
                }}
              >
                <div className="text-xs font-bold">{t.name}</div>
                <div className="text-base font-extrabold" style={{ color: p.accent }}>
                  {t.price}
                </div>
                <ul className="space-y-1 text-[11px]">
                  {(t.features || []).slice(0, 4).map((f, fi) => (
                    <li key={fi}>✓ {f}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : bannerUrl ? (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <div className="sm:col-span-5">
              <img
                src={bannerUrl}
                alt={slide.title}
                className="w-full rounded-xl object-cover shadow"
              />
            </div>
            <div
              className="sm:col-span-7 p-3.5 rounded-xl space-y-1.5"
              style={{ backgroundColor: p.surface }}
            >
              {slide.bodyText && <p className="text-xs leading-relaxed">{slide.bodyText}</p>}
              {(slide.bullets || []).map((b, i) => (
                <div key={i} className="text-xs flex items-start gap-1.5">
                  <span style={{ color: p.primary }}>•</span>
                  <span>{b}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {slide.bodyText && <p className="text-xs sm:text-sm leading-relaxed">{slide.bodyText}</p>}
            {slide.bullets && slide.bullets.length > 0 && (
              <div className="p-3.5 rounded-xl space-y-1.5" style={{ backgroundColor: p.surface }}>
                {slide.bullets.map((b, i) => (
                  <div key={i} className="text-xs sm:text-sm flex items-start gap-2">
                    <span className="font-bold" style={{ color: p.primary }}>
                      •
                    </span>
                    <span>{b}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div
        className="flex items-center justify-between text-[10px] pt-2 border-t border-slate-200/80"
        style={{ color: p.mutedText }}
      >
        <span className="truncate">{doc.title}</span>
        <span className="font-mono font-bold shrink-0">
          {slide.slideNumber} / {totalSlides}
        </span>
      </div>
    </div>
  );
};

const DocumentBlockView: React.FC<{
  blk: DocumentBlock;
  doc: AdaptiveDocumentBlueprint;
}> = ({ blk, doc }) => {
  const p = doc.palette;
  const chartUrl = useMemo(
    () => (blk.type === 'chart' && blk.chart ? renderChartToPngDataUrl(blk.chart, p) : null),
    [blk, p]
  );
  const diagramUrl = useMemo(() => {
    if (blk.type !== 'diagram' || !blk.diagram) return null;
    const svg = resolveComplexSvgForDiagram(blk.diagram, `${doc.title} ${blk.title || ''}`, p);
    return svgMarkupToDataUrl(svg) || renderDiagramToPngDataUrl(blk.diagram, p);
  }, [blk, doc.title, p]);

  if (blk.type === 'page_break') {
    return (
      <div className="my-4 border-t-2 border-dashed border-slate-300 text-center">
        <span className="inline-block -mt-2.5 px-2 bg-white text-[10px] font-mono text-slate-400">
          Quebra de página
        </span>
      </div>
    );
  }

  if (blk.type === 'heading' || blk.type === 'subheading') {
    const isMain = blk.type === 'heading';
    return (
      <div className="space-y-1.5 pt-2">
        <h3
          className={isMain ? 'text-lg font-extrabold' : 'text-base font-bold'}
          style={{ color: isMain ? p.primary : p.secondary }}
        >
          {blk.title || blk.text}
        </h3>
        {blk.title && blk.text && <p className="text-xs sm:text-sm leading-relaxed">{blk.text}</p>}
      </div>
    );
  }

  if (blk.type === 'paragraph') {
    return (
      <div className="space-y-1">
        {blk.title && (
          <div className="text-sm font-bold" style={{ color: p.secondary }}>
            {blk.title}
          </div>
        )}
        {blk.text && <p className="text-xs sm:text-sm leading-relaxed">{blk.text}</p>}
      </div>
    );
  }

  if (blk.type === 'bullets' || blk.type === 'numbered_list') {
    return (
      <div className="space-y-1.5">
        {blk.title && (
          <div className="text-sm font-bold" style={{ color: p.primary }}>
            {blk.title}
          </div>
        )}
        <ul className="space-y-1 text-xs sm:text-sm pl-1">
          {(blk.items || []).map((it, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="font-bold shrink-0" style={{ color: p.primary }}>
                {blk.type === 'numbered_list' ? `${idx + 1}.` : '•'}
              </span>
              <span>{it}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (blk.type === 'callout') {
    return (
      <div
        className="p-3.5 rounded-lg border-l-4 text-xs sm:text-sm"
        style={{ backgroundColor: p.surface, borderLeftColor: p.accent }}
      >
        {blk.title && (
          <div className="font-bold mb-1" style={{ color: p.secondary }}>
            {blk.title}
          </div>
        )}
        <p className="leading-relaxed">{blk.text}</p>
      </div>
    );
  }

  if (blk.type === 'kpi_row' && blk.kpis) {
    return (
      <div className="space-y-2">
        {blk.title && (
          <div className="text-sm font-bold" style={{ color: p.secondary }}>
            {blk.title}
          </div>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {blk.kpis.map((k, idx) => (
            <div
              key={idx}
              className="p-3 rounded-xl border border-slate-200"
              style={{ backgroundColor: p.surface }}
            >
              <div className="text-[11px]" style={{ color: p.mutedText }}>
                {k.label}
              </div>
              <div className="text-base sm:text-lg font-extrabold" style={{ color: p.primary }}>
                {k.value}
              </div>
              {k.note && (
                <div className="text-[10px]" style={{ color: p.accent }}>
                  {k.note}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (blk.type === 'table' && blk.table && blk.table.columns?.length > 0) {
    return (
      <div className="space-y-1.5">
        {(blk.title || blk.table.title) && (
          <div className="text-sm font-bold" style={{ color: p.primary }}>
            {blk.title || blk.table.title}
          </div>
        )}
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr style={{ backgroundColor: p.primary, color: '#FFFFFF' }}>
                {blk.table.columns.map((c, idx) => (
                  <th key={idx} className="px-2.5 py-2 font-bold">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(blk.table.rows || []).map((row, ri) => (
                <tr key={ri} style={{ backgroundColor: ri % 2 === 1 ? p.surface : '#FFFFFF' }}>
                  {blk.table!.columns.map((_, ci) => (
                    <td key={ci} className="px-2.5 py-1.5 border-t border-slate-200">
                      {String(row?.[ci] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
              {blk.table.summaryRow && blk.table.summaryRow.length > 0 && (
                <tr style={{ backgroundColor: p.surface }} className="font-bold">
                  {blk.table.columns.map((_, ci) => (
                    <td key={ci} className="px-2.5 py-2 border-t-2 border-slate-300">
                      {String(blk.table!.summaryRow?.[ci] ?? '')}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (blk.type === 'chart' && chartUrl) {
    return (
      <div className="space-y-1.5">
        <img
          src={chartUrl}
          alt={blk.chart?.title || 'Gráfico'}
          className="w-full rounded-lg border border-slate-200 object-contain"
        />
        {(blk.caption || blk.title) && (
          <div className="text-[11px] italic text-center" style={{ color: p.mutedText }}>
            {blk.caption || blk.title}
          </div>
        )}
      </div>
    );
  }

  if (blk.type === 'diagram' && diagramUrl) {
    return (
      <div className="space-y-1.5">
        <img
          src={diagramUrl}
          alt={blk.diagram?.title || 'Diagrama Técnico'}
          className="w-full rounded-lg border border-slate-200 object-contain"
        />
        {(blk.caption || blk.diagram?.caption || blk.title) && (
          <div className="text-[11px] italic text-center" style={{ color: p.mutedText }}>
            {blk.caption || blk.diagram?.caption || blk.title}
          </div>
        )}
      </div>
    );
  }

  if (blk.type === 'two_column' && (blk.leftColumn || blk.rightColumn)) {
    return (
      <div className="space-y-1.5">
        {blk.title && (
          <div className="text-sm font-bold" style={{ color: p.primary }}>
            {blk.title}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[blk.leftColumn, blk.rightColumn].map((col, idx) => (
            <div
              key={idx}
              className="p-3 rounded-lg border border-slate-200 space-y-1"
              style={{ backgroundColor: p.surface }}
            >
              <div className="text-xs font-bold" style={{ color: p.secondary }}>
                {col?.title}
              </div>
              <ul className="space-y-1 text-xs">
                {(col?.items || []).map((it, ii) => (
                  <li key={ii}>• {it}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (blk.type === 'timeline' && blk.timelineSteps) {
    return (
      <div className="space-y-2">
        {blk.title && (
          <div className="text-sm font-bold" style={{ color: p.primary }}>
            {blk.title}
          </div>
        )}
        <div className="space-y-2">
          {blk.timelineSteps.map((st, idx) => (
            <div key={idx} className="flex items-start gap-2.5 text-xs">
              <span
                className="px-2 py-0.5 rounded font-bold text-white shrink-0"
                style={{ backgroundColor: p.primary }}
              >
                {st.step}
              </span>
              <div>
                <div className="font-bold" style={{ color: p.secondary }}>
                  {st.title}
                </div>
                <div style={{ color: p.mutedText }}>{st.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (blk.type === 'pricing_cards' && blk.pricingTiers) {
    return (
      <div className="space-y-2">
        {blk.title && (
          <div className="text-sm font-bold" style={{ color: p.primary }}>
            {blk.title}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {blk.pricingTiers.map((t, idx) => (
            <div
              key={idx}
              className="p-3 rounded-xl border space-y-1.5"
              style={{
                backgroundColor: p.surface,
                borderColor: t.highlight ? p.primary : '#CBD5E1',
              }}
            >
              <div className="text-xs font-bold" style={{ color: p.secondary }}>
                {t.name}
              </div>
              <div className="text-base font-extrabold" style={{ color: p.primary }}>
                {t.price}
              </div>
              <ul className="space-y-1 text-xs">
                {(t.features || []).map((f, fi) => (
                  <li key={fi}>✓ {f}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (blk.type === 'contract_signature' && blk.contractParties) {
    return (
      <div
        className="p-3.5 rounded-xl border border-slate-200 space-y-3 text-xs"
        style={{ backgroundColor: p.surface }}
      >
        <div className="font-bold" style={{ color: p.secondary }}>
          {blk.title || 'Aceitação e Contrato'}
        </div>
        <p style={{ color: p.mutedText }}>{blk.contractParties.termsSummary}</p>
        <div className="grid grid-cols-2 gap-4 pt-3">
          <div className="border-t border-slate-400 pt-1 font-semibold">
            {blk.contractParties.provider}
          </div>
          <div className="border-t border-slate-400 pt-1 font-semibold">
            {blk.contractParties.client}
          </div>
        </div>
      </div>
    );
  }

  return null;
};

export const DocumentPreviewViewer: React.FC<DocumentPreviewViewerProps> = ({
  doc,
  onClose,
  onOpenStorageList,
  versions,
  onSelectVersion,
  isLiveDraft,
}) => {
  const [slideIdx, setSlideIdx] = useState(0);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    setSlideIdx(0);
    setSheetIdx(0);
  }, [doc.id]);

  const isSlides = doc.format === 'slides';
  const isExcel = doc.format === 'excel';
  const isWord = doc.format === 'word';

  const downloadLabel = isSlides
    ? 'Baixar PowerPoint'
    : isExcel
    ? 'Baixar Excel'
    : isWord
    ? 'Baixar Word'
    : 'Baixar PDF';

  const HeaderIcon = isSlides
    ? Presentation
    : isExcel
    ? FileSpreadsheet
    : isWord
    ? FileType2
    : FileText;

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      if (isSlides) await exportDocumentToPowerPoint(doc);
      else if (isExcel) exportDocumentToExcel(doc);
      else if (isWord) await exportDocumentToWord(doc);
      else await exportDocumentToPdf(doc);
    } finally {
      setDownloading(false);
    }
  };

  const slides = doc.slides || [];
  const activeSlide = slides[Math.min(slideIdx, Math.max(0, slides.length - 1))];
  const sheets = doc.sheets || [];
  const activeSheet = sheets[Math.min(sheetIdx, Math.max(0, sheets.length - 1))];
  const passedChecks = doc.qualityAudit?.checks?.filter((c) => c.ok).length || 0;
  const totalChecks = doc.qualityAudit?.checks?.length || 0;
  const editorialFontCss =
    doc.typography?.fontFamily === 'helvetica' || doc.typography?.fontFamily === 'calibri'
      ? 'sans-serif'
      : doc.typography?.fontFamily === 'courier'
      ? 'monospace'
      : '"Times New Roman", Times, Georgia, serif';

  return (
    <div className="absolute inset-0 bg-[#050812]/98 z-20 flex flex-col overflow-hidden">
      {/* Barra superior do visualizador documental */}
      <div className="px-3.5 py-2.5 bg-[#090D16] border-b border-cyan-500/30 flex items-center justify-between gap-2 shrink-0 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
            style={{ backgroundColor: doc.palette.primary }}
          >
            <HeaderIcon className="w-3.5 h-3.5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">{doc.title}</div>
            <div className="text-[10px] font-mono text-cyan-300 truncate">
              {isSlides
                ? `${slides.length} slides`
                : isExcel
                ? `${sheets.length} folha(s)`
                : `${doc.estimatedPages || 1} página(s)`}{' '}
              · {doc.editorialStyle ? doc.editorialStyle.replace(/_/g, ' ') : doc.complexity}
              {doc.savedStoragePath ? ` · ${doc.savedStoragePath}` : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isLiveDraft && (
            <span className="px-2 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-[10px] font-mono text-amber-200">
              Em tempo real...
            </span>
          )}

          {versions && versions.length > 1 && onSelectVersion && (
            <select
              value={doc.versionNumber || versions[versions.length - 1]?.versionNumber || 1}
              onChange={(e) => {
                const verNum = Number(e.target.value);
                const found = versions.find((v) => v.versionNumber === verNum);
                if (found) onSelectVersion(found.blueprint);
              }}
              className="px-2 py-1 rounded-lg bg-[#0D1322] border border-[#1E2433] text-[11px] font-mono text-cyan-200 cursor-pointer"
              title="Histórico de versões do documento"
            >
              {versions.map((v) => (
                <option key={v.id} value={v.versionNumber}>
                  Versão {v.versionNumber}
                </option>
              ))}
            </select>
          )}

          {totalChecks > 0 && (
            <span className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-mono text-emerald-200">
              <CheckCircle2 className="w-3 h-3" />
              <span>Qualidade {passedChecks}/{totalChecks}</span>
            </span>
          )}

          {onOpenStorageList && (
            <button
              type="button"
              onClick={onOpenStorageList}
              className="px-2.5 py-1.5 rounded-lg bg-[#0D1322] hover:bg-slate-800 border border-[#1E2433] text-xs font-semibold text-amber-200 flex items-center gap-1 cursor-pointer transition"
              title="Abrir lista de documentos no Storage"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Storage</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#3B82F6] to-[#8B5CF6] hover:opacity-95 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
          >
            {downloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{downloadLabel}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1.5 rounded-lg bg-[#0D1322] hover:bg-rose-500/20 border border-[#1E2433] text-xs font-semibold text-slate-200 flex items-center gap-1 cursor-pointer transition"
          >
            <X className="w-3.5 h-3.5" />
            <span>Fechar</span>
          </button>
        </div>
      </div>

      {/* Pensamento estrutural da SARA */}
      <div className="px-4 py-2 bg-[#070B14] border-b border-[#1E2433] text-[11px] text-cyan-100/90 flex items-center gap-2 shrink-0">
        <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        <span className="truncate">{doc.thinkingSummary}</span>
      </div>

      {/* Área principal por formato */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 sara-scroll">
        {isSlides && activeSlide ? (
          <div className="max-w-4xl mx-auto space-y-4">
            <SlideCanvasView slide={activeSlide} totalSlides={slides.length} doc={doc} />

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                disabled={slideIdx === 0}
                className="px-3 py-1.5 rounded-lg bg-[#0D1117] border border-[#1E2433] disabled:opacity-40 text-xs text-white flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Anterior</span>
              </button>

              <span className="text-xs font-mono text-cyan-300">
                Slide {slideIdx + 1} de {slides.length}
              </span>

              <button
                type="button"
                onClick={() => setSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
                disabled={slideIdx >= slides.length - 1}
                className="px-3 py-1.5 rounded-lg bg-[#0D1117] border border-[#1E2433] disabled:opacity-40 text-xs text-white flex items-center gap-1 cursor-pointer"
              >
                <span>Seguinte</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {activeSlide.speakerNotes && (
              <div className="p-3 rounded-xl bg-[#0B101D] border border-[#1E2433] text-xs text-slate-200 space-y-1">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                  <MessageSquareText className="w-3.5 h-3.5" />
                  <span>Notas do Orador (Slide {slideIdx + 1})</span>
                </div>
                <p className="leading-relaxed text-slate-300">{activeSlide.speakerNotes}</p>
              </div>
            )}

            {/* Faixa de miniaturas */}
            <div className="flex items-center gap-2 overflow-x-auto pb-2 sara-scroll">
              {slides.map((s, idx) => (
                <button
                  key={s.slideNumber}
                  type="button"
                  onClick={() => setSlideIdx(idx)}
                  className={`min-w-[132px] max-w-[150px] text-left p-2 rounded-lg border transition shrink-0 cursor-pointer ${
                    idx === slideIdx
                      ? 'bg-cyan-500/20 border-cyan-400 text-white'
                      : 'bg-[#0D1117] border-[#1E2433] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <div className="text-[10px] font-mono text-cyan-300">
                    #{s.slideNumber} · {s.layout}
                  </div>
                  <div className="text-[11px] font-semibold truncate mt-0.5">{s.title}</div>
                </button>
              ))}
            </div>
          </div>
        ) : isExcel && activeSheet ? (
          <div className="space-y-3">
            {sheets.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto sara-scroll">
                {sheets.map((sh, idx) => (
                  <button
                    key={sh.name}
                    type="button"
                    onClick={() => setSheetIdx(idx)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition whitespace-nowrap ${
                      idx === sheetIdx
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                        : 'bg-[#0D1117] border-[#1E2433] text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {sh.name}
                  </button>
                ))}
              </div>
            )}

            <div className="rounded-xl bg-white text-slate-900 overflow-hidden shadow-xl border border-slate-300">
              <div
                className="px-4 py-2.5 text-white flex items-center justify-between gap-2"
                style={{ backgroundColor: doc.palette.primary }}
              >
                <div>
                  <div className="text-sm font-bold">{activeSheet.name}</div>
                  {activeSheet.subtitle && (
                    <div className="text-[11px] opacity-90">{activeSheet.subtitle}</div>
                  )}
                </div>
                <span className="text-[11px] font-mono bg-white/15 px-2 py-0.5 rounded">
                  {activeSheet.rows.length} linha(s) × {activeSheet.columns.length} coluna(s)
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-200 text-slate-600 font-mono text-[10px]">
                      <th className="w-10 px-2 py-1 border border-slate-300 text-center">#</th>
                      {activeSheet.columns.map((_, ci) => (
                        <th key={ci} className="px-2.5 py-1 border border-slate-300 text-center">
                          {getColumnLetter(ci)}
                        </th>
                      ))}
                    </tr>
                    <tr style={{ backgroundColor: doc.palette.surface }}>
                      <td className="px-2 py-2 border border-slate-300 text-center font-mono text-[10px] text-slate-500">
                        1
                      </td>
                      {activeSheet.columns.map((col, ci) => (
                        <th
                          key={ci}
                          className="px-3 py-2 border border-slate-300 font-bold text-left"
                          style={{ color: doc.palette.secondary }}
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeSheet.rows.map((row, ri) => (
                      <tr key={ri} className={ri % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                        <td className="px-2 py-1.5 border border-slate-200 text-center font-mono text-[10px] text-slate-400">
                          {ri + 2}
                        </td>
                        {activeSheet.columns.map((_, ci) => {
                          const cell = row?.[ci] ?? '';
                          const isNum = typeof cell === 'number';
                          return (
                            <td
                              key={ci}
                              className={`px-3 py-1.5 border border-slate-200 ${
                                isNum ? 'text-right font-mono tabular-nums' : 'text-left'
                              }`}
                            >
                              {String(cell)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {activeSheet.summaryNote && (
                <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-600">
                  {activeSheet.summaryNote}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Visualização em papel editorial para PDF & Word */
          <div className="max-w-3xl mx-auto space-y-5">
            {doc.includeCover && (
              <div
                className="rounded-xl overflow-hidden shadow-2xl border border-slate-300"
                style={{ backgroundColor: doc.palette.background, color: doc.palette.text }}
              >
                <div
                  className="p-8 sm:p-10 text-white space-y-3"
                  style={{ backgroundColor: doc.palette.primary }}
                >
                  <div className="text-[11px] font-bold uppercase tracking-widest opacity-85">
                    {doc.themeCategory.replace(/_/g, ' ')}
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight">
                    {doc.title}
                  </h2>
                  {doc.subtitle && <p className="text-sm opacity-90">{doc.subtitle}</p>}
                </div>
                <div className="h-1.5" style={{ backgroundColor: doc.palette.accent }} />
                <div className="p-6 sm:p-8 space-y-4">
                  <div
                    className="p-4 rounded-lg text-xs leading-relaxed"
                    style={{ backgroundColor: doc.palette.surface }}
                  >
                    <strong style={{ color: doc.palette.secondary }}>Estrutura Pensada: </strong>
                    {doc.thinkingSummary}
                  </div>
                  <div
                    className="flex items-center justify-between text-xs pt-2 border-t border-slate-200"
                    style={{ color: doc.palette.mutedText }}
                  >
                    <span>Por: {doc.authorOrOrg || 'Documento Técnico'}</span>
                    <span>{doc.dateLabel}</span>
                  </div>
                </div>
              </div>
            )}

            <div
              className="rounded-xl shadow-2xl border border-slate-300 p-7 sm:p-10 space-y-4"
              style={{
                backgroundColor: doc.palette.background,
                color: doc.palette.text,
                fontFamily: editorialFontCss,
                lineHeight: doc.typography?.lineSpacing || 1.5,
                textAlign: doc.typography?.alignment === 'center' ? 'center' : doc.typography?.alignment === 'left' ? 'left' : 'justify',
              }}
            >
              {!doc.includeCover && (
                <div
                  className="pb-4 border-b-2 space-y-1"
                  style={{ borderBottomColor: doc.palette.primary }}
                >
                  <h2
                    className="text-xl sm:text-2xl font-extrabold"
                    style={{ color: doc.palette.secondary }}
                  >
                    {doc.title}
                  </h2>
                  {doc.subtitle && (
                    <p className="text-xs sm:text-sm" style={{ color: doc.palette.mutedText }}>
                      {doc.subtitle}
                    </p>
                  )}
                </div>
              )}

              {doc.includeToc && (
                <div
                  className="p-4 rounded-lg border border-slate-200 space-y-1.5"
                  style={{ backgroundColor: doc.palette.surface }}
                >
                  <div className="text-xs font-extrabold uppercase" style={{ color: doc.palette.primary }}>
                    Sumário
                  </div>
                  {(doc.blocks || [])
                    .filter((b) => b.type === 'heading' && (b.title || b.text))
                    .map((b, idx) => (
                      <div key={idx} className="text-xs flex justify-between border-b border-slate-200/70 pb-0.5">
                        <span>
                          {idx + 1}. {b.title || b.text}
                        </span>
                        <span className="font-mono opacity-60">Secção {idx + 1}</span>
                      </div>
                    ))}
                </div>
              )}

              {(doc.blocks || []).map((blk, idx) => (
                <DocumentBlockView key={idx} blk={blk} doc={doc} />
              ))}

              {Array.isArray(doc.references) && doc.references.length > 0 && (
                <div className="pt-4 border-t border-slate-200 space-y-1.5 text-left">
                  <div className="text-sm font-bold" style={{ color: doc.palette.primary }}>
                    Referências
                  </div>
                  {doc.references.map((ref, idx) => (
                    <div key={idx} className="text-xs text-slate-600">
                      [{idx + 1}] {ref}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
