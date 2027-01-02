/**
 * Cliente TypeScript estritamente LOCAL/OFFLINE para Sherpa-ONNX (Piper/VITS pt_PT-dii-high.onnx).
 *
 * Regras absolutas:
 * - Zero voz remota/online (Edge TTS, Gemini TTS, APIs externas)
 * - Zero app TTS externa / Google Play / assinatura / motor padrão do Android
 * - Se qualquer fonte remota for solicitada, BLOQUEIA e reporta no log
 * - Se o modelo local falhar, devolve erro para silêncio + log (nunca cai para outra voz)
 */

export const SHERPA_LOCAL_MODEL_INFO = {
  id: 'pt_PT-dii-high',
  filename: 'pt_PT-dii-high.onnx',
  displayName: 'Sherpa Piper/VITS Dii (PT Feminina Local)',
  origin: 'LOCAL_OFFLINE' as const,
  isRemote: false as const,
  license: 'CC BY-NC-SA 4.0',
  sampleRate: 22050,
  sid: 0,
  noiseScale: 0.45,
  noiseScaleW: 0.55,
  lengthScale: 1.0,
  totalSizeMb: 73,
  basePath: '/sherpa-tts',
  workerPath: '/sherpa-tts/sherpa-worker.js',
  cacheName: 'sara-sherpa-offline-v1',
} as const;

export type SherpaLocalState = 'idle' | 'loading' | 'ready' | 'error';

export interface SherpaLocalStatus {
  state: SherpaLocalState;
  progressPct: number;
  progressLabel: string;
  cachedOffline: boolean;
  modelName: string;
  modelLabel: string;
  origin: 'LOCAL_OFFLINE';
  isRemote: false;
  sampleRate: number;
  noiseScale: number;
  noiseScaleW: number;
  sid: number;
  initMs: number | null;
  error: string | null;
}

export interface SherpaLocalSynthResult {
  wavBlob: Blob;
  blobUrl: string;
  sampleRate: number;
  durationSec: number;
  genMs: number;
  rms: number;
  peak: number;
  sizeKb: number;
  modelName: string;
  modelLabel: string;
  origin: 'LOCAL_OFFLINE';
  isRemote: false;
  noiseScale: number;
  noiseScaleW: number;
  speed: number;
  sid: number;
}

const REQUIRED_CACHE_PATHS = [
  '/sherpa-tts/sherpa-onnx-wasm-main-tts.wasm',
  '/sherpa-tts/sherpa-onnx-wasm-main-tts.js',
  '/sherpa-tts/model/pt_PT-dii-high.onnx',
  '/sherpa-tts/model/tokens.txt',
  '/sherpa-tts/model/espeak-ng-data/pt_dict',
];

const BLOCKED_REMOTE_PATTERNS = [
  /^https?:\/\//i,
  /^\/\//,
  /\bedge[-_\s]?tts\b/i,
  /\bgemini[-_\s]?tts\b/i,
  /\bgoogle\s*(play|tts|neural|wavenet|standard)\b/i,
  /\bremote\b|\bremoto\b|\bonline\b|\bcloud\b/i,
  /\bspeechsynthesis\b/i,
];

export function isRemoteTtsSourceBlocked(sourceOrUrl: string): boolean {
  const s = String(sourceOrUrl || '').trim();
  if (!s) return false;
  if (s.startsWith('/sherpa-tts/')) return false;
  return BLOCKED_REMOTE_PATTERNS.some((re) => re.test(s));
}

let status: SherpaLocalStatus = {
  state: 'idle',
  progressPct: 0,
  progressLabel: 'Pronto para iniciar localmente (offline).',
  cachedOffline: false,
  modelName: SHERPA_LOCAL_MODEL_INFO.filename,
  modelLabel: SHERPA_LOCAL_MODEL_INFO.displayName,
  origin: 'LOCAL_OFFLINE',
  isRemote: false,
  sampleRate: SHERPA_LOCAL_MODEL_INFO.sampleRate,
  noiseScale: SHERPA_LOCAL_MODEL_INFO.noiseScale,
  noiseScaleW: SHERPA_LOCAL_MODEL_INFO.noiseScaleW,
  sid: SHERPA_LOCAL_MODEL_INFO.sid,
  initMs: null,
  error: null,
};

const listeners = new Set<(s: SherpaLocalStatus) => void>();
let worker: Worker | null = null;
let readyPromise: Promise<SherpaLocalStatus> | null = null;
let reqCounter = 0;

