import { isSecureContextForMic } from './voiceService';
import {
  clearSilenceCountdown,
  emitSilenceCountdown,
  getPresetSilenceMs,
  recordListeningLog,
  registerListeningControls,
} from './listeningSettings';

export type ConversationLoopPhase = 'off' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

export interface TranscriptionDiagnosticEntry {
  id: string;
  timestamp: string;
  ok: boolean;
  url: string;
  method: string;
  httpStatus: number | null;
  recordedMimeType: string;
  sentMimeType: string;
  convertedToWav: boolean;
  sizeKb: number;
  durationSec: number;
  model: string;
  attempt: number;
  responseBody?: string;
  error?: string;
  transcript?: string;
}

export interface DirectAudioUtterancePayload {
  audioBase64: string;
  mimeType: string;
  recordedMimeType: string;
  convertedToWav: boolean;
  sizeKb: number;
  durationSec: number;
  speechEndedAtMs?: number;
}

export interface MobileConversationOptions {
  userIdentity?: { isOwner?: boolean; callName?: string };
  silenceMs?: number; // opcional; se omitido lê a definição guardada (Rápido 0.9s / Normal 1.4s / Paciente 2.2s)
  lang?: string;
  onPhaseChange?: (phase: ConversationLoopPhase) => void;
  onSpeechStart?: () => void;
  onTranscript: (text: string, timings?: { speechEndedAtMs: number; transcriptReadyAtMs: number }) => void;
  onDirectAudioUtterance?: (
    payload: DirectAudioUtterancePayload
  ) => boolean | void | Promise<boolean | void>;
  onDiagnostic?: (entry: TranscriptionDiagnosticEntry) => void;
  onBargeIn?: () => void;
  onError: (message: string, fatal: boolean) => void;
  onLevel?: (level: number) => void;
}

export interface MobileConversationController {
  start: () => Promise<boolean>;
  stop: () => void;
  isActive: () => boolean;
  setExternalState: (state: { speaking?: boolean; thinking?: boolean }) => void;
  forceResumeListening: () => void;
  flushNow: () => void;
  cancelUtterance: () => void;
}

export function extractWakeWordAndRemainder(text: string): {
  matched: boolean;
  remainder: string;
  wakeOnly: boolean;
} {
  const raw = String(text || '').trim();
  if (!raw) return { matched: false, remainder: '', wakeOnly: false };
  const cleaned = raw.replace(/^[,\s.!?;:]+/, '');

  // Aceita "sara", "sarah" ou "zara" (com ou sem acento) em qualquer parte da frase: início, meio ou fim.
  const wakeTokenRe = /(?:^|[\s,.;:!?()\-])(?:(?:[oó]|ei|oi|ol[aá]|olha|ouve|hey|ok|fala|diz(?:\s+a[ií])?)\s+)?(?:s[aá]r[aá]h?|z[aá]ra)(?=$|[\s,.;:!?()\-])/i;
  if (!wakeTokenRe.test(cleaned)) {
    return { matched: false, remainder: cleaned, wakeOnly: false };
  }

  // Remove a chamada mantendo o pedido completo intacto (inclusive se "Sara" estiver no meio ou no fim).
  const stripped = cleaned
    .replace(/^\s*(?:(?:[oó]|ei|oi|ol[aá]|olha|ouve|hey|ok|fala|diz(?:\s+a[ií])?)\s+)?(?:s[aá]r[aá]h?|z[aá]ra)\b[\s,.:;!?-]*/i, '')
    .replace(/[\s,]+(?:s[aá]r[aá]h?|z[aá]ra)[\s.!?]*$/i, '')
    .replace(/[\s,]+(?:s[aá]r[aá]h?|z[aá]ra)[\s,]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.:;-]+|[\s,;:]+$/g, '')
    .trim();

  return {
    matched: true,
    remainder: stripped,
    wakeOnly: stripped.length === 0,
  };
}

export function isNaturalStopPhrase(text: string): boolean {
  const norm = String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm || norm.length > 48) return false;
  return /^(?:(?:o|ei|oi|olha)\s+)?(?:sara\s+)?(?:para|parar|pare|calma|calma ai|pera|pera ai|espera|espera ai|silencio|quieto|quieta|chega|basta|ta bom|esta bem|tudo bem|ok|ja entendi|entendi|pode parar|chega por agora|fica calada|cala te|cala|shh|shiu)(?:\s+sara)?$/.test(
    norm
  );
}

const DEFAULT_SILENCE_MS = 1400; // Normal: 1.4s (nunca corta pausa curta a meio da frase)
const MIN_SPEECH_HOLD_MS = 140; // ignora cliques curtos sem perder início suave da voz
const MIN_SPEECH_DURATION_MS = 400; // nunca envia áudios demasiado curtos
const MAX_UTTERANCE_MS = 28000; // divide em segmentos e costura fala longa acima de 28-30s
const PAUSE_LOG_THRESHOLD_MS = 480; // regista pausa natural a meio da frase
const IDLE_ROLLOVER_MS = 12000; // reinicia recorder se silêncio longo (nunca envia vazio)
const POST_SPEECH_COOLDOWN_MS = 340; // evita eco do altifalante ao voltar a ouvir
const BARGE_IN_GRACE_MS = 750; // evita cortar a própria voz no início da fala no telemóvel
const BARGE_IN_HOLD_MS = 480; // exige fala humana sustentada para interromper a Sara
const MIN_AUDIO_BLOB_BYTES = 1800;
const TARGET_WAV_SAMPLE_RATE = 16000;

function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  // Prefere formatos mais compatíveis no Android/iOS sem assumir fixo
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/ogg;codecs=opus',
    'audio/mp4',
    'audio/webm',
    'audio/aac',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore
    }
  }
  return '';
}

