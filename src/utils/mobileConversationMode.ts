import { isSecureContextForMic } from './voiceService';

export type ConversationLoopPhase = 'off' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

export interface MobileConversationOptions {
  userIdentity?: { isOwner?: boolean; callName?: string };
  silenceMs?: number; // padrão 1500ms (entre 1.2s e 1.8s)
  lang?: string;
  onPhaseChange?: (phase: ConversationLoopPhase) => void;
  onTranscript: (text: string) => void;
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
}

const DEFAULT_SILENCE_MS = 1500; // 1.5s (no meio de 1.2s - 1.8s)
const MIN_SPEECH_HOLD_MS = 180; // ignora toques/cliques curtos
const MIN_SPEECH_DURATION_MS = 320; // exige fala mínima real antes de enviar
const MAX_UTTERANCE_MS = 30000; // segurança contra ruído contínuo
const IDLE_ROLLOVER_MS = 12000; // reinicia recorder se silêncio longo (nunca envia vazio)
const POST_SPEECH_COOLDOWN_MS = 380; // espera decaimento do eco antes de voltar a ouvir
const BARGE_IN_GRACE_MS = 750; // não deteta barge-in no início imediato do TTS
const BARGE_IN_HOLD_MS = 500; // exige fala forte sustentada para interromper a Sara
const MIN_AUDIO_BLOB_BYTES = 2000;

function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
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

function blobToBase64Payload(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Falha ao ler o áudio gravado.'));
    reader.readAsDataURL(blob);
  });
}

function normalizeMimeForApi(rawMime: string): string {
  const base = String(rawMime || 'audio/webm')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (
    base === 'audio/webm' ||
    base === 'audio/mp4' ||
    base === 'audio/ogg' ||
    base === 'audio/mpeg' ||
    base === 'audio/wav' ||
    base === 'audio/aac'
  ) {
    return base;
  }
  return 'audio/webm';
}