interface PendingCall {
  resolve: (value: any) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pendingCalls = new Map<number, PendingCall>();

function emitStatus(patch: Partial<SherpaLocalStatus>): void {
  status = { ...status, ...patch };
  listeners.forEach((cb) => {
    try {
      cb(status);
    } catch {
      // ignore listener error
    }
  });
}

export function getSherpaLocalStatus(): SherpaLocalStatus {
  return { ...status };
}

export function subscribeSherpaLocalStatus(cb: (s: SherpaLocalStatus) => void): () => void {
  listeners.add(cb);
  cb(getSherpaLocalStatus());
  return () => {
    listeners.delete(cb);
  };
}

export async function checkSherpaLocalCachedOffline(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(SHERPA_LOCAL_MODEL_INFO.cacheName);
    for (const p of REQUIRED_CACHE_PATHS) {
      const hit = await cache.match(p);
      if (!hit || !hit.ok) {
        emitStatus({ cachedOffline: false });
        return false;
      }
    }
    emitStatus({ cachedOffline: true });
    return true;
  } catch {
    return false;
  }
}

function getOrCreateWorker(): Worker {
  if (worker) return worker;
  if (typeof Worker === 'undefined') {
    throw new Error('Web Worker indisponível neste navegador para o Sherpa local offline.');
  }
  const w = new Worker(SHERPA_LOCAL_MODEL_INFO.workerPath, { name: 'sara-sherpa-local-offline' });
  w.onmessage = (event: MessageEvent) => {
    const data = event.data || {};
    if (data.type === 'progress') {
      emitStatus({
        state: data.pct >= 100 ? 'ready' : 'loading',
        progressPct: Number(data.pct) || 0,
        progressLabel: String(data.label || 'A carregar modelo local...'),
        cachedOffline: Boolean(data.cachedOffline),
      });
      return;
    }

    const reqId = Number(data.requestId);
    const pending = pendingCalls.get(reqId);
    if (!pending) return;
    pendingCalls.delete(reqId);
    clearTimeout(pending.timer);

    if (data.type === 'ready') {
      const info = data.info || {};
      emitStatus({
        state: 'ready',
        progressPct: 100,
        progressLabel: 'Voz local offline pronta (modo avião OK).',
        cachedOffline: true,
        modelName: String(info.modelName || SHERPA_LOCAL_MODEL_INFO.filename),
        modelLabel: String(info.modelLabel || SHERPA_LOCAL_MODEL_INFO.displayName),
        sampleRate: Number(info.sampleRate) || SHERPA_LOCAL_MODEL_INFO.sampleRate,
        noiseScale: Number(info.noiseScale) || SHERPA_LOCAL_MODEL_INFO.noiseScale,
        noiseScaleW: Number(info.noiseScaleW) || SHERPA_LOCAL_MODEL_INFO.noiseScaleW,
        sid: Number(info.sid) || 0,
        initMs: typeof info.initMs === 'number' ? info.initMs : null,
        error: null,
      });
      pending.resolve(getSherpaLocalStatus());
      return;
    }

    if (data.type === 'init_error') {
      const msg = String(data.error || 'Erro desconhecido ao iniciar Sherpa local.');
      emitStatus({
        state: 'error',
        progressLabel: 'Falha no modelo local offline.',
        error: msg,
      });
      pending.reject(new Error(msg));
      return;
    }

    if (data.type === 'synth_ok') {
      pending.resolve(data);
      return;
    }

    if (data.type === 'synth_error') {
      pending.reject(new Error(String(data.error || 'Erro ao sintetizar no Sherpa local.')));
    }
  };

  w.onerror = (ev) => {
    const msg = ev?.message || 'Erro fatal no Worker Sherpa local offline.';
    emitStatus({
      state: 'error',
      progressLabel: 'Erro no motor local offline.',
      error: msg,
    });
    pendingCalls.forEach((p) => {
      clearTimeout(p.timer);
      p.reject(new Error(msg));
    });
    pendingCalls.clear();
    readyPromise = null;
  };

  worker = w;
  return w;
}

