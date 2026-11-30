import React, { useEffect, useState } from 'react';
import {
  X,
  FolderOpen,
  FileText,
  Presentation,
  FileSpreadsheet,
  FileType2,
  Image as ImageIcon,
  Upload,
  Trash2,
  Eye,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
} from 'lucide-react';
import type {
  AdaptiveDocumentBlueprint,
  DocumentDependencyStatus,
  DocumentStorageEntry,
} from '../types/builder';
import {
  checkDocumentDependencies,
  deleteStorageDocument,
  listStorageDocuments,
} from '../services/documentStorageService';
import {
  exportDocumentToExcel,
  exportDocumentToPdf,
  exportDocumentToPowerPoint,
  exportDocumentToWord,
} from '../services/documentExporter';

interface StorageDocumentsDrawerProps {
  open: boolean;
  onClose: () => void;
  onOpenDocumentInPanel: (doc: AdaptiveDocumentBlueprint) => void;
}

type FolderFilter = 'all' | 'docs' | 'slides' | 'images' | 'uploads';

export const StorageDocumentsDrawer: React.FC<StorageDocumentsDrawerProps> = ({
  open,
  onClose,
  onOpenDocumentInPanel,
}) => {
  const [items, setItems] = useState<DocumentStorageEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<FolderFilter>('all');
  const [deps, setDeps] = useState<DocumentDependencyStatus | null>(null);
  const [copiedPip, setCopiedPip] = useState(false);

  const loadAll = async (refreshDeps = false) => {
    setLoading(true);
    try {
      const [list, depStatus] = await Promise.all([
        listStorageDocuments(),
        checkDocumentDependencies(refreshDeps),
      ]);
      setItems(list);
      setDeps(depStatus);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      void loadAll(false);
    }
  }, [open]);

  if (!open) return null;

  const filtered = items.filter((it) => {
    if (filter === 'all') return true;
    if (filter === 'docs') return it.tipo === 'pdf' || it.tipo === 'word' || it.tipo === 'excel';
    if (filter === 'slides') return it.tipo === 'slides';
    if (filter === 'images') return it.tipo === 'image';
    if (filter === 'uploads') return it.tipo === 'upload';
    return true;
  });

  const handleDelete = async (id: string) => {
    const res = await deleteStorageDocument({ id });
    setItems(res.remaining);
  };

  const handleDownloadEntry = async (item: DocumentStorageEntry) => {
    if (item.caminho && !item.caminho.startsWith('local')) {
      const url = `/api/storage/file?caminho=${encodeURIComponent(item.caminho)}`;
      try {
        const res = await fetch(url);
        if (res.ok) {
          const blob = await res.blob();
          const a = document.createElement('a');
          const objUrl = URL.createObjectURL(blob);
          a.href = objUrl;
          a.download = item.nome;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(objUrl), 3000);
          return;
        }
      } catch {
        // fallback to blueprint regeneration
      }
    }
    if (item.blueprint) {
      if (item.blueprint.format === 'slides') await exportDocumentToPowerPoint(item.blueprint);
      else if (item.blueprint.format === 'word') await exportDocumentToWord(item.blueprint);
      else if (item.blueprint.format === 'excel') exportDocumentToExcel(item.blueprint);
      else await exportDocumentToPdf(item.blueprint);
    }
  };

  const getIcon = (tipo: DocumentStorageEntry['tipo']) => {
    if (tipo === 'slides') return Presentation;
    if (tipo === 'excel') return FileSpreadsheet;
    if (tipo === 'word') return FileType2;
    if (tipo === 'image') return ImageIcon;
    if (tipo === 'upload') return Upload;
    return FileText;
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-4xl max-h-[88vh] rounded-2xl bg-[#070B14] border border-cyan-500/40 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 py-3 bg-[#090D16] border-b border-[#1E2433] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center">
              <FolderOpen className="w-4 h-4 text-cyan-300" />
            </div>
            <div>
              <div className="text-sm font-bold text-white">Storage de Documentos — SARA v4.0</div>
              <div className="text-[11px] font-mono text-slate-400">
                storage/docs · storage/slides · storage/images · storage/uploads · index.json
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAll(true)}
              className="p-1.5 rounded-lg bg-[#0D1322] border border-[#1E2433] text-slate-300 hover:text-white cursor-pointer"
              title="Atualizar lista e dependências"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1.5 rounded-lg bg-[#0D1322] hover:bg-rose-500/20 border border-[#1E2433] text-xs font-semibold text-slate-200 flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Fechar</span>
            </button>
          </div>
        </div>

        {/* Estado das Dependências (Parte 0) */}
        {deps && (
          <div className="px-4 py-2.5 bg-[#050810] border-b border-[#1E2433] space-y-1.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-2 text-emerald-300 font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Motor Ativo: {deps.activeEngine}</span>
              </div>
              <span className="text-[10px] font-mono text-slate-400">
                Node Engines: jsPDF ✓ · PptxGenJS ✓ · docx ✓ · xlsx ✓
              </span>
            </div>

            {!deps.pythonReady && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] bg-amber-950/30 border border-amber-500/30 rounded-lg px-2.5 py-1.5 text-amber-200">
                <div className="flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>
                    Motor Python local ({deps.python?.missing?.slice(0, 4).join(', ')}...) não instalado neste servidor — a usar motor nativo v4.0. Para instalar localmente:
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(deps.python.installCommand).catch(() => {});
                    setCopiedPip(true);
                    setTimeout(() => setCopiedPip(false), 2000);
                  }}
                  className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 font-mono flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copiedPip ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedPip ? 'Copiado' : 'Copiar pip install'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Filtros por Pasta */}
        <div className="px-4 py-2 bg-[#090D16] border-b border-[#1E2433] flex items-center gap-1.5 overflow-x-auto sara-scroll shrink-0">
          {(
            [
              ['all', `Tudo (${items.length})`],
              ['docs', 'storage/docs/'],
              ['slides', 'storage/slides/'],
              ['images', 'storage/images/'],
              ['uploads', 'storage/uploads/'],
            ] as Array<[FolderFilter, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3 py-1 rounded-lg text-xs font-mono border cursor-pointer transition whitespace-nowrap ${
                filter === key
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                  : 'bg-[#0D1322] border-[#1E2433] text-slate-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Lista de Documentos */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5 sara-scroll">
          {filtered.length === 0 ? (
            <div className="text-center py-12 text-xs text-slate-400 space-y-1">
              <p className="font-semibold text-slate-300">Nenhum documento encontrado nesta pasta.</p>
              <p>Pede "SARA, gera PDF sobre..." ou "SARA, faz slides sobre..." para criar e guardar automaticamente.</p>
            </div>
          ) : (
            filtered.map((item) => {
              const Icon = getIcon(item.tipo);
              return (
                <div
                  key={item.id}
                  className="p-3 rounded-xl bg-[#0D1117] border border-[#1E2433] hover:border-cyan-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#161B22] border border-[#2A3241] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-cyan-300" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-bold text-white truncate">{item.titulo}</div>
                      <div className="text-[11px] font-mono text-cyan-300 truncate">{item.caminho}</div>
                      <div className="text-[10px] text-slate-400 flex flex-wrap gap-2">
                        <span>Data: {item.data}</span>
                        <span>Tipo: {item.tipo.toUpperCase()}</span>
                        {item.sizeBytes ? <span>{Math.max(1, Math.round(item.sizeBytes / 1024))} KB</span> : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.blueprint && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenDocumentInPanel(item.blueprint!);
                          onClose();
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-100 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Abrir no Painel</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleDownloadEntry(item)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#161B22] hover:bg-[#1E2433] border border-[#2A3241] text-slate-200 text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Baixar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      className="p-1.5 rounded-lg bg-[#161B22] hover:bg-rose-500/20 border border-[#2A3241] text-rose-300 cursor-pointer"
                      title="Apagar do storage"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