export function createMobileConversationController(
  options: MobileConversationOptions
): MobileConversationController {
  const silenceMs = Math.min(1800, Math.max(1200, options.silenceMs ?? DEFAULT_SILENCE_MS));
  const lang = options.lang || 'pt-PT';

  let active = false;
  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let timeData: Uint8Array<ArrayBuffer> | null = null;

  let recorder: MediaRecorder | null = null;
  let recordedChunks: Blob[] = [];
  let chosenMimeType = '';
  let discardNextStop = false;
  let recorderStartedAt = 0;

  let vadInterval: ReturnType<typeof setInterval> | null = null;
  let resumeTimer: ReturnType<typeof setTimeout> | null = null;
  let transcribeAbort: AbortController | null = null;

  let phase: ConversationLoopPhase = 'off';
  let extSpeaking = false;
  let extThinking = false;
  let isTranscribing = false;

  // Estado de calibração VAD & fala
  let calibrationSamples: number[] = [];
  let noiseFloor = 0.015;
  let speechCandidateSince = 0;
  let speechDetected = false;
  let speechStartedAt = 0;
  let lastVoiceAt = 0;

  // Estado de barge-in enquanto a Sara fala
  let speakingStartedAt = 0;
  let speakerBaselineSamples: number[] = [];
  let speakerBaselineRms = 0.05;
  let bargeInCandidateSince = 0;

  const emitPhase = (next: ConversationLoopPhase) => {
    if (phase === next) return;
    phase = next;
    options.onPhaseChange?.(next);
  };

  const computeEffectivePhase = (): ConversationLoopPhase => {
    if (!active) return 'off';
    if (extSpeaking) return 'speaking';
    if (isTranscribing) return 'transcribing';
    if (extThinking) return 'thinking';
    return 'listening';
  };

  const clearResumeTimer = () => {
    if (resumeTimer) {
      clearTimeout(resumeTimer);
      resumeTimer = null;
    }
  };

  const stopCurrentRecorder = (discard: boolean) => {
    const rec = recorder;
    recorder = null;
    if (!rec) {
      if (discard) recordedChunks = [];
      return;
    }
    discardNextStop = discard;
    if (discard) {
      recordedChunks = [];
    }
    try {
      if (rec.state !== 'inactive') {
        rec.stop();
      }
    } catch {
      recordedChunks = [];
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

  const sendAudioBlobToTranscribe = async (blob: Blob, mimeType: string) => {
    if (!active || blob.size < MIN_AUDIO_BLOB_BYTES) {
      scheduleResumeListening(200);
      return;
    }

    isTranscribing = true;
    emitPhase('transcribing');

    if (transcribeAbort) {
      try {
        transcribeAbort.abort();
      } catch {
        // ignore
      }
    }
    const controller = new AbortController();
    transcribeAbort = controller;

    try {
      const audioBase64 = await blobToBase64Payload(blob);
      if (!active || controller.signal.aborted) return;

      const resp = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: normalizeMimeForApi(mimeType || blob.type),
          lang,
          userIdentity: options.userIdentity,
        }),
        signal: controller.signal,
      });

      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        transcript?: string;
        empty?: boolean;
        error?: string;
        code?: string;
        retryable?: boolean;
      };

      if (!active || controller.signal.aborted) return;

      if (!resp.ok) {
        const fatal = resp.status === 401 || data?.code === 'AUTH_INVALID';
        const msg =
          data?.error ||
          (resp.status === 401
            ? 'Chave de IA inválida ou expirada. Atualiza nas definições do servidor.'
            : 'Não consegui transcrever agora. Podes continuar a falar ou escrever.');
        isTranscribing = false;
        if (fatal) {
          options.onError(msg, true);
          stop();
          return;
        }
        options.onError(msg, false);
        emitPhase(computeEffectivePhase());
        scheduleResumeListening(1200);
        return;
      }

      const transcript = String(data?.transcript || '').trim();
      isTranscribing = false;

      if (!transcript) {
        // Silêncio / ruído: nunca enviar vazio, voltar imediatamente a ouvir
        emitPhase(computeEffectivePhase());
        scheduleResumeListening(200);
        return;
      }

      // Entrega a transcrição; o caller coloca em "thinking"/"speaking" logo a seguir
      emitPhase('thinking');
      options.onTranscript(transcript);

      // Segurança caso o caller ignore a transcrição (não ficar preso em 'thinking')
      clearResumeTimer();
      resumeTimer = setTimeout(() => {
        resumeTimer = null;
        if (active && !extSpeaking && !extThinking && !isTranscribing && !recorder) {
          startListeningSegment();
        }
      }, 2200);
    } catch (err: any) {
      if (controller.signal.aborted || !active) return;
      isTranscribing = false;
      const msg =
        err?.name === 'TypeError'
          ? 'Falha de rede ao transcrever o áudio. Verifica a ligação.'
          : 'Erro ao transcrever o áudio. Tenta falar novamente.';
      options.onError(msg, false);
      emitPhase(computeEffectivePhase());
      scheduleResumeListening(1400);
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

    recordedChunks = [];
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
      recordedChunks = localChunks;

      rec.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0 && recorder === rec && !discardNextStop) {
          localChunks.push(ev.data);
        }
      };

      rec.onerror = () => {
        if (recorder === rec) {
          stopCurrentRecorder(true);
          if (active && !extSpeaking && !extThinking && !isTranscribing) {
            options.onError('Erro na gravação do microfone. A tentar retomar...', false);
            scheduleResumeListening(900);
          }
        }
      };

      rec.onstop = () => {
        const shouldDiscard = discardNextStop;
        const hadSpeech = speechDetected;
        const speechDur = hadSpeech ? Math.max(0, Date.now() - speechStartedAt) : 0;
        const mime = rec.mimeType || chosenMimeType || 'audio/webm';
        if (recorder === rec) {
          recorder = null;
        }
        discardNextStop = false;

        if (!active || shouldDiscard || !hadSpeech || speechDur < MIN_SPEECH_DURATION_MS) {
          localChunks.length = 0;
          if (active && !extSpeaking && !extThinking && !isTranscribing) {
            scheduleResumeListening(150);
          }
          return;
        }

        const blob = new Blob(localChunks, { type: mime });
        localChunks.length = 0;
        void sendAudioBlobToTranscribe(blob, mime);
      };

      rec.start(250);
      emitPhase('listening');
    } catch {
      options.onError('Não foi possível iniciar a gravação de áudio neste navegador.', true);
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

      // Enquanto a Sara fala: escuta de gravação está pausada (anti-eco);
      // apenas monitoriza interrupção clara (barge-in) com limiar elevado.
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

      // Calibração rápida do ruído de fundo enquanto não há fala
      if (!speechDetected && calibrationSamples.length < 10) {
        calibrationSamples.push(rms);
        const avg = calibrationSamples.reduce((a, b) => a + b, 0) / calibrationSamples.length;
        noiseFloor = Math.min(0.045, Math.max(0.009, avg * 1.15));
      }

      if (!recorder) return;

      const speechStartThreshold = Math.max(noiseFloor * 2.6, 0.028);
      const speechKeepThreshold = Math.max(noiseFloor * 1.9, 0.020);

      if (!speechDetected) {
        if (rms >= speechStartThreshold) {
          if (speechCandidateSince === 0) speechCandidateSince = now;
          if (now - speechCandidateSince >= MIN_SPEECH_HOLD_MS) {
            speechDetected = true;
            speechStartedAt = speechCandidateSince;
            lastVoiceAt = now;
          }
        } else {
          speechCandidateSince = 0;
          // Se ficar calado durante muito tempo, reinicia o recorder sem enviar áudio vazio
          if (now - recorderStartedAt >= IDLE_ROLLOVER_MS) {
            stopCurrentRecorder(true);
          }
        }
      } else {
        if (rms >= speechKeepThreshold) {
          lastVoiceAt = now;
        }
        const silenceElapsed = now - lastVoiceAt;
        const totalUtteranceElapsed = now - speechStartedAt;
        if (silenceElapsed >= silenceMs || totalUtteranceElapsed >= MAX_UTTERANCE_MS) {
          // Termina a gravação atual e envia para o Gemini transcrever
          stopCurrentRecorder(false);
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

  const stop = () => {
    active = false;
    isTranscribing = false;
    extSpeaking = false;
    extThinking = false;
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
      if (recorder) stopCurrentRecorder(true);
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
      if (recorder) stopCurrentRecorder(true);
      emitPhase(isTranscribing ? 'transcribing' : 'thinking');
      return;
    }

    // Saiu de "a falar" ou "a pensar" -> voltar automaticamente a ouvir sem clique!
    if ((prevSpeaking || prevThinking) && !extSpeaking && !extThinking && !isTranscribing) {
      scheduleResumeListening(prevSpeaking ? POST_SPEECH_COOLDOWN_MS : 260);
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

  return {
    start,
    stop,
    isActive: () => active,
    setExternalState,
    forceResumeListening,
  };
}
