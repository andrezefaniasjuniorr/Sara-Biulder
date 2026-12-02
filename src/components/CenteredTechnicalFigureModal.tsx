import React, { useEffect, useMemo, useState } from 'react';
import { Download, Camera, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { svgMarkupToPngDataUrlAsync } from '../services/technicalSvgEngine';

export interface CenteredTechnicalFigureData {
  id?: string;
  title: string;
  subtitle?: string;
  svgMarkup?: string;
  imageDataUrl?: string;
  description?: string;
  legend?: string[];
}

interface CenteredTechnicalFigureModalProps {
  figure: CenteredTechnicalFigureData | null;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

function normalizeResponsiveSvgForModal(rawSvg: string): string {
  const cleaned = String(rawSvg || '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, '')
    .trim();

  const match = cleaned.match(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/i);
  if (!match) return '';

  let attrs = match[1] || '';
  const inner = match[2] || '';
  if (!/\bviewBox\s*=/i.test(attrs)) {
    attrs += ' viewBox="0 0 920 520"';
  }
  attrs = attrs
    .replace(/\bwidth\s*=\s*(['"])[^'"]*\1/gi, '')
    .replace(/\bheight\s*=\s*(['"])[^'"]*\1/gi, '')
    .replace(/\bpreserveAspectRatio\s*=\s*(['"])[^'"]*\1/gi, '');

  return `<svg ${attrs.trim()} width="100%" height="100%" preserveAspectRatio="xMidYMid meet" style="display:block;width:100%;height:100%;max-width:100%;max-height:100%;">${inner}</svg>`;
}

export const CenteredTechnicalFigureModal: React.FC<CenteredTechnicalFigureModalProps> = ({
  figure,
  onClose,
  onNotify,
}) => {
  const [zoom, setZoom] = useState(1);
  const [isExportingPng, setIsExportingPng] = useState(false);

  useEffect(() => {
    setZoom(1);
  }, [figure?.id, figure?.title, figure?.svgMarkup, figure?.imageDataUrl]);

  useEffect(() => {
    if (!figure) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(0.6, Number((z - 0.25).toFixed(2))));
      } else if (e.key === '0') {
        setZoom(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [figure, onClose]);

  const normalizedSvg = useMemo(
    () => (figure?.svgMarkup ? normalizeResponsiveSvgForModal(figure.svgMarkup) : ''),
    [figure]
  );

  if (!figure || (!normalizedSvg && !figure.imageDataUrl)) return null;

  const zoomPct = Math.round(zoom * 100);

  const handleDownloadSvg = () => {
    if (!figure.svgMarkup) return;
    const blob = new Blob([figure.svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(figure.title || 'figura-tecnica')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify?.('Figura SVG descarregada.');
  };

  const handleExportPng = async () => {
    setIsExportingPng(true);
    try {
      let pngUrl: string | null = null;
      if (figure.svgMarkup) {
        pngUrl = await svgMarkupToPngDataUrlAsync(figure.svgMarkup, 1600, 905);
      } else if (figure.imageDataUrl) {
        pngUrl = figure.imageDataUrl;
      }
      if (!pngUrl) {
        onNotify?.('Não foi possível converter para PNG.');
        return;
      }
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `${(figure.title || 'figura-tecnica')
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-|-$/g, '')}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      onNotify?.('Imagem descarregada em alta definição.');
    } finally {
      setIsExportingPng(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-5 bg-[#020611]/92 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={figure.title}
    >
      <div className="w-[90vw] max-w-[1440px] max-h-[92vh] rounded-2xl bg-[#050C1B] border border-cyan-400/50 shadow-[0_0_64px_rgba(0,229,255,0.22)] flex flex-col overflow-hidden">
        {/* Cabeçalho com título e controlos de zoom/exportação */}
        <div className="px-4 sm:px-6 py-3.5 bg-[#071226] border-b border-cyan-500/30 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <h2 className="text-base sm:text-lg font-bold text-white truncate">
              {figure.title}
            </h2>
            {figure.subtitle && (
              <p className="text-xs sm:text-sm text-cyan-200/85 truncate mt-0.5">
                {figure.subtitle}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center rounded-xl bg-[#030916] border border-cyan-500/35 p-1 gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.25).toFixed(2))))}
                className="min-h-[38px] min-w-[38px] px-2.5 rounded-lg text-cyan-200 hover:bg-cyan-500/20 transition flex items-center justify-center cursor-pointer"
                title="Diminuir zoom (-)"
                aria-label="Diminuir zoom"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs sm:text-sm font-mono font-bold text-white tabular-nums min-w-[54px] text-center">
                {zoomPct}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                className="min-h-[38px] min-w-[38px] px-2.5 rounded-lg text-cyan-200 hover:bg-cyan-500/20 transition flex items-center justify-center cursor-pointer"
                title="Aumentar zoom (+)"
                aria-label="Aumentar zoom"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              {zoom !== 1 && (
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="min-h-[38px] px-2.5 rounded-lg text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 transition flex items-center gap-1 cursor-pointer"
                  title="Repor visualização completa (0)"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Ajustar</span>
                </button>
              )}
            </div>

            {figure.svgMarkup && (
              <button
                type="button"
                onClick={handleDownloadSvg}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#0A162C] border border-cyan-500/40 text-xs sm:text-sm font-semibold text-cyan-100 hover:bg-cyan-500/20 transition flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>SVG</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleExportPng()}
              disabled={isExportingPng}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#0A162C] border border-cyan-500/40 text-xs sm:text-sm font-semibold text-cyan-100 hover:bg-cyan-500/20 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Camera className="w-4 h-4" />
              <span>{isExportingPng ? 'A exportar...' : 'Baixar imagem'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 rounded-xl bg-rose-600/25 border border-rose-400/60 text-xs sm:text-sm font-bold text-rose-100 hover:bg-rose-600/40 transition flex items-center gap-1.5 cursor-pointer"
              title="Fechar figura (Esc)"
            >
              <X className="w-4 h-4" />
              <span>Fechar</span>
            </button>
          </div>
        </div>

        {/* Área central da figura: 100% visível ao abrir sem cortes, com zoom fluido */}
        <div
          className={`w-full h-[54vh] sm:h-[62vh] bg-[#040914] flex items-center justify-center p-3 sm:p-5 ${
            zoom > 1 ? 'overflow-auto' : 'overflow-hidden'
          }`}
        >
          {normalizedSvg ? (
            <div
              className="w-full h-full flex items-center justify-center transition-transform duration-200 origin-center"
              style={
                zoom === 1
                  ? { width: '100%', height: '100%' }
                  : {
                      width: `${zoomPct}%`,
                      height: `${zoomPct}%`,
                      minWidth: `${zoomPct}%`,
                      minHeight: `${zoomPct}%`,
                    }
              }
              dangerouslySetInnerHTML={{ __html: normalizedSvg }}
            />
          ) : (
            <div
              className="w-full h-full flex items-center justify-center transition-transform duration-200 origin-center"
              style={{ transform: `scale(${zoom})` }}
            >
              <img
                src={figure.imageDataUrl}
                alt={figure.title}
                className="max-w-full max-h-full object-contain rounded-lg bg-white p-2"
              />
            </div>
          )}
        </div>

        {/* Legenda grande e legível em baixo */}
        <div className="px-5 py-3.5 bg-[#071226] border-t border-cyan-500/30 shrink-0 space-y-1.5 max-h-[20vh] overflow-y-auto">
          <div className="text-xs sm:text-sm font-bold uppercase tracking-wider text-cyan-300">
            Legenda e Detalhes Técnicos
          </div>
          {figure.description && (
            <p className="text-sm sm:text-[15px] text-slate-100 leading-relaxed">
              {figure.description}
            </p>
          )}
          {Array.isArray(figure.legend) && figure.legend.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-1 text-xs sm:text-sm text-slate-200 pt-1">
              {figure.legend.map((item, idx) => (
                <div key={idx} className="truncate">
                  <span className="font-mono font-bold text-cyan-300 mr-1.5">{idx + 1}.</span>
                  <span>{item}</span>
                </div>
              ))}
            </div>
          )}
          {!figure.description && (!figure.legend || figure.legend.length === 0) && (
            <p className="text-sm text-slate-200 leading-relaxed">
              Figura técnica exibida em escala completa. Utiliza os botões + / - para ampliar pormenores ou exporta em SVG/PNG.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
