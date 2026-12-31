import React from 'react';
import { Send, X } from 'lucide-react';
import type { ListeningSilenceState } from '../../utils/listeningSettings';

interface ListeningSilenceRingProps {
  silenceState: ListeningSilenceState;
  interimText: string;
  onSendNow: () => void;
  onCancel: () => void;
}

export const ListeningSilenceRing: React.FC<ListeningSilenceRingProps> = ({
  silenceState,
  interimText,
  onSendNow,
  onCancel,
}) => {
  const hasInterim = Boolean(interimText.trim());
  const isCountingDown = silenceState.active && silenceState.totalMs > 0;
  if (!hasInterim && !isCountingDown && !silenceState.isLongSegment) return null;

  const size = 28;
  const stroke = 2.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = isCountingDown
    ? Math.max(0, Math.min(1, 1 - silenceState.remainingMs / silenceState.totalMs))
    : 0;
  const dashOffset = circumference * (1 - progress);
  const remainingSec = isCountingDown
    ? (silenceState.remainingMs / 1000).toFixed(1)
    : null;

  const reasonLabel =
    silenceState.reason === 'frase_incompleta'
      ? 'A esperar fim da frase'
      : silenceState.reason === 'frase_completa'
      ? 'A enviar'
      : silenceState.reason === 'modo_paciente'
      ? 'Modo paciente'
      : 'Pausa';

  return (
    <div className="mb-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/12 border border-emerald-400/40 text-[10px] text-emerald-100 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        {isCountingDown ? (
          <button
            type="button"
            onClick={onSendNow}
            title="Toca para enviar já"
            aria-label={`A enviar em ${remainingSec} segundos. Toca para enviar já.`}
            className="relative w-7 h-7 shrink-0 flex items-center justify-center rounded-full hover:bg-emerald-400/15 transition cursor-pointer"
          >
            <svg width={size} height={size} className="-rotate-90">
              <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke="rgba(52,211,153,0.22)"
                strokeWidth={stroke}
              />
              <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke="#34d399"
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <Send className="w-2.5 h-2.5 text-emerald-200 absolute" />
          </button>
        ) : (
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 font-mono text-[9.5px] text-emerald-300 font-bold uppercase tracking-wider">
            <span>A OUVIR</span>
            {silenceState.segmentCount && silenceState.segmentCount > 0 ? (
              <span className="text-cyan-200">• +{silenceState.segmentCount} seg</span>
            ) : null}
            {isCountingDown && remainingSec ? (
              <span className="text-emerald-200/90 tabular-nums font-normal normal-case">
                · {reasonLabel} ({remainingSec}s — toca no anel para enviar)
              </span>
            ) : null}
          </div>
          {hasInterim && (
            <div className="truncate text-[10.5px] text-emerald-50 font-medium">
              {interimText}
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onCancel}
        title="Cancelar e apagar o que ouviu"
        aria-label="Cancelar e apagar o que ouviu"
        className="shrink-0 px-2 py-1 rounded-lg bg-rose-500/15 border border-rose-400/40 text-rose-200 hover:bg-rose-500/25 flex items-center gap-1 text-[9.5px] font-bold cursor-pointer"
      >
        <X className="w-3 h-3" />
        <span>Cancelar</span>
      </button>
    </div>
  );
};
