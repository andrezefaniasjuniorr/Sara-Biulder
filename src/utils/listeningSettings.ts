export type ListeningPreset = 'fast' | 'normal' | 'patient';

export interface ListeningSettings {
  preset: ListeningPreset;
}

export interface ListeningPresetMeta {
  id: ListeningPreset;
  label: string;
  silenceMs: number;
  shortDesc: string;
}

export const LISTENING_PRESETS: Record<ListeningPreset, ListeningPresetMeta> = {
  fast: {
    id: 'fast',
    label: 'Rápido',
    silenceMs: 900,
    shortDesc: '0.9s',
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    silenceMs: 1400,
    shortDesc: '1.4s',
  },
  patient: {
    id: 'patient',
    label: 'Paciente',
    silenceMs: 2200,
    shortDesc: '2.2s',
  },
};

const STORAGE_KEY = 'sara_listening_preset_v1';

export function getListeningSettings(): ListeningSettings {
  if (typeof window === 'undefined') return { preset: 'normal' };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'fast' || raw === 'normal' || raw === 'patient') {
      return { preset: raw };
    }
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ListeningSettings>;
      if (
        parsed?.preset === 'fast' ||
        parsed?.preset === 'normal' ||
        parsed?.preset === 'patient'
      ) {
        return { preset: parsed.preset };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { preset: 'normal' };
}

export function saveListeningPreset(preset: ListeningPreset): ListeningSettings {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, preset);
    } catch {
      // ignore storage errors
    }
  }
  return { preset };
}

export function getPresetSilenceMs(preset?: ListeningPreset): number {
  const effective = preset || getListeningSettings().preset;
  return LISTENING_PRESETS[effective]?.silenceMs ?? 1400;
}

export function isIncompletePortugueseUtterance(rawText: string): boolean {
  const clean = String(rawText || '').trim();
  if (!clean) return false;
  if (/(?:\.{2,}|,|;|:|-|—)$/.test(clean)) return true;

  const norm = clean
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[?!.]+$/g, '')
    .trim();

  if (
    /\b(eu\s+quero\s+que(?:\s+tu)?(?:\s+me)?|quero\s+que(?:\s+tu)?(?:\s+me)?|preciso\s+que(?:\s+tu)?(?:\s+me)?|podes\s+(?:me\s+)?fazer|podes\s+(?:me\s+)?explicar|me\s+explica|explica[\s-]+me|cria\s+um|faz\s+um|explica\s+sobre|gostaria\s+de|quero\s+saber|deixa\s+eu\s+ver|e\s+tambem|ou\s+seja)\s*$/i.test(
      norm
    )
  ) {
    return true;
  }

  return /\b(e|ou|mas|porque|pois|para|pra|que|tipo|como|se|quando|onde|enquanto|entao|portanto|com|sem|em|no|na|nos|nas|do|da|dos|das|de|ao|a|o|os|as|um|uma|uns|umas|tu|voce|me|te|lhe|eu|ele|ela|este|esta|esse|essa|isto|isso|hm+|hum+|hmm+|uhm+|ah+|eh+|ne|bom|ora|quer\s+dizer)\s*$/i.test(
    norm
  );
}

export function isCompletePortugueseUtterance(rawText: string): boolean {
  const clean = String(rawText || '').trim();
  if (!clean) return false;
  if (isIncompletePortugueseUtterance(clean)) return false;

  if (/[?!.]$/.test(clean) && !/\.{2,}$/.test(clean)) {
    return true;
  }

  const norm = clean
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  // Perguntas fechadas e comandos curtos diretos
  if (
    /^(?:que\s+horas\s+sao|que\s+dia\s+e|como\s+esta\s+o\s+tempo|quem\s+es\s+tu|pausa|pause|continua|retoma|proxima|seguinte|anterior|para(?:\s+a\s+musica)?|aleatorio|sim|nao|ok|obrigado|obrigada|tudo\s+bem|repete|calma|silencio)$/i.test(
      norm
    )
  ) {
    return true;
  }

  if (
    /^(?:abre|abrir|procura|procurar|pesquisa|pesquisar|mostra|mostrar|toca|tocar|poe|calcula|diz[\s-]+me|qual\s+e|quanto\s+e)\s+\S.{2,}/i.test(
      norm
    )
  ) {
    const words = norm.split(/\s+/).filter(Boolean);
    if (words.length >= 2 && words.length <= 10) {
      return true;
    }
  }

  return false;
}

export type AdaptiveSilenceReason =
  | 'frase_completa'
  | 'frase_incompleta'
  | 'silencio_normal'
  | 'modo_paciente';

