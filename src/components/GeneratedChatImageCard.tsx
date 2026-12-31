import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  RefreshCw,
  UserCheck,
  Sparkles,
  Check,
  Palette,
  Camera,
  Brush,
  Box,
  Crown,
  X,
  ZoomIn,
  AlertCircle,
} from 'lucide-react';
import {
  IMAGE_CREATING_MESSAGE,
  IMAGE_CREATING_TOP_MESSAGE,
  IMAGE_GENERIC_ERROR_MESSAGE,
  IMAGE_STYLE_OPTIONS,
  normalizeImageDisplaySrc,
  type SaraImageStyle,
} from '../services/imageGenService';

interface GeneratedChatImageCardProps {
  imageUrl?: string;
  isGenerating?: boolean;
  generationStageLabel?: string;
  isTopQuality?: boolean;
  awaitingStyle?: boolean;
  activeStyle?: SaraImageStyle;
  prompt: string;
  compact?: boolean;
  large?: boolean;
  errorMessage?: string;
  onSelectStyle: (style: SaraImageStyle) => void;
  onDownload: () => void;
  onRegenerate: () => void;
  onCancel?: () => void;
  onTopQuality?: () => void;
  onUseAsProfilePhoto: () => Promise<void> | void;
}

const STYLE_ICONS: Record<SaraImageStyle, React.ReactNode> = {
  realistic: <Camera className="w-3.5 h-3.5 text-cyan-300 shrink-0" />,
  drawing: <Brush className="w-3.5 h-3.5 text-purple-300 shrink-0" />,
  pixar3d: <Box className="w-3.5 h-3.5 text-amber-300 shrink-0" />,
};

