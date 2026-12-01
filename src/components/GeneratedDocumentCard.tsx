import React, { useState } from 'react';
import {
  FileText,
  Presentation,
  FileSpreadsheet,
  FileType2,
  Download,
  Eye,
  Loader2,
  Sparkles,
  CheckCircle2,
  FolderOpen,
} from 'lucide-react';
import type { AdaptiveDocumentBlueprint } from '../types/builder';
import {
  exportDocumentToExcel,
  exportDocumentToPdf,
  exportDocumentToPowerPoint,
  exportDocumentToWord,
} from '../services/documentExporter';

interface GeneratedDocumentCardProps {
  doc: AdaptiveDocumentBlueprint;
  onOpenPreview?: (doc: AdaptiveDocumentBlueprint) => void;
  onOpenStorageList?: () => void;
}

const THEME_LABELS: Record<string, string> = {
  resume: 'Currículo',
  company_report: 'Relatório de Empresa',
  school_presentation: 'Apresentação Escolar',
  business_proposal: 'Proposta de Negócio',
  quick_summary: 'Resumo Rápido',
  marketing_pitch: 'Marketing',
  site_capture: 'Conteúdo do Site',
  financial_ledger: 'Controlo / Planilha',
  technical_manual: 'Guia Técnico',
  custom: 'Personalizado',
};

export const GeneratedDocumentCard: React.FC<GeneratedDocumentCardProps> = ({
  doc,
  onOpenPreview,
  onOpenStorageList,
}) => {
  const [downloading, setDownloading] = useState(false);

  const isSlides = doc.format === 'slides';
  const isExcel = doc.format === 'excel';
  const isWord = doc.format === 'word';

  const primaryButtonLabel = isSlides
    ? 'Baixar PowerPoint'
    : isExcel
    ? 'Baixar Excel'
    : isWord
    ? 'Baixar Word'
    : 'Baixar PDF';

  const formatTitle = isSlides
    ? 'Apresentação PowerPoint (.pptx)'
    : isExcel
    ? 'Planilha Excel (.xlsx)'
    : isWord
    ? 'Documento Word (.docx)'
    : 'Documento PDF (.pdf)';

  const countBadge = isSlides
    ? `${doc.slides?.length || 0} slide(s)`
    : isExcel
    ? `${doc.sheets?.length || 1} folha(s)`
    : `${doc.estimatedPages || Math.max(1, Math.ceil((doc.blocks?.length || 2) / 3))} página(s)`;

  const handleDownloadPrimary = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      if (isSlides) {
        await exportDocumentToPowerPoint(doc);
      } else if (isExcel) {
        exportDocumentToExcel(doc);
      } else if (isWord) {
        await exportDocumentToWord(doc);
      } else {
        await exportDocumentToPdf(doc);
      }
    } finally {
      setDownloading(false);
    }
  };

  const IconComp = isSlides
    ? Presentation
    : isExcel
    ? FileSpreadsheet
    : isWord
    ? FileType2
    : FileText;

  const passedChecks = doc.qualityAudit?.checks?.filter((c) => c.ok).length || 0;
  const totalChecks = doc.qualityAudit?.checks?.length || 0;

  return (
    <div className="mt-3 rounded-xl bg-[#070B14] border border-cyan-500/35 p-3.5 space-y-2.5 shadow-[0_0_24px_rgba(6,182,212,0.1)]">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border border-white/15"
            style={{ backgroundColor: doc.palette.primary }}
          >
            <IconComp className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">{doc.title}</div>
            <div className="text-[10px] font-mono text-cyan-300 truncate">
              {formatTitle} · {countBadge}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {doc.versionNumber && (
            <span className="px-2 py-0.5 rounded bg-violet-500/20 border border-violet-400/35 text-[10px] font-mono text-violet-200">
              Versão {doc.versionNumber}
            </span>
          )}
          <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/30 text-[10px] font-mono text-cyan-200">
            {THEME_LABELS[doc.themeCategory] || 'Adaptativo'}
          </span>
        </div>
      </div>

      <div className="p-2.5 rounded-lg bg-[#05080F] border border-[#1E2433] text-[11px] text-[#CBD5E1] leading-relaxed flex items-start gap-2">
        <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
        <span>{doc.thinkingSummary}</span>
      </div>

      {(doc.savedStoragePath || totalChecks > 0) && (
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
          {totalChecks > 0 && (
            <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" />
              Qualidade {passedChecks}/{totalChecks}
            </span>
          )}
          {doc.savedStoragePath && (
            <span className="px-2 py-0.5 rounded bg-[#0D1322] border border-[#1E2433] text-slate-300 truncate max-w-full">
              {doc.savedStoragePath}
            </span>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={handleDownloadPrimary}
          disabled={downloading}
          className="px-3.5 py-2 rounded-lg bg-gradient-to-r from-[#3B82F6] to-[#8B5CF6] hover:opacity-95 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition shadow-md"
        >
          {downloading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          <span>{primaryButtonLabel}</span>
        </button>

        {onOpenPreview && (
          <button
            type="button"
            onClick={() => onOpenPreview(doc)}
            className="px-3 py-2 rounded-lg bg-[#0D1322] hover:bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Ver no Preview</span>
          </button>
        )}

        {onOpenStorageList && (
          <button
            type="button"
            onClick={onOpenStorageList}
            className="px-2.5 py-2 rounded-lg bg-[#0D1322] hover:bg-slate-800 border border-[#1E2433] text-slate-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-300" />
            <span>Storage</span>
          </button>
        )}
      </div>
    </div>
  );
};