function writeAsciiString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeFloat32ToWavMono16k(samples: Float32Array, sampleRate: number): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAsciiString(view, 8, 'WAVE');
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function mixAudioBufferToMono(audioBuffer: AudioBuffer): Float32Array {
  const length = audioBuffer.length;
  const channels = audioBuffer.numberOfChannels;
  if (channels <= 1) {
    return audioBuffer.getChannelData(0);
  }
  const mixed = new Float32Array(length);
  for (let ch = 0; ch < channels; ch++) {
    const data = audioBuffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mixed[i] += data[i];
    }
  }
  const inv = 1 / channels;
  for (let i = 0; i < length; i++) {
    mixed[i] *= inv;
  }
  return mixed;
}

async function convertBlobToWavMono16k(
  blob: Blob,
  fallbackDurationMs: number,
  recordedMimeType: string
): Promise<{
  blob: Blob;
  mimeType: string;
  durationMs: number;
  convertedToWav: boolean;
}> {
  const cleanRecordedMime = String(recordedMimeType || blob.type || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  try {
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext || (window as any).webkitAudioContext
        : null;
    if (!AudioCtx) {
      throw new Error('AudioContext indisponível.');
    }

    const rawBytes = await blob.arrayBuffer();
    const decodeCtx = new AudioCtx();
    let decoded: AudioBuffer;
    try {
      decoded = await decodeCtx.decodeAudioData(rawBytes.slice(0));
    } finally {
      try {
        void decodeCtx.close();
      } catch {
        // ignore
      }
    }

    const realDurationMs = Math.round(decoded.duration * 1000);
    if (!Number.isFinite(realDurationMs) || realDurationMs <= 0) {
      throw new Error('Duração de áudio inválida após descodificação.');
    }

    let monoSamples: Float32Array;
    let outSampleRate = decoded.sampleRate;

    if (typeof OfflineAudioContext !== 'undefined') {
      const targetLength = Math.max(1, Math.ceil(decoded.duration * TARGET_WAV_SAMPLE_RATE));
      const offline = new OfflineAudioContext(1, targetLength, TARGET_WAV_SAMPLE_RATE);
      const src = offline.createBufferSource();
      src.buffer = decoded;
      src.connect(offline.destination);
      src.start(0);
      const rendered = await offline.startRendering();
      monoSamples = rendered.getChannelData(0);
      outSampleRate = rendered.sampleRate;
    } else {
      monoSamples = mixAudioBufferToMono(decoded);
    }

    const trimmedSamples = trimSilenceSamples(monoSamples, outSampleRate);
    const trimmedDurationMs = Math.max(
      1,
      Math.round((trimmedSamples.length / outSampleRate) * 1000)
    );
    const wavBlob = encodeFloat32ToWavMono16k(trimmedSamples, outSampleRate);
    return {
      blob: wavBlob,
      mimeType: 'audio/wav',
      durationMs: Math.min(realDurationMs, trimmedDurationMs),
      convertedToWav: true,
    };
  } catch (convErr) {
    console.warn(
      '[SARA Transcribe] Conversão WAV falhou; a manter formato REAL gravado:',
      recordedMimeType || blob.type,
      convErr
    );
    // Nunca mentir sobre o mimeType: usa o formato real gravado pelo MediaRecorder
    return {
      blob,
      mimeType: cleanRecordedMime || 'audio/webm',
      durationMs: Math.max(0, Math.round(fallbackDurationMs)),
      convertedToWav: false,
    };
  }
}

function blobToCleanBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const pure = (commaIdx >= 0 ? result.slice(commaIdx + 1) : result).replace(/\s+/g, '');
      resolve(pure);
    };
    reader.onerror = () => reject(reader.error || new Error('Falha ao converter Blob para base64.'));
    reader.readAsDataURL(blob);
  });
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString('pt-PT', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function trimSilenceSamples(samples: Float32Array, sampleRate: number): Float32Array {
  if (!samples || samples.length === 0) return samples;
  const threshold = 0.012;
  const padSamples = Math.round(sampleRate * 0.09); // 90ms de margem natural
  let start = 0;
  let end = samples.length - 1;

  while (start < end && Math.abs(samples[start]) < threshold) {
    start++;
  }
  while (end > start && Math.abs(samples[end]) < threshold) {
    end--;
  }

  // Se for tudo silêncio, devolve vazio curto para não gastar rede
  if (start >= end) {
    return samples.subarray(0, 0);
  }

  const paddedStart = Math.max(0, start - padSamples);
  const paddedEnd = Math.min(samples.length, end + padSamples + 1);
  return samples.subarray(paddedStart, paddedEnd);
}

export function createMobileConversationController(
  options: MobileConversationOptions
): MobileConversationController {
  const resolveSilenceMs = () => {
    const raw = options.silenceMs ?? getPresetSilenceMs();
    return Math.min(3500, Math.max(850, raw || DEFAULT_SILENCE_MS));
  };
  const lang = options.lang || 'pt-PT';

  let active = false;
  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let timeData: Uint8Array<ArrayBuffer> | null = null;

  let recorder: MediaRecorder | null = null;
  let chosenMimeType = '';
  let discardNextStop = false;
  let nextStopReason = 'silencio_normal';
  let nextStopIsSegmentRollover = false;
  let recorderStartedAt = 0;

  let vadInterval: ReturnType<typeof setInterval> | null = null;
  let resumeTimer: ReturnType<typeof setTimeout> | null = null;
  let transcribeAbort: AbortController | null = null;

  let phase: ConversationLoopPhase = 'off';
  let extSpeaking = false;
  let extThinking = false;
  let isTranscribing = false;

  // Costura de fala longa (>28s): segmentos anteriores já em transcrição
  let stitchedTranscriptParts: string[] = [];
  let pendingSegmentPromises: Array<Promise<string>> = [];
  let segmentCounter = 0;

  // Estado de calibração VAD & fala
  let calibrationSamples: number[] = [];
  let noiseFloor = 0.012;
  let speechCandidateSince = 0;
  let speechDetected = false;
  let speechStartedAt = 0;
  let lastVoiceAt = 0;
  let inPauseState = false;
  let lastCountdownEmitAt = 0;

  // Estado de barge-in enquanto a Sara fala
  let speakingStartedAt = 0;
  let speakerBaselineSamples: number[] = [];
  let speakerBaselineRms = 0.05;
  let bargeInCandidateSince = 0;

  const resetLongUtteranceState = () => {
    stitchedTranscriptParts = [];
    pendingSegmentPromises = [];
    segmentCounter = 0;
    inPauseState = false;
  };

  const emitPhase = (next: ConversationLoopPhase) => {
    if (phase === next) return;
    phase = next;
    options.onPhaseChange?.(next);
  };

  const computeEffectivePhase = (): ConversationLoopPhase => {
    if (!active) return 'off';
    if (extSpeaking) return 'speaking';
    return 'listening';
  };

  const clearResumeTimer = () => {
    if (resumeTimer) {
      clearTimeout(resumeTimer);
      resumeTimer = null;
    }
  };

  const stopCurrentRecorder = (
    discard: boolean,
    opts?: { reason?: string; isSegmentRollover?: boolean }
  ) => {
    const rec = recorder;
    recorder = null;
    if (!rec) return;
    discardNextStop = discard;
    nextStopReason = opts?.reason || (discard ? 'descartado' : 'silencio_normal');
    nextStopIsSegmentRollover = Boolean(opts?.isSegmentRollover);
    if (!opts?.isSegmentRollover) {
      clearSilenceCountdown();
    }
    try {
      if (rec.state !== 'inactive') {
        rec.stop();
      }
    } catch {
      // ignore
    }
  };

  const scheduleResumeListening = (delayMs = POST_SPEECH_COOLDOWN_MS) => {
    clearResumeTimer();
    if (!active || extSpeaking || extThinking || isTranscribing) return;
    resumeTimer = setTimeout(() => {
      resumeTimer = null;
      if (!active || extSpeaking || extThinking || isTranscribing) return;
      startListeningSegment();
    }, delayMs);
  };

  // Transcreve um segmento intermédio de fala longa (>28s) sem interromper a gravação
  const transcribeBackgroundSegment = async (
    rawBlob: Blob,
    recordedMimeType: string,
    rawDurationMs: number,
    segIdx: number
  ): Promise<string> => {
    try {
      const prepared = await convertBlobToWavMono16k(rawBlob, rawDurationMs, recordedMimeType);
      if (!active || prepared.blob.size < 800) return '';
      const audioBase64 = await blobToCleanBase64(prepared.blob);
      const resp = await fetch('/api/jarvis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'transcribe_audio',
          audioBase64,
          mimeType: prepared.mimeType,
          recordedMimeType,
          durationMs: prepared.durationMs,
          lang,
          userIdentity: options.userIdentity,
        }),
      });
      if (!resp.ok) return '';
      const data = await resp.json().catch(() => ({}));
      const txt = String(data?.transcript || '').trim();
      if (txt) {
        recordListeningLog({
          kind: 'segment',
          detail: `Segmento #${segIdx} transcrito (${(prepared.durationMs / 1000).toFixed(1)}s)`,
          text: txt.slice(0, 120),
        });
      }
      return txt;
    } catch {
      return '';
    }
  };

  const waitStitchedTranscriptPrefix = async (): Promise<string> => {
    if (pendingSegmentPromises.length === 0 && stitchedTranscriptParts.length === 0) {
      return '';
    }
    const pending = pendingSegmentPromises.slice();
    pendingSegmentPromises = [];
    const resolved = await Promise.all(pending);
    const merged = [...stitchedTranscriptParts, ...resolved]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    stitchedTranscriptParts = [];
    segmentCounter = 0;
    return merged;
  };

  const sendAudioBlobToTranscribe = async (
    rawBlob: Blob,
    recordedMimeType: string,
    rawDurationMs: number,
    speechEndedAtMs: number,
    flushReason: string = 'silencio_normal',
    silenceUsedMs: number = resolveSilenceMs()
  ) => {
    if (!active) return;
    const hasPendingSegments =
      pendingSegmentPromises.length > 0 || stitchedTranscriptParts.length > 0;
    if (
      !hasPendingSegments &&
      (rawBlob.size < MIN_AUDIO_BLOB_BYTES || rawDurationMs < MIN_SPEECH_DURATION_MS)
    ) {
      console.info(
        `[SARA Transcribe] Áudio ignorado por ser curto/silêncio: ${rawBlob.size}B, ${rawDurationMs}ms (${recordedMimeType})`
      );
      recordListeningLog({
        kind: 'noise_ignored',
        detail: `Ruído curto ignorado (${rawDurationMs}ms, ${rawBlob.size}B)`,
      });
      scheduleResumeListening(180);
      return;
    }

    isTranscribing = true;
    emitPhase(extSpeaking ? 'speaking' : 'transcribing');

    if (transcribeAbort) {
      try {
        transcribeAbort.abort();
      } catch {
        // ignore
      }
    }
    const controller = new AbortController();
    transcribeAbort = controller;

    let sentMimeType = recordedMimeType || rawBlob.type || 'audio/webm';
    let convertedToWav = false;
    let durationMs = rawDurationMs;
    let sizeKb = Number((rawBlob.size / 1024).toFixed(1));

    try {
      const prepared = await convertBlobToWavMono16k(rawBlob, rawDurationMs, recordedMimeType);
      if (!active || controller.signal.aborted) return;

      sentMimeType = prepared.mimeType;
      convertedToWav = prepared.convertedToWav;
      durationMs = prepared.durationMs;
      sizeKb = Number((prepared.blob.size / 1024).toFixed(1));
      const durationSec = Number((durationMs / 1000).toFixed(2));

      if (durationMs < MIN_SPEECH_DURATION_MS || prepared.blob.size < 800) {
        if (hasPendingSegments) {
          const stitchedOnly = await waitStitchedTranscriptPrefix();
          isTranscribing = false;
          if (stitchedOnly) {
            recordListeningLog({
              kind: 'flush',
              silenceMs: silenceUsedMs,
              reason: `${flushReason}+costura`,
              text: stitchedOnly,
              detail: 'Segmentos anteriores enviados após pausa final curta',
            });
            const readyMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
            emitPhase('thinking');
            options.onTranscript(stitchedOnly, { speechEndedAtMs, transcriptReadyAtMs: readyMs });
            clearResumeTimer();
            scheduleResumeListening(1400);
            return;
          }
        }
        console.info(
          `[SARA Transcribe] Descartado após trim/descodificação (<0.38s ou silêncio): ${durationSec}s, ${sizeKb}KB`
        );
        isTranscribing = false;
        emitPhase(computeEffectivePhase());
        scheduleResumeListening(180);
        return;
      }

      const audioBase64 = await blobToCleanBase64(prepared.blob);
      if (!active || controller.signal.aborted) return;

      const hasStitchedSegments =
        pendingSegmentPromises.length > 0 || stitchedTranscriptParts.length > 0;

      // Fluxo principal em 1 ÚNICA chamada direta (áudio -> streaming de resposta + transcrição paralela)
      // Só salta quando há segmentos anteriores costurados (>28s) para não perder o início da frase
      if (options.onDirectAudioUtterance && !hasStitchedSegments) {
        recordListeningLog({
          kind: 'flush',
          silenceMs: silenceUsedMs,
          reason: flushReason,
          detail: `Áudio direto ${durationSec}s (${sizeKb}KB)`,
        });
        const directHandled = await options.onDirectAudioUtterance({
          audioBase64,
          mimeType: sentMimeType,
          recordedMimeType,
          convertedToWav,
          sizeKb,
          durationSec,
          speechEndedAtMs,
        });
        if (directHandled !== false) {
          options.onDiagnostic?.({
            id: `tr_dir_${Date.now()}`,
            timestamp: nowTimeLabel(),
            ok: true,
            url: '/api/jarvis-stream',
            method: 'POST',
            httpStatus: 200,
            recordedMimeType,
            sentMimeType,
            convertedToWav,
            sizeKb,
            durationSec,
            model: 'stream-direct-audio',
            attempt: 1,
          });
          isTranscribing = false;
          emitPhase(computeEffectivePhase());
          clearResumeTimer();
          resumeTimer = setTimeout(() => {
            resumeTimer = null;
            if (active && !extSpeaking && !extThinking && !isTranscribing && !recorder) {
              startListeningSegment();
            }
          }, 650);
          return;
        }
      }

      const maxAttempts = 2;
      const endpointCandidates = ['/api/jarvis', '/api/transcribe'];
      let lastErrorText = '';
      let lastHttpStatus: number | null = null;
      let lastModel = '';
      let lastFullUrl = '';
      let lastRawBody = '';
      let gotTranscript = '';

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        let shouldRetryEmpty = false;

        for (let epIdx = 0; epIdx < endpointCandidates.length; epIdx++) {
          const endpoint = endpointCandidates[epIdx];
          const fullUrl =
            typeof window !== 'undefined'
              ? new URL(endpoint, window.location.origin).href
              : endpoint;
          lastFullUrl = fullUrl;

          const payload =
            endpoint === '/api/jarvis'
              ? {
                  action: 'transcribe_audio',
                  audioBase64,
                  mimeType: sentMimeType,
                  recordedMimeType,
                  durationMs,
                  lang,
                  userIdentity: options.userIdentity,
                }
              : {
                  audioBase64,
                  mimeType: sentMimeType,
                  recordedMimeType,
                  durationMs,
                  lang,
                  userIdentity: options.userIdentity,
                };

          console.info(
            `[SARA Transcribe] POST ${fullUrl} | tentativa ${attempt}/${maxAttempts} | gravado=${recordedMimeType} | enviado=${sentMimeType} (wav=${convertedToWav}) | ${sizeKb}KB | ${durationSec}s`
          );

          const resp = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: controller.signal,
          });

          lastHttpStatus = resp.status;
          const rawBodyText = await resp.text();
          lastRawBody = rawBodyText.replace(/\s+/g, ' ').trim().slice(0, 600);

          let data: {
            ok?: boolean;
            transcript?: string;
            empty?: boolean;
            error?: string;
            apiError?: string;
            httpStatus?: number;
            model?: string;
            modelTried?: string;
            receivedMimeType?: string;
            sizeKb?: number;
            durationMs?: number;
            attempts?: Array<{
              model: string;
              ok: boolean;
              status?: number;
              error?: string;
              empty?: boolean;
            }>;
            code?: string;
          } = {};
          try {
            data = JSON.parse(rawBodyText);
          } catch {
            data = {};
          }

          if (!active || controller.signal.aborted) return;

          lastModel = data?.model || data?.modelTried || 'gemini';

          // Se esta rota der 404/405 e existir rota alternativa, tenta a alternativa antes de falhar
          if ((resp.status === 404 || resp.status === 405) && epIdx < endpointCandidates.length - 1) {
            console.warn(
              `[SARA Transcribe] HTTP ${resp.status} em ${fullUrl} — a tentar rota alternativa...`,
              lastRawBody
            );
            continue;
          }

          if (!resp.ok) {
            lastErrorText = String(
              data?.apiError || data?.error || lastRawBody || `HTTP ${resp.status}`
            );
            const diagSummary = `POST ${fullUrl} | HTTP ${resp.status} | ${lastModel} | ${sentMimeType} | ${sizeKb}KB | ${durationSec}s | ${lastErrorText}`;
            console.error('[SARA Transcribe] ERRO REAL DO SERVIDOR:', {
              url: fullUrl,
              method: 'POST',
              httpStatus: resp.status,
              responseBody: lastRawBody,
              apiError: lastErrorText,
              model: lastModel,
              recordedMimeType,
              sentMimeType,
              convertedToWav,
              sizeKb,
              durationSec,
              attempts: data?.attempts,
            });
            options.onDiagnostic?.({
              id: `tr_${Date.now()}_${attempt}`,
              timestamp: nowTimeLabel(),
              ok: false,
              url: fullUrl,
              method: 'POST',
              httpStatus: resp.status,
              recordedMimeType,
              sentMimeType,
              convertedToWav,
              sizeKb,
              durationSec,
              model: lastModel,
              attempt,
              responseBody: lastRawBody || undefined,
              error: lastErrorText,
            });
            options.onError(diagSummary, false);
            isTranscribing = false;
            emitPhase(computeEffectivePhase());
            scheduleResumeListening(resp.status === 401 ? 3800 : 1500);
            return;
          }

          gotTranscript = String(data?.transcript || '').trim();
          if (gotTranscript) {
            console.info(
              `[SARA Transcribe] OK | POST ${fullUrl} | HTTP ${resp.status} | ${lastModel} | ${sentMimeType} | ${sizeKb}KB | ${durationSec}s | "${gotTranscript}"`
            );
            options.onDiagnostic?.({
              id: `tr_${Date.now()}_${attempt}`,
              timestamp: nowTimeLabel(),
              ok: true,
              url: fullUrl,
              method: 'POST',
              httpStatus: resp.status,
              recordedMimeType,
              sentMimeType,
              convertedToWav,
              sizeKb,
              durationSec,
              model: lastModel,
              attempt,
              responseBody: lastRawBody || undefined,
              transcript: gotTranscript,
            });
            break;
          }

          console.warn(
            `[SARA Transcribe] Resposta vazia na tentativa ${attempt}/${maxAttempts} | POST ${fullUrl} | HTTP ${resp.status} | ${sentMimeType} | ${sizeKb}KB | ${durationSec}s`,
            lastRawBody
          );
          shouldRetryEmpty = true;
          break;
        }

        if (gotTranscript) break;
        if (shouldRetryEmpty && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
      }

      isTranscribing = false;

      const stitchedPrefix = await waitStitchedTranscriptPrefix();
      const combinedTranscript = [stitchedPrefix, gotTranscript]
        .map((s) => s.trim())
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (!combinedTranscript) {
        const emptyMsg = `Transcrição vazia após ${maxAttempts} tentativas | POST ${lastFullUrl} | HTTP ${lastHttpStatus ?? '?'} | ${sentMimeType} | ${sizeKb}KB | ${durationSec}s`;
        options.onDiagnostic?.({
          id: `tr_${Date.now()}_empty`,
          timestamp: nowTimeLabel(),
          ok: false,
          url: lastFullUrl || '/api/jarvis',
          method: 'POST',
          httpStatus: lastHttpStatus,
          recordedMimeType,
          sentMimeType,
          convertedToWav,
          sizeKb,
          durationSec,
          model: lastModel,
          attempt: maxAttempts,
          responseBody: lastRawBody || undefined,
          error: emptyMsg,
        });
        options.onError(emptyMsg, false);
        emitPhase(computeEffectivePhase());
        scheduleResumeListening(900);
        return;
      }

      recordListeningLog({
        kind: 'flush',
        silenceMs: silenceUsedMs,
        reason: stitchedPrefix ? `${flushReason}+costura` : flushReason,
        text: combinedTranscript,
        detail: `${durationSec}s (${sizeKb}KB)`,
      });

      // Envia texto transcrito limpo IMEDIATAMENTE para a IA (zero atraso extra)
      const transcriptReadyAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      emitPhase('thinking');
      options.onTranscript(combinedTranscript, { speechEndedAtMs, transcriptReadyAtMs });

      clearResumeTimer();
      resumeTimer = setTimeout(() => {
        resumeTimer = null;
        if (active && !extSpeaking && !extThinking && !isTranscribing && !recorder) {
          startListeningSegment();
        }
      }, 1500);
    } catch (err: any) {
      if (controller.signal.aborted || !active) return;
      isTranscribing = false;
      const errDetail = String(err?.message || err || 'Erro desconhecido de rede/conversão.');
      const durationSec = Number((durationMs / 1000).toFixed(2));
      const fallbackUrl =
        typeof window !== 'undefined'
          ? new URL('/api/jarvis', window.location.origin).href
          : '/api/jarvis';
      const diagSummary = `Erro de rede/envio | POST ${fallbackUrl} | ${sentMimeType} | ${sizeKb}KB | ${durationSec}s | ${errDetail}`;
      console.error('[SARA Transcribe] EXCEÇÃO NO ENVIO:', {
        url: fallbackUrl,
        method: 'POST',
        errDetail,
        recordedMimeType,
        sentMimeType,
        convertedToWav,
        sizeKb,
        durationSec,
      });
      options.onDiagnostic?.({
        id: `tr_${Date.now()}_exc`,
        timestamp: nowTimeLabel(),
        ok: false,
        url: fallbackUrl,
        method: 'POST',
        httpStatus: null,
        recordedMimeType,
        sentMimeType,
        convertedToWav,
        sizeKb,
        durationSec,
        model: 'client',
        attempt: 1,
        error: errDetail,
      });
      options.onError(diagSummary, false);
      emitPhase(computeEffectivePhase());
      scheduleResumeListening(1500);
    } finally {
      if (transcribeAbort === controller) {
        transcribeAbort = null;
      }
    }
  };

  const startListeningSegment = () => {
    if (!active || !stream || extSpeaking || extThinking || isTranscribing) return;
    if (recorder && recorder.state !== 'inactive') return;

    const liveTrack = stream.getAudioTracks().find((t) => t.readyState === 'live');
    if (!liveTrack) {
      options.onError('Microfone desconectado (audio-capture). Toca no microfone para reiniciar.', true);
      stop();
      return;
    }

    discardNextStop = false;
    speechCandidateSince = 0;
    speechDetected = false;
    speechStartedAt = 0;
    lastVoiceAt = 0;
    recorderStartedAt = Date.now();

    try {
      const rec = chosenMimeType
        ? new MediaRecorder(stream, { mimeType: chosenMimeType })
        : new MediaRecorder(stream);

      recorder = rec;
      const localChunks: Blob[] = [];
      const recActualMime = rec.mimeType || chosenMimeType || 'desconhecido';

      rec.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0 && recorder === rec && !discardNextStop) {
          localChunks.push(ev.data);
        }
      };

      rec.onerror = (ev: any) => {
        const recErr = String(ev?.error?.message || ev?.error?.name || 'Erro MediaRecorder');
        console.error('[SARA Transcribe] MediaRecorder error:', recErr, recActualMime);
        recordListeningLog({
          kind: 'restart',
          reason: 'mediarecorder_error',
          detail: `${recErr} — a reiniciar sem perder segmentos`,
        });
        if (recorder === rec) {
          stopCurrentRecorder(true, { reason: 'mediarecorder_error' });
          if (active && !extSpeaking && !extThinking && !isTranscribing) {
            options.onError(`Erro MediaRecorder (${recActualMime}): ${recErr}`, false);
            scheduleResumeListening(350);
          }
        }
      };

      rec.onstop = () => {
        const shouldDiscard = discardNextStop;
        const stopReason = nextStopReason;
        const isSegRollover = nextStopIsSegmentRollover;
        const hadSpeech = speechDetected;
        const stopAt = Date.now();
        const speechDur = hadSpeech ? Math.max(0, stopAt - speechStartedAt) : 0;
        const actualMime = rec.mimeType || localChunks[0]?.type || recActualMime;
        if (recorder === rec) {
          recorder = null;
        }
        discardNextStop = false;
        nextStopIsSegmentRollover = false;

        if (!active || shouldDiscard) {
          localChunks.length = 0;
          if (active && !extSpeaking && !extThinking && !isTranscribing) {
            scheduleResumeListening(140);
          }
          return;
        }

        const hasStitched =
          pendingSegmentPromises.length > 0 || stitchedTranscriptParts.length > 0;

        if (!hadSpeech || (!hasStitched && speechDur < MIN_SPEECH_DURATION_MS)) {
          localChunks.length = 0;
          if (hadSpeech && speechDur > 0 && speechDur < MIN_SPEECH_DURATION_MS) {
            recordListeningLog({
              kind: 'noise_ignored',
              detail: `Som curto ignorado (${speechDur}ms)`,
            });
          }
          if (active && !extSpeaking && !extThinking && !isTranscribing) {
            scheduleResumeListening(140);
          }
          return;
        }

        const blob = new Blob(localChunks, { type: actualMime });
        const endedPerfMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        localChunks.length = 0;

        // Fala longa (>28s): guarda segmento em transcrição paralela e reinicia gravação de imediato
        if (isSegRollover) {
          segmentCounter += 1;
          const idx = segmentCounter;
          recordListeningLog({
            kind: 'segment',
            reason: 'fala_longa_28s',
            detail: `Segmento #${idx} guardado (${(speechDur / 1000).toFixed(1)}s) — escuta contínua`,
          });
          pendingSegmentPromises.push(
            transcribeBackgroundSegment(blob, actualMime, speechDur, idx)
          );
          if (active && !extSpeaking && !extThinking) {
            startListeningSegment();
            // Mantém indicador de segmento longo visível
            speechDetected = true;
            speechStartedAt = Date.now();
            lastVoiceAt = Date.now();
          }
          return;
        }

        void sendAudioBlobToTranscribe(
          blob,
          actualMime,
          speechDur,
          endedPerfMs,
          stopReason,
          resolveSilenceMs()
        );
      };

      rec.start(250);
      emitPhase('listening');
    } catch (startErr: any) {
      options.onError(
        `Não foi possível iniciar MediaRecorder (${chosenMimeType || 'padrão'}): ${String(
          startErr?.message || startErr
        )}`,
        true
      );
      stop();
    }
  };

  const readCurrentRms = (): number => {
    if (!analyser || !timeData) return 0;
    analyser.getByteTimeDomainData(timeData);
    let sumSq = 0;
    for (let i = 0; i < timeData.length; i++) {
      const normalized = (timeData[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    return Math.sqrt(sumSq / timeData.length);
  };

  const startVadLoop = () => {
    if (vadInterval) {
      clearInterval(vadInterval);
      vadInterval = null;
    }

    vadInterval = setInterval(() => {
      if (!active || !analyser || !timeData) return;

      const rms = readCurrentRms();
      options.onLevel?.(Math.min(1, rms * 6));
      const now = Date.now();

      if (extSpeaking) {
        if (recorder) {
          stopCurrentRecorder(true);
        }
        if (speakingStartedAt === 0) {
          speakingStartedAt = now;
          speakerBaselineSamples = [];
          speakerBaselineRms = 0.05;
          bargeInCandidateSince = 0;
          return;
        }
        const elapsedSpeaking = now - speakingStartedAt;
        if (elapsedSpeaking < BARGE_IN_GRACE_MS) {
          if (rms > 0.005) speakerBaselineSamples.push(rms);
          if (speakerBaselineSamples.length > 0) {
            const avg =
              speakerBaselineSamples.reduce((a, b) => a + b, 0) / speakerBaselineSamples.length;
            speakerBaselineRms = Math.min(0.18, Math.max(0.03, avg));
          }
          return;
        }
        const bargeThreshold = Math.max(speakerBaselineRms * 2.2, noiseFloor * 4.8, 0.16);
        if (rms >= bargeThreshold) {
          if (bargeInCandidateSince === 0) bargeInCandidateSince = now;
          if (now - bargeInCandidateSince >= BARGE_IN_HOLD_MS) {
            bargeInCandidateSince = 0;
            speakingStartedAt = 0;
            options.onBargeIn?.();
          }
        } else {
          bargeInCandidateSince = 0;
        }
        return;
      }

      speakingStartedAt = 0;
      bargeInCandidateSince = 0;

      if (extThinking || isTranscribing) {
        if (recorder) {
          stopCurrentRecorder(true);
        }
        return;
      }

      if (!speechDetected && calibrationSamples.length < 12) {
        calibrationSamples.push(rms);
        const avg = calibrationSamples.reduce((a, b) => a + b, 0) / calibrationSamples.length;
        noiseFloor = Math.min(0.032, Math.max(0.006, avg * 1.1));
      }

      if (!recorder) return;

      // VAD com histerese mais sensível para voz baixa ou afastada (sem tratar como silêncio)
      const speechStartThreshold = Math.max(noiseFloor * 1.9, 0.015);
      const speechKeepThreshold = Math.max(noiseFloor * 1.35, 0.01);
      const targetSilenceMs = resolveSilenceMs();

      if (!speechDetected) {
        if (rms >= speechStartThreshold) {
          if (speechCandidateSince === 0) speechCandidateSince = now;
          if (now - speechCandidateSince >= MIN_SPEECH_HOLD_MS) {
            speechDetected = true;
            inPauseState = false;
            speechStartedAt = speechCandidateSince;
            lastVoiceAt = now;
            recordListeningLog({
              kind: 'speech_start',
              silenceMs: targetSilenceMs,
              detail: `Início da fala (ruído=${noiseFloor.toFixed(3)}, silêncio=${(targetSilenceMs / 1000).toFixed(1)}s)`,
            });
            // Pré-aquece a ligação à IA enquanto o utilizador ainda está a falar!
            options.onSpeechStart?.();
          }
        } else {
          speechCandidateSince = 0;
          if (now - recorderStartedAt >= IDLE_ROLLOVER_MS) {
            recordListeningLog({
              kind: 'restart',
              reason: 'idle_rollover',
              detail: 'Reinício silencioso para manter escuta ativa',
            });
            stopCurrentRecorder(true, { reason: 'idle_rollover' });
          }
        }
      } else {
        if (rms >= speechKeepThreshold) {
          if (inPauseState) {
            inPauseState = false;
            clearSilenceCountdown();
            recordListeningLog({
              kind: 'resume',
              detail: 'Fala retomada — envio cancelado, continua mesma frase',
            });
          }
          lastVoiceAt = now;
        }
        const silenceElapsed = now - lastVoiceAt;
        const totalUtteranceElapsed = now - speechStartedAt;

        if (silenceElapsed >= PAUSE_LOG_THRESHOLD_MS) {
          if (!inPauseState) {
            inPauseState = true;
            recordListeningLog({
              kind: 'pause',
              silenceMs: targetSilenceMs,
              detail: `Pausa detetada (${(silenceElapsed / 1000).toFixed(1)}s / ${(targetSilenceMs / 1000).toFixed(1)}s)`,
            });
          }
          if (now - lastCountdownEmitAt >= 90) {
            lastCountdownEmitAt = now;
            emitSilenceCountdown({
              active: true,
              remainingMs: Math.max(0, targetSilenceMs - silenceElapsed),
              totalMs: targetSilenceMs,
              reason: 'silencio_normal',
              previewText: '',
              isLongSegment: segmentCounter > 0,
              segmentCount: segmentCounter,
            });
          }
        }

        if (totalUtteranceElapsed >= MAX_UTTERANCE_MS) {
          stopCurrentRecorder(false, {
            reason: 'segmento_28s',
            isSegmentRollover: true,
          });
          return;
        }

        if (silenceElapsed >= targetSilenceMs) {
          inPauseState = false;
          clearSilenceCountdown();
          stopCurrentRecorder(false, { reason: 'silencio_normal' });
        }
      }
    }, 65);
  };

  const cleanupHardware = () => {
    clearResumeTimer();
    if (vadInterval) {
      clearInterval(vadInterval);
      vadInterval = null;
    }
    if (transcribeAbort) {
      try {
        transcribeAbort.abort();
      } catch {
        // ignore
      }
      transcribeAbort = null;
    }
    stopCurrentRecorder(true);
    try {
      sourceNode?.disconnect();
    } catch {
      // ignore
    }
    sourceNode = null;
    analyser = null;
    timeData = null;
    if (audioCtx) {
      try {
        void audioCtx.close();
      } catch {
        // ignore
      }
      audioCtx = null;
    }
    if (stream) {
      try {
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
      } catch {
        // ignore
      }
      stream = null;
    }
  };

  const start = async (): Promise<boolean> => {
    if (active) return true;

    if (!isSecureContextForMic()) {
      options.onError(
        'Microfone requer HTTPS no celular. Abre o endereço com https:// — podes continuar por texto.',
        true
      );
      return false;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      options.onError('Navegador sem suporte a microfone. Podes escrever por texto.', true);
      return false;
    }
    if (typeof MediaRecorder === 'undefined') {
      options.onError(
        'Este navegador não suporta gravação de voz (MediaRecorder). Podes escrever por texto.',
        true
      );
      return false;
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err: any) {
      if (err?.name === 'OverconstrainedError') {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (fallbackErr: any) {
          const name = String(fallbackErr?.name || 'Error');
          options.onError(
            name === 'NotAllowedError' || name === 'PermissionDeniedError'
              ? 'Microfone negado (not-allowed). Permite nas definições do navegador e tenta outra vez.'
              : `Erro ao aceder ao microfone (${name}). Podes continuar por texto.`,
            true
          );
          return false;
        }
      } else {
        const name = String(err?.name || 'Error');
        const msg =
          name === 'NotAllowedError' || name === 'PermissionDeniedError'
            ? 'Microfone negado (not-allowed). Permite nas definições do navegador ou escreve por texto.'
            : name === 'NotFoundError' || name === 'DevicesNotFoundError'
            ? 'Nenhum microfone encontrado (audio-capture). Podes continuar por texto.'
            : name === 'NotReadableError' || name === 'TrackStartError'
            ? 'Microfone ocupado por outra aplicação (audio-capture). Fecha-a e tenta outra vez.'
            : `Erro no microfone (${name}). Podes continuar por texto.`;
        options.onError(msg, true);
        return false;
      }
    }

    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext || (window as any).webkitAudioContext
        : null;
    if (!AudioCtx) {
      cleanupHardware();
      options.onError('Navegador sem suporte a Web Audio (VAD). Podes escrever por texto.', true);
      return false;
    }

    try {
      audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      sourceNode = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.25;
      sourceNode.connect(analyser);
      timeData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    } catch {
      cleanupHardware();
      options.onError('Não foi possível iniciar o analisador de voz. Podes continuar por texto.', true);
      return false;
    }

    chosenMimeType = pickSupportedAudioMimeType();
    calibrationSamples = [];
    noiseFloor = 0.015;
    active = true;
    isTranscribing = false;

    startVadLoop();
    if (!extSpeaking && !extThinking) {
      startListeningSegment();
    } else {
      emitPhase(computeEffectivePhase());
    }
    return true;
  };

  const flushNow = () => {
    if (!active) return;
    if (!speechDetected && pendingSegmentPromises.length === 0 && stitchedTranscriptParts.length === 0) {
      return;
    }
    inPauseState = false;
    clearSilenceCountdown();
    stopCurrentRecorder(false, { reason: 'toque_enviar_ja' });
  };

  const cancelUtterance = () => {
    if (!active) return;
    resetLongUtteranceState();
    speechDetected = false;
    speechCandidateSince = 0;
    clearSilenceCountdown();
    recordListeningLog({
      kind: 'cancel',
      detail: 'Fala atual apagada pelo utilizador',
    });
    stopCurrentRecorder(true, { reason: 'cancelado' });
  };

  const stop = () => {
    active = false;
    isTranscribing = false;
    extSpeaking = false;
    extThinking = false;
    resetLongUtteranceState();
    clearSilenceCountdown();
    registerListeningControls(null);
    cleanupHardware();
    emitPhase('off');
  };

  const setExternalState = (state: { speaking?: boolean; thinking?: boolean }) => {
    const prevSpeaking = extSpeaking;
    const prevThinking = extThinking;
    if (typeof state.speaking === 'boolean') extSpeaking = state.speaking;
    if (typeof state.thinking === 'boolean') extThinking = state.thinking;

    if (!active) return;

    if (extSpeaking) {
      clearResumeTimer();
      clearSilenceCountdown();
      if (recorder) stopCurrentRecorder(true, { reason: 'sara_a_falar' });
      if (!prevSpeaking) {
        speakingStartedAt = Date.now();
        speakerBaselineSamples = [];
        speakerBaselineRms = 0.05;
        bargeInCandidateSince = 0;
      }
      emitPhase('speaking');
      return;
    }

    if (extThinking || isTranscribing) {
      clearResumeTimer();
      clearSilenceCountdown();
      if (recorder) stopCurrentRecorder(true, { reason: 'a_processar' });
      emitPhase('listening');
      return;
    }

    if ((prevSpeaking || prevThinking) && !extSpeaking && !extThinking && !isTranscribing) {
      scheduleResumeListening(prevSpeaking ? POST_SPEECH_COOLDOWN_MS : 200);
    }
  };

  const forceResumeListening = () => {
    if (!active) return;
    extSpeaking = false;
    extThinking = false;
    clearResumeTimer();
    if (!isTranscribing && !recorder) {
      scheduleResumeListening(180);
    }
  };

  const wrappedStart = async (): Promise<boolean> => {
    const ok = await start();
    if (ok) {
      registerListeningControls({ flushNow, cancel: cancelUtterance });
    }
    return ok;
  };

  return {
    start: wrappedStart,
    stop,
    isActive: () => active,
    setExternalState,
    forceResumeListening,
    flushNow,
    cancelUtterance,
  };
}