export const GeneratedChatImageCard: React.FC<GeneratedChatImageCardProps> = ({
  imageUrl,
  isGenerating = false,
  generationStageLabel,
  isTopQuality = false,
  awaitingStyle = false,
  activeStyle = 'realistic',
  prompt,
  compact = false,
  large = false,
  errorMessage,
  onSelectStyle,
  onDownload,
  onRegenerate,
  onCancel,
  onTopQuality,
  onUseAsProfilePhoto,
}) => {
  const [appliedProfile, setAppliedProfile] = useState(false);
  const [pickingNewStyle, setPickingNewStyle] = useState(false);
  const [imgLoadFailed, setImgLoadFailed] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const normalizedSrc = useMemo(() => normalizeImageDisplaySrc(imageUrl), [imageUrl]);

  useEffect(() => {
    setImgLoadFailed(false);
  }, [normalizedSrc]);

  useEffect(() => {
    if (!isGenerating) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 500);
    return () => clearInterval(timer);
  }, [isGenerating, prompt]);

  if (isGenerating) {
    const label =
      generationStageLabel ||
      (isTopQuality ? IMAGE_CREATING_TOP_MESSAGE : IMAGE_CREATING_MESSAGE);
    const stepIdx = /carregar/i.test(label)
      ? 3
      : /alternativo|gerar/i.test(label)
      ? 2
      : 1;

    return (
      <div className="mt-2 rounded-xl border border-cyan-500/40 bg-[#040B1A] p-5 flex flex-col items-center justify-center gap-3 text-center shadow-[0_0_24px_rgba(0,229,255,0.12)]">
        <div className="w-11 h-11 rounded-full bg-cyan-500/15 border border-cyan-400/50 flex items-center justify-center">
          <Sparkles className="w-5 h-5 text-[#00E5FF] animate-spin" />
        </div>
        <div className="space-y-1">
          <div className="text-xs sm:text-sm font-bold text-cyan-200 tracking-wide">
            {label}
          </div>
          <div className="flex items-center justify-center gap-2 text-[10px] font-mono text-slate-400 tabular-nums">
            <span className={stepIdx >= 1 ? 'text-cyan-300 font-bold' : ''}>1. Preparar</span>
            <span>·</span>
            <span className={stepIdx >= 2 ? 'text-cyan-300 font-bold' : ''}>2. Gerar</span>
            <span>·</span>
            <span className={stepIdx >= 3 ? 'text-emerald-300 font-bold' : ''}>3. Carregar</span>
            <span>·</span>
            <span className="text-cyan-200">{elapsedSec}s</span>
          </div>
        </div>
        {prompt && (
          <div className="text-[11px] text-slate-400 line-clamp-2 max-w-full">{prompt}</div>
        )}
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/50 text-[11px] font-bold text-rose-200 flex items-center gap-1.5 cursor-pointer transition"
          >
            <X className="w-3.5 h-3.5" />
            <span>Cancelar</span>
          </button>
        )}
      </div>
    );
  }

  if (awaitingStyle) {
    return (
      <div className="mt-2 rounded-xl border border-cyan-500/35 bg-[#040B1A] p-3.5 space-y-2.5">
        {prompt && (
          <div className="text-[11px] text-slate-300 line-clamp-2">
            <span className="text-slate-500">Descrição: </span>
            {prompt}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {IMAGE_STYLE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setPickingNewStyle(false);
                onSelectStyle(opt.id);
              }}
              className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition ${
                opt.id === 'realistic'
                  ? 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-400/60 text-cyan-100'
                  : 'bg-[#09162E] hover:bg-purple-500/20 border-purple-500/40 text-slate-100'
              }`}
            >
              {STYLE_ICONS[opt.id]}
              <span>{opt.label}</span>
              {opt.id === 'realistic' && (
                <span className="text-[9px] text-cyan-300/80 font-normal">(Padrão)</span>
              )}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (!normalizedSrc) {
    if (errorMessage) {
      return (
        <div className="mt-2 rounded-xl border border-rose-500/40 bg-[#12060D] p-4 flex flex-col items-center justify-center gap-2.5 text-center">
          <div className="flex items-center gap-1.5 text-rose-300 text-xs font-bold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Não foi possível gerar a imagem</span>
          </div>
          <div className="text-xs text-rose-100/90 leading-relaxed max-w-md">
            {errorMessage || IMAGE_GENERIC_ERROR_MESSAGE}
          </div>
          <button
            type="button"
            onClick={onRegenerate}
            className="px-3.5 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/60 text-[11px] font-bold text-cyan-100 flex items-center gap-1.5 cursor-pointer transition"
          >
            <RefreshCw className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            <span>Tentar outra vez</span>
          </button>
        </div>
      );
    }
    return null;
  }

  const handleApplyProfile = async () => {
    await onUseAsProfilePhoto();
    setAppliedProfile(true);
    setTimeout(() => setAppliedProfile(false), 2600);
  };

  return (
    <>
      <div className="mt-2 space-y-2.5 w-full">
        <div className="relative group w-full rounded-xl overflow-hidden border border-cyan-500/40 bg-[#030814] shadow-[0_8px_28px_rgba(0,229,255,0.14)] flex items-center justify-center">
          {imgLoadFailed ? (
            <div className="p-6 text-center space-y-2">
              <div className="text-xs text-slate-200">{IMAGE_GENERIC_ERROR_MESSAGE}</div>
              <button
                type="button"
                onClick={onRegenerate}
                className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-[11px] font-bold text-cyan-100 cursor-pointer"
              >
                Tentar outra vez
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              className="w-full cursor-zoom-in block relative"
              title="Toca para ampliar"
            >
              <img
                src={normalizedSrc}
                alt={prompt || 'Imagem gerada pela SARA'}
                onError={() => setImgLoadFailed(true)}
                className={`w-full ${
                  large ? 'max-h-[540px]' : compact ? 'max-h-[340px]' : 'max-h-[440px]'
                } object-contain mx-auto block`}
              />
              <span className="absolute top-2 right-2 px-2 py-1 rounded-lg bg-black/65 border border-cyan-400/40 text-cyan-100 text-[10px] font-bold flex items-center gap-1 opacity-80 group-hover:opacity-100 transition">
                <ZoomIn className="w-3 h-3" />
                <span>Ampliar</span>
              </span>
            </button>
          )}
        </div>

        {pickingNewStyle ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {IMAGE_STYLE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPickingNewStyle(false);
                  onSelectStyle(opt.id);
                }}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition ${
                  activeStyle === opt.id
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                    : 'bg-[#09162E] hover:bg-purple-500/20 border-purple-500/40 text-slate-100'
                }`}
              >
                {STYLE_ICONS[opt.id]}
                <span>{opt.label}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPickingNewStyle(false)}
              className="px-2 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-300 cursor-pointer transition"
            >
              Cancelar
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onDownload}
              className="px-2.5 py-1.5 rounded-lg bg-[#09162E] hover:bg-cyan-500/20 border border-cyan-500/40 text-[11px] font-bold text-cyan-100 flex items-center gap-1.5 cursor-pointer transition"
            >
              <Download className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
              <span>Baixar</span>
            </button>

            <button
              type="button"
              onClick={onRegenerate}
              className="px-2.5 py-1.5 rounded-lg bg-[#09162E] hover:bg-purple-500/20 border border-purple-500/40 text-[11px] font-bold text-purple-100 flex items-center gap-1.5 cursor-pointer transition"
            >
              <RefreshCw className="w-3.5 h-3.5 text-purple-300 shrink-0" />
              <span>Tentar outra</span>
            </button>

            <button
              type="button"
              onClick={() => void handleApplyProfile()}
              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition ${
                appliedProfile
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                  : 'bg-[#09162E] hover:bg-emerald-500/20 border-emerald-500/40 text-emerald-100'
              }`}
            >
              {appliedProfile ? (
                <Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              ) : (
                <UserCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              )}
              <span>{appliedProfile ? 'Foto Aplicada' : 'Foto de Perfil'}</span>
            </button>

            <button
              type="button"
              onClick={() => setPickingNewStyle(true)}
              className="px-2.5 py-1.5 rounded-lg bg-[#09162E] hover:bg-amber-500/20 border border-amber-500/40 text-[11px] font-bold text-amber-100 flex items-center gap-1.5 cursor-pointer transition"
            >
              <Palette className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>Estilo</span>
            </button>

            {onTopQuality && (
              <button
                type="button"
                onClick={onTopQuality}
                className="px-2.5 py-1.5 rounded-lg bg-[#09162E] hover:bg-fuchsia-500/20 border border-fuchsia-500/40 text-[11px] font-bold text-fuchsia-100 flex items-center gap-1.5 cursor-pointer transition"
              >
                <Crown className="w-3.5 h-3.5 text-fuchsia-300 shrink-0" />
                <span>Top</span>
              </button>
            )}
          </div>
        )}
      </div>

      {lightboxOpen && (
        <div
          className="fixed inset-0 z-[200] bg-black/92 flex flex-col items-center justify-center p-4 gap-3"
          onClick={() => setLightboxOpen(false)}
        >
          <div className="w-full max-w-4xl flex items-center justify-between gap-2" onClick={(e) => e.stopPropagation()}>
            <div className="text-xs text-slate-200 truncate max-w-[70%]">{prompt}</div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onDownload}
                className="px-3 py-1.5 rounded-xl bg-cyan-500/25 border border-cyan-400/60 text-cyan-100 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Baixar</span>
              </button>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                className="p-2 rounded-xl bg-slate-900 border border-slate-600 text-white cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <img
            src={normalizedSrc}
            alt={prompt || 'Imagem ampliada'}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82vh] max-w-full object-contain rounded-xl border border-cyan-500/35"
          />
        </div>
      )}
    </>
  );
};