export function computeAdaptiveSilenceMs(
  rawText: string,
  presetOverride?: ListeningPreset
): { silenceMs: number; reason: AdaptiveSilenceReason } {
  const preset = presetOverride || getListeningSettings().preset;
  const baseMs = getPresetSilenceMs(preset);

  if (isIncompletePortugueseUtterance(rawText)) {
    return {
      silenceMs: Math.max(2200, baseMs),
      reason: 'frase_incompleta',
    };
  }

  if (preset === 'patient') {
    return { silenceMs: 2200, reason: 'modo_paciente' };
  }

  if (isCompletePortugueseUtterance(rawText)) {
    return { silenceMs: 900, reason: 'frase_completa' };
  }

  return {
    silenceMs: baseMs,
    reason: 'silencio_normal',
  };
}

// ---------------------------------------------------------------------------
// Log estruturado de escuta & VAD
// ---------------------------------------------------------------------------

export type ListeningLogKind =
  | 'speech_start'
  | 'pause'
  | 'resume'
  | 'restart'
  | 'segment'
  | 'flush'
  | 'cancel'
  | 'noise_ignored'
  | 'error';

export interface ListeningLogEntry {
  id: string;
  timestamp: string;
  kind: ListeningLogKind;
  silenceMs?: number;
  reason?: string;
  text?: string;
  detail?: string;
}

const MAX_LISTENING_LOGS = 40;
const listeningLogs: ListeningLogEntry[] = [];
const listeningLogListeners = new Set<(entries: ListeningLogEntry[]) => void>();

function formatClockNow(): string {
  try {
    return new Date().toLocaleTimeString('pt-PT', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

function notifyListeningLogs(): void {
  const snap = listeningLogs.slice();
  listeningLogListeners.forEach((fn) => {
    try {
      fn(snap);
    } catch {
      // ignore listener errors
    }
  });
}

export function recordListeningLog(
  entry: Omit<ListeningLogEntry, 'id' | 'timestamp'>
): void {
  listeningLogs.unshift({
    ...entry,
    id: `lst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: formatClockNow(),
  });
  if (listeningLogs.length > MAX_LISTENING_LOGS) {
    listeningLogs.length = MAX_LISTENING_LOGS;
  }
  notifyListeningLogs();
}

export function getListeningLogs(): ListeningLogEntry[] {
  return listeningLogs.slice();
}

export function clearListeningLogs(): void {
  listeningLogs.length = 0;
  notifyListeningLogs();
}

export function subscribeListeningLogs(
  cb: (entries: ListeningLogEntry[]) => void
): () => void {
  listeningLogListeners.add(cb);
  cb(listeningLogs.slice());
  return () => {
    listeningLogListeners.delete(cb);
  };
}

// ---------------------------------------------------------------------------
// Estado em tempo real do anel de espera de silêncio + botões Enviar Já / Cancelar
// ---------------------------------------------------------------------------

export interface ListeningSilenceState {
  active: boolean;
  remainingMs: number;
  totalMs: number;
  reason: string;
  previewText: string;
  isLongSegment?: boolean;
  segmentCount?: number;
}

const IDLE_SILENCE_STATE: ListeningSilenceState = {
  active: false,
  remainingMs: 0,
  totalMs: 0,
  reason: '',
  previewText: '',
  isLongSegment: false,
  segmentCount: 0,
};

let currentSilenceState: ListeningSilenceState = { ...IDLE_SILENCE_STATE };
const silenceListeners = new Set<(state: ListeningSilenceState) => void>();

export function emitSilenceCountdown(next: ListeningSilenceState): void {
  currentSilenceState = next;
  silenceListeners.forEach((fn) => {
    try {
      fn(currentSilenceState);
    } catch {
      // ignore
    }
  });
}

export function clearSilenceCountdown(): void {
  if (!currentSilenceState.active && !currentSilenceState.previewText) return;
  emitSilenceCountdown({ ...IDLE_SILENCE_STATE });
}

export function getSilenceCountdownState(): ListeningSilenceState {
  return currentSilenceState;
}

export function subscribeSilenceCountdown(
  cb: (state: ListeningSilenceState) => void
): () => void {
  silenceListeners.add(cb);
  cb(currentSilenceState);
  return () => {
    silenceListeners.delete(cb);
  };
}

interface ActiveListeningControls {
  flushNow: () => void;
  cancel: () => void;
}

let activeControls: ActiveListeningControls | null = null;

export function registerListeningControls(
  controls: ActiveListeningControls | null
): void {
  activeControls = controls;
}

export function triggerListeningFlushNow(): boolean {
  if (!activeControls) return false;
  activeControls.flushNow();
  return true;
}

export function triggerListeningCancel(): boolean {
  if (!activeControls) return false;
  activeControls.cancel();
  return true;
}
