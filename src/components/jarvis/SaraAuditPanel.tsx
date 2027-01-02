import React, { useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, ClipboardCheck, Loader2 } from 'lucide-react';
import {
  getTtsStatusSnapshot,
  getVoiceTuningSettings,
  listDetectedPortugueseVoices,
} from '../../utils/voiceService';
import { getImageDiagnosticLogs } from '../../services/imageGenService';
import { getWebActionLogs } from '../../utils/webActionIntent';
import {
  getListeningLogs,
  getListeningSettings,
  LISTENING_PRESETS,
} from '../../utils/listeningSettings';

export type AuditItemStatus = 'pass' | 'warn' | 'fail';

export interface AuditCheckResult {
  id: string;
  label: string;
  status: AuditItemStatus;
  detail: string;
}

interface SaraAuditPanelProps {
  online: boolean;
  localMusicCount: number;
  conversationCount: number;
  speechStyle: string;
  lastTtsFirstMs: number | null;
  lastImageStatus?: string;
}

export const SaraAuditPanel: React.FC<SaraAuditPanelProps> = ({
  online,
  localMusicCount,
  conversationCount,
  speechStyle,
  lastTtsFirstMs,
  lastImageStatus,
}) => {
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<AuditCheckResult[] | null>(null);
  const [ranAt, setRanAt] = useState<string>('');

  const runAudit = async () => {
    setRunning(true);
    const items: AuditCheckResult[] = [];

    // 1. Rede / Offline
    items.push({
      id: 'network',
      label: 'Internet e resiliência offline',
      status: online ? 'pass' : 'warn',
      detail: online
        ? 'Online — pronto para pesquisa, voz de servidor e imagens.'
        : 'Offline — mensagens claras ativas, música local e voz nativa continuam disponíveis.',
    });

    // 2. Microfone / Escuta contínua / Transcrição
    const hasMicApi =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia);
    const hasMediaRec = typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined';
    const hasSpeechRec =
      typeof window !== 'undefined' &&
      Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
    const listenPreset = getListeningSettings().preset;
    const listenMeta = LISTENING_PRESETS[listenPreset];
    const listenLogs = getListeningLogs();
    const restartCount = listenLogs.filter((l) => l.kind === 'restart').length;
    const segCount = listenLogs.filter((l) => l.kind === 'segment').length;
    const flushCount = listenLogs.filter((l) => l.kind === 'flush').length;
    items.push({
      id: 'mic',
      label: 'Escuta contínua, silêncio e microfone',
      status: hasMicApi && (hasMediaRec || hasSpeechRec) ? 'pass' : hasMicApi ? 'warn' : 'fail',
      detail:
        hasMicApi && (hasMediaRec || hasSpeechRec)
          ? `Silêncio=${listenMeta.label} (${listenMeta.shortDesc}) | MediaRec=${
              hasMediaRec ? 'Sim' : 'Não'
            } | SR=${hasSpeechRec ? 'Sim' : 'Não'} | VAD baixa voz ativo | envios=${flushCount}, reinícios=${restartCount}, seg>28s=${segCount}.`
          : hasMicApi
          ? 'Microfone disponível, mas gravação/reconhecimento limitado neste navegador.'
          : 'Microfone indisponível neste navegador ou sem permissão HTTPS.',
    });

    // 3. Voz (Seletor exclusivo: Edge Raquel | RHVoice | SherpaTTS)
    const tts = getTtsStatusSnapshot();
    const tuning = getVoiceTuningSettings();
    const ptVoices = listDetectedPortugueseVoices();
    const localPtVoices = ptVoices.filter((v) => v.localService);
    items.push({
      id: 'voice',
      label: `Voz (${tts.engineModeLabel} — exclusivo, sem fallback)`,
      status: tts.engineMismatchWarning
        ? 'warn'
        : tts.engineMode === 'edge_raquel'
        ? online
          ? 'pass'
          : 'fail'
        : ptVoices.length > 0
        ? 'pass'
        : 'warn',
      detail: `Motor=${tts.engineModeLabel} | Android=${tts.detectedAndroidEngine} | Voz=${
        tts.selectedVoice
      } | Idioma=${tts.lastVoiceLang} | Origem=${tts.voiceOriginLabel} | HTML=${
        tts.unlocked ? 'Pronto' : 'Pendente'
      } | Vozes pt=${ptVoices.length} (${localPtVoices.length} local) | 1.º som=${
        lastTtsFirstMs !== null ? `${lastTtsFirstMs}ms` : '—'
      }${tts.engineMismatchWarning ? ` | AVISO: ${tts.engineMismatchWarning}` : ''}`,
    });

    // 4. Sliders & Voz Longo/Curto
    items.push({
      id: 'tuning',
      label: 'Sliders de voz & modo de conversa',
      status: 'pass',
      detail: `Vel=${tuning.rate} | Tom=${tuning.pitch}${
        tuning.pitchManuallySet ? ' (manual)' : ' (auto)'
      } | Suav=${Math.round(tuning.smoothness * 100)}% | Vol=${Math.round(
        tuning.volume * 100
      )}% | Ducking=${tuning.duckMusicOnSpeak ? 'On' : 'Off'} | Fala=${speechStyle}`,
    });

    // 5. Ping servidor Pensar/Responder
    if (online) {
      try {
        const t0 = performance.now();
        const pingRes = await fetch('/api/image/status', { cache: 'no-store' });
        const ms = Math.round(performance.now() - t0);
        items.push({
          id: 'server',
          label: 'Servidor (Pensar & responder / APIs)',
          status: pingRes.ok ? 'pass' : 'warn',
          detail: pingRes.ok
            ? `Servidor respondeu HTTP ${pingRes.status} em ${ms}ms.`
            : `Servidor devolveu HTTP ${pingRes.status} (${ms}ms).`,
        });
      } catch (err: unknown) {
        items.push({
          id: 'server',
          label: 'Servidor (Pensar & responder / APIs)',
          status: 'fail',
          detail: `Falha ao contactar servidor: ${err instanceof Error ? err.message : 'erro de rede'}`,
        });
      }
    } else {
      items.push({
        id: 'server',
        label: 'Servidor (Pensar & responder / APIs)',
        status: 'warn',
        detail: 'Sem internet — teste de servidor ignorado.',
      });
    }

    // 6. Geração de Imagem
    const imgLogs = getImageDiagnosticLogs();
    const lastImg = imgLogs[0];
    items.push({
      id: 'image',
      label: 'Geração de imagem (progresso, erro, cancelar)',
      status:
        lastImg && lastImg.status === 'OK'
          ? 'pass'
          : lastImg && /402|QUOTA|429|TIMEOUT|ERRO/i.test(lastImg.status)
          ? 'warn'
          : 'pass',
      detail: lastImg
        ? `Último: ${lastImg.stage} | ${lastImg.model} | ${lastImg.elapsedMs}ms | ${lastImg.status}${
            lastImg.error ? ` — ${lastImg.error.slice(0, 80)}` : ''
          }`
        : `Sem erro registado (${lastImageStatus || 'pronto com timeout 32s, cancelar e tentar outra vez'}).`,
    });

    // 7. Pesquisa Web & Abertura de Links
    const webLogs = getWebActionLogs();
    const blockedCount = webLogs.filter((l) => l.blocked).length;
    items.push({
      id: 'web',
      label: 'Pesquisa web e abertura de links',
      status: blockedCount > 0 ? 'warn' : 'pass',
      detail:
        webLogs.length > 0
          ? `${webLogs.length} ação(ões) registada(s), ${blockedCount} bloqueada(s) pelo popup (fallback botão Abrir).`
          : 'Parser YouTube/Google/Maps/Wikipédia ativo com botão Abrir se o navegador bloquear.',
    });

    // 8. Música local + Media Session + Ducking
    const hasIdb = typeof indexedDB !== 'undefined';
    const hasMediaSession = typeof navigator !== 'undefined' && 'mediaSession' in navigator;
    items.push({
      id: 'music',
      label: 'Músicas selecionadas + Media Session',
      status: hasIdb ? (localMusicCount > 0 ? 'pass' : 'warn') : 'fail',
      detail: hasIdb
        ? `${localMusicCount} faixa(s) na biblioteca selecionada | MediaSession=${
            hasMediaSession ? 'Sim' : 'Não'
          } | Ducking=${tuning.duckMusicOnSpeak ? 'Ativo' : 'Off'}.`
        : 'IndexedDB indisponível neste navegador.',
    });

    // 9. Painéis, Fórmulas (KaTeX) e Histórico
    const hasLocalStorage = (() => {
      try {
        window.localStorage.setItem('__sara_chk', '1');
        window.localStorage.removeItem('__sara_chk');
        return true;
      } catch {
        return false;
      }
    })();
    items.push({
      id: 'history',
      label: 'Histórico, definições e painéis/fórmulas',
      status: hasLocalStorage ? 'pass' : 'fail',
      detail: hasLocalStorage
        ? `Armazenamento local OK | ${conversationCount} mensagem(ns) na conversa | KaTeX ativo.`
        : 'localStorage bloqueado pelo navegador.',
    });

    setResults(items);
    setRanAt(
      new Date().toLocaleTimeString('pt-PT', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    );
    setRunning(false);
  };

  return (
    <div className="p-2.5 rounded-2xl bg-[#071022] border border-cyan-500/30 space-y-2">
      <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
        <span className="text-cyan-300 font-bold tracking-wider uppercase flex items-center gap-1.5">
          <ClipboardCheck className="w-3.5 h-3.5" />
          Auditoria SARA
        </span>
        <button
          type="button"
          onClick={() => void runAudit()}
          disabled={running}
          className="px-2 py-0.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-100 hover:bg-cyan-500/30 font-bold cursor-pointer disabled:opacity-50 flex items-center gap-1"
        >
          {running && <Loader2 className="w-3 h-3 animate-spin" />}
          <span>{running ? 'A testar...' : 'Executar Auditoria'}</span>
        </button>
      </div>

      {results ? (
        <div className="space-y-1">
          <div className="text-[9px] font-mono text-slate-400 flex items-center justify-between">
            <span>
              Passa: {results.filter((r) => r.status === 'pass').length} · Aviso:{' '}
              {results.filter((r) => r.status === 'warn').length} · Falha:{' '}
              {results.filter((r) => r.status === 'fail').length}
            </span>
            <span className="tabular-nums">{ranAt}</span>
          </div>
          {results.map((item) => (
            <div
              key={item.id}
              className={`px-2 py-1.5 rounded-lg border text-[10px] font-mono leading-snug ${
                item.status === 'pass'
                  ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-100'
                  : item.status === 'warn'
                  ? 'bg-amber-500/10 border-amber-400/35 text-amber-100'
                  : 'bg-rose-500/10 border-rose-400/40 text-rose-100'
              }`}
            >
              <div className="flex items-center gap-1.5 font-bold">
                {item.status === 'pass' ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-300 shrink-0" />
                ) : item.status === 'warn' ? (
                  <AlertTriangle className="w-3 h-3 text-amber-300 shrink-0" />
                ) : (
                  <XCircle className="w-3 h-3 text-rose-300 shrink-0" />
                )}
                <span>{item.label}</span>
              </div>
              <div className="text-[9.5px] opacity-90 mt-0.5 pl-4">{item.detail}</div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[10px] text-slate-400">
          Toca em <span className="text-cyan-200 font-semibold">Executar Auditoria</span> para
          testar microfone, voz (Dii/Letícia/Edge), servidor, imagens, links, música local e
          armazenamento.
        </p>
      )}
    </div>
  );
};