export function ensureSherpaLocalReady(): Promise<SherpaLocalStatus> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Sherpa local só corre no navegador.'));
  }
  if (status.state === 'ready' && worker) {
    return Promise.resolve(getSherpaLocalStatus());
  }
  if (readyPromise) return readyPromise;

  emitStatus({
    state: 'loading',
    progressPct: Math.max(status.progressPct, 2),
    progressLabel: 'A iniciar Sherpa local offline (pt_PT-dii-high.onnx)...',
    error: null,
  });

  readyPromise = new Promise<SherpaLocalStatus>((resolve, reject) => {
    let w: Worker;
    try {
      w = getOrCreateWorker();
    } catch (err: any) {
      const msg = err?.message || String(err);
      emitStatus({ state: 'error', error: msg, progressLabel: 'Worker indisponível.' });
      readyPromise = null;
      reject(new Error(msg));
      return;
    }

    const requestId = ++reqCounter;
    const timer = setTimeout(() => {
      pendingCalls.delete(requestId);
      const msg = 'Tempo esgotado ao carregar o modelo local offline (180s).';
      emitStatus({ state: 'error', error: msg, progressLabel: 'Timeout ao carregar modelo.' });
      readyPromise = null;
      reject(new Error(msg));
    }, 180000);

    pendingCalls.set(requestId, {
      resolve: (s: SherpaLocalStatus) => resolve(s),
      reject: (err: Error) => {
        readyPromise = null;
        reject(err);
      },
      timer,
    });

    w.postMessage({ type: 'init', requestId });
  });

  return readyPromise;
}

export function prewarmSherpaLocalInBackground(): void {
  if (typeof window === 'undefined') return;
  void checkSherpaLocalCachedOffline().then(() => {
    if (status.state === 'idle') {
      void ensureSherpaLocalReady().catch(() => {
        // erro já fica registado em status
      });
    }
  });
}

export async function synthesizeWithSherpaLocal(
  text: string,
  options?: { speed?: number; sid?: number; signal?: AbortSignal }
): Promise<SherpaLocalSynthResult> {
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    throw new Error('Texto vazio para Sherpa local offline.');
  }
  if (options?.signal?.aborted) {
    throw new Error('Síntese cancelada.');
  }

  await ensureSherpaLocalReady();
  if (options?.signal?.aborted) {
    throw new Error('Síntese cancelada.');
  }

  const w = getOrCreateWorker();
  const requestId = ++reqCounter;
  const speed = Math.max(0.7, Math.min(1.3, Number(options?.speed) || 0.93));
  const sid = Number.isFinite(options?.sid) ? Number(options?.sid) : SHERPA_LOCAL_MODEL_INFO.sid;

  const raw = await new Promise<any>((resolve, reject) => {
    const onAbort = () => {
      pendingCalls.delete(requestId);
      clearTimeout(timer);
      reject(new Error('Síntese cancelada.'));
    };

    const timer = setTimeout(() => {
      pendingCalls.delete(requestId);
      options?.signal?.removeEventListener('abort', onAbort);
      reject(new Error('Timeout na síntese local Sherpa (45s).'));
    }, 45000);

    options?.signal?.addEventListener('abort', onAbort, { once: true });

    pendingCalls.set(requestId, {
      resolve: (val) => {
        options?.signal?.removeEventListener('abort', onAbort);
        resolve(val);
      },
      reject: (err) => {
        options?.signal?.removeEventListener('abort', onAbort);
        reject(err);
      },
      timer,
    });

    w.postMessage({
      type: 'synthesize',
      requestId,
      text: cleanText,
      speed,
      sid,
    });
  });

  if (raw?.isRemote || raw?.origin !== 'LOCAL_OFFLINE') {
    throw new Error('BLOQUEADO REMOTO: resposta de voz não confirmou origem LOCAL_OFFLINE.');
  }

  const wavBlob = new Blob([raw.wavBuffer], { type: 'audio/wav' });
  const blobUrl = URL.createObjectURL(wavBlob);

  return {
    wavBlob,
    blobUrl,
    sampleRate: Number(raw.sampleRate) || 22050,
    durationSec: Number(raw.durationSec) || 0,
    genMs: Number(raw.genMs) || 0,
    rms: Number(raw.rms) || 0,
    peak: Number(raw.peak) || 0,
    sizeKb: Number(raw.sizeKb) || Number((wavBlob.size / 1024).toFixed(1)),
    modelName: String(raw.modelName || SHERPA_LOCAL_MODEL_INFO.filename),
    modelLabel: String(raw.modelLabel || SHERPA_LOCAL_MODEL_INFO.displayName),
    origin: 'LOCAL_OFFLINE',
    isRemote: false,
    noiseScale: Number(raw.noiseScale) || SHERPA_LOCAL_MODEL_INFO.noiseScale,
    noiseScaleW: Number(raw.noiseScaleW) || SHERPA_LOCAL_MODEL_INFO.noiseScaleW,
    speed: Number(raw.speed) || speed,
    sid: Number(raw.sid) || sid,
  };
}
