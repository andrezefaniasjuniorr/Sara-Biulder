import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import gsap from 'gsap';
import {
  Activity,
  AlarmClock,
  BatteryCharging,
  BatteryMedium,
  BellRing,
  BookOpen,
  Brain,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Circle,
  Clock,
  CloudSun,
  Cpu,
  ExternalLink,
  EyeOff,
  FileText,
  Film,
  Focus,
  FolderOpen,
  Globe,
  Hammer,
  HardDrive,
  Image as ImageIcon,
  LayoutDashboard,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  Music2,
  Newspaper,
  Paperclip,
  Pause,
  Pencil,
  Play,
  Plus,
  Radar,
  Radio,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  User,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { AdaptiveDocumentBlueprint, LiveBuildInfo } from '../../types/builder';
import type {
  JarvisActionPayload,
  JarvisAgendaItem,
  JarvisAlarmItem,
  JarvisConversationEntry,
  JarvisDocumentItem,
  JarvisDomainTopic,
  JarvisHeadMood,
  JarvisHudLiveFeed,
  JarvisMediaStateContext,
  JarvisMemoryState,
  JarvisModuleTab,
  JarvisStageContent,
  JarvisSystemTelemetry,
  JarvisTaskItem,
  JarvisTrack,
  JarvisWeatherInfo,
  WorkspaceMode,
} from '../../types/jarvis';
import {
  askJarvisAssistantStream,
  buildQuickElectricalCalcStageAction,
  clearTurnLatencyLogs,
  DEFAULT_JARVIS_MEMORY,
  fetchLiveHudFeed,
  fetchLiveWeather,
  getTurnLatencyLogs,
  isFullBuilderAppRequest,
  loadJarvisAlarms,
  loadJarvisLocalBundle,
  playJarvisAlarmSound,
  readDocumentFile,
  readSyncSystemTelemetry,
  recordTurnLatency,
  sanitizeAssistantPlainText,
  inferGoogleImageQuery,
  saveJarvisAgenda,
  saveJarvisAlarms,
  saveJarvisConversation,
  saveJarvisDocuments,
  saveJarvisMemory,
  saveJarvisPlaylist,
  saveJarvisTasks,
  searchGoogleImages,
  searchYouTubeTrack,
  subscribeTurnLatencyLogs,
  updateLatestImageLatency,
  updateLatestRealAudioLatency,
  warmupJarvisConnection,
  type TurnLatencyEntry,
} from '../../services/jarvisService';
import {
  buscarJarvisStateFirebase,
  salvarJarvisStateFirebase,
} from '../../services/firebaseService';
import { evaluateNonOwnerGuard } from '../../services/authService';
import { GeneratedChatImageCard } from '../GeneratedChatImageCard';
import { WebImageResultCard } from './WebImageResultCard';
import {
  buildParallelImageExplanationSpeech,
  downloadImageDataUrl,
  extractImageGenRequest,
  generateNewImageSeed,
  generateSaraImage,
  IMAGE_ASK_STYLE_MESSAGE,
  IMAGE_CREATING_MESSAGE,
  IMAGE_CREATING_TOP_MESSAGE,
  normalizeImageDisplaySrc,
  parseImageStyleReply,
  parseImageVoiceCommand,
  saveUserProfilePhoto,
  clearImageDiagnosticLogs,
  getImageDiagnosticLogs,
  subscribeImageDiagnosticLogs,
  type ImageDiagnosticLogEntry,
  type ImageVoiceAction,
  type SaraImageStyle,
} from '../../services/imageGenService';
import type {
  ActivityCategory,
  SaraSession,
  SaraUserIdentityPayload,
} from '../../types/auth';
import {
  clearTtsDiagnosticLogs,
  createSpeechResponseId,
  createStreamingSpeechSession,
  ensureSafeSpokenError,
  getBackgroundBuildAckSpeech,
  getTtsDiagnosticLogs,
  getTtsStatusSnapshot,
  getVoiceReadingStatus,
  hasPausedSaraSpeech,
  inferDomainFromText,
  parseVoiceCommand,
  pauseSaraSpeech,
  pauseVoiceReading,
  reconstructDistortedVoiceInput,
  resumePausedSaraSpeech,
  resumeVoiceReading,
  refreshDetectedSpeechVoices,
  setLastUserQueryForSpeech,
  setRealAudioStartListener,
  setVoiceEngineMode,
  speakAsSara,
  startVoiceReading,
  stopVoiceReading,
  subscribeTtsDiagnostics,
  subscribeVoiceReadingStatus,
  testSaraVoice,
  isSaraCallMode,
  isSecureContextForMic,
  unlockMobileAudio,
  getVoiceTuningSettings,
  listDetectedPortugueseVoices,
  listDetectedSpeechVoices,
  resetVoiceTuningSettings,
  SARA_TEST_VOICE_PHRASE,
  saveVoiceTuningSettings,
  type DetectedSpeechVoiceInfo,
  type TtsDiagnosticEntry,
  type TtsStatusSnapshot,
  type VoiceCommandAction,
  type VoiceEngineMode,
  type VoiceReadingStatus,
  type VoiceTuningSettings,
} from '../../utils/voiceService';
import {
  clearWebActionLogs,
  getWebActionLogs,
  clearFilePickerLogs,
  getFilePickerLogs,
  parseWebOpenCommand,
  recordFilePickerLog,
  recordWebActionLog,
  subscribeFilePickerLogs,
  subscribeWebActionLogs,
  tryOpenExternalUrl,
  type FilePickerLogEntry,
  type WebActionLogEntry,
} from '../../utils/webActionIntent';
import { SaraAuditPanel } from './SaraAuditPanel';
import { ListeningSilenceRing } from './ListeningSilenceRing';
import {
  clearListeningLogs,
  getListeningLogs,
  getListeningSettings,
  getSilenceCountdownState,
  LISTENING_PRESETS,
  saveListeningPreset,
  subscribeListeningLogs,
  subscribeSilenceCountdown,
  triggerListeningCancel,
  triggerListeningFlushNow,
  type ListeningLogEntry,
  type ListeningPreset,
  type ListeningSilenceState,
} from '../../utils/listeningSettings';
import {
  extractWakeWordAndRemainder,
  isNaturalStopPhrase,
  type DirectAudioUtterancePayload,
} from '../../utils/mobileConversationMode';
import { useSmartPerfProfile } from '../../utils/devicePerf';
import {
  buildLocalTrackFromFile,
  createLocalBlobUrl,
  indexSelectedFileList,
  isMobileDevice,
  parseLocalDocumentForReader,
  reconnectStoredDirectoryHandle,
  requestDirectoryPermissionAndIndex,
  restoreLocalLibrary,
  revokeLocalStorageAccess,
  searchLocalFiles,
  supportsDirectoryPicker,
  triggerDeviceOfficeAppAttempt,
} from '../../services/localMediaService';
import type { LocalDeviceFile } from '../../types/jarvis';
import { SaraJarvisHead } from './SaraJarvisHead';
import { JarvisStageRenderer } from './JarvisStageRenderer';
import type { LocalFullscreenSignal, LocalSeekSignal } from './LocalMediaStageView';
import {
  evaluateAgendaAlerts,
  formatIsoDateToPtHuman,
  getMaputoNowParts,
  getUpcomingAgendaCountdown,
  isQueryAgendaCommand,
  normalizeAlarmHHmm,
  parseAgendaCommand,
  resolvePortugueseDate,
  sortAgendaItems,
  type TriggeredAgendaAlert,
} from '../../utils/timeAgendaService';
import {
  CACHE_30_MIN_MS,
  SARA_ALARMS_SYNC_EVENT,
  SARA_PREFS_EVENT,
  SARA_SPEECH_STYLE_OPTIONS,
  SARA_VIGIA_EVENT,
  UNIVERSAL_AREA_ONBOARDING_QUESTION,
  getSavedSpeechStyle,
  getSavedUserAreaProfile,
  isVigiaModeActive,
  isWeatherOrLocationQuery,
  pickNonRepeatingOption,
  saveSpeechStyle,
  saveUserAreaProfile,
  touchInteractiveActivity,
  type SaraSpeechStyle,
} from '../../services/saraPrefsService';
import type {
  BackgroundReminder,
  BackgroundSettings,
  LocationRequestItem,
  LocationSignalSource,
  SaraDeviceRecord,
  SharedPeerLocation,
} from '../../types/location';
import type { RadarExternalControlHandle } from '../map/RadarMapPanel';
import type { ProfileSubTab } from '../profile/ProfileAndFindPhonePanel';
import type { CenteredTechnicalFigureData } from '../CenteredTechnicalFigureModal';
import { ModuleErrorBoundary } from '../ModuleErrorBoundary';
import { renderMathLatexToHtml } from '../../utils/richContentRenderer';
import {
  inferDetailedDiagramSubject,
  isSvgComplexEnough,
  resolveComplexSvgForDiagram,
  svgMarkupToPngDataUrlAsync,
} from '../../services/technicalSvgEngine';
import { GeneratedDocumentCard } from '../GeneratedDocumentCard';
import { parseDocumentRequest } from '../../utils/documentIntent';

const LazyRadarMapPanel = React.lazy(() =>
  import('../map/RadarMapPanel').then((m) => ({ default: m.RadarMapPanel }))
);
const LazyProfileAndFindPhonePanel = React.lazy(() =>
  import('../profile/ProfileAndFindPhonePanel').then((m) => ({ default: m.ProfileAndFindPhonePanel }))
);
const LazyCenteredTechnicalFigureModal = React.lazy(() =>
  import('../CenteredTechnicalFigureModal').then((m) => ({ default: m.CenteredTechnicalFigureModal }))
);

const MOBILE_SECTION_STORAGE_KEY = 'sara_jarvis_mobile_section_v1';

interface JarvisWorkspaceProps {
  session: SaraSession;
  userIdentity: SaraUserIdentityPayload;
  onUserActivity?: (category?: ActivityCategory) => void;
  onRequestAdmin?: () => void;
  voiceEnabled: boolean;
  isListening: boolean;
  isSaraSpeaking: boolean;
  isPreparingVoice?: boolean;
  isSaraSilenced: boolean;
  isVoiceProcessing?: boolean;
  isCallMode?: boolean;
  firebaseUserUid?: string;
  activeBuilderProjectName?: string;
  activeBuilderFiles?: string[];
  liveBuild?: LiveBuildInfo;
  completedBackgroundBuild?: {
    id: string;
    projectName: string;
    elapsedSeconds: number;
    filesCount: number;
  } | null;
  onDismissCompletedBuild?: () => void;
  onTriggerBackgroundBuild?: (goal: string, source: 'voice' | 'text') => Promise<void>;
  externalNotifyChatRef?: React.MutableRefObject<((shortMsg: string) => void) | null>;
  onToggleMic: () => void;
  onSilenceSara: () => void;
  onBargeIn?: () => void;
  micErrorMsg?: string | null;
  interimVoiceText?: string;
  conversationPhase?: 'off' | 'listening' | 'transcribing' | 'thinking' | 'speaking';
  voiceDiagnostics?: Array<{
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
  }>;
  onClearVoiceDiagnostics?: () => void;
  onThinkingChange?: (thinking: boolean) => void;
  onDismissMicError?: () => void;
  isMicAllowedSaved?: boolean;
  onSwitchMode: (mode: WorkspaceMode) => void;
  onOpenSettings?: () => void;
  onNotify: (msg: string) => void;
  hasRingingAlarm?: boolean;
  onExecuteSystemCommand?: (cmd: VoiceCommandAction, rawText: string) => Promise<boolean>;
  onStageStateChange?: (state: JarvisMediaStateContext) => void;
  onPanelOpenChange?: (open: boolean) => void;
  externalMediaControlRef?: React.MutableRefObject<{
    pause: () => void;
    resume: () => void;
    close: () => void;
    adjustVolume: (delta: number) => number;
    closeStage: () => void;
    next: () => void;
    prev: () => void;
    toggleMute: () => boolean;
    toggleShuffle: () => boolean;
    toggleLoop: () => boolean;
    likeCurrent: () => { liked: boolean; title?: string };
    identifyCurrent: () => { title?: string; artist?: string } | null;
    playGenreOrQuery: (query: string) => Promise<void>;
    applySmartHome: (payload: {
      device: 'luz' | 'ventoinha' | 'ac' | 'porta' | 'tomada' | 'modo';
      state: 'on' | 'off' | 'scene';
      room?: string;
      sceneName?: string;
    }) => void;
    showElectricCalc: (params: {
      voltage?: number;
      current?: number;
      resistance?: number;
      power?: number;
      reconstructed?: string;
    }) => string;
    seekBy: (seconds: number) => void;
    setFullscreen: (enabled: boolean) => void;
    playLocalMedia: (opts: {
      kind: 'music' | 'video' | 'image' | 'audio' | 'any';
      query?: string;
      folderOrDate?: string;
    }) => Promise<string>;
    openLocalDocument: (opts: {
      docCategory: 'pdf' | 'word' | 'ppt' | 'excel' | 'recent' | 'any';
      query?: string;
    }) => Promise<string>;
    filterLocalLibrary: (opts: {
      filter: 'all' | 'pdfs' | 'videos' | 'music' | 'images' | 'documents' | 'recents' | 'favorites';
      query?: string;
    }) => string;
    switchMediaSource: (source: 'internet' | 'local') => string;
    requestLocalPermission: () => void;
  } | null>;
  externalCommandRef: React.MutableRefObject<
    ((promptText: string, source?: 'voice' | 'text') => Promise<void>) | null
  >;
  externalFocusCommandRef: React.MutableRefObject<((enabled: boolean) => void) | null>;
  externalModuleRef: React.MutableRefObject<((tab: JarvisModuleTab) => void) | null>;
  externalPanelRef?: React.MutableRefObject<((open: boolean) => void) | null>;
  externalRepeatRef: React.MutableRefObject<(() => void) | null>;
  externalContinueRef: React.MutableRefObject<(() => Promise<void>) | null>;
  activeBottomTab?: 'assistente' | 'mapa' | 'perfil';
  profileSubTab?: ProfileSubTab;
  onChangeBottomTab?: (tab: 'assistente' | 'mapa' | 'perfil', profileSub?: ProfileSubTab) => void;
  appearOnMap?: boolean;
  ghostMode?: boolean;
  myCoords?: {
    lat: number;
    lng: number;
    accuracyM?: number | null;
    speedMps?: number | null;
    source?: LocationSignalSource;
    timestamp?: number;
  } | null;
  incomingPending?: LocationRequestItem[];
  outgoingGrants?: LocationRequestItem[];
  sharedPeers?: SharedPeerLocation[];
  devices?: SaraDeviceRecord[];
  bgSettings?: BackgroundSettings;
  reminders?: BackgroundReminder[];
  notificationPermission?: NotificationPermission | 'unsupported';
  onToggleAppearOnMap?: () => void;
  onActivateGhostMode?: () => void;
  onStopSharingAll?: () => void;
  onUpdateMyCoords?: (coords: {
    lat: number;
    lng: number;
    accuracyM?: number | null;
    speedMps?: number | null;
    source?: LocationSignalSource;
    timestamp?: number;
  }) => void;
  onUpdateBgSettings?: (patch: Partial<BackgroundSettings>) => void;
  onPermitBackground?: () => Promise<void>;
  onStopBackground?: () => Promise<void>;
  onRefreshDeviceNow?: () => Promise<void>;
  onDeleteReminder?: (id: string) => void;
  onScheduleBackgroundReminder?: (text: string) => { handled: boolean; reply?: string };
  radarControlRef?: React.RefObject<RadarExternalControlHandle | null>;
  isStudioPaused?: boolean;
  onPauseStudio?: (spokenFeedback?: boolean) => void;
  onResumeStudio?: () => Promise<void> | void;
  externalPauseAbortRef?: React.MutableRefObject<(() => void) | null>;
  externalResumeGenRef?: React.MutableRefObject<(() => Promise<void>) | null>;
  externalDirectAudioRef?: React.MutableRefObject<
    ((payload: DirectAudioUtterancePayload) => Promise<boolean>) | null
  >;
}

const IRON_MAN_PROCESS_LINES = [
  '>> A LIGAR MOTOR NEURAL SARA',
  '>> A PREPARAR RESPOSTA POR VOZ',
  '>> A CALIBRAR MODELO 3D / GRÁFICOS',
  '>> A SINCRONIZAR DADOS EM TEMPO REAL',
];

const DAILY_QUOTES = [
  'Disciplina transforma intenção em sistema funcional.',
  'Sistemas simples escalam; sistemas claros duram.',
  'Cada segundo de foco hoje poupa horas de correção amanhã.',
  'Precisão técnica começa com clareza no objetivo.',
  'Velocidade sem direção é ruído; precisão é poder.',
];

function formatUptimeHMS(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = String(Math.floor(s / 3600)).padStart(2, '0');
  const mins = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const secs = String(s % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

const RingGaugeItem = React.memo(function RingGaugeItem({
  valueText,
  pct,
  label,
  colorHex,
}: {
  valueText: string;
  pct: number;
  label: string;
  colorHex: string;
}) {
  const r = 21;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(4, Math.min(100, pct));
  const offset = circ - (clamped / 100) * circ;
  return (
    <div className="flex flex-col items-center">
      <div className="relative w-14 h-14 flex items-center justify-center">
        <svg className="w-14 h-14 -rotate-90" viewBox="0 0 54 54">
          <circle
            cx="27"
            cy="27"
            r={r}
            fill="none"
            stroke="rgba(0, 229, 255, 0.14)"
            strokeWidth="4"
          />
          <circle
            cx="27"
            cy="27"
            r={r}
            fill="none"
            stroke={colorHex}
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            className="transition-all duration-700"
          />
        </svg>
        <span className="absolute text-[10px] font-mono font-bold text-white tabular-nums">
          {valueText}
        </span>
      </div>
      <span className="text-[9px] font-mono tracking-widest text-slate-400 mt-0.5 uppercase">
        {label}
      </span>
    </div>
  );
});

const SystemCoreGaugesCard = React.memo(function SystemCoreGaugesCard({
  isThinking,
  isSaraSpeaking,
  isListening,
  jsHeapPct,
  isPaused,
}: {
  isThinking: boolean;
  isSaraSpeaking: boolean;
  isListening: boolean;
  jsHeapPct: number | null;
  isPaused: boolean;
}) {
  const [pulseTick, setPulseTick] = useState(0);
  useEffect(() => {
    if (isPaused) return;
    const t = setInterval(() => {
      setPulseTick((v) => (v + 1) % 3600);
    }, 1500);
    return () => clearInterval(t);
  }, [isPaused]);

  const cpuBase = isThinking ? 76 : isSaraSpeaking ? 52 : isListening ? 38 : 26;
  const cpuWave = Math.round(Math.sin(pulseTick * 0.85) * 6 + Math.cos(pulseTick * 0.4) * 3);
  const cpuPct = Math.max(12, Math.min(98, cpuBase + cpuWave));
  const memPct =
    jsHeapPct !== null
      ? Math.max(18, Math.min(95, jsHeapPct))
      : 48 + Math.round(Math.sin(pulseTick * 0.35) * 3);
  const coreTempBase = isThinking ? 58 : isSaraSpeaking ? 51 : 44;
  const coreTempC = coreTempBase + (pulseTick % 3);

  return (
    <div className="p-2.5 rounded-2xl bg-[#071125]/90 border border-cyan-500/25 space-y-2">
      <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest">
        <span className="text-cyan-300 font-bold flex items-center gap-1.5">
          <Cpu className="w-3.5 h-3.5 text-[#00E5FF]" />
          NÚCLEO SISTEMA
        </span>
        <span className={isPaused ? 'text-amber-300 font-bold' : 'text-emerald-300 font-bold'}>
          {isPaused ? 'PAUSADO' : 'ATIVO'}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1 pt-0.5">
        <RingGaugeItem valueText={`${cpuPct}%`} pct={cpuPct} label="CPU" colorHex="#00E5FF" />
        <RingGaugeItem valueText={`${memPct}%`} pct={memPct} label="MEM" colorHex="#38BDF8" />
        <RingGaugeItem
          valueText={`${coreTempC}°C`}
          pct={coreTempC + 10}
          label="NÚCLEO"
          colorHex="#FF2A4B"
        />
      </div>
    </div>
  );
});

const LiveHudClock = React.memo(function LiveHudClock({ isPaused }: { isPaused: boolean }) {
  const [clockNow, setClockNow] = useState<Date>(() => new Date());
  useEffect(() => {
    if (isPaused) return;
    const t = setInterval(() => setClockNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [isPaused]);
  return (
    <span className="tabular-nums">
      {clockNow.toLocaleTimeString('pt-PT', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })}
    </span>
  );
});

const LiveSessionUptime = React.memo(function LiveSessionUptime({ isPaused }: { isPaused: boolean }) {
  const [uptimeSeconds, setUptimeSeconds] = useState(0);
  useEffect(() => {
    if (isPaused) return;
    const t = setInterval(() => setUptimeSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [isPaused]);
  return <>{formatUptimeHMS(uptimeSeconds)}</>;
});

const NeuralProcPercent = React.memo(function NeuralProcPercent({
  isThinking,
  thinkingPercent,
  isSaraSpeaking,
  isPaused,
}: {
  isThinking: boolean;
  thinkingPercent: number;
  isSaraSpeaking: boolean;
  isPaused: boolean;
}) {
  const [pulseTick, setPulseTick] = useState(0);
  useEffect(() => {
    if (isPaused) return;
    const t = setInterval(() => setPulseTick((v) => (v + 1) % 3600), 1600);
    return () => clearInterval(t);
  }, [isPaused]);
  const pct = isPaused
    ? 0
    : isThinking
    ? thinkingPercent || 78
    : isSaraSpeaking
    ? 94
    : 64 + (pulseTick % 7);
  return <div className="text-cyan-200 font-bold tabular-nums">{pct}%</div>;
});

function normalizeChatInlineSvg(rawSvg: string): string {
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

function extractChatVisualFigure(
  actions: JarvisActionPayload[] | undefined,
  promptHint: string
): {
  svgMarkup: string;
  imageDataUrl?: string;
  title: string;
  subtitle?: string;
  description?: string;
} | null {
  if (!Array.isArray(actions)) return null;
  for (const act of actions) {
    if (act.type === 'show_svg') {
      const rawSvg = String(act.svgCode || '');
      const ctxText = `${promptHint} ${act.title || ''} ${act.notes || ''} ${act.description || ''}`;
      const finalSvg =
        rawSvg && isSvgComplexEnough(rawSvg)
          ? rawSvg
          : resolveComplexSvgForDiagram(
              {
                kind: inferDetailedDiagramSubject(ctxText),
                title: act.title || 'Esquema Técnico',
                caption: act.notes || act.description,
                nodes: [],
              },
              ctxText
            );
      if (finalSvg || act.visualImageDataUrl) {
        return {
          svgMarkup: finalSvg || '',
          imageDataUrl: act.visualImageDataUrl,
          title: act.title || 'Figura Técnica',
          subtitle: act.notes,
          description: act.description,
        };
      }
    }
    if (act.type === 'show_explanation' && (act.visualSvg || act.visualImageDataUrl)) {
      const ctxText = `${promptHint} ${act.title || ''} ${act.summary || act.description || ''}`;
      const finalExpSvg = act.visualSvg
        ? isSvgComplexEnough(act.visualSvg)
          ? act.visualSvg
          : resolveComplexSvgForDiagram(
              {
                kind: inferDetailedDiagramSubject(ctxText),
                title: act.title || 'Explicação Visual',
                caption: act.summary || act.description,
                nodes: [],
              },
              ctxText
            )
        : '';
      if (finalExpSvg || act.visualImageDataUrl) {
        return {
          svgMarkup: finalExpSvg || '',
          imageDataUrl: act.visualImageDataUrl,
          title: act.title || 'Explicação Visual',
          subtitle: act.summary || act.description,
          description: act.summary || act.description,
        };
      }
    }
    if (act.type === 'show_math' && act.svgCode) {
      const ctxText = `${promptHint} ${act.title || ''} ${act.problem || ''}`;
      const finalMathSvg = isSvgComplexEnough(act.svgCode)
        ? act.svgCode
        : resolveComplexSvgForDiagram(
            {
              kind: inferDetailedDiagramSubject(ctxText),
              title: act.title || 'Diagrama de Apoio',
              caption: act.problem,
              nodes: [],
            },
            ctxText
          );
      if (finalMathSvg) {
        return {
          svgMarkup: finalMathSvg,
          title: act.title || 'Diagrama de Apoio',
          subtitle: act.problem,
          description: act.notes || act.finalAnswer,
        };
      }
    }
  }
  return null;
}

function extractRichExplanationPreview(actions: JarvisActionPayload[] | undefined) {
  if (!Array.isArray(actions)) return null;
  const exp = actions.find((a) => a.type === 'show_explanation');
  if (!exp) return null;
  const columns = Array.isArray(exp.sections)
    ? exp.sections.filter((s) => s && (s.heading || s.body)).slice(0, 5)
    : [];
  const solvedExample = exp.exampleBody
    ? {
        title: exp.exampleTitle || 'Exemplo Numérico Resolvido Passo a Passo',
        body: exp.exampleBody,
      }
    : undefined;
  return {
    summary: exp.summary || exp.description || undefined,
    columns: columns.length > 0 ? columns : undefined,
    formula: exp.formula || undefined,
    simplifiedFormula: exp.simplifiedFormula || undefined,
    simplifiedFormulaNote: exp.simplifiedFormulaNote || undefined,
    formulaLegend:
      Array.isArray(exp.formulaLegend) && exp.formulaLegend.length > 0
        ? exp.formulaLegend
        : undefined,
    solvedExample,
    everydayExample: exp.everydayExample || undefined,
    quickQuestion: exp.quickQuestion || undefined,
  };
}

function buildCompactChatSummary(res: {
  chatSummary?: string;
  reply?: string;
  actions?: JarvisActionPayload[];
}): string {
  const actions = Array.isArray(res.actions) ? res.actions : [];
  const hasInlineFigure = actions.some(
    (a) => a.type === 'show_svg' || (a.type === 'show_explanation' && Boolean(a.visualSvg))
  );
  if (hasInlineFigure) {
    const expAct = actions.find((a) => a.type === 'show_explanation');
    const svgAct = actions.find((a) => a.type === 'show_svg');
    const fullBody = sanitizeAssistantPlainText(
      res.reply ||
        expAct?.summary ||
        expAct?.description ||
        svgAct?.description ||
        res.chatSummary ||
        ''
    ).trim();
    if (fullBody) {
      return fullBody;
    }
  }

  const cleanExplicit = sanitizeAssistantPlainText(res.chatSummary || '')
    .split('\n')[0]
    .trim();
  if (cleanExplicit && cleanExplicit.length <= 105) {
    return cleanExplicit;
  }

  const primary = actions.find((a) =>
    [
      'show_3d',
      'show_svg',
      'show_math',
      'show_explanation',
      'show_chart',
      'show_quiz',
      'show_flashcards',
      'show_ideation',
      'show_html',
      'show_document',
      'play_music',
      'play_video',
      'read_aloud',
    ].includes(a.type)
  );

  if (primary) {
    switch (primary.type) {
      case 'show_3d':
        return `${primary.title || 'Modelo 3D'} desenhado com cálculos no preview.`;
      case 'show_svg':
        return `${primary.title || 'Figura técnica'} apresentada abaixo.`;
      case 'show_math':
        return `${primary.title || 'Cálculo'} resolvido no preview.`;
      case 'show_explanation':
        return `${primary.summary || primary.title || 'Explicação apresentada abaixo.'}`;
      case 'show_chart':
        return `Gráfico "${primary.title || 'Dados'}" gerado no preview.`;
      case 'show_quiz':
        return `Teste "${primary.title || 'Quiz'}" pronto no preview.`;
      case 'show_flashcards':
        return `Flashcards "${primary.title || 'Estudo'}" abertos no preview.`;
      case 'show_ideation':
        return `${primary.title || 'Textos e ideias'} prontos no preview.`;
      case 'show_html':
        return `${primary.title || 'Documento'} pronto no preview.`;
      case 'show_document':
        return `Documento "${primary.title || 'Ficheiro'}" analisado no preview.`;
      case 'play_music':
        return `A tocar: ${primary.title || primary.query || 'Música'}.`;
      case 'play_video':
        return `A reproduzir vídeo: ${primary.title || primary.query || 'Vídeo'}.`;
      case 'read_aloud':
        return `Leitura em voz alta ativa: ${primary.title || 'Texto'}.`;
    }
  }

  const fallbackSentence =
    sanitizeAssistantPlainText(res.reply || '')
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)[0]
      ?.trim() || 'Feito.';
  if (fallbackSentence.length <= 95) return fallbackSentence;
  return `${fallbackSentence.slice(0, 92).replace(/\s+\S*$/, '')}...`;
}

function formatMiniMmSs(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const JarvisWorkspace: React.FC<JarvisWorkspaceProps> = ({
  session,
  userIdentity,
  onUserActivity,
  onRequestAdmin,
  voiceEnabled,
  isListening,
  isSaraSpeaking,
  isPreparingVoice = false,
  isSaraSilenced,
  isVoiceProcessing: _isVoiceProcessing = false,
  isCallMode = false,
  activeBuilderProjectName,
  activeBuilderFiles,
  liveBuild,
  completedBackgroundBuild,
  onDismissCompletedBuild,
  onTriggerBackgroundBuild,
  externalNotifyChatRef,
  onToggleMic,
  onSilenceSara,
  onBargeIn,
  micErrorMsg = null,
  interimVoiceText = '',
  conversationPhase,
  voiceDiagnostics = [],
  onClearVoiceDiagnostics,
  onThinkingChange,
  onDismissMicError,
  isMicAllowedSaved = false,
  onSwitchMode,
  onOpenSettings,
  onNotify,
  hasRingingAlarm = false,
  onExecuteSystemCommand,
  onStageStateChange,
  onPanelOpenChange,
  externalMediaControlRef,
  externalCommandRef,
  externalFocusCommandRef,
  externalModuleRef,
  externalPanelRef,
  externalRepeatRef,
  externalContinueRef,
  activeBottomTab = 'assistente',
  profileSubTab = 'perfil',
  onChangeBottomTab,
  appearOnMap = false,
  ghostMode = false,
  myCoords = null,
  incomingPending = [],
  outgoingGrants = [],
  sharedPeers = [],
  devices = [],
  bgSettings,
  reminders = [],
  notificationPermission = 'default',
  onToggleAppearOnMap,
  onActivateGhostMode,
  onStopSharingAll,
  onUpdateMyCoords,
  onUpdateBgSettings,
  onPermitBackground,
  onStopBackground,
  onRefreshDeviceNow,
  onDeleteReminder,
  onScheduleBackgroundReminder,
  radarControlRef,
  isStudioPaused = false,
  onPauseStudio,
  onResumeStudio,
  externalPauseAbortRef,
  externalResumeGenRef,
  externalDirectAudioRef,
}) => {
  const smartPerf = useSmartPerfProfile();
  const effectivePaused = Boolean(isStudioPaused);
  const initialBundle = useMemo(
    () =>
      loadJarvisLocalBundle(
        session.userId,
        session.callName,
        session.isGuest,
        session.isOwner
      ),
    [session.userId, session.callName, session.isGuest, session.isOwner]
  );
  const [activeModule, setActiveModule] = useState<JarvisModuleTab>('voz');
  const [readingStatus, setReadingStatus] = useState<VoiceReadingStatus>(() =>
    getVoiceReadingStatus()
  );
  const [ttsStatus, setTtsStatus] = useState<TtsStatusSnapshot>(() => getTtsStatusSnapshot());
  const [ttsLogs, setTtsLogs] = useState<TtsDiagnosticEntry[]>(() => getTtsDiagnosticLogs());
  const [latencyLogs, setLatencyLogs] = useState<TurnLatencyEntry[]>(() => getTurnLatencyLogs());
  const activeLatencyTimingRef = useRef<{
    id: string | null;
    speechEndedAtMs: number | null;
    firstWordAtMs: number | null;
    realAudioRecorded: boolean;
  }>({
    id: null,
    speechEndedAtMs: null,
    firstWordAtMs: null,
    realAudioRecorded: false,
  });
  useEffect(() => {
    const refreshTts = () => {
      setTtsStatus(getTtsStatusSnapshot());
      setTtsLogs(getTtsDiagnosticLogs());
    };
    refreshTts();
    const unsubTts = subscribeTtsDiagnostics(refreshTts);
    const unsubLatency = subscribeTurnLatencyLogs(setLatencyLogs);
    setRealAudioStartListener((atPerfMs) => {
      const ref = activeLatencyTimingRef.current;
      if (ref.realAudioRecorded) return;
      if (!ref.id && ref.firstWordAtMs === null && ref.speechEndedAtMs === null) return;
      ref.realAudioRecorded = true;
      updateLatestRealAudioLatency(ref.id, {
        firstWordToRealAudioMs:
          ref.firstWordAtMs !== null ? Math.max(0, atPerfMs - ref.firstWordAtMs) : null,
        speechEndToRealAudioMs:
          ref.speechEndedAtMs !== null ? Math.max(0, atPerfMs - ref.speechEndedAtMs) : null,
      });
    });
    warmupJarvisConnection(true);
    void refreshDetectedSpeechVoices().then((list) => {
      setDetectedVoicesList(list);
      setTtsStatus(getTtsStatusSnapshot());
    });
    return () => {
      unsubTts();
      unsubLatency();
      setRealAudioStartListener(null);
    };
  }, []);
  const [voiceTuning, setVoiceTuning] = useState<VoiceTuningSettings>(() =>
    getVoiceTuningSettings()
  );
  const [detectedVoicesList, setDetectedVoicesList] = useState<DetectedSpeechVoiceInfo[]>(() =>
    listDetectedSpeechVoices()
  );
  const [refreshingVoices, setRefreshingVoices] = useState(false);
  const [imageDiagLogs, setImageDiagLogs] = useState<ImageDiagnosticLogEntry[]>(() =>
    getImageDiagnosticLogs()
  );
  const [webActionLogs, setWebActionLogs] = useState<WebActionLogEntry[]>(() =>
    getWebActionLogs()
  );
  const [filePickerLogs, setFilePickerLogs] = useState<FilePickerLogEntry[]>(() =>
    getFilePickerLogs()
  );
  const [listeningPreset, setListeningPreset] = useState<ListeningPreset>(
    () => getListeningSettings().preset
  );
  const [listeningLogs, setListeningLogs] = useState<ListeningLogEntry[]>(() =>
    getListeningLogs()
  );
  const [silenceState, setSilenceState] = useState<ListeningSilenceState>(() =>
    getSilenceCountdownState()
  );
  const activeImageAbortRef = useRef<AbortController | null>(null);
  const activeImageTargetIdRef = useRef<string | null>(null);
  useEffect(() => {
    const unsubImg = subscribeImageDiagnosticLogs(() =>
      setImageDiagLogs(getImageDiagnosticLogs())
    );
    const unsubWeb = subscribeWebActionLogs(() =>
      setWebActionLogs(getWebActionLogs())
    );
    const unsubFp = subscribeFilePickerLogs(() =>
      setFilePickerLogs(getFilePickerLogs())
    );
    const unsubListen = subscribeListeningLogs(setListeningLogs);
    const unsubSilence = subscribeSilenceCountdown(setSilenceState);
    return () => {
      unsubImg();
      unsubWeb();
      unsubFp();
      unsubListen();
      unsubSilence();
    };
  }, []);
  const [musicElapsedSec, setMusicElapsedSec] = useState(0);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [mobileSection, setMobileSection] = useState<'stage' | 'hud' | 'log'>(() => {
    try {
      const saved = localStorage.getItem(MOBILE_SECTION_STORAGE_KEY);
      if (saved === 'stage' || saved === 'hud' || saved === 'log') return saved;
    } catch {
      // ignore
    }
    return 'stage';
  });
  const [isDocHidden, setIsDocHidden] = useState<boolean>(
    () => typeof document !== 'undefined' && document.hidden
  );
  useEffect(() => {
    try {
      localStorage.setItem(MOBILE_SECTION_STORAGE_KEY, mobileSection);
    } catch {
      // ignore
    }
  }, [mobileSection]);
  useEffect(() => {
    const onVis = () => setIsDocHidden(typeof document !== 'undefined' && document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  const [isMemoryExpanded, setIsMemoryExpanded] = useState(false);

  const [agenda, setAgenda] = useState<JarvisAgendaItem[]>(() =>
    sortAgendaItems(initialBundle.agenda)
  );
  const [alarms, setAlarms] = useState<JarvisAlarmItem[]>(initialBundle.alarms);
  const [tasks, setTasks] = useState<JarvisTaskItem[]>(initialBundle.tasks);
  const [memory, setMemory] = useState<JarvisMemoryState>(initialBundle.memory);
  const [documents, setDocuments] = useState<JarvisDocumentItem[]>(initialBundle.documents);
  const [conversation, setConversation] = useState<JarvisConversationEntry[]>(
    initialBundle.conversation
  );
  const conversationRef = useRef<JarvisConversationEntry[]>(conversation);
  useEffect(() => {
    conversationRef.current = conversation;
  }, [conversation]);
  const lastGeneratedImageRef = useRef<{
    id: string;
    prompt: string;
    imageUrl: string;
    style: SaraImageStyle;
    seed?: number;
    isTopQuality?: boolean;
  } | null>(null);
  const [playlist, setPlaylist] = useState<JarvisTrack[]>(initialBundle.playlist);
  const [currentTrackIndex, setCurrentTrackIndex] = useState(0);

  const [stageContent, setStageContent] = useState<JarvisStageContent | null>(null);
  const [centeredFigure, setCenteredFigure] = useState<CenteredTechnicalFigureData | null>(null);
  const [stageLayout, setStageLayout] = useState<'split' | 'focus'>('split');
  const [mediaPaused, setMediaPaused] = useState(false);
  const [mediaVolume, setMediaVolume] = useState(80);
  const mediaVolumeRef = useRef(80);
  const volumeBeforeMuteRef = useRef(80);
  const [isMuted, setIsMuted] = useState(false);
  const [isShuffled, setIsShuffled] = useState(false);
  const [isLooped, setIsLooped] = useState(false);

  // Acesso Total Local (100% no dispositivo, offline-ready, só com permissão)
  const [localFiles, setLocalFiles] = useState<LocalDeviceFile[]>([]);
  const [localHasPermission, setLocalHasPermission] = useState(false);
  const [localNeedsReconnect, setLocalNeedsReconnect] = useState(false);
  const [localFolderLabel, setLocalFolderLabel] = useState('');
  const [localIsMobile] = useState(() => isMobileDevice());
  const [localSeekSignal, setLocalSeekSignal] = useState<LocalSeekSignal | null>(null);
  const [localFullscreenSignal, setLocalFullscreenSignal] = useState<LocalFullscreenSignal | null>(null);
  const localDirInputRef = useRef<HTMLInputElement | null>(null);
  const localCatInputRef = useRef<HTMLInputElement | null>(null);
  const localMusicInputRef = useRef<HTMLInputElement | null>(null);
  const localMusicFolderInputRef = useRef<HTMLInputElement | null>(null);
  const localVideoInputRef = useRef<HTMLInputElement | null>(null);
  const localImageInputRef = useRef<HTMLInputElement | null>(null);
  const localDocInputRef = useRef<HTMLInputElement | null>(null);
  const localAllInputRef = useRef<HTMLInputElement | null>(null);
  const pendingLocalCommandRef = useRef<(() => Promise<void>) | null>(null);
  const prevOnlineRef = useRef<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [wakeWordActive, setWakeWordActive] = useState(false);
  const wakeIndicatorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerWakeWordIndicator = useCallback(() => {
    setWakeWordActive(true);
    if (wakeIndicatorTimerRef.current) clearTimeout(wakeIndicatorTimerRef.current);
    wakeIndicatorTimerRef.current = setTimeout(() => {
      wakeIndicatorTimerRef.current = null;
      setWakeWordActive(false);
    }, 6500);
  }, []);
  useEffect(() => {
    return () => {
      if (wakeIndicatorTimerRef.current) clearTimeout(wakeIndicatorTimerRef.current);
    };
  }, []);

  const recentUserUtterancesRef = useRef<string[]>(
    initialBundle.conversation
      .filter((c) => c.sender === 'user')
      .slice(-5)
      .map((c) => c.text)
  );
  const lastDomainRef = useRef<JarvisDomainTopic>(initialBundle.memory.lastDomain || 'general');
  const [mood, setMood] = useState<JarvisHeadMood>('idle');
  const [isThinking, setIsThinking] = useState(false);
  useEffect(() => {
    onThinkingChange?.(isThinking);
  }, [isThinking, onThinkingChange]);
  const [streamingReply, setStreamingReply] = useState<string | null>(null);
  const [thinkingPercent, setThinkingPercent] = useState(0);
  const [thinkingLogs, setThinkingLogs] = useState<string[]>([]);
  const [focusMode, setFocusMode] = useState(false);

  const [inputText, setInputText] = useState('');
  const [pendingDoc, setPendingDoc] = useState<JarvisDocumentItem | null>(null);
  const [activeDoc, setActiveDoc] = useState<JarvisDocumentItem | null>(null);

  const [minuteNow, setMinuteNow] = useState<Date>(() => new Date());
  const activeJarvisAbortRef = useRef<AbortController | null>(null);
  const activeSpeechSessionRef = useRef<ReturnType<typeof createStreamingSpeechSession> | null>(null);
  const conversationActiveUntilRef = useRef<number>(0);
  const prevConvPhaseRef = useRef<string>('off');
  useEffect(() => {
    const next = conversationPhase || 'off';
    if (prevConvPhaseRef.current === 'off' && next === 'listening') {
      // Utilizador acabou de tocar no microfone para falar: abre janela ativa de 30s
      conversationActiveUntilRef.current = Date.now() + 30000;
    }
    prevConvPhaseRef.current = next;
  }, [conversationPhase]);
  const pendingParallelImageRef = useRef<{
    prompt: string;
    style: SaraImageStyle;
    qualityTop?: boolean;
  } | null>(null);
  const pausedJarvisPromptRef = useRef<{ prompt: string; source: 'voice' | 'text' } | null>(null);

  const [weather, setWeather] = useState<JarvisWeatherInfo>({
    tempC: null,
    feelsLikeC: null,
    humidityPct: null,
    windKmh: null,
    windDirectionDeg: null,
    windDirectionLabel: null,
    uvIndex: null,
    hourlyForecast: [],
    condition: 'Disponível sob pedido',
    city: 'Localização sob pedido',
    loadedFromApi: false,
  });
  const [isRefreshingWeather, setIsRefreshingWeather] = useState(false);

  const [isVigiaMode, setIsVigiaMode] = useState<boolean>(() => isVigiaModeActive());
  const [speechStyle, setSpeechStyle] = useState<SaraSpeechStyle>(() => getSavedSpeechStyle());
  const [userAreaInput, setUserAreaInput] = useState<string>(
    () => getSavedUserAreaProfile(session.userId).area
  );
  const pendingAreaAnswerRef = useRef(false);

  const [hudFeed, setHudFeed] = useState<JarvisHudLiveFeed>({
    fx: null,
    news: [],
    loadedAt: '',
  });
  const [newsIndex, setNewsIndex] = useState(0);
  const [quoteIndex, setQuoteIndex] = useState(() => new Date().getDate() % DAILY_QUOTES.length);

  const batteryInfoRef = useRef<{ pct: number | null; charging: boolean | null }>({
    pct: null,
    charging: null,
  });
  const [telemetry, setTelemetry] = useState<JarvisSystemTelemetry>(() =>
    readSyncSystemTelemetry()
  );
  const [activeAgendaAlert, setActiveAgendaAlert] = useState<TriggeredAgendaAlert | null>(null);

  // Inputs dos módulos dentro da gaveta [☰ PAINEL]
  const [newAgendaTitle, setNewAgendaTitle] = useState('');
  const [newAgendaDate, setNewAgendaDate] = useState(() => getMaputoNowParts().isoDate);
  const [newAgendaTime, setNewAgendaTime] = useState('10:00');
  const [newAgendaNotes, setNewAgendaNotes] = useState('');
  const [editingAgendaId, setEditingAgendaId] = useState<string | null>(null);
  const [editAgendaTitle, setEditAgendaTitle] = useState('');
  const [editAgendaDate, setEditAgendaDate] = useState('');
  const [editAgendaTime, setEditAgendaTime] = useState('10:00');
  const [editAgendaNotes, setEditAgendaNotes] = useState('');
  const notifiedAgendaKeysRef = useRef<Set<string>>(new Set());
  const agendaRef = useRef<JarvisAgendaItem[]>(sortAgendaItems(initialBundle.agenda));
  const [newAlarmTime, setNewAlarmTime] = useState('07:00');
  const [newAlarmLabel, setNewAlarmLabel] = useState('Despertar');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<'alta' | 'media' | 'baixa'>('media');
  const [musicSearch, setMusicSearch] = useState('');
  const [isSearchingMusic, setIsSearchingMusic] = useState(false);
  const [newMemoryFact, setNewMemoryFact] = useState('');

  const commitAgendaUpdate = useCallback(
    (updater: (current: JarvisAgendaItem[]) => JarvisAgendaItem[]): boolean => {
      const nextSorted = sortAgendaItems(updater(agendaRef.current));
      const persistedOk = saveJarvisAgenda(nextSorted, session.userId, session.isGuest);
      if (!persistedOk) {
        onNotify('Não consegui guardar, tenta de novo');
        return false;
      }
      agendaRef.current = nextSorted;
      setAgenda(nextSorted);
      if (!session.isGuest) {
        salvarJarvisStateFirebase(
          { agenda: nextSorted, alarms, tasks, memory },
          session.userId
        ).catch(() => {});
      }
      return true;
    },
    [session.userId, session.isGuest, alarms, tasks, memory, onNotify]
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const spectrumCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const diagChartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const netChartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const diagChartRef = useRef<Chart | null>(null);
  const netChartRef = useRef<Chart | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const proactiveCheckedRef = useRef(false);
  const aiHistoryRef = useRef<JarvisConversationEntry[]>(initialBundle.conversation);

  const updatePanelOpen = useCallback(
    (next: boolean) => {
      setIsPanelOpen(next);
      onPanelOpenChange?.(next);
    },
    [onPanelOpenChange]
  );

  const askJarvisImageStyle = useCallback(
    (imgPrompt: string, userDisplayText?: string) => {
      const nowTime = getMaputoNowParts().timeHHmm;
      const targetId = `sara_img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      onUserActivity?.('chat');
      setStageLayout('split');
      setStageContent({
        id: targetId,
        kind: 'generated_image',
        title: 'Imagem SARA',
        prompt: imgPrompt,
        awaitingStyle: true,
        style: 'realistic',
      });

      const entriesToAppend: JarvisConversationEntry[] = [];
      if (userDisplayText) {
        entriesToAppend.push({
          id: `usr_img_${Date.now()}`,
          sender: 'user',
          text: userDisplayText,
          timestamp: nowTime,
        });
      }
      entriesToAppend.push({
        id: targetId,
        sender: 'sara',
        text: IMAGE_ASK_STYLE_MESSAGE,
        timestamp: nowTime,
        generatedImagePrompt: imgPrompt,
        generatedImageStyle: 'realistic',
        awaitingImageStyle: true,
      });
      setConversation((prev) => [...prev.slice(-26), ...entriesToAppend]);
      speakAsSara('Escolhe o estilo da tua imagem: realista, desenho ou 3D Pixar.', voiceEnabled, {
        level: 'short',
        forceSpeak: true,
      });
    },
    [onUserActivity, voiceEnabled]
  );

  const runJarvisImageGeneration = useCallback(
    async (
      imgPrompt: string,
      options?: {
        targetMessageId?: string;
        userDisplayText?: string;
        style?: SaraImageStyle;
        seed?: number;
        previousSeed?: number;
        qualityTop?: boolean;
        spokenConfirmText?: string;
        skipParallelSpeech?: boolean;
        skipFinishSpeak?: boolean;
        latencyRecordIdRef?: { current: string | null };
      }
    ) => {
      const nowTime = getMaputoNowParts().timeHHmm;
      const targetId =
        options?.targetMessageId ||
        `sara_img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const chosenStyle: SaraImageStyle = options?.style || 'realistic';
      const nextSeed = options?.seed || generateNewImageSeed(options?.previousSeed);
      const isTop = Boolean(options?.qualityTop);
      const loadingMsg = isTop ? IMAGE_CREATING_TOP_MESSAGE : IMAGE_CREATING_MESSAGE;

      onUserActivity?.('chat');
      setStageLayout('split');
      setStageContent({
        id: targetId,
        kind: 'generated_image',
        title: imgPrompt || 'Imagem SARA',
        prompt: imgPrompt,
        isGenerating: true,
        isTopQuality: isTop,
        style: chosenStyle,
        seed: nextSeed,
      });
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setMobileSection('stage');
      }

      if (options?.targetMessageId) {
        setConversation((prev) =>
          prev.map((entry) =>
            entry.id === targetId
              ? {
                  ...entry,
                  text: loadingMsg,
                  imageUrl: undefined,
                  isGeneratingImage: true,
                  generatedImageTopQuality: isTop,
                  awaitingImageStyle: false,
                  generatedImagePrompt: imgPrompt,
                  generatedImageStyle: chosenStyle,
                  generatedImageSeed: nextSeed,
                }
              : entry
          )
        );
      } else {
        const entriesToAppend: JarvisConversationEntry[] = [];
        if (options?.userDisplayText) {
          entriesToAppend.push({
            id: `usr_img_${Date.now()}`,
            sender: 'user',
            text: options.userDisplayText,
            timestamp: nowTime,
          });
        }
        entriesToAppend.push({
          id: targetId,
          sender: 'sara',
          text: loadingMsg,
          timestamp: nowTime,
          generatedImagePrompt: imgPrompt,
          generatedImageStyle: chosenStyle,
          generatedImageSeed: nextSeed,
          generatedImageTopQuality: isTop,
          awaitingImageStyle: false,
          isGeneratingImage: true,
        });
        setConversation((prev) => [...prev.slice(-26), ...entriesToAppend]);
      }

      if (!options?.skipParallelSpeech) {
        const parallelSpeech = buildParallelImageExplanationSpeech(imgPrompt, chosenStyle);
        speakAsSara(parallelSpeech, voiceEnabled, {
          level: 'full',
          forceSpeak: true,
          isQuestionReply: true,
        });
      }

      const imgBgStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (activeImageAbortRef.current) {
        try {
          activeImageAbortRef.current.abort();
        } catch {
          // ignore
        }
      }
      const imgAbort = new AbortController();
      activeImageAbortRef.current = imgAbort;
      activeImageTargetIdRef.current = targetId;

      const updateImageProgressStage = (stageLabel: string) => {
        setStageContent((prev) =>
          prev && prev.kind === 'generated_image' && prev.id === targetId
            ? { ...prev, generationStageLabel: stageLabel }
            : prev
        );
        setConversation((prev) =>
          prev.map((entry) =>
            entry.id === targetId && entry.isGeneratingImage
              ? { ...entry, generationStageLabel: stageLabel }
              : entry
          )
        );
      };

      const res = await generateSaraImage(imgPrompt, {
        style: chosenStyle,
        seed: nextSeed,
        previousSeed: options?.previousSeed,
        qualityMode: isTop ? 'top' : 'auto',
        signal: imgAbort.signal,
        onProgress: (_stage, label) => updateImageProgressStage(label),
      });
      if (activeImageAbortRef.current === imgAbort) {
        activeImageAbortRef.current = null;
        activeImageTargetIdRef.current = null;
      }
      const imgBgElapsed =
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - imgBgStartMs;
      updateLatestImageLatency(
        options?.latencyRecordIdRef?.current ?? null,
        imgBgElapsed,
        res.ok ? 'ok' : res.cancelled ? 'cancelado' : 'erro'
      );

      if (res.ok) {
        const displayUrl = normalizeImageDisplaySrc(res.dataUrl) || res.dataUrl;
        lastGeneratedImageRef.current = {
          id: targetId,
          prompt: imgPrompt,
          imageUrl: displayUrl,
          style: res.style,
          seed: res.seed,
          isTopQuality: res.isTopQuality,
        };
        setMood('happy');
        setStageContent({
          id: targetId,
          kind: 'generated_image',
          title: imgPrompt || 'Imagem SARA',
          prompt: imgPrompt,
          imageUrl: displayUrl,
          isGenerating: false,
          generationStageLabel: undefined,
          isTopQuality: res.isTopQuality,
          style: res.style,
          seed: res.seed,
        });
        setConversation((prev) =>
          prev.map((entry) =>
            entry.id === targetId
              ? {
                  ...entry,
                  text: `Imagem criada: ${imgPrompt}`,
                  imageUrl: displayUrl,
                  isGeneratingImage: false,
                  generationStageLabel: undefined,
                  generatedImageTopQuality: res.isTopQuality,
                  awaitingImageStyle: false,
                  generatedImagePrompt: imgPrompt,
                  generatedImageStyle: res.style,
                  generatedImageSeed: res.seed,
                }
              : entry
          )
        );
        if (!options?.skipFinishSpeak) {
          speakAsSara(options?.spokenConfirmText || 'Pronto, ficou pronta.', voiceEnabled, {
            level: 'short',
            forceSpeak: true,
            queueIfSpeaking: true,
          });
        }
      } else {
        setMood('idle');
        setStageContent({
          id: targetId,
          kind: 'generated_image',
          title: imgPrompt || 'Imagem SARA',
          prompt: imgPrompt,
          isGenerating: false,
          generationStageLabel: undefined,
          isTopQuality: false,
          style: chosenStyle,
          seed: nextSeed,
          errorMessage: res.error,
        });
        setConversation((prev) =>
          prev.map((entry) =>
            entry.id === targetId
              ? {
                  ...entry,
                  text: res.error,
                  imageUrl: undefined,
                  isGeneratingImage: false,
                  generationStageLabel: undefined,
                  generatedImageTopQuality: false,
                  awaitingImageStyle: false,
                  generatedImagePrompt: imgPrompt,
                  generatedImageStyle: chosenStyle,
                }
              : entry
          )
        );
        if (!options?.skipFinishSpeak && !res.cancelled) {
          speakAsSara(ensureSafeSpokenError(res.error), voiceEnabled, {
            level: 'short',
            forceSpeak: true,
            source: 'error_notice',
          });
        }
      }
    },
    [onUserActivity, voiceEnabled]
  );

  const cancelActiveImageGeneration = useCallback(() => {
    const targetId = activeImageTargetIdRef.current;
    if (activeImageAbortRef.current) {
      try {
        activeImageAbortRef.current.abort();
      } catch {
        // ignore
      }
      activeImageAbortRef.current = null;
    }
    activeImageTargetIdRef.current = null;
    if (targetId) {
      setStageContent((prev) =>
        prev && prev.kind === 'generated_image' && prev.id === targetId
          ? { ...prev, isGenerating: false, generationStageLabel: undefined, errorMessage: 'Geração de imagem cancelada.' }
          : prev
      );
      setConversation((prev) =>
        prev.map((entry) =>
          entry.id === targetId
            ? { ...entry, isGeneratingImage: false, generationStageLabel: undefined, text: 'Geração de imagem cancelada.' }
            : entry
        )
      );
    }
    onNotify('Geração de imagem cancelada.');
  }, [onNotify]);

  const handleJarvisImageVoiceAction = useCallback(
    async (action: ImageVoiceAction) => {
      const entries = conversationRef.current;
      const fromChat = [...entries]
        .reverse()
        .find((e) => e.sender === 'sara' && (e.imageUrl || e.generatedImagePrompt));
      const cached = lastGeneratedImageRef.current;
      const lastImg = fromChat?.imageUrl
        ? fromChat
        : cached
        ? {
            id: cached.id,
            sender: 'sara' as const,
            text: `Imagem criada: ${cached.prompt}`,
            timestamp: getMaputoNowParts().timeHHmm,
            imageUrl: cached.imageUrl,
            generatedImagePrompt: cached.prompt,
            generatedImageStyle: cached.style,
            generatedImageSeed: cached.seed,
            generatedImageTopQuality: cached.isTopQuality,
          }
        : fromChat;

      if (!lastImg || !lastImg.generatedImagePrompt) {
        const emptyReply = 'Ainda não gerei nenhuma imagem nesta conversa. Diz-me o que queres criar.';
        setConversation((prev) => [
          ...prev.slice(-26),
          {
            id: `sara_noimg_${Date.now()}`,
            sender: 'sara',
            text: emptyReply,
            timestamp: getMaputoNowParts().timeHHmm,
          },
        ]);
        speakAsSara(emptyReply, voiceEnabled, { level: 'short', forceSpeak: true });
        return;
      }

      if (action.type === 'regenerate') {
        await runJarvisImageGeneration(lastImg.generatedImagePrompt, {
          targetMessageId: lastImg.id,
          style: lastImg.generatedImageStyle || 'realistic',
          previousSeed: lastImg.generatedImageSeed,
          qualityTop: Boolean(lastImg.generatedImageTopQuality),
          spokenConfirmText: 'Já gerei outra para ti.',
        });
        return;
      }

      if (action.type === 'ask_style') {
        setStageLayout('split');
        setStageContent({
          id: lastImg.id,
          kind: 'generated_image',
          title: lastImg.generatedImagePrompt || 'Imagem SARA',
          prompt: lastImg.generatedImagePrompt,
          awaitingStyle: true,
          style: lastImg.generatedImageStyle || 'realistic',
        });
        setConversation((prev) =>
          prev.map((entry) =>
            entry.id === lastImg.id
              ? { ...entry, text: IMAGE_ASK_STYLE_MESSAGE, awaitingImageStyle: true }
              : entry
          )
        );
        speakAsSara('Escolhe o estilo: realista, desenho ou 3D Pixar.', voiceEnabled, {
          level: 'short',
          forceSpeak: true,
        });
        return;
      }

      if (action.type === 'set_style') {
        const styleLabel =
          action.style === 'drawing' ? 'Desenho' : action.style === 'pixar3d' ? '3D Pixar' : 'Realista';
        await runJarvisImageGeneration(lastImg.generatedImagePrompt, {
          targetMessageId: lastImg.id,
          style: action.style,
          previousSeed: lastImg.generatedImageSeed,
          qualityTop: Boolean(lastImg.generatedImageTopQuality),
          spokenConfirmText: `Já gerei a tua imagem no estilo ${styleLabel}.`,
        });
        return;
      }

      if (action.type === 'top_quality') {
        await runJarvisImageGeneration(lastImg.generatedImagePrompt, {
          targetMessageId: lastImg.id,
          style: lastImg.generatedImageStyle || 'realistic',
          previousSeed: lastImg.generatedImageSeed,
          qualityTop: true,
          spokenConfirmText: 'Aqui está a tua imagem em qualidade top.',
        });
        return;
      }

      if (action.type === 'download') {
        if (!lastImg.imageUrl) {
          speakAsSara('A imagem ainda está a carregar.', voiceEnabled, {
            level: 'short',
            forceSpeak: true,
          });
          return;
        }
        downloadImageDataUrl(lastImg.imageUrl, lastImg.generatedImagePrompt);
        onNotify('Imagem baixada!');
        speakAsSara('Pronto, já baixei a imagem.', voiceEnabled, {
          level: 'short',
          forceSpeak: true,
        });
        return;
      }

      if (action.type === 'use_profile_photo') {
        if (!lastImg.imageUrl) {
          speakAsSara('A imagem ainda está a carregar.', voiceEnabled, {
            level: 'short',
            forceSpeak: true,
          });
          return;
        }
        await saveUserProfilePhoto(session.userId, lastImg.imageUrl);
        onNotify('Foto de perfil atualizada!');
        speakAsSara('Pronto, já defini esta imagem como foto de perfil.', voiceEnabled, {
          level: 'short',
          forceSpeak: true,
        });
        return;
      }

      if (action.type === 'show_last_image') {
        const displayUrl = normalizeImageDisplaySrc(lastImg.imageUrl);
        if (!displayUrl) {
          await runJarvisImageGeneration(lastImg.generatedImagePrompt, {
            targetMessageId: lastImg.id,
            style: lastImg.generatedImageStyle || 'realistic',
          });
          return;
        }
        setStageLayout('split');
        setStageContent({
          id: `stage_show_${Date.now()}`,
          kind: 'generated_image',
          title: lastImg.generatedImagePrompt || 'Imagem SARA',
          prompt: lastImg.generatedImagePrompt,
          imageUrl: displayUrl,
          isGenerating: false,
          isTopQuality: lastImg.generatedImageTopQuality,
          style: lastImg.generatedImageStyle || 'realistic',
          seed: lastImg.generatedImageSeed,
        });
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
          setMobileSection('stage');
        }
        setConversation((prev) => [
          ...prev.slice(-26),
          {
            id: `sara_show_${Date.now()}`,
            sender: 'sara',
            text: `Imagem criada: ${lastImg.generatedImagePrompt}`,
            imageUrl: displayUrl,
            generatedImagePrompt: lastImg.generatedImagePrompt,
            generatedImageStyle: lastImg.generatedImageStyle,
            generatedImageSeed: lastImg.generatedImageSeed,
            generatedImageTopQuality: lastImg.generatedImageTopQuality,
            timestamp: getMaputoNowParts().timeHHmm,
          },
        ]);
        speakAsSara('Aqui está a tua imagem.', voiceEnabled, {
          level: 'short',
          forceSpeak: true,
        });
      }
    },
    [onNotify, runJarvisImageGeneration, session.userId, voiceEnabled]
  );

  useEffect(() => subscribeVoiceReadingStatus(setReadingStatus), []);

  useEffect(() => {
    if (!externalPanelRef) return;
    externalPanelRef.current = updatePanelOpen;
    return () => {
      if (externalPanelRef) externalPanelRef.current = null;
    };
  }, [externalPanelRef, updatePanelOpen]);

  useEffect(() => {
    if (!externalNotifyChatRef) return;
    externalNotifyChatRef.current = (shortMsg: string) => {
      const cleanMsg = sanitizeAssistantPlainText(shortMsg).split('\n')[0].trim();
      if (!cleanMsg) return;
      setConversation((prev) => [
        ...prev.slice(-30),
        {
          id: `sara_bg_${Date.now()}`,
          sender: 'sara',
          text: cleanMsg,
          timestamp: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    };
    return () => {
      if (externalNotifyChatRef) externalNotifyChatRef.current = null;
    };
  }, [externalNotifyChatRef]);

  // Animação GSAP suave da gaveta deslizante [☰ PAINEL]
  useEffect(() => {
    if (!isPanelOpen || !drawerRef.current) return;
    gsap.fromTo(
      drawerRef.current,
      { x: -340, opacity: 0.4 },
      { x: 0, opacity: 1, duration: 0.28, ease: 'power3.out' }
    );
  }, [isPanelOpen]);

  // Persistência local automática isolada por usuário (zero persistência para convidado)
  useEffect(() => {
    const sorted = sortAgendaItems(agenda);
    agendaRef.current = sorted;
    saveJarvisAgenda(sorted, session.userId, session.isGuest);
  }, [agenda, session.userId, session.isGuest]);
  useEffect(() => {
    void saveJarvisAlarms(alarms, session.userId, session.isGuest);
  }, [alarms, session.userId, session.isGuest]);
  useEffect(() => saveJarvisTasks(tasks, session.userId, session.isGuest), [tasks, session.userId, session.isGuest]);
  useEffect(() => saveJarvisMemory(memory, session.userId, session.isGuest), [memory, session.userId, session.isGuest]);
  useEffect(() => saveJarvisDocuments(documents, session.userId, session.isGuest), [documents, session.userId, session.isGuest]);
  useEffect(() => saveJarvisConversation(conversation, session.userId, session.isGuest), [conversation, session.userId, session.isGuest]);
  useEffect(() => saveJarvisPlaylist(playlist, session.userId, session.isGuest), [playlist, session.userId, session.isGuest]);

  // Sincronização passiva de Alarmes, Modo Vigia e Preferências da SARA
  useEffect(() => {
    const onAlarmsSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ userId?: string; items?: JarvisAlarmItem[] }>).detail;
      const incoming =
        detail && Array.isArray(detail.items)
          ? detail.items
          : loadJarvisAlarms(session.userId, session.isGuest);
      setAlarms((prev) =>
        JSON.stringify(prev) === JSON.stringify(incoming) ? prev : incoming
      );
    };
    const onVigia = (ev: Event) => {
      const active = Boolean((ev as CustomEvent<{ active?: boolean }>).detail?.active);
      setIsVigiaMode(active);
    };
    const onPrefs = () => {
      setSpeechStyle(getSavedSpeechStyle());
      setUserAreaInput(getSavedUserAreaProfile(session.userId).area);
    };
    window.addEventListener(SARA_ALARMS_SYNC_EVENT, onAlarmsSync);
    window.addEventListener(SARA_VIGIA_EVENT, onVigia);
    window.addEventListener(SARA_PREFS_EVENT, onPrefs);
    return () => {
      window.removeEventListener(SARA_ALARMS_SYNC_EVENT, onAlarmsSync);
      window.removeEventListener(SARA_VIGIA_EVENT, onVigia);
      window.removeEventListener(SARA_PREFS_EVENT, onPrefs);
    };
  }, [session.userId, session.isGuest]);

  // Inteligência Proativa & Onboarding Universal (pergunta área apenas 1 vez)
  useEffect(() => {
    if (proactiveCheckedRef.current || session.isGuest) return;
    proactiveCheckedRef.current = true;
    const todayKey = new Date().toISOString().slice(0, 10);
    const sessionKey = `sara_proactive_checked_${session.userId}_${todayKey}`;
    const areaProfile = getSavedUserAreaProfile(session.userId);
    let alreadyCheckedToday = false;
    try {
      alreadyCheckedToday = Boolean(sessionStorage.getItem(sessionKey));
      if (!alreadyCheckedToday) {
        sessionStorage.setItem(sessionKey, '1');
      }
    } catch {
      // ignore storage restriction
    }

    const urgentToday = agenda.find(
      (a) =>
        a.date === todayKey &&
        !a.completed &&
        /(teste|prova|exame|revis|apresent|reuni|entrega|aula)/i.test(a.title)
    );
    const urgentTask = tasks.find(
      (t) =>
        !t.done &&
        (t.priority === 'alta' || /(teste|prova|exame|revis|apresent|fatura|trabalho)/i.test(t.title))
    );

    let proactiveMsg = '';
    if (!areaProfile.asked) {
      proactiveMsg = UNIVERSAL_AREA_ONBOARDING_QUESTION;
      saveUserAreaProfile({ asked: true }, session.userId);
      pendingAreaAnswerRef.current = true;
    } else if (!alreadyCheckedToday) {
      if (urgentToday) {
        proactiveMsg = `Hoje às ${urgentToday.time} tens "${urgentToday.title}" na agenda. Queres rever ou preparar alguma coisa?`;
      } else if (urgentTask) {
        proactiveMsg = `Tens "${urgentTask.title}" em aberto nas tarefas. Queres tratar disso agora?`;
      } else if (
        memory.lastVisitDate &&
        memory.lastVisitDate < todayKey &&
        (activeBuilderProjectName || memory.lastActiveProjectName || memory.lastTopic)
      ) {
        const refName =
          activeBuilderProjectName || memory.lastActiveProjectName || memory.lastTopic;
        proactiveMsg = `Bom regresso. Continuamos "${refName}" ou preferes começar outra tarefa hoje?`;
      }
    }

    setMemory((prev) => ({
      ...prev,
      lastVisitDate: todayKey,
      lastActiveProjectName: activeBuilderProjectName || prev.lastActiveProjectName,
    }));

    if (proactiveMsg) {
      setConversation((prev) => [
        ...prev.slice(-30),
        {
          id: `sara_proactive_${Date.now()}`,
          sender: 'sara',
          text: proactiveMsg,
          timestamp: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    }
  }, [agenda, tasks, memory.lastVisitDate, memory.lastActiveProjectName, memory.lastTopic, activeBuilderProjectName, session.userId, session.isGuest]);

  useEffect(() => {
    mediaVolumeRef.current = mediaVolume;
  }, [mediaVolume]);

  const localFavoritesSet = useMemo(
    () => new Set<string>(memory.localFavorites || []),
    [memory.localFavorites]
  );

  // Hidrata biblioteca local autorizada no navegador (zero nuvem)
  useEffect(() => {
    let active = true;
    restoreLocalLibrary(session.userId, session.isGuest)
      .then((snap) => {
        if (!active) return;
        setLocalHasPermission(snap.hasPermission);
        setLocalNeedsReconnect(snap.needsReconnect);
        setLocalFolderLabel(snap.folderLabel);
        setLocalFiles(snap.files);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [session.userId, session.isGuest]);

  const currentMediaState = useMemo<JarvisMediaStateContext>(() => {
    const isMedia = stageContent?.kind === 'music' || stageContent?.kind === 'video';
    const currentTrackId = isMedia ? stageContent.track?.id : undefined;
    const isLiked = Boolean(
      (currentTrackId && memory.likedTracks?.some((tr) => tr.id === currentTrackId)) ||
        (currentTrackId && localFavoritesSet.has(currentTrackId))
    );
    return {
      hasActiveMedia: isMedia,
      mediaKind: isMedia ? stageContent.kind : undefined,
      mediaSource: isMedia ? stageContent.track?.source : undefined,
      mediaTitle: isMedia ? stageContent.title : undefined,
      mediaArtist: isMedia ? stageContent.track?.artist : undefined,
      isPaused: isMedia ? mediaPaused : false,
      volume: mediaVolume,
      isMuted,
      isShuffled,
      isLooped,
      isLiked,
      activeStageKind: stageContent?.kind,
      activeStageTitle: stageContent?.title,
    };
  }, [
    stageContent,
    mediaPaused,
    mediaVolume,
    isMuted,
    isShuffled,
    isLooped,
    memory.likedTracks,
    localFavoritesSet,
  ]);

  useEffect(() => {
    setMusicElapsedSec(0);
  }, [stageContent?.id]);

  useEffect(() => {
    const isMedia = stageContent?.kind === 'music' || stageContent?.kind === 'video';
    if (!isMedia || mediaPaused) return;
    const t = setInterval(() => {
      setMusicElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(t);
  }, [stageContent?.kind, stageContent?.id, mediaPaused]);

  const builderProgressPct = useMemo(() => {
    if (!liveBuild?.isBuilding) return 0;
    const totalSteps = liveBuild.steps?.length || 0;
    const doneSteps = liveBuild.steps?.filter((s) => s.status === 'done').length || 0;
    if (liveBuild.phase === 'thinking') return 12;
    if (liveBuild.phase === 'planning') return 24;
    if (liveBuild.phase === 'testing') return 91;
    if (liveBuild.phase === 'fixing') return 84;
    if (totalSteps > 0) return Math.min(88, 26 + Math.round((doneSteps / totalSteps) * 58));
    return 38;
  }, [liveBuild]);

  const nextEnabledAlarm = useMemo(() => alarms.find((a) => a.enabled) || null, [alarms]);

  useEffect(() => {
    onStageStateChange?.(currentMediaState);
  }, [currentMediaState, onStageStateChange]);

  const markLocalFileOpened = useCallback((file: LocalDeviceFile) => {
    const nowIso = new Date().toISOString();
    setLocalFiles((prev) =>
      prev.map((f) => (f.id === file.id ? { ...f, lastOpenedAt: nowIso } : f))
    );
    setMemory((prev) => {
      const nextRecents = [
        {
          id: file.id,
          name: file.name,
          relativePath: file.relativePath,
          kind: file.kind,
          lastOpenedAt: nowIso,
        },
        ...(prev.localRecents || []).filter((r) => r.id !== file.id),
      ].slice(0, 30);
      return { ...prev, localRecents: nextRecents };
    });
  }, []);

  const toggleLocalFavoriteInternal = useCallback((fileOrPath: LocalDeviceFile | string) => {
    const key = typeof fileOrPath === 'string' ? fileOrPath : fileOrPath.relativePath;
    const idKey = typeof fileOrPath === 'string' ? fileOrPath : fileOrPath.id;
    let added = false;
    setMemory((prev) => {
      const curr = new Set(prev.localFavorites || []);
      if (curr.has(key) || curr.has(idKey)) {
        curr.delete(key);
        curr.delete(idKey);
        added = false;
      } else {
        curr.add(key);
        if (idKey !== key) curr.add(idKey);
        added = true;
      }
      return { ...prev, localFavorites: Array.from(curr).slice(0, 120) };
    });
    return added;
  }, []);

  const openLocalFileOnStage = useCallback(
    async (file: LocalDeviceFile, fallbackFilesPool?: LocalDeviceFile[]): Promise<string> => {
      if (file.kind === 'music' || file.kind === 'audio' || file.kind === 'video') {
        const track = await buildLocalTrackFromFile(session.userId, file);
        if (!track) {
          onNotify('Não foi possível abrir este ficheiro.');
          return 'Não foi possível abrir este ficheiro.';
        }
        markLocalFileOpened(file);
        setMediaPaused(false);
        setStageContent({
          id: `stg_local_${file.kind}_${file.id}_${Date.now()}`,
          kind: file.kind === 'video' ? 'video' : 'music',
          title: track.title,
          track,
        });
        return `A reproduzir ${track.title}.`;
      }

      if (file.kind === 'image') {
        const pool = (fallbackFilesPool || localFiles).filter((f) => f.kind === 'image');
        const list = pool.length > 0 ? pool : [file];
        const items: Array<{
          id: string;
          name: string;
          url: string;
          folderPath: string;
          lastModified: number;
          size: number;
          relativePath: string;
        }> = [];
        for (const img of list.slice(0, 80)) {
          const url = await createLocalBlobUrl(session.userId, img.id);
          if (url) {
            items.push({
              id: img.id,
              name: img.name,
              url,
              folderPath: img.folderPath,
              lastModified: img.lastModified,
              size: img.size,
              relativePath: img.relativePath,
            });
          }
        }
        if (items.length === 0) {
          onNotify('Não foi possível abrir este ficheiro.');
          return 'Não foi possível abrir este ficheiro.';
        }
        markLocalFileOpened(file);
        const activeIdx = Math.max(
          0,
          items.findIndex((i) => i.id === file.id)
        );
        setStageContent({
          id: `stg_local_gallery_${Date.now()}`,
          kind: 'local_gallery',
          title: `Galeria Local (${items.length})`,
          items,
          activeIndex: activeIdx,
        });
        return `A mostrar ${items.length} foto${items.length > 1 ? 's' : ''} locais.`;
      }

      if (file.kind === 'document') {
        const parsed = await parseLocalDocumentForReader(session.userId, file);
        if (!parsed) {
          onNotify('Não foi possível abrir este ficheiro.');
          return 'Não foi possível abrir este ficheiro.';
        }
        markLocalFileOpened(file);
        setStageContent({
          id: `stg_local_doc_${file.id}_${Date.now()}`,
          kind: 'document',
          title: parsed.title,
          mimeType: parsed.mimeType,
          summary: parsed.summary,
          keyPoints: parsed.keyPoints,
          extractedData: parsed.extractedData,
          previewUrl: parsed.previewUrl,
          rawText: parsed.rawText,
          formattedHtml: parsed.formattedHtml,
          slides: parsed.slides,
          sheets: parsed.sheets,
          fileExtension: parsed.fileExtension,
          fileSizeBytes: parsed.fileSizeBytes,
          lastOpenedAt: parsed.lastOpenedAt,
          relativePath: parsed.relativePath,
          isLocalDeviceFile: true,
          localFileId: file.id,
        });
        return `Abri ${file.name} no leitor.`;
      }

      onNotify('Não foi possível abrir este ficheiro.');
      return 'Não foi possível abrir este ficheiro.';
    },
    [localFiles, markLocalFileOpened, onNotify, session.userId]
  );

  const openLocalPermissionPromptStage = useCallback(
    (
      filter: 'all' | 'music' | 'video' | 'image' | 'document' | 'pdfs' | 'recents' | 'favorites' = 'all',
      subtitle?: string
    ) => {
      setStageContent({
        id: `stg_local_perm_${Date.now()}`,
        kind: 'local_browser',
        title: 'Armazenamento Local Privado',
        subtitle: subtitle || 'Autoriza uma pasta uma vez para acederes offline no teu dispositivo.',
        filter,
        needsPermission: true,
        items: [],
      });
    },
    []
  );

  const grantLocalPermissionInternal = useCallback(
    async (category: 'all' | 'music' | 'video' | 'document' | 'image' | 'folder' = 'all') => {
      if (category === 'folder') {
        if (!localIsMobile && supportsDirectoryPicker()) {
          const snap = await requestDirectoryPermissionAndIndex(session.userId, session.isGuest);
          if (snap) {
            recordFilePickerLog({
              buttonUsed: 'Pasta',
              requestedType: 'directory',
              selectedCount: snap.files.length,
              typesBreakdown: `${snap.files.filter((f) => f.kind === 'music' || f.kind === 'audio').length} áudio, ${snap.files.filter((f) => f.kind === 'video').length} vídeo, ${snap.files.filter((f) => f.kind === 'image').length} img, ${snap.files.filter((f) => f.kind === 'document').length} doc`,
            });
            setLocalHasPermission(snap.hasPermission);
            setLocalNeedsReconnect(false);
            setLocalFolderLabel(snap.folderLabel);
            setLocalFiles(snap.files);
            onNotify(`Pasta local ligada: ${snap.files.length} ficheiros indexados.`);
            if (pendingLocalCommandRef.current) {
              const run = pendingLocalCommandRef.current;
              pendingLocalCommandRef.current = null;
              await run();
            } else {
              setStageContent({
                id: `stg_local_browser_${Date.now()}`,
                kind: 'local_browser',
                title: `Biblioteca Local · ${snap.folderLabel}`,
                filter: 'all',
                items: snap.files,
              });
            }
            return;
          }
        }
        if (localDirInputRef.current) {
          localDirInputRef.current.click();
          return;
        }
      }

      // Seletores dedicados e separados (sem misturar extensões com audio/* no Android!)
      if (category === 'music' && localMusicInputRef.current) {
        localMusicInputRef.current.click();
        return;
      }
      if (category === 'video' && localVideoInputRef.current) {
        localVideoInputRef.current.click();
        return;
      }
      if (category === 'image' && localImageInputRef.current) {
        localImageInputRef.current.click();
        return;
      }
      if (category === 'document' && localDocInputRef.current) {
        localDocInputRef.current.click();
        return;
      }
      if (localAllInputRef.current) {
        localAllInputRef.current.click();
        return;
      }
      if (localCatInputRef.current) {
        localCatInputRef.current.click();
      }
    },
    [localIsMobile, onNotify, session.isGuest, session.userId]
  );

  const reconnectLocalPermissionInternal = useCallback(async () => {
    const snap = await reconnectStoredDirectoryHandle(session.userId);
    if (!snap) {
      await grantLocalPermissionInternal('all');
      return;
    }
    setLocalHasPermission(snap.hasPermission);
    setLocalNeedsReconnect(false);
    setLocalFolderLabel(snap.folderLabel);
    setLocalFiles(snap.files);
    onNotify(`Acesso local reativado: ${snap.files.length} ficheiros.`);
    if (pendingLocalCommandRef.current) {
      const run = pendingLocalCommandRef.current;
      pendingLocalCommandRef.current = null;
      await run();
    } else {
      setStageContent({
        id: `stg_local_browser_${Date.now()}`,
        kind: 'local_browser',
        title: `Biblioteca Local · ${snap.folderLabel}`,
        filter: 'all',
        items: snap.files,
      });
    }
  }, [grantLocalPermissionInternal, onNotify, session.userId]);

      const handleLocalFileInputChange = useCallback(
    async (
      e: React.ChangeEvent<HTMLInputElement>,
      folderHint?: string,
      buttonUsed = 'Todos os ficheiros',
      requestedType = '*/*',
      audioOnly = false
    ) => {
      const list = e.target.files;
      if (!list || list.length === 0) return;
      const rawArr = Array.from(list);
      const snap = await indexSelectedFileList(list, session.userId, session.isGuest, folderHint, {
        audioOnly,
      });
      e.target.value = '';
      const audioCount = snap.files.filter((f) => f.kind === 'music' || f.kind === 'audio').length;
      const videoCount = snap.files.filter((f) => f.kind === 'video').length;
      const imgCount = snap.files.filter((f) => f.kind === 'image').length;
      const docCount = snap.files.filter((f) => f.kind === 'document').length;
      recordFilePickerLog({
        buttonUsed,
        requestedType,
        selectedCount: rawArr.length,
        typesBreakdown: `total biblioteca: ${audioCount} áudio, ${videoCount} vídeo, ${imgCount} img, ${docCount} doc`,
      });
      setLocalHasPermission(snap.hasPermission);
      setLocalNeedsReconnect(false);
      setLocalFolderLabel(snap.folderLabel);
      setLocalFiles(snap.files);
      onNotify(`${rawArr.length} ficheiro(s) adicionado(s) via ${buttonUsed}.`);
      if (pendingLocalCommandRef.current) {
        const run = pendingLocalCommandRef.current;
        pendingLocalCommandRef.current = null;
        await run();
      } else if (snap.files.length > 0) {
        setStageContent({
          id: `stg_local_browser_${Date.now()}`,
          kind: 'local_browser',
          title: `Biblioteca Local · ${snap.folderLabel}`,
          filter:
            buttonUsed === 'Músicas' || buttonUsed === 'Pasta de Músicas'
              ? 'music'
              : buttonUsed === 'Vídeos'
              ? 'video'
              : buttonUsed === 'Imagens'
              ? 'image'
              : buttonUsed === 'Documentos'
              ? 'document'
              : 'all',
          items: snap.files,
        });
      }
    },
    [onNotify, session.isGuest, session.userId]
  );

  const playGenreOrQueryInternal = useCallback(
    async (query: string) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        onNotify('Ligação à internet indisponível.');
        return;
      }
      const q = query.trim() || (session.isOwner ? 'Amapiano Afro House mix' : 'Afro House chill mix');
      const tr = await searchYouTubeTrack(q, 'music');
      if (!tr || !tr.videoId) {
        onNotify('Não consegui encontrar essa música no YouTube agora.');
        return;
      }
      setPlaylist((prev) => [tr, ...prev.filter((p) => p.id !== tr.id)]);
      setCurrentTrackIndex(0);
      setMediaPaused(false);
      setStageContent({
        id: `stg_music_${Date.now()}`,
        kind: 'music',
        title: tr.title,
        track: tr,
      });
    },
    [onNotify, session.isOwner]
  );

  const playNextTrackInternal = useCallback(() => {
    if (stageContent?.kind === 'local_gallery' && stageContent.items.length > 0) {
      const nextIdx = (stageContent.activeIndex + 1) % stageContent.items.length;
      setStageContent({ ...stageContent, activeIndex: nextIdx });
      return;
    }

    if (
      (stageContent?.kind === 'music' || stageContent?.kind === 'video') &&
      stageContent.track.source === 'local'
    ) {
      const isVid = stageContent.kind === 'video';
      const localPool = localFiles.filter((f) =>
        isVid ? f.kind === 'video' : f.kind === 'music' || f.kind === 'audio'
      );
      if (localPool.length === 0) return;
      const curIdx = Math.max(
        0,
        localPool.findIndex((f) => f.id === stageContent.track.localFileId)
      );
      let nextIdx = (curIdx + 1) % localPool.length;
      if (isShuffled && localPool.length > 1) {
        nextIdx = Math.floor(Math.random() * localPool.length);
        if (nextIdx === curIdx) nextIdx = (curIdx + 1) % localPool.length;
      } else if (isLooped) {
        nextIdx = curIdx;
      }
      void openLocalFileOnStage(localPool[nextIdx], localPool);
      return;
    }

    if (playlist.length === 0) {
      void playGenreOrQueryInternal(session.isOwner ? 'Amapiano Afro House mix' : 'Afro House mix');
      return;
    }
    let nextIdx = (currentTrackIndex + 1) % playlist.length;
    if (isShuffled && playlist.length > 1) {
      let randIdx = Math.floor(Math.random() * playlist.length);
      if (randIdx === currentTrackIndex) {
        randIdx = (currentTrackIndex + 1) % playlist.length;
      }
      nextIdx = randIdx;
    } else if (isLooped) {
      nextIdx = currentTrackIndex;
    }
    const nextTrack = playlist[nextIdx];
    if (!nextTrack) return;
    setCurrentTrackIndex(nextIdx);
    setMediaPaused(false);
    setStageContent({
      id: `stg_music_${nextTrack.id}_${Date.now()}`,
      kind: 'music',
      title: nextTrack.title,
      track: nextTrack,
    });
  }, [
    stageContent,
    localFiles,
    openLocalFileOnStage,
    playlist,
    currentTrackIndex,
    isShuffled,
    isLooped,
    playGenreOrQueryInternal,
    session.isOwner,
  ]);

  const playPrevTrackInternal = useCallback(() => {
    if (stageContent?.kind === 'local_gallery' && stageContent.items.length > 0) {
      const prevIdx =
        (stageContent.activeIndex - 1 + stageContent.items.length) % stageContent.items.length;
      setStageContent({ ...stageContent, activeIndex: prevIdx });
      return;
    }

    if (
      (stageContent?.kind === 'music' || stageContent?.kind === 'video') &&
      stageContent.track.source === 'local'
    ) {
      const isVid = stageContent.kind === 'video';
      const localPool = localFiles.filter((f) =>
        isVid ? f.kind === 'video' : f.kind === 'music' || f.kind === 'audio'
      );
      if (localPool.length === 0) return;
      const curIdx = Math.max(
        0,
        localPool.findIndex((f) => f.id === stageContent.track.localFileId)
      );
      const prevIdx = (curIdx - 1 + localPool.length) % localPool.length;
      void openLocalFileOnStage(localPool[prevIdx], localPool);
      return;
    }

    if (playlist.length === 0) return;
    const prevIdx = (currentTrackIndex - 1 + playlist.length) % playlist.length;
    const prevTrack = playlist[prevIdx];
    if (!prevTrack) return;
    setCurrentTrackIndex(prevIdx);
    setMediaPaused(false);
    setStageContent({
      id: `stg_music_${prevTrack.id}_${Date.now()}`,
      kind: 'music',
      title: prevTrack.title,
      track: prevTrack,
    });
  }, [stageContent, localFiles, openLocalFileOnStage, playlist, currentTrackIndex]);

  const playLocalMediaCommandInternal = useCallback(
    async (opts: {
      kind: 'music' | 'video' | 'image' | 'audio' | 'any';
      query?: string;
      folderOrDate?: string;
    }): Promise<string> => {
      if (!localHasPermission) {
        pendingLocalCommandRef.current = async () => {
          await playLocalMediaCommandInternal(opts);
        };
        openLocalPermissionPromptStage(
          opts.kind === 'video' ? 'video' : opts.kind === 'image' ? 'image' : 'music',
          'Permite o acesso ao armazenamento do dispositivo para acederes aos teus ficheiros locais.'
        );
        return localNeedsReconnect
          ? 'Clica em Permitir Acesso ao Armazenamento para reabrir a tua pasta local.'
          : 'Autoriza o acesso ao armazenamento no botão do painel.';
      }

      if (opts.kind === 'image') {
        const imgs = searchLocalFiles(localFiles, {
          kind: 'image',
          folderOrDate: opts.folderOrDate,
          query: opts.query,
        });
        if (imgs.length === 0) {
          setStageContent({
            id: `stg_local_browser_${Date.now()}`,
            kind: 'local_browser',
            title: 'Fotos Locais',
            filter: 'image',
            items: localFiles.filter((f) => f.kind === 'image'),
          });
          return 'Não encontrei fotos com esse critério.';
        }
        return await openLocalFileOnStage(imgs[0], imgs);
      }

      const matches = searchLocalFiles(localFiles, {
        kind: opts.kind === 'any' ? 'music' : opts.kind,
        query: opts.query,
        folderOrDate: opts.folderOrDate,
      });
      const pool =
        matches.length > 0
          ? matches
          : opts.kind === 'any'
          ? searchLocalFiles(localFiles, { query: opts.query })
          : [];

      if (pool.length === 0) {
        setStageContent({
          id: `stg_local_browser_${Date.now()}`,
          kind: 'local_browser',
          title: 'Biblioteca Local',
          filter: opts.kind === 'video' ? 'video' : 'music',
          query: opts.query,
          items: localFiles.filter((f) =>
            opts.kind === 'video' ? f.kind === 'video' : f.kind === 'music' || f.kind === 'audio'
          ),
        });
        return 'Não foi possível abrir este ficheiro.';
      }
      return await openLocalFileOnStage(pool[0], pool);
    },
    [localFiles, localHasPermission, localNeedsReconnect, openLocalFileOnStage, openLocalPermissionPromptStage]
  );

  const openLocalDocumentCommandInternal = useCallback(
    async (opts: {
      docCategory: 'pdf' | 'word' | 'ppt' | 'excel' | 'recent' | 'any';
      query?: string;
    }): Promise<string> => {
      if (!localHasPermission) {
        pendingLocalCommandRef.current = async () => {
          await openLocalDocumentCommandInternal(opts);
        };
        openLocalPermissionPromptStage(
          opts.docCategory === 'pdf' ? 'pdfs' : 'document',
          'Permite o acesso ao armazenamento para abrir os teus documentos locais.'
        );
        return 'Autoriza o acesso ao armazenamento no botão do painel.';
      }

      const matches = searchLocalFiles(localFiles, {
        kind: opts.query ? 'any' : 'document',
        docCategory: opts.docCategory,
        query: opts.query,
        onlyRecents: opts.docCategory === 'recent',
      });
      const docPool =
        matches.length > 0
          ? matches
          : searchLocalFiles(localFiles, {
              kind: 'document',
              docCategory: opts.docCategory,
            });
      if (docPool.length === 0) {
        setStageContent({
          id: `stg_local_docs_${Date.now()}`,
          kind: 'local_browser',
          title: 'Documentos Locais',
          filter: 'document',
          query: opts.query,
          items: localFiles.filter((f) => f.kind === 'document'),
        });
        return 'Não foi possível abrir este ficheiro.';
      }
      return await openLocalFileOnStage(docPool[0], docPool);
    },
    [localFiles, localHasPermission, openLocalFileOnStage, openLocalPermissionPromptStage]
  );

  const filterLocalLibraryCommandInternal = useCallback(
    (opts: {
      filter: 'all' | 'pdfs' | 'videos' | 'music' | 'images' | 'documents' | 'recents' | 'favorites';
      query?: string;
    }): string => {
      if (!localHasPermission) {
        openLocalPermissionPromptStage(
          opts.filter === 'videos'
            ? 'video'
            : opts.filter === 'images'
            ? 'image'
            : opts.filter === 'documents'
            ? 'document'
            : opts.filter === 'pdfs'
            ? 'pdfs'
            : opts.filter === 'recents'
            ? 'recents'
            : opts.filter === 'favorites'
            ? 'favorites'
            : opts.filter === 'all'
            ? 'all'
            : 'music'
        );
        return 'Autoriza o acesso ao armazenamento para ver a tua biblioteca.';
      }

      const stageFilter =
        opts.filter === 'videos'
          ? 'video'
          : opts.filter === 'images'
          ? 'image'
          : opts.filter === 'documents'
          ? 'document'
          : opts.filter;

      const items = searchLocalFiles(localFiles, {
        kind:
          stageFilter === 'music'
            ? 'music'
            : stageFilter === 'video'
            ? 'video'
            : stageFilter === 'image'
            ? 'image'
            : stageFilter === 'document' || stageFilter === 'pdfs'
            ? 'document'
            : 'any',
        docCategory: stageFilter === 'pdfs' ? 'pdf' : 'any',
        query: opts.query,
        favoritesSet: localFavoritesSet,
        onlyFavorites: stageFilter === 'favorites',
        onlyRecents: stageFilter === 'recents',
      });

      const titleMap: Record<string, string> = {
        all: 'Todos os Ficheiros Locais',
        pdfs: 'Os teus PDFs Locais',
        video: 'Os teus Vídeos Locais',
        music: opts.query ? `Músicas Locais · ${opts.query}` : 'Músicas Locais',
        image: 'As tuas Fotos Locais',
        document: 'Documentos Locais',
        recents: 'Abertos Recentemente',
        favorites: 'Favoritos Locais',
      };

      setStageContent({
        id: `stg_local_filter_${Date.now()}`,
        kind: 'local_browser',
        title: titleMap[stageFilter] || 'Biblioteca Local',
        filter: stageFilter,
        query: opts.query,
        items,
      });

      return items.length > 0
        ? `A mostrar ${items.length} ficheiro${items.length > 1 ? 's' : ''}.`
        : 'Nenhum ficheiro encontrado neste filtro.';
    },
    [localFavoritesSet, localFiles, localHasPermission, openLocalPermissionPromptStage]
  );

  useEffect(() => {
    if (!externalMediaControlRef) return;
    externalMediaControlRef.current = {
      pause: () => setMediaPaused(true),
      resume: () => setMediaPaused(false),
      close: () => {
        setStageContent((prev) =>
          prev && (prev.kind === 'music' || prev.kind === 'video') ? null : prev
        );
        setMediaPaused(false);
      },
      adjustVolume: (delta: number) => {
        const next = Math.max(0, Math.min(100, mediaVolumeRef.current + delta));
        mediaVolumeRef.current = next;
        setMediaVolume(next);
        if (next > 0) setIsMuted(false);
        return next;
      },
      closeStage: () => {
        setStageContent(null);
        setMediaPaused(false);
      },
      next: playNextTrackInternal,
      prev: playPrevTrackInternal,
      toggleMute: () => {
        if (!isMuted) {
          volumeBeforeMuteRef.current = mediaVolumeRef.current > 0 ? mediaVolumeRef.current : 80;
          mediaVolumeRef.current = 0;
          setMediaVolume(0);
          setIsMuted(true);
          return true;
        }
        const restored = volumeBeforeMuteRef.current || 80;
        mediaVolumeRef.current = restored;
        setMediaVolume(restored);
        setIsMuted(false);
        return false;
      },
      toggleShuffle: () => {
        const nextVal = !isShuffled;
        setIsShuffled(nextVal);
        return nextVal;
      },
      toggleLoop: () => {
        const nextVal = !isLooped;
        setIsLooped(nextVal);
        return nextVal;
      },
      likeCurrent: () => {
        if (stageContent?.kind === 'local_gallery' && stageContent.items[stageContent.activeIndex]) {
          const item = stageContent.items[stageContent.activeIndex];
          toggleLocalFavoriteInternal(item.relativePath);
          return { liked: true, title: item.name };
        }
        const currentTrack =
          stageContent?.kind === 'music' || stageContent?.kind === 'video'
            ? stageContent.track
            : playlist[currentTrackIndex];
        if (!currentTrack) return { liked: false };
        if (currentTrack.source === 'local') {
          toggleLocalFavoriteInternal(currentTrack.localFileId || currentTrack.id);
          return { liked: true, title: currentTrack.title };
        }
        setMemory((prev) => {
          const existing = prev.likedTracks || [];
          const already = existing.some((t) => t.id === currentTrack.id);
          const nextLiked = already ? existing : [currentTrack, ...existing].slice(0, 40);
          return { ...prev, likedTracks: nextLiked };
        });
        return { liked: true, title: currentTrack.title };
      },
      identifyCurrent: () => {
        const currentTrack =
          stageContent?.kind === 'music' || stageContent?.kind === 'video'
            ? stageContent.track
            : playlist[currentTrackIndex];
        if (!currentTrack) return null;
        return { title: currentTrack.title, artist: currentTrack.artist };
      },
      playGenreOrQuery: playGenreOrQueryInternal,
      applySmartHome: (payload) => {
        const nextDevices: Record<string, boolean | string> = {
          ...(memory.smartDevices || {}),
        };
        if (payload.device === 'modo' && payload.sceneName) {
          nextDevices.modo = payload.sceneName;
          if (payload.sceneName === 'noite' || payload.sceneName === 'dormir') {
            nextDevices.luz = false;
          } else if (payload.sceneName === 'estudo' || payload.sceneName === 'festa') {
            nextDevices.luz = true;
          }
        } else {
          nextDevices[payload.device] = payload.state === 'on';
        }
        setMemory((prev) => ({
          ...prev,
          smartDevices: nextDevices,
          lastDomain: 'home',
        }));
        lastDomainRef.current = 'home';

        const deviceLabels: Array<{ key: string; label: string; value: string }> = [
          { key: 'luz', label: 'Iluminação', value: nextDevices.luz ? 'LIGADA' : 'DESLIGADA' },
          { key: 'ventoinha', label: 'Ventoinha', value: nextDevices.ventoinha ? 'LIGADA' : 'DESLIGADA' },
          { key: 'ac', label: 'Ar Condicionado', value: nextDevices.ac ? 'LIGADO' : 'DESLIGADO' },
          { key: 'porta', label: 'Porta Principal', value: nextDevices.porta ? 'ABERTA' : 'TRANCADA' },
          { key: 'tomada', label: 'Tomadas', value: nextDevices.tomada ? 'ATIVAS' : 'DESLIGADAS' },
        ];
        setStageContent({
          id: `stg_home_${Date.now()}`,
          kind: 'ideation',
          title: payload.device === 'modo' ? `Ambiente: Modo ${payload.sceneName}` : 'Controlo de Ambiente SARA',
          subtitle: payload.room ? `Divisão: ${payload.room}` : 'Estado sincronizado dos dispositivos',
          cards: deviceLabels.map((d) => ({
            title: d.label,
            tag: d.value,
            detail:
              d.key === payload.device
                ? `Atualizado agora para ${d.value.toLowerCase()}.`
                : `Estado atual: ${d.value.toLowerCase()}.`,
          })),
        });
      },
      showElectricCalc: (calcParams) => {
        const built = buildQuickElectricalCalcStageAction(calcParams);
        lastDomainRef.current = 'electricity';
        setMemory((prev) => ({ ...prev, lastDomain: 'electricity' }));
        const act = built.action;
        if (act.type === 'show_math') {
          setStageContent({
            id: `stg_elec_${Date.now()}`,
            kind: 'math',
            title: act.title || 'Cálculo Elétrico',
            problem: act.problem,
            formulas: act.formulas,
            steps: act.steps || [],
            finalAnswer: act.finalAnswer || '',
            notes: act.notes,
          });
        }
        setConversation((prev) => [
          ...prev.slice(-28),
          {
            id: `sara_elec_${Date.now()}`,
            sender: 'sara',
            text: built.chatSummary,
            timestamp: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        return built.voiceReply;
      },
      seekBy: (seconds: number) => {
        setLocalSeekSignal({ id: Date.now(), deltaSeconds: seconds });
      },
      setFullscreen: (enabled: boolean) => {
        setLocalFullscreenSignal({ id: Date.now(), enabled });
      },
      playLocalMedia: playLocalMediaCommandInternal,
      openLocalDocument: openLocalDocumentCommandInternal,
      filterLocalLibrary: filterLocalLibraryCommandInternal,
      switchMediaSource: (source: 'internet' | 'local') => {
        setMemory((prev) => ({ ...prev, preferredMediaSource: source }));
        if (source === 'local') {
          if (!localHasPermission) {
            openLocalPermissionPromptStage('all');
            return 'Modo local selecionado. Autoriza a pasta no painel.';
          }
          setStageContent({
            id: `stg_local_switch_${Date.now()}`,
            kind: 'local_browser',
            title: `Biblioteca Local · ${localFolderLabel || 'Dispositivo'}`,
            filter: 'all',
            items: localFiles,
          });
          return 'De volta às tuas músicas e ficheiros locais.';
        }
        return 'De volta ao modo internet.';
      },
      requestLocalPermission: () => {
        openLocalPermissionPromptStage('all');
      },
    };
    return () => {
      if (externalMediaControlRef) externalMediaControlRef.current = null;
    };
  }, [
    externalMediaControlRef,
    playNextTrackInternal,
    playPrevTrackInternal,
    playGenreOrQueryInternal,
    isMuted,
    isShuffled,
    isLooped,
    stageContent,
    playlist,
    currentTrackIndex,
    memory.smartDevices,
    toggleLocalFavoriteInternal,
    playLocalMediaCommandInternal,
    openLocalDocumentCommandInternal,
    filterLocalLibraryCommandInternal,
    localHasPermission,
    localFolderLabel,
    localFiles,
    openLocalPermissionPromptStage,
  ]);

  // Hidratação + sync isolado por usuário (ignorado em Modo Convidado)
  useEffect(() => {
    if (session.isGuest) return;
    let active = true;
    buscarJarvisStateFirebase(session.userId).then((cloud) => {
      if (!active || !cloud) return;
      if (Array.isArray(cloud.agenda) && cloud.agenda.length > 0 && agenda.length === 0) {
        setAgenda(cloud.agenda as JarvisAgendaItem[]);
      }
      if (Array.isArray(cloud.alarms) && cloud.alarms.length > 0 && alarms.length === 0) {
        setAlarms(cloud.alarms as JarvisAlarmItem[]);
      }
      if (Array.isArray(cloud.tasks) && cloud.tasks.length > 0 && tasks.length === 0) {
        setTasks(cloud.tasks as JarvisTaskItem[]);
      }
      if (cloud.memory && Array.isArray((cloud.memory as any).facts)) {
        const cleanCloudFacts = ((cloud.memory as any).facts as string[]).filter((f) => {
          if (typeof f !== 'string') return false;
          if (/\b(luanda|angola)\b/i.test(f)) return false;
          if (!session.isOwner && /\b(matola|iicem|24 anos|eletro-jr)\b/i.test(f)) return false;
          return true;
        });
        setMemory((prev) => ({
          ...DEFAULT_JARVIS_MEMORY,
          ...prev,
          ...(cloud.memory as Partial<JarvisMemoryState>),
          userName: session.callName || prev.userName,
          facts: Array.from(new Set([...(prev.facts || []), ...cleanCloudFacts])).slice(-25),
        }));
      }
    });
    return () => {
      active = false;
    };
  }, [session.userId, session.isGuest, session.callName, session.isOwner]);

  useEffect(() => {
    if (session.isGuest || isVigiaModeActive()) return;
    const t = setTimeout(() => {
      if (isVigiaModeActive()) return;
      salvarJarvisStateFirebase({ agenda, alarms, tasks, memory }, session.userId).catch(() => {});
    }, 1800);
    return () => clearTimeout(t);
  }, [agenda, alarms, tasks, memory, session.userId, session.isGuest]);

  // Listener real de Bateria + Rede do dispositivo
  useEffect(() => {
    let mounted = true;
    let batteryObj: any = null;

    const refreshTelemetry = () => {
      if (!mounted) return;
      const nextTelemetry = readSyncSystemTelemetry(batteryInfoRef.current);
      setTelemetry(nextTelemetry);

      if (prevOnlineRef.current !== nextTelemetry.online) {
        prevOnlineRef.current = nextTelemetry.online;
        const statusMsg = nextTelemetry.online
          ? 'Ligação à internet restabelecida.'
          : 'Ligação à internet indisponível.';
        if (!isCallMode && !isSaraSilenced) {
          onNotify(statusMsg);
          setConversation((prev) => [
            ...prev.slice(-28),
            {
              id: `net_stat_${Date.now()}`,
              sender: 'sara',
              text: statusMsg,
              timestamp: new Date().toLocaleTimeString('pt-PT', {
                hour: '2-digit',
                minute: '2-digit',
              }),
            },
          ]);
          // Avisos de rede ficam apenas no ecrã/notificação — nunca interrompem a fala da Sara
        }
      }
    };

    const navAny = typeof navigator !== 'undefined' ? (navigator as any) : null;
    if (navAny?.getBattery) {
      navAny
        .getBattery()
        .then((bat: any) => {
          if (!mounted || !bat) return;
          batteryObj = bat;
          const syncBat = () => {
            batteryInfoRef.current = {
              pct: typeof bat.level === 'number' ? Math.round(bat.level * 100) : null,
              charging: typeof bat.charging === 'boolean' ? bat.charging : null,
            };
            refreshTelemetry();
          };
          syncBat();
          bat.addEventListener?.('levelchange', syncBat);
          bat.addEventListener?.('chargingchange', syncBat);
        })
        .catch(() => {});
    }

    const conn = navAny?.connection || navAny?.mozConnection || navAny?.webkitConnection;
    window.addEventListener('online', refreshTelemetry);
    window.addEventListener('offline', refreshTelemetry);
    conn?.addEventListener?.('change', refreshTelemetry);

    return () => {
      mounted = false;
      window.removeEventListener('online', refreshTelemetry);
      window.removeEventListener('offline', refreshTelemetry);
      conn?.removeEventListener?.('change', refreshTelemetry);
      if (batteryObj) {
        batteryObj.onlevelchange = null;
        batteryObj.onchargingchange = null;
      }
    };
  }, [voiceEnabled, isSaraSilenced, isCallMode, onNotify]);

  // Atualização económica de minuto & telemetria a cada 15s (evita re-renderizar a árvore toda 1x/segundo)
  useEffect(() => {
    const minuteTimer = setInterval(() => {
      setMinuteNow(new Date());
    }, 60000);
    const telemetryTimer = setInterval(() => {
      setTelemetry(readSyncSystemTelemetry(batteryInfoRef.current));
    }, 15000);
    return () => {
      clearInterval(minuteTimer);
      clearInterval(telemetryTimer);
    };
  }, []);

  // Verificador automático em 2.º plano da Agenda (a cada 30s + imediato ao atualizar agenda)
  useEffect(() => {
    const runAgendaCheck = () => {
      const triggered = evaluateAgendaAlerts(agenda, notifiedAgendaKeysRef.current, new Date());
      if (triggered.length === 0) return;

      const topAlert = triggered[0];
      for (const alert of triggered) {
        notifiedAgendaKeysRef.current.add(alert.key);
      }
      setActiveAgendaAlert(topAlert);
      onNotify(topAlert.headline);

      if (!isSaraSilenced && !isCallMode) {
        if (topAlert.kind === 'due') {
          playJarvisAlarmSound();
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            try {
              navigator.vibrate([300, 150, 300]);
            } catch {
              // ignore vibration errors
            }
          }
        }
        speakAsSara(topAlert.speakText, voiceEnabled, {
          level: 'short',
          forceSpeak: true,
          source: 'system_alert',
        });
      }
    };

    runAgendaCheck();
    const timer = setInterval(runAgendaCheck, 30000);
    return () => clearInterval(timer);
  }, [agenda, voiceEnabled, isSaraSilenced, isCallMode, onNotify]);

  // Clima sob pedido (só consulta rede quando o utilizador pede ou clica em atualizar)
  const refreshWeatherNow = useCallback(async (force = false) => {
    setIsRefreshingWeather(true);
    try {
      const w = await fetchLiveWeather(force);
      setWeather(w);
    } finally {
      setIsRefreshingWeather(false);
    }
  }, []);

  // Feed económico: cache de 30 minutos no PC, zero pedidos em Modo Vigia
  const refreshHudFeedNow = useCallback(async (force = false) => {
    if (!force && isVigiaModeActive()) return;
    const data = await fetchLiveHudFeed(force);
    setHudFeed(data);
  }, []);

  useEffect(() => {
    void refreshHudFeedNow(false);
    const t = setInterval(() => {
      if (!isVigiaModeActive()) {
        void refreshHudFeedNow(true);
      }
    }, CACHE_30_MIN_MS);
    return () => clearInterval(t);
  }, [refreshHudFeedNow]);

  // Rotação automática de manchete e frase do dia
  useEffect(() => {
    const t = setInterval(() => {
      setNewsIndex((i) => i + 1);
      setQuoteIndex((q) => (q + 1) % DAILY_QUOTES.length);
    }, 12000);
    return () => clearInterval(t);
  }, []);

  const isThinkingRef = useRef(isThinking);
  isThinkingRef.current = isThinking;
  const isSaraSpeakingRef = useRef(isSaraSpeaking);
  isSaraSpeakingRef.current = isSaraSpeaking;
  const isListeningRef = useRef(isListening);
  isListeningRef.current = isListening;
  const telemetryLiveRef = useRef(telemetry);
  telemetryLiveRef.current = telemetry;
  const effectivePausedRef = useRef(effectivePaused);
  effectivePausedRef.current = effectivePaused;
  const activeBottomTabRef = useRef(activeBottomTab);
  activeBottomTabRef.current = activeBottomTab;
  const mobileSectionRef = useRef(mobileSection);
  mobileSectionRef.current = mobileSection;
  const isDocHiddenRef = useRef(isDocHidden);
  isDocHiddenRef.current = isDocHidden;
  const isAssistenteVisible = activeBottomTab === 'assistente' && !isDocHidden;
  const isHologramVisible =
    isAssistenteVisible && (!smartPerf.isMobile || focusMode || mobileSection === 'stage');
  const isTelemetryTickActive =
    isAssistenteVisible && !effectivePaused && (!smartPerf.isMobile || focusMode || mobileSection !== 'stage');

  // Gráficos Chart.js ao vivo (Sparkline Diagnóstico à esquerda + Tráfego de Rede à direita)
  useEffect(() => {
    if (focusMode) return;

    const diagCanvas = diagChartCanvasRef.current;
    if (diagCanvas) {
      diagChartRef.current?.destroy();
      const ctx = diagCanvas.getContext('2d');
      if (ctx) {
        const initPts = Array.from({ length: 18 }, (_, i) => 24 + Math.sin(i * 0.6) * 8);
        diagChartRef.current = new Chart(ctx, {
          type: 'line',
          data: {
            labels: initPts.map(() => ''),
            datasets: [
              {
                data: initPts,
                borderColor: '#00E5FF',
                backgroundColor: 'rgba(0, 229, 255, 0.14)',
                borderWidth: 1.8,
                fill: true,
                tension: 0.42,
                pointRadius: 0,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: { legend: { display: false }, tooltip: { enabled: false } },
            scales: {
              x: { display: false },
              y: { display: false, min: 0, max: 65 },
            },
          },
        });
      }
    }

    const netCanvas = netChartCanvasRef.current;
    if (netCanvas) {
      netChartRef.current?.destroy();
      const ctx = netCanvas.getContext('2d');
      if (ctx) {
        const initRx = Array.from({ length: 20 }, (_, i) => 18 + Math.cos(i * 0.45) * 9);
        const initTx = Array.from({ length: 20 }, (_, i) => 9 + Math.sin(i * 0.55) * 5);
        netChartRef.current = new Chart(ctx, {
          type: 'line',
          data: {
            labels: initRx.map(() => ''),
            datasets: [
              {
                label: 'RX',
                data: initRx,
                borderColor: '#00E5FF',
                backgroundColor: 'rgba(0, 229, 255, 0.16)',
                borderWidth: 1.7,
                fill: true,
                tension: 0.4,
                pointRadius: 0,
              },
              {
                label: 'TX',
                data: initTx,
                borderColor: '#FF2A4B',
                backgroundColor: 'rgba(255, 42, 75, 0.12)',
                borderWidth: 1.4,
                fill: true,
                tension: 0.4,
                pointRadius: 0,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: { legend: { display: false }, tooltip: { enabled: false } },
            scales: {
              x: { display: false },
              y: {
                display: true,
                min: 0,
                max: 55,
                ticks: { color: '#64748B', font: { size: 8, family: 'monospace' }, maxTicksLimit: 3 },
                grid: { color: 'rgba(0, 229, 255, 0.08)' },
              },
            },
          },
        });
      }
    }

    const chartTickMs = smartPerf.isWatch ? 2400 : smartPerf.isMobile ? 1600 : 1200;
    const liveInterval = setInterval(() => {
      if (effectivePausedRef.current || isDocHiddenRef.current || activeBottomTabRef.current !== 'assistente') {
        return;
      }
      if (smartPerf.isMobile && mobileSectionRef.current === 'stage') {
        return;
      }
      const activeBoost = isThinkingRef.current ? 16 : isSaraSpeakingRef.current ? 11 : 0;
      const curTelemetry = telemetryLiveRef.current;
      if (diagChartRef.current) {
        const arr = diagChartRef.current.data.datasets[0].data as number[];
        const nextVal = Math.max(
          8,
          Math.min(
            60,
            24 + activeBoost + Math.sin(Date.now() * 0.004) * 9 + (Math.random() - 0.5) * 8
          )
        );
        arr.shift();
        arr.push(Number(nextVal.toFixed(1)));
        diagChartRef.current.update('none');
      }
      if (netChartRef.current) {
        const rx = netChartRef.current.data.datasets[0].data as number[];
        const tx = netChartRef.current.data.datasets[1].data as number[];
        const baseDown = curTelemetry.online ? curTelemetry.downlinkMbps || 14 : 0;
        const nextRx = curTelemetry.online
          ? Math.min(52, Math.max(6, baseDown + activeBoost * 0.8 + (Math.random() - 0.3) * 10))
          : 0;
        const nextTx = curTelemetry.online
          ? Math.min(44, Math.max(3, baseDown * 0.48 + activeBoost * 0.6 + (Math.random() - 0.4) * 7))
          : 0;
        rx.shift();
        rx.push(Number(nextRx.toFixed(1)));
        tx.shift();
        tx.push(Number(nextTx.toFixed(1)));
        netChartRef.current.update('none');
      }
    }, chartTickMs);

    return () => {
      clearInterval(liveInterval);
      diagChartRef.current?.destroy();
      diagChartRef.current = null;
      netChartRef.current?.destroy();
      netChartRef.current = null;
    };
  }, [focusMode, smartPerf.isWatch, smartPerf.isMobile]);

  // Animação estilo Homem de Ferro ao pensar
  useEffect(() => {
    if (!isThinking) {
      setThinkingPercent(0);
      return;
    }
    setThinkingPercent(14);
    setThinkingLogs([IRON_MAN_PROCESS_LINES[0]]);
    let idx = 1;
    const t = setInterval(() => {
      setThinkingPercent((p) => (p >= 96 ? 96 : Math.min(96, p + 9)));
      setThinkingLogs((prev) => [
        ...prev.slice(-5),
        IRON_MAN_PROCESS_LINES[idx % IRON_MAN_PROCESS_LINES.length],
      ]);
      idx++;
    }, 340);
    return () => clearInterval(t);
  }, [isThinking]);

  // Espectro de frequência HUD no centro (suave e constante, sem reconstruir no pico de voz)
  useEffect(() => {
    const c = spectrumCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let isDisposed = false;
    let lastDrawMs = 0;
    const minFrameMs = smartPerf.targetFps < 55 ? Math.round(1000 / smartPerf.targetFps) : 0;

    const shouldSkipSpectrum = () =>
      isDocHiddenRef.current ||
      activeBottomTabRef.current !== 'assistente' ||
      (smartPerf.isMobile && !focusMode && mobileSectionRef.current !== 'stage');

    const draw = (t: number) => {
      raf = 0;
      if (isDisposed || shouldSkipSpectrum()) return;
      raf = requestAnimationFrame(draw);
      if (minFrameMs > 0 && t - lastDrawMs < minFrameMs) return;
      lastDrawMs = t;

      const w = c.width;
      const h = c.height;
      ctx.clearRect(0, 0, w, h);
      const bars = smartPerf.isWatch ? 28 : smartPerf.isMobile ? 32 : 40;
      const step = w / bars;
      const pausedNow = effectivePausedRef.current;
      const speakingNow = isSaraSpeakingRef.current;
      const listeningNow = isListeningRef.current;
      const thinkingNow = isThinkingRef.current;

      for (let i = 0; i < bars; i++) {
        const energy = pausedNow
          ? 0.08
          : speakingNow
          ? 0.35 + 0.65 * Math.abs(Math.sin(t * 0.009 + i * 0.45))
          : listeningNow
          ? 0.25 + 0.48 * Math.abs(Math.sin(t * 0.006 + i * 0.3))
          : thinkingNow
          ? 0.3 + 0.55 * Math.abs(Math.cos(t * 0.011 + i * 0.6))
          : 0.1 + 0.16 * Math.abs(Math.sin(t * 0.002 + i * 0.25));
        const bh = Math.max(2, energy * (h - 4));
        ctx.fillStyle = pausedNow
          ? 'rgba(245, 158, 11, 0.72)'
          : i % 6 === 0
          ? 'rgba(255, 42, 75, 0.85)'
          : 'rgba(0, 229, 255, 0.8)';
        ctx.fillRect(i * step + 1, (h - bh) / 2, Math.max(2, step - 3), bh);
      }
    };

    const startSpectrum = () => {
      if (isDisposed || raf || shouldSkipSpectrum()) return;
      raf = requestAnimationFrame(draw);
    };
    const onVis = () => {
      if (shouldSkipSpectrum()) {
        if (raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
      } else {
        startSpectrum();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    startSpectrum();

    return () => {
      isDisposed = true;
      document.removeEventListener('visibilitychange', onVis);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [smartPerf.targetFps, smartPerf.isWatch, smartPerf.isMobile, activeBottomTab, mobileSection, focusMode, isDocHidden]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation, streamingReply, isThinking]);

  const handleTriggerDailyRoutine = useCallback(() => {
    const pendingTasks = tasks.filter((t) => !t.done).length;
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayEvents = agenda.filter((a) => a.date === todayStr).length;
    const areaProfile = getSavedUserAreaProfile(session.userId);
    const baseGreeting = pickNonRepeatingOption(
      [
        `Hoje tens ${pendingTasks} tarefa(s) pendente(s) e ${todayEvents} compromisso(s) na agenda. Por onde começamos?`,
        `Resumo de hoje: ${pendingTasks} tarefa(s) em aberto e ${todayEvents} compromisso(s) marcados. O que queres fazer primeiro?`,
        `Para hoje há ${pendingTasks} tarefa(s) pendente(s) e ${todayEvents} item(ns) na agenda. Em que te ajudo agora?`,
      ],
      'daily_routine'
    );
    let greeting = baseGreeting;
    if (!areaProfile.asked && !session.isGuest) {
      greeting = `${baseGreeting} ${UNIVERSAL_AREA_ONBOARDING_QUESTION}`;
      saveUserAreaProfile({ asked: true }, session.userId);
      pendingAreaAnswerRef.current = true;
    }
    setMood('happy');
    setConversation((prev) => [
      ...prev.slice(-30),
      {
        id: `jarvis_routine_${Date.now()}`,
        sender: 'sara',
        text: greeting,
        timestamp: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
    setMemory((prev) => ({ ...prev, lastRoutineGreetingDate: todayStr }));
  }, [tasks, agenda, session.userId, session.isGuest]);

  // Executa ações estruturadas retornadas pela SARA JARVIS
  const applyJarvisActions = useCallback(
    async (
      actions: JarvisActionPayload[] = [],
      uploadedDoc?: JarvisDocumentItem | null,
      opts?: { skipGenerateImage?: boolean; latencyRecordIdRef?: { current: string | null } }
    ) => {
      for (const act of actions) {
        switch (act.type) {
          case 'open_panel': {
            updatePanelOpen(true);
            break;
          }
          case 'close_panel': {
            updatePanelOpen(false);
            break;
          }
          case 'add_agenda': {
            onUserActivity?.('agenda');
            const rawDateInput = String(act.date || '').trim();
            const resolvedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDateInput)
              ? rawDateInput
              : resolvePortugueseDate(rawDateInput || act.title || '', new Date()).dateIso;
            const safeTime = /^\d{1,2}:\d{2}$/.test(String(act.time || '').trim())
              ? String(act.time).trim().padStart(5, '0')
              : '09:00';
            const item: JarvisAgendaItem = {
              id: `ag_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              title: String(act.title || 'Compromisso').trim(),
              date: resolvedDate,
              time: safeTime,
              notes: act.notes ? String(act.notes).trim() : '',
              completed: false,
              createdAt: new Date().toISOString(),
            };
            const savedOk = commitAgendaUpdate((prev) => [...prev, item]);
            if (savedOk) {
              setActiveModule('agenda');
              const human = formatIsoDateToPtHuman(item.date, new Date());
              onNotify(`Marcado: ${item.title}, ${human}, ${item.time}`);
            } else {
              speakAsSara('Não consegui guardar, tenta de novo.', voiceEnabled, {
                level: 'short',
                forceSpeak: true,
              });
            }
            break;
          }
          case 'add_alarm': {
            onUserActivity?.('agenda');
            const validHHmm = normalizeAlarmHHmm(act.time || '');
            if (!validHHmm) {
              const failMsg = 'Não consegui criar, tenta de novo.';
              onNotify(failMsg);
              speakAsSara(failMsg, voiceEnabled, { level: 'short', forceSpeak: true });
              break;
            }
            const item: JarvisAlarmItem = {
              id: `al_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              time: validHHmm,
              label: act.label || act.title || 'Alarme SARA',
              enabled: true,
            };
            const nextList = [item, ...alarms];
            const savedOk = saveJarvisAlarms(nextList, session.userId, session.isGuest);
            if (!savedOk) {
              const failMsg = 'Não consegui criar, tenta de novo.';
              onNotify(failMsg);
              speakAsSara(failMsg, voiceEnabled, { level: 'short', forceSpeak: true });
              break;
            }
            setAlarms(nextList);
            setActiveModule('agenda');
            onNotify(`Alarme criado para ${item.time}`);
            break;
          }
          case 'add_task': {
            onUserActivity?.('agenda');
            const item: JarvisTaskItem = {
              id: `tsk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              title: act.title || 'Nova tarefa',
              priority: act.priority || 'media',
              done: false,
              createdAt: new Date().toISOString(),
            };
            setTasks((prev) => [item, ...prev]);
            setActiveModule('tarefas');
            onNotify(`Tarefa adicionada: ${item.title}`);
            break;
          }
          case 'complete_task': {
            onUserActivity?.('agenda');
            const needle = (act.title || '').toLowerCase();
            setTasks((prev) =>
              prev.map((t) =>
                !needle || t.title.toLowerCase().includes(needle) ? { ...t, done: true } : t
              )
            );
            break;
          }
          case 'play_music': {
            onUserActivity?.('music');
            lastDomainRef.current = 'music';
            const rawQuery = (act.query || act.title || '').trim();
            const isGenericMusic = !rawQuery || /^(musica|uma\s+musica|som|algo|qualquer)$/i.test(rawQuery);
            const query = isGenericMusic
              ? session.isOwner
                ? 'Amapiano Afro House mix'
                : 'Afro House chill mix'
              : rawQuery;
            let track: JarvisTrack | null = act.videoId
              ? {
                  id: `yt_${act.videoId}`,
                  title: act.title || query || 'Música YouTube',
                  artist: act.artist || 'YouTube',
                  videoId: act.videoId,
                  thumbnailUrl: act.thumbnailUrl,
                  watchUrl: act.watchUrl || `https://www.youtube.com/watch?v=${act.videoId}`,
                  durationText: act.durationText,
                  source: 'youtube',
                }
              : null;

            if (!track && query) {
              track = await searchYouTubeTrack(query, 'music');
            }
            if (!track || !track.videoId) {
              onNotify('Não consegui encontrar essa música no YouTube agora.');
              break;
            }
            const finalTrack: JarvisTrack = {
              ...track,
              title: act.title || track.title,
              artist: act.artist || track.artist,
            };
            setPlaylist((prev) => [finalTrack, ...prev.filter((p) => p.id !== finalTrack.id)]);
            setCurrentTrackIndex(0);
            setMediaPaused(false);
            setStageContent({
              id: `stg_music_${Date.now()}`,
              kind: 'music',
              title: finalTrack.title,
              track: finalTrack,
            });
            recordWebActionLog({
              intent: 'play_music_direct',
              query,
              url: finalTrack.watchUrl || `https://www.youtube.com/watch?v=${finalTrack.videoId}`,
              blocked: false,
              searchDone: true,
              chosenVideo: finalTrack.title,
              panelOpened: false,
              note: 'Reprodução direta sem abrir painel vazio',
            });
            break;
          }
          case 'play_video': {
            const query = act.query || act.title || '';
            let videoTrack: JarvisTrack | null = act.videoId
              ? {
                  id: `yt_${act.videoId}`,
                  title: act.title || query || 'Vídeo YouTube',
                  artist: act.artist || 'YouTube',
                  videoId: act.videoId,
                  thumbnailUrl: act.thumbnailUrl,
                  watchUrl: act.watchUrl || `https://www.youtube.com/watch?v=${act.videoId}`,
                  durationText: act.durationText,
                  source: 'youtube',
                }
              : null;

            if (!videoTrack && query) {
              videoTrack = await searchYouTubeTrack(query, 'video');
            }
            if (!videoTrack || !videoTrack.videoId) {
              onNotify('Não consegui encontrar esse vídeo no YouTube agora.');
              break;
            }
            setMediaPaused(false);
            setStageContent({
              id: `stg_video_${Date.now()}`,
              kind: 'video',
              title: videoTrack.title,
              track: videoTrack,
            });
            break;
          }
          case 'pause_music': {
            setMediaPaused(true);
            onNotify('Reprodução pausada');
            break;
          }
          case 'resume_music': {
            setMediaPaused(false);
            onNotify('Reprodução retomada');
            break;
          }
          case 'next_music': {
            playNextTrackInternal();
            onNotify('Próxima faixa');
            break;
          }
          case 'prev_music': {
            playPrevTrackInternal();
            onNotify('Faixa anterior');
            break;
          }
          case 'mute_music': {
            if (!isMuted) {
              volumeBeforeMuteRef.current = mediaVolumeRef.current > 0 ? mediaVolumeRef.current : 80;
              mediaVolumeRef.current = 0;
              setMediaVolume(0);
              setIsMuted(true);
              onNotify('Som silenciado');
            } else {
              const restored = volumeBeforeMuteRef.current || 80;
              mediaVolumeRef.current = restored;
              setMediaVolume(restored);
              setIsMuted(false);
              onNotify(`Som reposto (${restored}%)`);
            }
            break;
          }
          case 'toggle_shuffle': {
            setIsShuffled((prev) => {
              const next = !prev;
              onNotify(next ? 'Modo aleatório ligado' : 'Modo aleatório desligado');
              return next;
            });
            break;
          }
          case 'toggle_loop': {
            setIsLooped((prev) => {
              const next = !prev;
              onNotify(next ? 'Repetição em loop ligada' : 'Repetição em loop desligada');
              return next;
            });
            break;
          }
          case 'like_music': {
            const currentTrack =
              stageContent?.kind === 'music' || stageContent?.kind === 'video'
                ? stageContent.track
                : playlist[currentTrackIndex];
            if (currentTrack) {
              setMemory((prev) => ({
                ...prev,
                likedTracks: prev.likedTracks?.some((t) => t.id === currentTrack.id)
                  ? prev.likedTracks
                  : [currentTrack, ...(prev.likedTracks || [])].slice(0, 40),
              }));
              onNotify(`Guardada nos favoritos: ${currentTrack.title}`);
            }
            break;
          }
          case 'identify_music': {
            const currentTrack =
              stageContent?.kind === 'music' || stageContent?.kind === 'video'
                ? stageContent.track
                : playlist[currentTrackIndex];
            if (currentTrack) {
              onNotify(`A tocar: ${currentTrack.title} — ${currentTrack.artist}`);
            }
            break;
          }
          case 'close_media': {
            setStageContent((prev) =>
              prev && (prev.kind === 'music' || prev.kind === 'video') ? null : prev
            );
            setMediaPaused(false);
            onNotify('Player fechado');
            break;
          }
          case 'set_volume': {
            const nextVol =
              typeof act.volume === 'number'
                ? Math.max(0, Math.min(100, act.volume))
                : Math.max(0, Math.min(100, mediaVolumeRef.current + (act.delta || 0)));
            mediaVolumeRef.current = nextVol;
            setMediaVolume(nextVol);
            if (nextVol > 0) setIsMuted(false);
            onNotify(`Volume: ${nextVol}%`);
            break;
          }
          case 'close_stage': {
            setStageContent(null);
            setCenteredFigure(null);
            setMediaPaused(false);
            onNotify('Palco fechado');
            break;
          }
          case 'open_module': {
            if (act.moduleTab) {
              setActiveModule(act.moduleTab);
              updatePanelOpen(true);
            }
            break;
          }
          case 'show_3d': {
            onUserActivity?.('calc');
            setStageContent({
              id: `stg_3d_${Date.now()}`,
              kind: '3d',
              title: act.title || 'Modelo 3D Interativo SARA',
              subtitle: act.subtitle || act.notes,
              shape: act.shape || 'cube',
              dimensions: act.dimensions,
              unit: act.unit || 'cm',
              labelLines: act.labelLines,
              description: act.description,
              formulas: Array.isArray(act.formulas) ? act.formulas : undefined,
              steps: Array.isArray(act.steps) ? act.steps : undefined,
              finalAnswer: act.finalAnswer,
              autoRotate: act.autoRotate ?? true,
            });
            break;
          }
          case 'show_svg': {
            // PROIBIDO abrir figura logo em tela cheia/modal ou painel grande: aparece DENTRO DO CHAT por baixo da explicação
            onUserActivity?.('calc');
            break;
          }
          case 'show_math': {
            onUserActivity?.('calc');
            let finalMathSvg = act.svgCode;
            if (finalMathSvg && !isSvgComplexEnough(finalMathSvg)) {
              const ctxText = `${act.title || ''} ${act.problem || ''}`;
              finalMathSvg = resolveComplexSvgForDiagram(
                {
                  kind: inferDetailedDiagramSubject(ctxText),
                  title: act.title || 'Resolução Matemática',
                  caption: act.problem,
                  nodes: [],
                },
                ctxText
              );
            }
            const mathId = `stg_math_${Date.now()}`;
            setStageContent({
              id: mathId,
              kind: 'math',
              title: act.title || 'Resolução Passo a Passo',
              problem: act.problem,
              svgCode: finalMathSvg,
              formulas: Array.isArray(act.formulas) ? act.formulas : undefined,
              steps: Array.isArray(act.steps) ? act.steps : [],
              finalAnswer: act.finalAnswer || '',
              notes: act.notes,
            });
            break;
          }
          case 'show_explanation': {
            // Mostra no Preview em modo split (nunca abre modal tela cheia automático; figura clicável amplia sob demanda)
            const expId = `stg_exp_${Date.now()}`;
            setStageContent({
              id: expId,
              kind: 'explanation',
              title: act.title || 'Explicação Visual',
              subtitle: act.subtitle,
              summary: act.summary || act.description || '',
              visualSvg: act.visualSvg,
              visualImageDataUrl: act.visualImageDataUrl,
              needsResearch: act.needsResearch,
              formula: act.formula,
              simplifiedFormula: act.simplifiedFormula,
              simplifiedFormulaNote: act.simplifiedFormulaNote,
              formulaLegend: Array.isArray(act.formulaLegend) ? act.formulaLegend : undefined,
              sections: Array.isArray(act.sections) ? act.sections : [],
              exampleTitle: act.exampleTitle,
              exampleBody: act.exampleBody,
              everydayExample: act.everydayExample,
              studyTip: act.studyTip,
              quickQuestion: act.quickQuestion,
            });
            break;
          }
          case 'show_chart': {
            setStageContent({
              id: `stg_chart_${Date.now()}`,
              kind: 'chart',
              title: act.title || 'Gráfico Analítico',
              subtitle: act.notes,
              chartType: act.chartType || 'bar',
              labels: Array.isArray(act.labels) ? act.labels : [],
              datasets: Array.isArray(act.datasets) ? act.datasets : [],
              summary: act.summary,
            });
            break;
          }
          case 'show_document': {
            onUserActivity?.('docs');
            const docTarget = uploadedDoc || activeDoc;
            const summary = act.summary || '';
            const keyPoints = Array.isArray(act.keyPoints) ? act.keyPoints : [];
            const extractedData = Array.isArray(act.extractedData) ? act.extractedData : [];
            if (docTarget) {
              const enriched: JarvisDocumentItem = {
                ...docTarget,
                summary,
                keyPoints,
                extractedData,
              };
              setActiveDoc(enriched);
              setDocuments((prev) =>
                prev.map((d) => (d.id === enriched.id ? enriched : d))
              );
            }
            setStageContent({
              id: `stg_doc_${Date.now()}`,
              kind: 'document',
              title: act.title || docTarget?.name || 'Análise de Documento',
              docId: docTarget?.id,
              mimeType: docTarget?.mimeType || 'text/plain',
              summary,
              keyPoints,
              extractedData,
              previewUrl: docTarget?.previewBlobUrl,
              rawText: docTarget?.textContent,
            });
            break;
          }
          case 'show_html': {
            onUserActivity?.('docs');
            if (act.html) {
              setStageContent({
                id: `stg_html_${Date.now()}`,
                kind: 'html',
                title: act.title || 'Materialização Visual',
                subkind: act.subkind || 'visual',
                html: act.html,
              });
            }
            break;
          }
          case 'show_ideation': {
            setStageContent({
              id: `stg_idea_${Date.now()}`,
              kind: 'ideation',
              title: act.title || 'Conceitos e Ideias',
              subtitle: act.notes || act.subtitle,
              cards: (Array.isArray(act.cards) ? act.cards : []).map((c: any) => ({
                title: String(c?.title || ''),
                tag: String(c?.tag || ''),
                detail: String(c?.detail || ''),
                audioText: c?.audioText ? String(c.audioText) : undefined,
                audioLang: c?.audioLang || undefined,
              })),
            });
            break;
          }
          case 'show_quiz': {
            setStageContent({
              id: `stg_quiz_${Date.now()}`,
              kind: 'quiz',
              title: act.title || 'Teste Rápido SARA',
              subtitle: act.subtitle || act.notes,
              questions: Array.isArray(act.questions) ? act.questions : [],
            });
            break;
          }
          case 'show_flashcards': {
            setStageContent({
              id: `stg_flash_${Date.now()}`,
              kind: 'flashcards',
              title: act.title || 'Flashcards de Estudo',
              subtitle: act.subtitle || act.notes,
              cards: (Array.isArray(act.cards) ? act.cards : []).map((c: any) => ({
                front: String(c?.front || ''),
                back: String(c?.back || ''),
                hint: c?.hint ? String(c.hint) : undefined,
                lang: c?.lang || undefined,
              })),
            });
            break;
          }
          case 'read_aloud': {
            const toRead = (act.text || act.summary || '').trim();
            if (toRead) {
              startVoiceReading(act.title || 'Leitura SARA', toRead);
              onNotify('Leitura contínua em voz alta ativa');
            }
            break;
          }
          case 'remember_fact': {
            const fact = (act.fact || '').trim();
            const blockedForUser =
              /\b(luanda|angola)\b/i.test(fact) ||
              (!session.isOwner && /\b(matola|iicem|24 anos)\b/i.test(fact));
            if (fact && !blockedForUser) {
              setMemory((prev) => ({
                ...prev,
                facts: prev.facts.includes(fact) ? prev.facts : [...prev.facts, fact].slice(-25),
              }));
              onNotify(`Memória guardada: ${fact}`);
            }
            break;
          }
          case 'toggle_focus': {
            const next = typeof act.enabled === 'boolean' ? act.enabled : !focusMode;
            setFocusMode(next);
            setMood(next ? 'focus' : 'idle');
            onNotify(next ? 'Modo Foco ativo' : 'Modo Foco desligado');
            break;
          }
          case 'switch_mode': {
            if (act.target === 'builder') {
              onSwitchMode('builder');
            }
            break;
          }
          case 'build_in_builder': {
            const buildGoal = (act.goal || '').trim();
            if (buildGoal && onTriggerBackgroundBuild) {
              void onTriggerBackgroundBuild(buildGoal, 'text');
            }
            break;
          }
          case 'generate_image': {
            const imgPrompt = String(act.prompt || act.query || act.title || '').trim();
            if (imgPrompt && !opts?.skipGenerateImage) {
              const rawStyle = String(act.style || 'realistic').toLowerCase();
              const chosenStyle: SaraImageStyle =
                rawStyle === '3d' || rawStyle === 'art' ? (rawStyle as SaraImageStyle) : 'realistic';
              // Em paralelo, sem await — nunca bloqueia fala nem painéis
              void runJarvisImageGeneration(imgPrompt, {
                style: chosenStyle,
                skipParallelSpeech: true,
                skipFinishSpeak: true,
                latencyRecordIdRef: opts?.latencyRecordIdRef,
              });
            }
            break;
          }
        }
      }
    },
    [
      activeDoc,
      focusMode,
      onNotify,
      onSwitchMode,
      onTriggerBackgroundBuild,
      updatePanelOpen,
      onUserActivity,
      session.isOwner,
      playNextTrackInternal,
      playPrevTrackInternal,
      isMuted,
      stageContent,
      playlist,
      currentTrackIndex,
      runJarvisImageGeneration,
    ]
  );

  const sendJarvisPrompt = useCallback(
    async (rawText: string, source: 'voice' | 'text' = 'text') => {
      const rawClean = rawText.trim();
      const docToSend = pendingDoc;
      if (!rawClean && !docToSend) return;
      touchInteractiveActivity('jarvis_prompt');

      // Interrupção natural a falar ("Sara para", "silêncio", "calma", "chega", "já entendi", etc.)
      if (source === 'voice' && isNaturalStopPhrase(rawClean) && !docToSend) {
        if (activeJarvisAbortRef.current) {
          try {
            activeJarvisAbortRef.current.abort();
          } catch {
            // ignore
          }
          activeJarvisAbortRef.current = null;
        }
        activeSpeechSessionRef.current?.abort();
        activeSpeechSessionRef.current = null;
        pauseSaraSpeech();
        setIsThinking(false);
        setStreamingReply(null);
        setMood('idle');
        conversationActiveUntilRef.current = Date.now() + 25000;
        // Às vezes fica simplesmente em silêncio à espera (mais humano); outras vezes dá uma reação curta espontânea
        if (Math.random() < 0.55) {
          return;
        }
        const reactAbort = new AbortController();
        activeJarvisAbortRef.current = reactAbort;
        const reactSession =
          voiceEnabled && !isSaraCallMode()
            ? createStreamingSpeechSession(voiceEnabled, {
                isQuestionReply: true,
                enableThinkingFiller: false,
              })
            : null;
        activeSpeechSessionRef.current = reactSession;
        void askJarvisAssistantStream(
          {
            prompt: `O utilizador interrompeu-te dizendo "${rawClean}". Responde com UMA reação humana curtíssima e espontânea (2 a 4 palavras no máximo), sem repetir frases feitas.`,
            history: aiHistoryRef.current.slice(-2),
            memory,
            agenda: [],
            tasks: [],
            alarms: [],
            userIdentity,
            signal: reactAbort.signal,
          },
          {
            onSpeakSentence: (s) => {
              if (!reactAbort.signal.aborted && !isSaraCallMode()) reactSession?.pushSentence(s);
            },
            onSpeakReady: (s) => {
              if (!reactAbort.signal.aborted && !isSaraCallMode()) reactSession?.finish(s);
            },
          }
        ).finally(() => {
          if (activeJarvisAbortRef.current === reactAbort) activeJarvisAbortRef.current = null;
        });
        return;
      }

      // Palavra de ativação OBRIGATÓRIA ("Sara", "Sarah" ou "Zara" em qualquer parte da frase)
      // Vale para o dono e para qualquer outro utilizador. Sem "Sara", ignora totalmente e continua a ouvir.
      let wakeStrippedRaw = rawClean;
      if (source === 'voice' && !docToSend && !isCallMode && !isSaraSilenced) {
        const wakeInfo = extractWakeWordAndRemainder(rawClean);
        if (!wakeInfo.matched) {
          return;
        }
        triggerWakeWordIndicator();
        conversationActiveUntilRef.current = Date.now() + 25000;
        if (wakeInfo.remainder) {
          wakeStrippedRaw = wakeInfo.remainder;
        }
      } else {
        conversationActiveUntilRef.current = Date.now() + 25000;
      }

      // Em Modo Silêncio ou Modo Chamada, comandos de voz não liberam conversa nem disparam IA
      if (source === 'voice' && (isCallMode || isSaraSilenced)) {
        const wakeOrSilence = parseVoiceCommand(rawClean, {
          isSilenced: isSaraSilenced,
          isCallMode,
          hasRingingAlarm,
        });
        if (
          onExecuteSystemCommand &&
          (wakeOrSilence.type === 'unsilence_sara' ||
            wakeOrSilence.type === 'silence_sara' ||
            wakeOrSilence.type === 'enter_call_mode' ||
            wakeOrSilence.type === 'stop_all_and_pause' ||
            wakeOrSilence.type === 'dismiss_alarm' ||
            wakeOrSilence.type === 'snooze_alarm')
        ) {
          await onExecuteSystemCommand(wakeOrSilence, rawClean);
        }
        return;
      }

      // PROTEÇÃO TOTAL (Lealdade, Admin Invisível, Segredo & Privacidade) para não-donos antes de qualquer comando ou IA
      if (wakeStrippedRaw) {
        const guard = evaluateNonOwnerGuard(wakeStrippedRaw, session);
        if (guard.intercepted && guard.reply) {
          const guardTime = new Date().toLocaleTimeString('pt-PT', {
            hour: '2-digit',
            minute: '2-digit',
          });
          if (source === 'text') setInputText('');
          setConversation((prev) => [
            ...prev.slice(-28),
            ...(source === 'text'
              ? [{ id: `usr_g_${Date.now()}`, sender: 'user' as const, text: rawClean, timestamp: guardTime }]
              : []),
            { id: `sara_g_${Date.now()}`, sender: 'sara', text: guard.reply!, timestamp: guardTime },
          ]);
          speakAsSara(guard.voiceSummary || guard.reply, voiceEnabled, {
            level: 'short',
            forceSpeak: true,
          });
          return;
        }
      }

      // RECONSTRUÇÃO SILENCIOSA DE VOZ DISTORCIDA (5 Passos + Contexto das últimas 5 falas)
      const parseCtx = {
        workspaceMode: 'jarvis' as const,
        hasRingingAlarm,
        hasActiveMedia: stageContent?.kind === 'music' || stageContent?.kind === 'video',
        mediaSource:
          stageContent?.kind === 'music' || stageContent?.kind === 'video'
            ? stageContent.track?.source
            : undefined,
        isMediaPaused: mediaPaused,
        hasActiveStage: Boolean(stageContent),
        activeLocalKind:
          stageContent?.kind === 'local_gallery'
            ? ('image' as const)
            : stageContent?.kind === 'local_browser'
            ? ('browser' as const)
            : stageContent?.kind === 'document' && stageContent.isLocalDeviceFile
            ? ('document' as const)
            : (stageContent?.kind === 'music' || stageContent?.kind === 'video') &&
              stageContent.track.source === 'local'
            ? stageContent.kind
            : undefined,
        hasActiveReading: readingStatus.active,
        isReadingPaused: readingStatus.paused,
        hasLocalPermission: localHasPermission,
        preferredMediaSource: memory.preferredMediaSource,
        isOffline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
        recentUserUtterances: recentUserUtterancesRef.current,
        lastTopic: lastDomainRef.current,
        lastTrackTitle:
          stageContent?.kind === 'music' || stageContent?.kind === 'video'
            ? stageContent.track?.title
            : undefined,
        lastTrackArtist:
          stageContent?.kind === 'music' || stageContent?.kind === 'video'
            ? stageContent.track?.artist
            : undefined,
        isOwner: session.isOwner,
        callName: session.callName,
        isSilenced: isSaraSilenced,
        isCallMode,
      };

      const recon = rawClean ? reconstructDistortedVoiceInput(rawClean, parseCtx) : null;
      if (recon?.unintelligible && !docToSend) {
        const clarifier =
          recon.clarifierSpeech || 'Quiseste dizer...? Podes repetir o comando?';
        if (source === 'text') setInputText('');
        const cTime = new Date().toLocaleTimeString('pt-PT', {
          hour: '2-digit',
          minute: '2-digit',
        });
        setConversation((prev) => [
          ...prev.slice(-28),
          { id: `sara_clar_${Date.now()}`, sender: 'sara', text: clarifier, timestamp: cTime },
        ]);
        speakAsSara(clarifier, voiceEnabled, {
          level: 'short',
          forceSpeak: true,
        });
        return;
      }

      const clean = recon ? recon.reconstructed || recon.cleaned || rawClean : rawClean;
      if (clean) {
        const detectedDom = inferDomainFromText(clean);
        if (detectedDom !== 'general') {
          lastDomainRef.current = detectedDom;
        }
        recentUserUtterancesRef.current = [...recentUserUtterancesRef.current, clean].slice(-5);
      }

      // GERADOR DE IMAGENS SARA: comandos de voz + "SARA, gera / cria / faz / mostra uma imagem de..."
      if (clean && !docToSend) {
        const imgVoiceAction = parseImageVoiceCommand(clean);
        if (imgVoiceAction) {
          if (source === 'text') setInputText('');
          await handleJarvisImageVoiceAction(imgVoiceAction);
          return;
        }

        const lastEntry = conversationRef.current[conversationRef.current.length - 1];
        if (
          lastEntry?.sender === 'sara' &&
          lastEntry.awaitingImageStyle &&
          lastEntry.generatedImagePrompt
        ) {
          const styleChoice = parseImageStyleReply(clean);
          if (styleChoice.matched) {
            if (source === 'text') setInputText('');
            await runJarvisImageGeneration(lastEntry.generatedImagePrompt, {
              targetMessageId: lastEntry.id,
              style: styleChoice.style,
              qualityTop: Boolean(lastEntry.generatedImageTopQuality),
            });
            return;
          }
        }

        const imgReq = extractImageGenRequest(clean);
        if (imgReq) {
          if (source === 'text') setInputText('');
          // PROIBIDO esperar pela imagem: lança em paralelo em 2.º plano e segue já para resposta em streaming!
          pendingParallelImageRef.current = {
            prompt: imgReq.prompt,
            style: imgReq.style || 'realistic',
            qualityTop: imgReq.qualityTop,
          };
        }
      }

      // 1) COMANDOS DE MÚSICA LOCAL ("toca música", "toca [nome]", "pausa", "continua", "próxima", "anterior", "para a música", "toca aleatório")
      if (clean && !docToSend && !pendingParallelImageRef.current) {
        const musicNorm = clean
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/^(?:(?:ei|ola|oi|hey)\s+)?sara[,\s.:;-]+/i, '')
          .replace(/[.!?]+$/g, '')
          .trim();
        const audioPool = localFiles.filter((f) => f.kind === 'music' || f.kind === 'audio');
        const tsMusic = getMaputoNowParts().timeHHmm;

        if (/^(?:pausa(?:r)?(?:\s+a\s+musica)?|pause)$/i.test(musicNorm) && stageContent?.kind === 'music') {
          setMediaPaused(true);
          if (source === 'text') setInputText('');
          speakAsSara('Música pausada.', voiceEnabled, { level: 'short', forceSpeak: true });
          return;
        }
        if (/^(?:continua(?:r)?|retoma(?:r)?|play)(?:\s+a\s+musica)?$/i.test(musicNorm) && stageContent?.kind === 'music') {
          setMediaPaused(false);
          if (source === 'text') setInputText('');
          speakAsSara('A continuar a música.', voiceEnabled, { level: 'short', forceSpeak: true });
          return;
        }
        if (/^(?:para(?:r)?(?:\s+a\s+musica)?|desliga(?:r)?\s+a\s+musica|fecha(?:r)?\s+a\s+musica)$/i.test(musicNorm) && stageContent?.kind === 'music') {
          setMediaPaused(true);
          setStageContent(null);
          if (source === 'text') setInputText('');
          speakAsSara('Música parada.', voiceEnabled, { level: 'short', forceSpeak: true });
          return;
        }
        if (/^(?:proxima|seguinte)(?:\s+musica|\s+faixa)?$/i.test(musicNorm) && stageContent?.kind === 'music') {
          playNextTrackInternal();
          if (source === 'text') setInputText('');
          speakAsSara('Próxima faixa.', voiceEnabled, { level: 'short', forceSpeak: true });
          return;
        }
        if (/^(?:anterior|volta(?:\s+a)?)(?:\s+musica|\s+faixa)?$/i.test(musicNorm) && stageContent?.kind === 'music') {
          playPrevTrackInternal();
          if (source === 'text') setInputText('');
          speakAsSara('Faixa anterior.', voiceEnabled, { level: 'short', forceSpeak: true });
          return;
        }
        if (/^(?:toca(?:r)?\s+aleatorio|aleatorio|modo\s+aleatorio|musica\s+aleatoria|baralha(?:r)?(?:\s+musicas?)?)$/i.test(musicNorm)) {
          if (source === 'text') setInputText('');
          if (audioPool.length === 0) {
            const msg = 'Ainda não tens músicas selecionadas no aparelho. Toca em Minhas músicas para escolheres as tuas faixas.';
            setActiveModule('musica');
            updatePanelOpen(true);
            setConversation((prev) => [
              ...prev.slice(-26),
              { id: `sara_lm_${Date.now()}`, sender: 'sara', text: msg, timestamp: tsMusic },
            ]);
            speakAsSara(msg, voiceEnabled, { level: 'medium', forceSpeak: true });
            return;
          }
          const picked = audioPool[Math.floor(Math.random() * audioPool.length)];
          const spoken = await openLocalFileOnStage(picked, audioPool);
          speakAsSara(`A tocar aleatório. ${spoken}`, voiceEnabled, { level: 'short', forceSpeak: true });
          return;
        }
        const playLocalMatch = musicNorm.match(
          /^(?:toca(?:r)?|poe|põe|reproduz(?:ir)?)\s+(?:a\s+minha\s+musica|minha\s+musica|uma\s+musica|musica|a\s+musica|o\s+som)(?:\s+(?:chamada\s+|de\s+|do\s+|da\s+)?)?(.*)$/i
        );
        if (playLocalMatch && !/\byoutube\b/i.test(musicNorm)) {
          const wantedName = (playLocalMatch[1] || '').trim();
          const hasExplicitLocalHint = /\b(minha|meu|celular|telemovel|local|aparelho)\b/i.test(musicNorm);
          if (audioPool.length > 0 || hasExplicitLocalHint || !wantedName) {
            if (source === 'text') setInputText('');
            if (audioPool.length === 0) {
              if (!hasExplicitLocalHint && !wantedName) {
                const msg = 'Qual música queres ouvir? Diz o nome e eu procuro e abro direto no YouTube.';
                setConversation((prev) => [
                  ...prev.slice(-26),
                  { id: `sara_lm_${Date.now()}`, sender: 'sara', text: msg, timestamp: tsMusic },
                ]);
                speakAsSara('Qual música queres ouvir?', voiceEnabled, { level: 'short', forceSpeak: true });
                return;
              }
              const msg = 'Ainda não selecionaste músicas no aparelho. Abre Música e toca no botão Músicas para escolheres os teus ficheiros de áudio.';
              setConversation((prev) => [
                ...prev.slice(-26),
                { id: `sara_lm_${Date.now()}`, sender: 'sara', text: msg, timestamp: tsMusic },
              ]);
              speakAsSara(msg, voiceEnabled, { level: 'medium', forceSpeak: true });
              return;
            }
            let chosen = audioPool[0];
            if (wantedName) {
              const matches = searchLocalFiles(audioPool, { query: wantedName });
              if (matches.length === 0) {
                if (!hasExplicitLocalHint) {
                  // Não está nas músicas locais e o utilizador não pediu ficheiro do aparelho -> procura e abre direto no YouTube!
                } else {
                  const msg = `Não encontrei "${wantedName}" nos ficheiros de áudio que selecionaste. Toca no botão Músicas para selecionar mais.`;
                  setConversation((prev) => [
                    ...prev.slice(-26),
                    { id: `sara_lm_${Date.now()}`, sender: 'sara', text: msg, timestamp: tsMusic },
                  ]);
                  speakAsSara(msg, voiceEnabled, { level: 'medium', forceSpeak: true });
                  return;
                }
              } else {
                chosen = matches[0];
                const spoken = await openLocalFileOnStage(chosen, audioPool);
                speakAsSara(spoken, voiceEnabled, { level: 'short', forceSpeak: true });
                return;
              }
            } else {
              const spoken = await openLocalFileOnStage(chosen, audioPool);
              speakAsSara(spoken, voiceEnabled, { level: 'short', forceSpeak: true });
              return;
            }
          }
        }
      }

      // 2) PESQUISAR E ABRIR DE VERDADE NO YOUTUBE/GOOGLE/MAPS/WIKIPÉDIA (ZERO MANUAL, ZERO PAINEL VAZIO)
      if (clean && !docToSend && !pendingParallelImageRef.current) {
        let webCmd = parseWebOpenCommand(clean);

        // Pedido direto "toca [nome da música]" sem dizer "no YouTube" e sem pedir "minha música":
        // pesquisa internamente no YouTube e abre o vídeo direto (nunca painel vazio!)
        if (!webCmd) {
          const directSongMatch = clean
            .replace(/^(?:(?:ei|ol[aá]|oi|hey)\s+)?sara[,\s.:;-]+/i, '')
            .replace(/[.!?]+$/g, '')
            .trim()
            .match(/^(?:toca(?:r)?|poe|põe|bota|mete|reproduz(?:ir)?|ouve|ouvir)\s+(?:a\s+musica\s+|a\s+música\s+|o\s+video\s+|o\s+vídeo\s+|o\s+som\s+)?(.+)$/i);
          if (directSongMatch && directSongMatch[1]) {
            const songTerm = directSongMatch[1].trim();
            const songNorm = songTerm
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '');
            const isLocalOrControl =
              /^(?:musica|uma\s+musica|som|aleatorio|modo\s+aleatorio|proxima|anterior|pausa|continua|para)$/.test(songNorm) ||
              /\b(minha|meu|celular|telemovel|local|aparelho|pasta)\b/.test(songNorm);
            if (!isLocalOrControl && songTerm.length >= 2) {
              webCmd = {
                intent: 'open_search',
                target: 'youtube',
                label: 'YouTube',
                query: songTerm,
                url: `https://www.youtube.com/results?search_query=${encodeURIComponent(songTerm)}`,
                confirmSpoken: `Abri o YouTube com resultados de ${songTerm}.`,
                preferDirectVideo: true,
              };
            }
          }
        }

        if (webCmd) {
          if (source === 'text') setInputText('');

          // MÚSICA / VÍDEO DO YOUTUBE SEMPRE DENTRO DO LEITOR INCORPORADO DA SARA (nunca abre outra aba!)
          if (webCmd.target === 'youtube' && webCmd.query && webCmd.intent === 'open_search') {
            const explicitYoutube = /\byoutube\b/i.test(clean);
            const audioPoolLocal = localFiles.filter((f) => f.kind === 'music' || f.kind === 'audio');
            if (!explicitYoutube && audioPoolLocal.length > 0 && !/\b(?:video|vídeo|clipe)\b/i.test(clean)) {
              const localMatches = searchLocalFiles(audioPoolLocal, { query: webCmd.query });
              if (localMatches.length > 0) {
                const spokenLocal = await openLocalFileOnStage(localMatches[0], audioPoolLocal);
                speakAsSara(spokenLocal, voiceEnabled, { level: 'short', forceSpeak: true });
                return;
              }
            }

            const kindPref: 'music' | 'video' = /\b(?:video|vídeo|clipe)\b/i.test(clean)
              ? 'video'
              : 'music';
            const nowYt = getMaputoNowParts().timeHHmm;
            let tr: JarvisTrack | null = null;
            try {
              tr = await searchYouTubeTrack(webCmd.query, kindPref);
            } catch {
              tr = null;
            }

            if (tr && tr.videoId) {
              const finalTrack: JarvisTrack = {
                ...tr,
                watchUrl: tr.watchUrl || `https://www.youtube.com/watch?v=${tr.videoId}`,
                source: 'youtube',
              };
              setPlaylist((prev) => [finalTrack, ...prev.filter((p) => p.id !== finalTrack.id)]);
              setCurrentTrackIndex(0);
              setMediaPaused(false);
              setStageContent({
                id: `stg_${kindPref}_${Date.now()}`,
                kind: kindPref,
                title: finalTrack.title,
                track: finalTrack,
              });
              const spokenPlay = `Já pus ${finalTrack.title} a tocar aqui dentro da Sara.`;
              recordWebActionLog({
                intent: kindPref === 'video' ? 'play_video_embedded' : 'play_music_embedded',
                query: webCmd.query,
                url: finalTrack.watchUrl || '',
                blocked: false,
                searchDone: true,
                chosenVideo: `${finalTrack.title} (${finalTrack.videoId})`,
                panelOpened: true,
                note: 'Reproduzido no leitor YouTube incorporado dentro da Sara',
              });
              setConversation((prev) => [
                ...prev.slice(-26),
                ...(source === 'text'
                  ? [{ id: `usr_yt_${Date.now()}`, sender: 'user' as const, text: clean, timestamp: nowYt }]
                  : []),
                {
                  id: `sara_yt_${Date.now()}`,
                  sender: 'sara',
                  text: spokenPlay,
                  timestamp: nowYt,
                },
              ]);
              speakAsSara(spokenPlay, voiceEnabled, { level: 'short', forceSpeak: true });
              return;
            }

            const notFoundMsg = `Não consegui carregar "${webCmd.query}" agora no leitor da Sara. Verifica a ligação e tenta de novo.`;
            setConversation((prev) => [
              ...prev.slice(-26),
              ...(source === 'text'
                ? [{ id: `usr_ytf_${Date.now()}`, sender: 'user' as const, text: clean, timestamp: nowYt }]
                : []),
              {
                id: `sara_ytf_${Date.now()}`,
                sender: 'sara',
                text: notFoundMsg,
                timestamp: nowYt,
              },
            ]);
            speakAsSara(notFoundMsg, voiceEnabled, { level: 'short', forceSpeak: true });
            return;
          }

          const finalUrl = webCmd.url;
          const spokenConfirm = webCmd.confirmSpoken;
          const openRes = tryOpenExternalUrl(finalUrl);
          recordWebActionLog({
            intent: webCmd.intent,
            query: webCmd.query,
            url: finalUrl,
            blocked: openRes.blocked,
            searchDone: false,
            panelOpened: false,
            note: openRes.blocked
              ? 'Popup bloqueado pelo navegador — botão Abrir exibido'
              : `Aberto em nova aba (${webCmd.label})`,
          });
          const nowWeb = getMaputoNowParts().timeHHmm;
          const displayMsg = openRes.opened
            ? spokenConfirm
            : `O navegador bloqueou a abertura automática. Toca em "Abrir" para ir para ${webCmd.label}${webCmd.query ? ` (${webCmd.query})` : ''}.`;
          setConversation((prev) => [
            ...prev.slice(-26),
            ...(source === 'text'
              ? [{ id: `usr_web_${Date.now()}`, sender: 'user' as const, text: clean, timestamp: nowWeb }]
              : []),
            {
              id: `sara_web_${Date.now()}`,
              sender: 'sara',
              text: displayMsg,
              timestamp: nowWeb,
              webActionUrl: finalUrl,
              webActionLabel: `Abrir ${webCmd.label}`,
              webActionBlocked: openRes.blocked,
            },
          ]);
          speakAsSara(
            openRes.opened
              ? spokenConfirm
              : `O navegador bloqueou a abertura automática. Toca no botão Abrir para ver no ${webCmd.label}.`,
            voiceEnabled,
            { level: 'short', forceSpeak: true }
          );
          return;
        }
      }

      // TIPO A - [SISTEMA]: Verifica comandos determinísticos antes da IA
      if (clean && !docToSend && onExecuteSystemCommand) {
        const localCmd = parseVoiceCommand(clean, parseCtx);
        if (localCmd.type === 'open_admin') {
          if (session.isOwner && onRequestAdmin) {
            if (source === 'text') setInputText('');
            onRequestAdmin();
            speakAsSara('Painel Admin aberto.', voiceEnabled, {
              level: 'short',
              forceSpeak: true,
            });
            return;
          }
        }
        if (localCmd.type !== 'prompt') {
          const handled = await onExecuteSystemCommand(localCmd, clean);
          if (handled) {
            if (source === 'text') setInputText('');
            return;
          }
        }
      }

      // Captura resposta única da área de trabalho do utilizador (Universal)
      if (
        pendingAreaAnswerRef.current &&
        clean &&
        !docToSend &&
        !clean.includes('?') &&
        clean.length <= 140 &&
        !isFullBuilderAppRequest(clean)
      ) {
        pendingAreaAnswerRef.current = false;
        const cleanArea = clean.replace(/^(eu\s+trabalho\s+(em|na|no|com)\s+|a\s+minha\s+[aá]rea\s+[eé]\s+)/i, '').trim() || clean;
        saveUserAreaProfile({ asked: true, area: cleanArea }, session.userId);
        setUserAreaInput(cleanArea);
        if (source === 'text') setInputText('');
        const ackArea = `Registei que trabalhas com ${cleanArea}. Vou adaptar-me a isso. Como posso ajudar agora?`;
        const tsArea = new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
        setConversation((prev) => [
          ...prev.slice(-28),
          ...(source === 'text'
            ? [{ id: `usr_area_${Date.now()}`, sender: 'user' as const, text: clean, timestamp: tsArea }]
            : []),
          { id: `sara_area_${Date.now()}`, sender: 'sara', text: ackArea, timestamp: tsArea },
        ]);
        speakAsSara(ackArea, voiceEnabled, { level: 'short', forceSpeak: true });
        return;
      }
      pendingAreaAnswerRef.current = false;

      // LEMBRETES EM SEGUNDO PLANO ("SARA lembra-me às 17h")
      if (clean && !docToSend && onScheduleBackgroundReminder) {
        const remRes = onScheduleBackgroundReminder(clean);
        if (remRes.handled && remRes.reply) {
          onUserActivity?.('agenda');
          if (source === 'text') setInputText('');
          const nowMaputo = getMaputoNowParts(new Date());
          setConversation((prev) => [
            ...prev.slice(-28),
            ...(source === 'text'
              ? [{ id: `usr_bgr_${Date.now()}`, sender: 'user' as const, text: clean, timestamp: nowMaputo.timeHHmm }]
              : []),
            { id: `sara_bgr_${Date.now()}`, sender: 'sara', text: remRes.reply!, timestamp: nowMaputo.timeHHmm },
          ]);
          speakAsSara(remRes.reply, voiceEnabled, { level: 'short', forceSpeak: true });
          return;
        }
      }

      // AGENDA DETERMINÍSTICA (CRIAR E CONSULTAR): garante gravação real na Memória da SARA + Núcleo SARA
      if (clean && !docToSend) {
        if (isQueryAgendaCommand(clean)) {
          onUserActivity?.('agenda');
          if (source === 'text') setInputText('');
          const currentSorted = sortAgendaItems(agendaRef.current.filter((a) => !a.completed));
          const nowMaputo = getMaputoNowParts(new Date());
          const replyText =
            currentSorted.length === 0
              ? 'Não tens compromissos pendentes na agenda.'
              : `Tens ${currentSorted.length} compromisso(s) na agenda. O próximo é ${currentSorted[0].title}, ${formatIsoDateToPtHuman(
                  currentSorted[0].date
                )}, às ${currentSorted[0].time}.`;
          setActiveModule('agenda');
          updatePanelOpen(true);
          setConversation((prev) => [
            ...prev.slice(-28),
            ...(source === 'text'
              ? [{ id: `usr_agq_${Date.now()}`, sender: 'user' as const, text: clean, timestamp: nowMaputo.timeHHmm }]
              : []),
            { id: `sara_agq_${Date.now()}`, sender: 'sara', text: replyText, timestamp: nowMaputo.timeHHmm },
          ]);
          speakAsSara(replyText, voiceEnabled, { level: 'medium', forceSpeak: true });
          return;
        }

        const parsedAgenda = parseAgendaCommand(clean, new Date());
        if (parsedAgenda) {
          onUserActivity?.('agenda');
          if (source === 'text') setInputText('');
          const nowMaputo = getMaputoNowParts(new Date());
          const newItem: JarvisAgendaItem = {
            id: `ag_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            title: parsedAgenda.title,
            date: parsedAgenda.dateIso,
            time: parsedAgenda.timeHHmm,
            notes: parsedAgenda.notes,
            completed: false,
            createdAt: new Date().toISOString(),
          };
          const savedOk = commitAgendaUpdate((prev) => [...prev, newItem]);
          if (!savedOk) {
            const failMsg = 'Não consegui guardar, tenta de novo.';
            setConversation((prev) => [
              ...prev.slice(-28),
              ...(source === 'text'
                ? [{ id: `usr_agf_${Date.now()}`, sender: 'user' as const, text: clean, timestamp: nowMaputo.timeHHmm }]
                : []),
              { id: `sara_agf_${Date.now()}`, sender: 'sara', text: failMsg, timestamp: nowMaputo.timeHHmm },
            ]);
            speakAsSara(failMsg, voiceEnabled, { level: 'short', forceSpeak: true });
            return;
          }
          setActiveModule('agenda');
          onNotify(parsedAgenda.confirmationText);
          setConversation((prev) => [
            ...prev.slice(-28),
            ...(source === 'text'
              ? [{ id: `usr_ags_${Date.now()}`, sender: 'user' as const, text: clean, timestamp: nowMaputo.timeHHmm }]
              : []),
            {
              id: `sara_ags_${Date.now()}`,
              sender: 'sara',
              text: parsedAgenda.confirmationText,
              timestamp: nowMaputo.timeHHmm,
            },
          ]);
          speakAsSara(parsedAgenda.confirmationText, voiceEnabled, {
            level: 'short',
            forceSpeak: true,
          });
          return;
        }
      }

      // CONEXÃO ASSISTENTE -> ESTÚDIO SARA EM 2.º PLANO: pedidos de site/app completo constroem no Estúdio sem sair do Assistente
      if (clean && !docToSend && onTriggerBackgroundBuild && isFullBuilderAppRequest(clean)) {
        lastDomainRef.current = 'builder';
        onUserActivity?.('builder');
        const nowTime = getMaputoNowParts().timeHHmm;
        const ackSpeech = getBackgroundBuildAckSpeech(clean);
        if (source === 'text') {
          setInputText('');
          setConversation((prev) => [
            ...prev.slice(-28),
            { id: `usr_bg_${Date.now()}`, sender: 'user', text: clean, timestamp: nowTime },
            {
              id: `sara_bg_ack_${Date.now()}`,
              sender: 'sara',
              text: 'Estúdio SARA em segundo plano: projeto em montagem mantendo o Assistente livre.',
              timestamp: nowTime,
            },
          ]);
        } else {
          setConversation((prev) => [
            ...prev.slice(-28),
            {
              id: `sara_bg_ack_${Date.now()}`,
              sender: 'sara',
              text: 'Estúdio SARA em segundo plano: projeto em montagem.',
              timestamp: nowTime,
            },
          ]);
        }
        speakAsSara(ackSpeech, voiceEnabled, {
          level: 'short',
          forceSpeak: true,
        });
        void onTriggerBackgroundBuild(clean, source);
        return;
      }

      // DOCUMENTOS, PDF, SLIDES, WORD, EXCEL NA CONVERSA: gera o número exato de páginas/capítulos (>=450 palavras/pág), nunca 1 página de tópicos
      if (clean && !docToSend) {
        const docReq = parseDocumentRequest(clean);
        if (docReq) {
          onUserActivity?.('docs');
          const docTime = new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
          if (source === 'text') {
            setInputText('');
            setConversation((prev) => [
              ...prev,
              { id: `usr_doc_${Date.now()}`, sender: 'user', text: clean, timestamp: docTime },
            ]);
          }
          setIsThinking(true);
          setMood('thinking');
          speakAsSara('Vou preparar o teu documento agora. Já te aviso assim que ficar pronto.', voiceEnabled, {
            level: 'short',
            forceSpeak: true,
          });
          try {
            const [{ planAdaptiveDocument }, { generateDocumentBinaryArtifact }, { saveGeneratedDocumentToStorage }] =
              await Promise.all([
                import('../../services/documentPlannerService'),
                import('../../services/documentExporter'),
                import('../../services/documentStorageService'),
              ]);
            const { blueprint } = await planAdaptiveDocument({
              request: docReq,
              userName: session.callName || session.fullName || userIdentity?.callName || 'Utilizador',
            });
            const artifact = await generateDocumentBinaryArtifact(blueprint);
            const savedEntry = await saveGeneratedDocumentToStorage({
              blueprint,
              binaryBlob: artifact.blob,
              extraImages: artifact.generatedImages,
            });
            const finalBlueprint: AdaptiveDocumentBlueprint = {
              ...blueprint,
              savedStoragePath: savedEntry.caminho,
              savedFileName: savedEntry.nome,
            };
            const countDetail =
              finalBlueprint.format === 'slides'
                ? `${finalBlueprint.slides.length} slide(s)`
                : finalBlueprint.format === 'excel'
                ? `${finalBlueprint.sheets.length} folha(s)`
                : `${artifact.pageCount || finalBlueprint.estimatedPages || 1} página(s)`;
            const formatPt =
              finalBlueprint.format === 'slides'
                ? 'a tua apresentação'
                : finalBlueprint.format === 'excel'
                ? 'a tua planilha Excel'
                : finalBlueprint.format === 'word'
                ? 'o teu documento Word'
                : 'o teu documento PDF';
            const docSummaryText = `Pronto, gerei ${formatPt} "${finalBlueprint.title}" com ${countDetail} completas. Podes descarregar diretamente abaixo.`;

            setConversation((prev) => [
              ...prev,
              {
                id: `sara_doc_${Date.now()}`,
                sender: 'sara',
                text: docSummaryText,
                timestamp: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
                generatedDocument: finalBlueprint,
              },
            ]);
            speakAsSara(`Pronto, gerei ${formatPt} com ${countDetail}. Já está disponível no chat.`, voiceEnabled, {
              level: 'short',
              forceSpeak: true,
            });
          } catch (docErr) {
            const errMsg = docErr instanceof Error ? docErr.message : 'Erro ao gerar documento.';
            setConversation((prev) => [
              ...prev,
              {
                id: `sara_doc_err_${Date.now()}`,
                sender: 'sara',
                text: `Não consegui concluir o documento: ${errMsg}`,
                timestamp: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
              },
            ]);
          } finally {
            setIsThinking(false);
            setMood('idle');
          }
          return;
        }
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const offlineMsg = 'Ligação à internet indisponível.';
        if (source === 'text') setInputText('');
        setConversation((prev) => [
          ...prev.slice(-28),
          ...(source === 'text'
            ? [
                {
                  id: `usr_off_${Date.now()}`,
                  sender: 'user' as const,
                  text: clean || rawClean,
                  timestamp: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
                },
              ]
            : []),
          {
            id: `sara_off_${Date.now()}`,
            sender: 'sara',
            text: offlineMsg,
            timestamp: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        speakAsSara(offlineMsg, voiceEnabled, {
          level: 'short',
          forceSpeak: true,
          source: 'error_notice',
        });
        return;
      }

      onUserActivity?.('chat');

      const userLabel = clean || `Analisar documento: ${docToSend?.name}`;
      setLastUserQueryForSpeech(userLabel);
      const nowTime = new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
      const wantsFullTextInChat =
        /(manda\s+(tamb[eé]m\s+)?em\s+texto|escreve\s+no\s+chat|manda\s+por\s+escrito|quero\s+em\s+texto|detalha\s+no\s+chat|texto\s+no\s+chat)/i.test(
          userLabel
        );

      const userHistoryEntry: JarvisConversationEntry = {
        id: `usr_j_${Date.now()}`,
        sender: 'user',
        text: userLabel,
        timestamp: nowTime,
      };
      aiHistoryRef.current = [...aiHistoryRef.current.slice(-18), userHistoryEntry];

      // Mostrar sempre a fala transcrita (voz) e mensagens de texto no chat
      if (source === 'text' || source === 'voice') {
        setConversation((prev) => [...prev, userHistoryEntry]);
      }

      if (source === 'text') setInputText('');
      if (docToSend) {
        onUserActivity?.('docs');
        setDocuments((prev) => [docToSend, ...prev]);
        setActiveDoc(docToSend);
        setPendingDoc(null);
      }

      const turnStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const rawVoiceTiming =
        source === 'voice' && typeof window !== 'undefined'
          ? (window as any).__saraLastVoiceTiming
          : null;
      if (source === 'voice' && typeof window !== 'undefined') {
        (window as any).__saraLastVoiceTiming = null;
      }
      const speechEndedAtMs: number | null =
        typeof rawVoiceTiming?.speechEndedAtMs === 'number' ? rawVoiceTiming.speechEndedAtMs : null;
      const transcriptReadyAtMs: number | null =
        typeof rawVoiceTiming?.transcriptReadyAtMs === 'number'
          ? rawVoiceTiming.transcriptReadyAtMs
          : null;
      let firstWordMs: number | null = null;
      let firstWordPerfMs: number | null = null;
      let firstSpeechMs: number | null = null;
      let turnModelUsed = 'flash';
      activeLatencyTimingRef.current = {
        id: null,
        speechEndedAtMs,
        firstWordAtMs: null,
        realAudioRecorded: false,
      };
      const parallelImgReq = pendingParallelImageRef.current;
      pendingParallelImageRef.current = null;
      const parallelLatencyRef: { current: string | null } = { current: null };

      if (parallelImgReq) {
        // Lança geração da imagem IMEDIATAMENTE em segundo plano, sem await, nunca bloqueia a voz nem o texto!
        void runJarvisImageGeneration(parallelImgReq.prompt, {
          style: parallelImgReq.style,
          qualityTop: parallelImgReq.qualityTop,
          skipParallelSpeech: true,
          skipFinishSpeak: true,
          latencyRecordIdRef: parallelLatencyRef,
        });
      }

      setIsThinking(true);
      setStreamingReply(null);
      setMood('listening');

      let spokenDuringStream = false;
      let streamedSentences = 0;
      const turnResponseId = createSpeechResponseId('turn');
      const speechSession =
        voiceEnabled && !isSaraCallMode()
          ? createStreamingSpeechSession(voiceEnabled, {
              isQuestionReply: true,
              enableThinkingFiller: false,
              source: 'assistant_stream',
              responseId: turnResponseId,
            })
          : null;
      activeSpeechSessionRef.current = speechSession;

      const effectiveWeather = weather;
      if (isWeatherOrLocationQuery(userLabel) && !weather.loadedFromApi && navigator.onLine) {
        // Nunca bloquear a primeira resposta à espera do clima — atualiza em paralelo!
        void fetchLiveWeather(false)
          .then((freshW) => setWeather(freshW))
          .catch(() => {});
      }

      if (activeJarvisAbortRef.current) {
        try {
          activeJarvisAbortRef.current.abort();
        } catch {
          // ignore
        }
      }
      const jarvisAbortController = new AbortController();
      activeJarvisAbortRef.current = jarvisAbortController;
      pausedJarvisPromptRef.current = { prompt: userLabel, source };

      const recordFirstSpeech = () => {
        if (firstSpeechMs === null) {
          firstSpeechMs = Math.round(
            (typeof performance !== 'undefined' ? performance.now() : Date.now()) - turnStartMs
          );
        }
      };

      const res = await askJarvisAssistantStream(
        {
          prompt: parallelImgReq
            ? `${userLabel}\n[A imagem já está a ser gerada em segundo plano em paralelo. Em <JARVIS_SPEAK> dá um resumo curto e natural agora sem esperar pela imagem e sem dizer que está a processar; em <JARVIS_REPLY> e <JARVIS_ACTIONS> podes incluir normalmente explicação estruturada, conceitos ou fórmulas se o tema pedir.]`
            : userLabel,
          history: aiHistoryRef.current.slice(-6),
          memory,
          agenda,
          tasks,
          alarms,
          weather: effectiveWeather,
          telemetry,
          mediaState: currentMediaState,
          userIdentity,
          recentUserUtterances: recentUserUtterancesRef.current,
          lastDomain: lastDomainRef.current,
          builderContext: {
            activeProjectName: activeBuilderProjectName,
            activeProjectFiles: activeBuilderFiles,
            isBuilding: liveBuild?.isBuilding,
            phase: liveBuild?.phase,
            progressPct: liveBuild?.isBuilding ? builderProgressPct : undefined,
            currentStepLabel: liveBuild?.currentStepLabel,
            activeFile: liveBuild?.activeFile,
            elapsedSeconds: liveBuild?.elapsedSeconds,
          },
          documentAttachment: docToSend,
          activeDocument: docToSend || activeDoc,
          signal: jarvisAbortController.signal,
        },
        {
          onModelStatus: (m) => {
            if (m) turnModelUsed = m;
          },
          onFirstWord: (ms, m) => {
            if (firstWordMs === null) {
              firstWordMs = ms;
              firstWordPerfMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
              activeLatencyTimingRef.current.firstWordAtMs = firstWordPerfMs;
            }
            if (m) turnModelUsed = m;
          },
          onSpeakSentence: (sentence) => {
            if (!sentence || isSaraCallMode() || jarvisAbortController.signal.aborted) return;
            recordFirstSpeech();
            streamedSentences += 1;
            spokenDuringStream = true;
            // Mantém boca parada até o áudio real começar a tocar (onplaying)
            setMood('thinking');
            speechSession?.pushSentence(sentence);
          },
          onSpeakReady: (speakText) => {
            if (!speakText || spokenDuringStream || isSaraCallMode() || jarvisAbortController.signal.aborted) {
              return;
            }
            recordFirstSpeech();
            spokenDuringStream = true;
            setMood('thinking');
            if (speechSession) {
              speechSession.finish(speakText);
            } else {
              speakAsSara(speakText, voiceEnabled, {
                level: 'full',
                isQuestionReply: true,
                forceSpeak: true,
                source: 'assistant_reply',
                responseId: turnResponseId,
              });
            }
          },
          onReplyPartial: (partialReply) => {
            // STREAMING LIVE PARA TODAS AS PERGUNTAS (escrita e voz), sem esperar resposta completa!
            if (!isSaraCallMode() && !jarvisAbortController.signal.aborted) {
              setStreamingReply(sanitizeAssistantPlainText(partialReply));
            }
          },
          onBusyRetry: (busyMsg) => {
            onNotify(busyMsg);
          },
        }
      );

      const hasActionImg = Boolean(res.actions?.some((a) => a.type === 'generate_image' && (a.prompt || a.query || a.title)));
      const newLatId = recordTurnLatency({
        source,
        model: res.modelUsed || turnModelUsed,
        speechEndToTranscriptMs:
          speechEndedAtMs !== null && transcriptReadyAtMs !== null
            ? Math.max(0, Math.round(transcriptReadyAtMs - speechEndedAtMs))
            : null,
        transcriptToAiSendMs:
          transcriptReadyAtMs !== null ? Math.max(0, Math.round(turnStartMs - transcriptReadyAtMs)) : null,
        aiToFirstWordMs: firstWordMs,
        firstWordToRealAudioMs: null,
        speechEndToRealAudioMs: null,
        promptToFirstWordMs: firstWordMs,
        firstWordToFirstSpeechMs:
          firstWordMs !== null && firstSpeechMs !== null
            ? Math.max(0, firstSpeechMs - firstWordMs)
            : null,
        promptToFirstSpeechMs: firstSpeechMs,
        imageBgMs: null,
        imageStatus: parallelImgReq || hasActionImg ? 'running' : 'none',
      });
      parallelLatencyRef.current = newLatId;
      activeLatencyTimingRef.current.id = newLatId;

      if (activeJarvisAbortRef.current === jarvisAbortController) {
        activeJarvisAbortRef.current = null;
      }

      if (res.aborted || jarvisAbortController.signal.aborted) {
        setIsThinking(false);
        setStreamingReply(null);
        setMood('idle');
        return;
      }
      pausedJarvisPromptRef.current = null;

      setIsThinking(false);
      setStreamingReply(null);
      setMood(res.mood && res.mood !== 'speaking' ? res.mood : 'idle');

      if (isSaraCallMode()) {
        speechSession?.abort();
        return;
      }

      const todayKey = new Date().toISOString().slice(0, 10);
      setMemory((prev) => ({
        ...prev,
        lastVisitDate: todayKey,
        lastTopic: userLabel.slice(0, 80),
        lastDomain: lastDomainRef.current,
        lastActiveProjectName: activeBuilderProjectName || prev.lastActiveProjectName,
      }));

      const cleanFinalReply = sanitizeAssistantPlainText(res.reply) || 'Feito.';
      const extractedFigure = extractChatVisualFigure(res.actions, userLabel);
      const richPreview = extractRichExplanationPreview(res.actions);
      const cleanVoiceFallback = sanitizeAssistantPlainText(res.voiceSummary || '');
      const figureExplainFallback =
        extractedFigure && /^(feito\.?|mostrei no preview\.?)$/i.test(cleanFinalReply)
          ? richPreview?.summary || extractedFigure.description || cleanVoiceFallback || cleanFinalReply
          : cleanFinalReply;
      const chatEntryText = wantsFullTextInChat
        ? cleanFinalReply
        : richPreview?.summary
        ? richPreview.summary
        : extractedFigure
        ? figureExplainFallback
        : cleanFinalReply.length > 90
        ? cleanFinalReply
        : buildCompactChatSummary({
            chatSummary: res.chatSummary,
            reply: cleanFinalReply,
            actions: res.actions,
          });

      const saraTime = new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
      aiHistoryRef.current = [
        ...aiHistoryRef.current.slice(-18),
        {
          id: `sara_mem_${Date.now()}`,
          sender: 'sara',
          text: cleanFinalReply,
          timestamp: saraTime,
        },
      ];

      const saraEntryId = `sara_j_${Date.now()}`;
      const pendingResearchAction = !extractedFigure
        ? res.actions?.find(
            (a) => a.needsResearch && (a.type === 'show_explanation' || a.type === 'show_svg')
          )
        : undefined;

      setConversation((prev) => [
        ...prev,
        {
          id: saraEntryId,
          sender: 'sara',
          text: chatEntryText,
          timestamp: saraTime,
          isResearchingFigure: Boolean(pendingResearchAction),
          ...(extractedFigure
            ? {
                figureSvg: extractedFigure.svgMarkup || undefined,
                figureImageDataUrl: extractedFigure.imageDataUrl,
                figureTitle: extractedFigure.title,
                figureSubtitle: extractedFigure.subtitle,
                figureDescription: extractedFigure.description || cleanFinalReply,
              }
            : {}),
          ...(richPreview
            ? {
                previewSummary: richPreview.summary,
                previewColumns: richPreview.columns,
                previewFormula: richPreview.formula,
                previewSimplifiedFormula: richPreview.simplifiedFormula,
                previewSimplifiedFormulaNote: richPreview.simplifiedFormulaNote,
                previewFormulaLegend: richPreview.formulaLegend,
                previewSolvedExample: richPreview.solvedExample,
                previewEverydayExample: richPreview.everydayExample,
                previewQuickQuestion: richPreview.quickQuestion,
              }
            : {}),
        },
      ]);

      const startedLongReading = Boolean(
        res.actions?.some((a) => a.type === 'read_aloud' && (a.text || a.summary))
      );
      if (startedLongReading) {
        speechSession?.abort();
      }
      await applyJarvisActions(res.actions, docToSend, {
        skipGenerateImage: Boolean(parallelImgReq),
        latencyRecordIdRef: parallelLatencyRef,
      });

      const textWebImgQuery = inferGoogleImageQuery(userLabel, res.actions);
      if (textWebImgQuery && navigator.onLine) {
        void searchGoogleImages(textWebImgQuery).then((imgRes) => {
          if (imgRes.images.length === 0) return;
          setConversation((prev) =>
            prev.map((item) =>
              item.id === saraEntryId
                ? {
                    ...item,
                    webImages: imgRes.images,
                    webImagesNotice: imgRes.notice || undefined,
                  }
                : item
            )
          );
        });
      }

      if (pendingResearchAction) {
        void (async () => {
          const { researchRealDiagramOnline } = await import('../../services/diagramResearchService');
          const researched = await researchRealDiagramOnline({
            topic: pendingResearchAction.researchTopic || pendingResearchAction.title || userLabel,
            prompt: userLabel,
            userIdentity,
          });
          setConversation((prev) =>
            prev.map((item) =>
              item.id !== saraEntryId
                ? item
                : {
                    ...item,
                    isResearchingFigure: false,
                    ...(researched?.svgCode || researched?.imageDataUrl
                      ? {
                          figureSvg: researched?.svgCode || item.figureSvg,
                          figureImageDataUrl: researched?.imageDataUrl || item.figureImageDataUrl,
                          figureTitle: researched?.title || item.figureTitle || pendingResearchAction.title,
                          figureSubtitle: researched?.summary || item.figureSubtitle,
                          figureDescription: researched?.summary || item.figureDescription || item.text,
                        }
                      : {}),
                    ...(researched?.summary && !item.previewSummary
                      ? { previewSummary: researched.summary }
                      : {}),
                    ...(researched?.sections && researched.sections.length >= 3
                      ? { previewColumns: researched.sections }
                      : researched?.sections?.length && (!item.previewColumns || item.previewColumns.length < 3)
                      ? { previewColumns: researched.sections }
                      : {}),
                    ...(researched?.formula ? { previewFormula: researched.formula } : {}),
                    ...(researched?.simplifiedFormula
                      ? { previewSimplifiedFormula: researched.simplifiedFormula }
                      : {}),
                    ...(researched?.simplifiedFormulaNote
                      ? { previewSimplifiedFormulaNote: researched.simplifiedFormulaNote }
                      : {}),
                    ...(researched?.formulaLegend?.length
                      ? { previewFormulaLegend: researched.formulaLegend }
                      : {}),
                    ...(researched?.exampleBody
                      ? {
                          previewSolvedExample: {
                            title: researched.exampleTitle || 'Exemplo Numérico Resolvido Passo a Passo',
                            body: researched.exampleBody,
                          },
                        }
                      : {}),
                    ...(researched?.everydayExample
                      ? { previewEverydayExample: researched.everydayExample }
                      : {}),
                    ...(researched?.quickQuestion
                      ? { previewQuickQuestion: researched.quickQuestion }
                      : {}),
                  }
            )
          );
          setStageContent((prev) => {
            if (!prev) return prev;
            if (prev.kind === 'explanation' && prev.needsResearch) {
              return {
                ...prev,
                needsResearch: false,
                title: researched?.title || prev.title,
                summary: researched?.summary || prev.summary,
                visualSvg: researched?.svgCode || prev.visualSvg,
                visualImageDataUrl: researched?.imageDataUrl || prev.visualImageDataUrl,
                sections:
                  researched?.sections && researched.sections.length >= 3
                    ? researched.sections
                    : prev.sections,
                formula: researched?.formula || prev.formula,
                simplifiedFormula: researched?.simplifiedFormula || prev.simplifiedFormula,
                simplifiedFormulaNote:
                  researched?.simplifiedFormulaNote || prev.simplifiedFormulaNote,
                formulaLegend: researched?.formulaLegend?.length
                  ? researched.formulaLegend
                  : prev.formulaLegend,
                exampleTitle: researched?.exampleTitle || prev.exampleTitle,
                exampleBody: researched?.exampleBody || prev.exampleBody,
                everydayExample: researched?.everydayExample || prev.everydayExample,
                quickQuestion: researched?.quickQuestion || prev.quickQuestion,
              };
            }
            if (prev.kind === 'svg' && prev.needsResearch) {
              return {
                ...prev,
                needsResearch: false,
                svgCode: researched?.svgCode || prev.svgCode,
                visualImageDataUrl: researched?.imageDataUrl || prev.visualImageDataUrl,
              };
            }
            return prev;
          });
        })();
      }

      if (!startedLongReading) {
        const fallbackText =
          streamedSentences === 0 && !spokenDuringStream
            ? sanitizeAssistantPlainText(res.voiceSummary || cleanFinalReply)
            : undefined;
        if (speechSession) {
          speechSession.finish(fallbackText);
        } else if (fallbackText) {
          speakAsSara(fallbackText, voiceEnabled, {
            level: 'full',
            isQuestionReply: true,
            forceSpeak: true,
            source: 'assistant_reply',
            responseId: turnResponseId,
          });
        }
      }
    },
    [
      session,
      userIdentity,
      onUserActivity,
      onRequestAdmin,
      pendingDoc,
      onExecuteSystemCommand,
      stageContent,
      mediaPaused,
      memory,
      agenda,
      tasks,
      alarms,
      weather,
      telemetry,
      currentMediaState,
      activeBuilderProjectName,
      activeBuilderFiles,
      liveBuild,
      builderProgressPct,
      readingStatus.active,
      readingStatus.paused,
      onTriggerBackgroundBuild,
      activeDoc,
      applyJarvisActions,
      voiceEnabled,
      isSaraSilenced,
      isCallMode,
      askJarvisImageStyle,
      runJarvisImageGeneration,
      handleJarvisImageVoiceAction,
      localFiles,
      openLocalFileOnStage,
      playNextTrackInternal,
      playPrevTrackInternal,
      updatePanelOpen,
    ]
  );

  useEffect(() => {
    externalCommandRef.current = sendJarvisPrompt;
    return () => {
      externalCommandRef.current = null;
    };
  }, [sendJarvisPrompt, externalCommandRef]);

  useEffect(() => {
    externalFocusCommandRef.current = (enabled: boolean) => {
      setFocusMode(enabled);
      setMood(enabled ? 'focus' : 'idle');
    };
    return () => {
      externalFocusCommandRef.current = null;
    };
  }, [externalFocusCommandRef]);

  useEffect(() => {
    externalModuleRef.current = (tab: JarvisModuleTab) => {
      setActiveModule(tab);
      updatePanelOpen(true);
    };
    return () => {
      externalModuleRef.current = null;
    };
  }, [externalModuleRef, updatePanelOpen]);

  useEffect(() => {
    externalRepeatRef.current = () => {
      const lastSara = [...conversation].reverse().find((c) => c.sender === 'sara');
      if (lastSara) {
        speakAsSara(lastSara.text, true, { level: 'full', forceSpeak: true, source: 'user_replay' });
      } else {
        speakAsSara('Ainda não falámos nesta sessão. O que queres fazer?', true, {
          level: 'short',
          forceSpeak: true,
        });
      }
    };
    return () => {
      externalRepeatRef.current = null;
    };
  }, [conversation, externalRepeatRef]);

  useEffect(() => {
    externalContinueRef.current = async () => {
      if (resumePausedSaraSpeech()) {
        return;
      }
      await sendJarvisPrompt(
        'Continua e aprofunda o ponto anterior de forma clara e natural.',
        'voice'
      );
    };
    return () => {
      externalContinueRef.current = null;
    };
  }, [sendJarvisPrompt, externalContinueRef]);

  useEffect(() => {
    if (!externalPauseAbortRef) return;
    externalPauseAbortRef.current = () => {
      if (activeJarvisAbortRef.current) {
        try {
          activeJarvisAbortRef.current.abort();
        } catch {
          // ignore
        }
        activeJarvisAbortRef.current = null;
      }
      activeSpeechSessionRef.current?.abort();
      activeSpeechSessionRef.current = null;
      pauseSaraSpeech();
      setIsThinking(false);
      setStreamingReply(null);
      setMood('idle');
    };
    return () => {
      externalPauseAbortRef.current = null;
    };
  }, [externalPauseAbortRef]);

  useEffect(() => {
    if (!externalDirectAudioRef) return;
    externalDirectAudioRef.current = async (payload: DirectAudioUtterancePayload): Promise<boolean> => {
      if (isCallMode || isSaraSilenced) return true;
      const turnStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const speechEndedAtMs =
        typeof payload.speechEndedAtMs === 'number' ? payload.speechEndedAtMs : null;
      let transcriptReadyAtMs: number | null = null;
      let firstWordMs: number | null = null;
      let firstSpeechMs: number | null = null;
      let turnModelUsed = 'stream-direct-audio';
      let spokenDuringStream = false;
      let streamedSentences = 0;
      let transcriptCommitted = false;
      let committedTranscript = '';
      let wakeRejected = false;
      let userMsgId = '';
      let parallelImgLaunched = false;
      const parallelLatencyRef: { current: string | null } = { current: null };
      activeLatencyTimingRef.current = {
        id: null,
        speechEndedAtMs,
        firstWordAtMs: null,
        realAudioRecorded: false,
      };

      if (activeJarvisAbortRef.current) {
        try {
          activeJarvisAbortRef.current.abort();
        } catch {
          // ignore
        }
      }
      activeSpeechSessionRef.current?.abort();
      const abortCtrl = new AbortController();
      activeJarvisAbortRef.current = abortCtrl;

      const voiceTurnResponseId = createSpeechResponseId('vturn');
      const speechSession =
        voiceEnabled && !isSaraCallMode()
          ? createStreamingSpeechSession(voiceEnabled, {
              isQuestionReply: true,
              enableThinkingFiller: false,
              source: 'assistant_stream',
              responseId: voiceTurnResponseId,
            })
          : null;
      activeSpeechSessionRef.current = speechSession;
      setStreamingReply(null);

      const recordFirstSpeech = () => {
        if (firstSpeechMs === null) {
          firstSpeechMs = Math.round(
            (typeof performance !== 'undefined' ? performance.now() : Date.now()) - turnStartMs
          );
        }
      };

      const upsertUserTranscriptBubble = (partialText: string) => {
        const cleanPartial = partialText.trim();
        if (!cleanPartial || wakeRejected) return;
        const partialWake = extractWakeWordAndRemainder(cleanPartial);
        if (!partialWake.matched) {
          // Não mostra bolha nem sinal enquanto "Sara" não for detetada no áudio
          return;
        }
        triggerWakeWordIndicator();
        const nowT = new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
        if (!userMsgId) {
          userMsgId = `usr_v_${Date.now()}`;
          setConversation((prev) => [
            ...prev,
            { id: userMsgId, sender: 'user', text: cleanPartial, timestamp: nowT },
          ]);
        } else {
          setConversation((prev) =>
            prev.map((e) => (e.id === userMsgId ? { ...e, text: cleanPartial } : e))
          );
        }
      };

      const checkTranscriptGate = (trText: string) => {
        const cleanTr = trText.trim();
        if (!cleanTr) return;
        setLastUserQueryForSpeech(cleanTr);
        if (transcriptReadyAtMs === null) {
          transcriptReadyAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        }
        if (isNaturalStopPhrase(cleanTr)) {
          wakeRejected = true;
          abortCtrl.abort();
          speechSession?.abort();
          pauseSaraSpeech();
          setStreamingReply(null);
          setMood('idle');
          conversationActiveUntilRef.current = Date.now() + 25000;
          return;
        }
        // Palavra de ativação OBRIGATÓRIA ("Sara", "Sarah" ou "Zara" em qualquer parte da frase)
        const wakeInfo = extractWakeWordAndRemainder(cleanTr);
        if (!wakeInfo.matched) {
          wakeRejected = true;
          abortCtrl.abort();
          speechSession?.abort();
          setStreamingReply(null);
          setMood('idle');
          if (userMsgId) {
            setConversation((prev) => prev.filter((e) => e.id !== userMsgId));
          }
          return;
        }
        triggerWakeWordIndicator();
        conversationActiveUntilRef.current = Date.now() + 25000;
        committedTranscript = cleanTr;
        if (!transcriptCommitted) {
          transcriptCommitted = true;
          const nowT = new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
          if (!userMsgId) {
            userMsgId = `usr_v_${Date.now()}`;
            const entry: JarvisConversationEntry = {
              id: userMsgId,
              sender: 'user',
              text: cleanTr,
              timestamp: nowT,
            };
            aiHistoryRef.current = [...aiHistoryRef.current.slice(-18), entry];
            setConversation((prev) => [...prev, entry]);
          } else {
            const entry: JarvisConversationEntry = {
              id: userMsgId,
              sender: 'user',
              text: cleanTr,
              timestamp: nowT,
            };
            aiHistoryRef.current = [...aiHistoryRef.current.slice(-18), entry];
            setConversation((prev) =>
              prev.map((e) => (e.id === userMsgId ? { ...e, text: cleanTr } : e))
            );
          }

          // Lança geração de imagem EM PARALELO assim que a transcrição final fecha!
          const imgReq = extractImageGenRequest(wakeInfo.remainder || cleanTr);
          if (imgReq && !parallelImgLaunched) {
            parallelImgLaunched = true;
            void runJarvisImageGeneration(imgReq.prompt, {
              style: imgReq.style || 'realistic',
              qualityTop: imgReq.qualityTop,
              skipParallelSpeech: true,
              skipFinishSpeak: true,
              latencyRecordIdRef: parallelLatencyRef,
            });
          }
        } else if (userMsgId) {
          setConversation((prev) =>
            prev.map((e) => (e.id === userMsgId ? { ...e, text: cleanTr } : e))
          );
        }
      };

      const res = await askJarvisAssistantStream(
        {
          prompt: '',
          audioBase64: payload.audioBase64,
          audioMimeType: payload.mimeType,
          history: aiHistoryRef.current.slice(-6),
          memory,
          agenda,
          tasks,
          alarms,
          weather: null,
          telemetry: null,
          mediaState: null,
          userIdentity,
          recentUserUtterances: recentUserUtterancesRef.current,
          lastDomain: lastDomainRef.current,
          signal: abortCtrl.signal,
        },
        {
          onTranscriptPartial: (partial) => {
            if (!abortCtrl.signal.aborted && !transcriptCommitted) {
              upsertUserTranscriptBubble(partial);
            }
          },
          onTranscript: (tr) => {
            if (!abortCtrl.signal.aborted) checkTranscriptGate(tr);
          },
          onModelStatus: (m) => {
            if (m) turnModelUsed = m;
          },
          onFirstWord: (ms, m) => {
            if (firstWordMs === null) {
              firstWordMs = ms;
              activeLatencyTimingRef.current.firstWordAtMs =
                typeof performance !== 'undefined' ? performance.now() : Date.now();
            }
            if (m) turnModelUsed = m;
          },
          onSpeakSentence: (sentence) => {
            if (wakeRejected || !sentence || isSaraCallMode() || abortCtrl.signal.aborted) return;
            recordFirstSpeech();
            streamedSentences += 1;
            spokenDuringStream = true;
            // Boca permanece parada até o som real começar (onplaying)
            setMood('thinking');
            speechSession?.pushSentence(sentence);
          },
          onSpeakReady: (speakText) => {
            if (
              wakeRejected ||
              !speakText ||
              spokenDuringStream ||
              isSaraCallMode() ||
              abortCtrl.signal.aborted
            ) {
              return;
            }
            recordFirstSpeech();
            spokenDuringStream = true;
            setMood('thinking');
            if (speechSession) {
              speechSession.finish(speakText);
            } else {
              speakAsSara(speakText, voiceEnabled, {
                level: 'full',
                isQuestionReply: true,
                forceSpeak: true,
                source: 'assistant_reply',
                responseId: voiceTurnResponseId,
              });
            }
          },
          onReplyPartial: (partialReply) => {
            if (!wakeRejected && !isSaraCallMode() && !abortCtrl.signal.aborted) {
              setStreamingReply(sanitizeAssistantPlainText(partialReply));
            }
          },
        }
      );

      if (activeJarvisAbortRef.current === abortCtrl) {
        activeJarvisAbortRef.current = null;
      }
      setStreamingReply(null);

      if (wakeRejected || res.aborted || abortCtrl.signal.aborted) {
        speechSession?.abort();
        if (activeSpeechSessionRef.current === speechSession) {
          activeSpeechSessionRef.current = null;
        }
        setMood('idle');
        return true;
      }

      // Se o stream de áudio direto falhou (ex.: 400/503/modelo), devolve false para ativar o fallback /api/jarvis transcribe_audio
      if (res.failed) {
        speechSession?.abort();
        if (activeSpeechSessionRef.current === speechSession) {
          activeSpeechSessionRef.current = null;
        }
        setMood('idle');
        return false;
      }

      if (res.transcript && !transcriptCommitted) {
        checkTranscriptGate(res.transcript);
        if (wakeRejected) {
          speechSession?.abort();
          if (activeSpeechSessionRef.current === speechSession) {
            activeSpeechSessionRef.current = null;
          }
          setMood('idle');
          return true;
        }
      }

      const hasActionImg = Boolean(
        res.actions?.some((a) => a.type === 'generate_image' && (a.prompt || a.query || a.title))
      );
      const newLatId = recordTurnLatency({
        source: 'voice',
        model: res.modelUsed || turnModelUsed,
        speechEndToTranscriptMs:
          speechEndedAtMs !== null && transcriptReadyAtMs !== null
            ? Math.max(0, Math.round(transcriptReadyAtMs - speechEndedAtMs))
            : null,
        transcriptToAiSendMs: 0, // chamada única direta áudio → IA
        aiToFirstWordMs: firstWordMs,
        firstWordToRealAudioMs: null,
        speechEndToRealAudioMs: null,
        promptToFirstWordMs: firstWordMs,
        firstWordToFirstSpeechMs:
          firstWordMs !== null && firstSpeechMs !== null
            ? Math.max(0, firstSpeechMs - firstWordMs)
            : null,
        promptToFirstSpeechMs: firstSpeechMs,
        imageBgMs: null,
        imageStatus: parallelImgLaunched || hasActionImg ? 'running' : 'none',
      });
      parallelLatencyRef.current = newLatId;
      activeLatencyTimingRef.current.id = newLatId;

      const userLabel = committedTranscript || res.transcript || '';
      const cleanFinalReply = sanitizeAssistantPlainText(res.reply) || 'Feito.';
      const extractedFigure = extractChatVisualFigure(res.actions, userLabel);
      const richPreview = extractRichExplanationPreview(res.actions);
      const pendingResearchAction = !extractedFigure
        ? res.actions?.find(
            (a) => a.needsResearch && (a.type === 'show_explanation' || a.type === 'show_svg')
          )
        : undefined;
      const chatEntryText = richPreview?.summary
        ? richPreview.summary
        : extractedFigure
        ? extractedFigure.description || cleanFinalReply
        : cleanFinalReply;

      const saraTime = new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
      const saraEntryId = `sara_v_${Date.now()}`;
      const saraEntry: JarvisConversationEntry = {
        id: saraEntryId,
        sender: 'sara',
        text: chatEntryText,
        timestamp: saraTime,
        isResearchingFigure: Boolean(pendingResearchAction),
        ...(extractedFigure
          ? {
              figureSvg: extractedFigure.svgMarkup || undefined,
              figureImageDataUrl: extractedFigure.imageDataUrl,
              figureTitle: extractedFigure.title,
              figureSubtitle: extractedFigure.subtitle,
              figureDescription: extractedFigure.description || cleanFinalReply,
            }
          : {}),
        ...(richPreview
          ? {
              previewSummary: richPreview.summary,
              previewColumns: richPreview.columns,
              previewFormula: richPreview.formula,
              previewSimplifiedFormula: richPreview.simplifiedFormula,
              previewSimplifiedFormulaNote: richPreview.simplifiedFormulaNote,
              previewFormulaLegend: richPreview.formulaLegend,
              previewSolvedExample: richPreview.solvedExample,
              previewEverydayExample: richPreview.everydayExample,
              previewQuickQuestion: richPreview.quickQuestion,
            }
          : {}),
      };
      aiHistoryRef.current = [...aiHistoryRef.current.slice(-18), saraEntry];
      setConversation((prev) => [...prev, saraEntry]);

      // Aplica painéis/colunas/fórmulas/SVG/3D/imagem em paralelo sem bloquear o áudio
      await applyJarvisActions(res.actions, undefined, {
        skipGenerateImage: parallelImgLaunched,
        latencyRecordIdRef: parallelLatencyRef,
      });

      const voiceWebImgQuery = inferGoogleImageQuery(userLabel, res.actions);
      if (voiceWebImgQuery && navigator.onLine) {
        void searchGoogleImages(voiceWebImgQuery).then((imgRes) => {
          if (imgRes.images.length === 0) return;
          setConversation((prev) =>
            prev.map((item) =>
              item.id === saraEntryId
                ? {
                    ...item,
                    webImages: imgRes.images,
                    webImagesNotice: imgRes.notice || undefined,
                  }
                : item
            )
          );
        });
      }

      if (pendingResearchAction) {
        void (async () => {
          const { researchRealDiagramOnline } = await import('../../services/diagramResearchService');
          const researched = await researchRealDiagramOnline({
            topic: pendingResearchAction.researchTopic || pendingResearchAction.title || userLabel,
            prompt: userLabel,
            userIdentity,
          });
          setConversation((prev) =>
            prev.map((item) =>
              item.id !== saraEntryId
                ? item
                : {
                    ...item,
                    isResearchingFigure: false,
                    ...(researched?.svgCode || researched?.imageDataUrl
                      ? {
                          figureSvg: researched?.svgCode || item.figureSvg,
                          figureImageDataUrl: researched?.imageDataUrl || item.figureImageDataUrl,
                          figureTitle: researched?.title || item.figureTitle || pendingResearchAction.title,
                          figureSubtitle: researched?.summary || item.figureSubtitle,
                          figureDescription: researched?.summary || item.figureDescription || item.text,
                        }
                      : {}),
                    ...(researched?.summary && !item.previewSummary
                      ? { previewSummary: researched.summary }
                      : {}),
                    ...(researched?.sections && researched.sections.length >= 3
                      ? { previewColumns: researched.sections }
                      : researched?.sections?.length && (!item.previewColumns || item.previewColumns.length < 3)
                      ? { previewColumns: researched.sections }
                      : {}),
                    ...(researched?.formula ? { previewFormula: researched.formula } : {}),
                    ...(researched?.simplifiedFormula
                      ? { previewSimplifiedFormula: researched.simplifiedFormula }
                      : {}),
                    ...(researched?.simplifiedFormulaNote
                      ? { previewSimplifiedFormulaNote: researched.simplifiedFormulaNote }
                      : {}),
                    ...(researched?.formulaLegend?.length
                      ? { previewFormulaLegend: researched.formulaLegend }
                      : {}),
                    ...(researched?.exampleBody
                      ? {
                          previewSolvedExample: {
                            title: researched.exampleTitle || 'Exemplo Numérico Resolvido Passo a Passo',
                            body: researched.exampleBody,
                          },
                        }
                      : {}),
                    ...(researched?.everydayExample
                      ? { previewEverydayExample: researched.everydayExample }
                      : {}),
                    ...(researched?.quickQuestion
                      ? { previewQuickQuestion: researched.quickQuestion }
                      : {}),
                  }
            )
          );
        })();
      }

      // CRÍTICO: finalizar sempre a sessão de fala para fechar a fila WAV e voltar a ouvir automaticamente
      const fallbackSpeak =
        streamedSentences === 0 && !spokenDuringStream
          ? sanitizeAssistantPlainText(res.voiceSummary || cleanFinalReply)
          : undefined;
      if (speechSession) {
        speechSession.finish(fallbackSpeak);
      } else if (fallbackSpeak && voiceEnabled && !isSaraCallMode()) {
        speakAsSara(fallbackSpeak, voiceEnabled, {
          level: 'full',
          isQuestionReply: true,
          forceSpeak: true,
          source: 'assistant_reply',
          responseId: voiceTurnResponseId,
        });
      }
      if (activeSpeechSessionRef.current === speechSession) {
        activeSpeechSessionRef.current = null;
      }

      setMood(res.mood && res.mood !== 'speaking' ? res.mood : 'idle');
      return true;
    };
    return () => {
      externalDirectAudioRef.current = null;
    };
  }, [
    externalDirectAudioRef,
    isCallMode,
    isSaraSilenced,
    voiceEnabled,
    memory,
    agenda,
    tasks,
    alarms,
    userIdentity,
    applyJarvisActions,
    runJarvisImageGeneration,
  ]);

  useEffect(() => {
    if (!externalResumeGenRef) return;
    externalResumeGenRef.current = async () => {
      const resumedSpeech = resumePausedSaraSpeech();
      const savedPrompt = pausedJarvisPromptRef.current;
      if (savedPrompt && !resumedSpeech) {
        pausedJarvisPromptRef.current = null;
        await sendJarvisPrompt(savedPrompt.prompt, savedPrompt.source);
      }
    };
    return () => {
      externalResumeGenRef.current = null;
    };
  }, [externalResumeGenRef, sendJarvisPrompt]);

  const handleUploadDocument = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const doc = await readDocumentFile(file);
      setPendingDoc(doc);
      setActiveModule('documentos');
      onNotify(`Documento carregado: ${doc.name}`);

      if (!inputText.trim()) {
        setDocuments((prev) => [doc, ...prev]);
        setActiveDoc(doc);
        setPendingDoc(null);
        setIsThinking(true);
        setStreamingReply(null);
        setMood('thinking');

        setConversation((prev) => [
          ...prev,
          {
            id: `usr_doc_${Date.now()}`,
            sender: 'user',
            text: `Documento anexado: ${doc.name}`,
            timestamp: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
          },
        ]);

        let spokenDocStream = false;
        let docStreamedSentences = 0;
        const docResponseId = createSpeechResponseId('doc');
        const docSpeechSession =
          voiceEnabled && !isSaraCallMode()
            ? createStreamingSpeechSession(voiceEnabled, {
                isQuestionReply: true,
                enableThinkingFiller: false,
                source: 'assistant_stream',
                responseId: docResponseId,
              })
            : null;
        onUserActivity?.('docs');
        const res = await askJarvisAssistantStream(
          {
            prompt: `Analisa o documento "${doc.name}" em detalhe: faz um resumo executivo, lista 4-6 pontos principais e extrai os dados importantes em formato estruturado usando a ação show_document.`,
            history: conversation.slice(-6),
            memory,
            agenda,
            tasks,
            alarms,
            weather,
            telemetry,
            userIdentity,
            documentAttachment: doc,
          },
          {
            onSpeakSentence: (sentence) => {
              if (!sentence || isSaraCallMode()) return;
              docStreamedSentences += 1;
              spokenDocStream = true;
              docSpeechSession?.pushSentence(sentence);
            },
            onSpeakReady: (speakText) => {
              if (!speakText || spokenDocStream || isSaraCallMode()) return;
              spokenDocStream = true;
              if (docSpeechSession) {
                docSpeechSession.finish(speakText);
              } else {
                speakAsSara(speakText, voiceEnabled, {
                  level: 'medium',
                  forceSpeak: true,
                  source: 'assistant_reply',
                  responseId: docResponseId,
                });
              }
            },
            onReplyPartial: (partialReply) => {
              if (!isSaraCallMode()) {
                setStreamingReply(sanitizeAssistantPlainText(partialReply));
              }
            },
            onBusyRetry: (busyMsg) => {
              setStreamingReply(busyMsg);
              onNotify(busyMsg);
            },
          }
        );

        setIsThinking(false);
        setStreamingReply(null);
        setMood(res.mood && res.mood !== 'speaking' ? res.mood : 'idle');
        if (isSaraCallMode()) {
          docSpeechSession?.abort();
          return;
        }
        const cleanDocReply = sanitizeAssistantPlainText(res.reply) || 'Documento analisado.';
        setConversation((prev) => [
          ...prev,
          {
            id: `sara_doc_${Date.now()}`,
            sender: 'sara',
            text: cleanDocReply,
            timestamp: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        await applyJarvisActions(res.actions, doc);
        const docFallback =
          docStreamedSentences === 0 && !spokenDocStream
            ? sanitizeAssistantPlainText(res.voiceSummary || cleanDocReply)
            : undefined;
        if (docSpeechSession) {
          docSpeechSession.finish(docFallback);
        } else if (docFallback) {
          speakAsSara(docFallback, voiceEnabled, {
            level: 'medium',
            forceSpeak: true,
            source: 'assistant_reply',
            responseId: docResponseId,
          });
        }
      }
    } catch {
      onNotify('Não foi possível ler este ficheiro.');
    }
  };

  const handlePlayTrack = (track: JarvisTrack, idx: number) => {
    setCurrentTrackIndex(idx);
    setMediaPaused(false);
    setStageContent({
      id: `stg_music_${track.id}_${Date.now()}`,
      kind: 'music',
      title: track.title,
      track,
    });
  };

  const handleNextTrack = playNextTrackInternal;

  const effectiveMood: JarvisHeadMood = isThinking
    ? 'thinking'
    : isSaraSpeaking
    ? 'speaking'
    : isListening
    ? 'listening'
    : focusMode
    ? 'focus'
    : mood;

  const moduleTabs: Array<{ id: JarvisModuleTab; label: string; icon: React.ReactNode }> = [
    { id: 'voz', label: 'Voz', icon: <Mic className="w-3.5 h-3.5" /> },
    { id: 'sistema', label: 'Sistema', icon: <Cpu className="w-3.5 h-3.5" /> },
    { id: 'musica', label: 'Música', icon: <Music2 className="w-3.5 h-3.5" /> },
    { id: 'agenda', label: 'Agenda', icon: <Calendar className="w-3.5 h-3.5" /> },
    { id: 'documentos', label: 'Docs', icon: <FileText className="w-3.5 h-3.5" /> },
    { id: 'tarefas', label: 'Tarefas', icon: <CheckSquare className="w-3.5 h-3.5" /> },
  ];

  const todayFormatted = minuteNow.toLocaleDateString('pt-PT', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  });

  const shortCityName = weather.loadedFromApi
    ? weather.city.split(',')[0].trim() || 'Clima'
    : 'Clima';
  const jsHeapPct =
    telemetry.jsHeapUsedMb !== null && telemetry.jsHeapLimitMb
      ? Math.min(100, Math.round((telemetry.jsHeapUsedMb / telemetry.jsHeapLimitMb) * 100))
      : null;

  const nowMaputo = useMemo(() => getMaputoNowParts(minuteNow), [minuteNow]);

  // Calendário mensal real (Maputo)
  const calendarCells = useMemo(() => {
    const yr = nowMaputo.year;
    const mo = nowMaputo.month - 1;
    const firstWeekday = new Date(Date.UTC(yr, mo, 1, 12, 0, 0)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(yr, mo + 1, 0, 12, 0, 0)).getUTCDate();
    const cells: Array<number | null> = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [nowMaputo.year, nowMaputo.month]);

  const todayIso = nowMaputo.isoDate;
  const upcomingAgenda = useMemo(
    () => getUpcomingAgendaCountdown(agenda, minuteNow),
    [agenda, minuteNow]
  );
  const todayAgendaItems = useMemo(
    () => sortAgendaItems(agenda.filter((a) => !a.completed && a.date >= todayIso)).slice(0, 3),
    [agenda, todayIso]
  );

  const activeHeadline =
    hudFeed.news.length > 0
      ? hudFeed.news[newsIndex % hudFeed.news.length]
      : null;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#020612] text-white overflow-hidden relative">
      {/* Alerta de Agenda no topo (alarmes tocam em banner global no App.tsx) */}

      {activeAgendaAlert && (
        <div
          className={`z-50 px-4 py-2 border-b flex items-center justify-between gap-3 ${
            activeAgendaAlert.kind === 'due'
              ? 'bg-gradient-to-r from-rose-600/35 via-[#091529] to-cyan-600/25 border-rose-400'
              : 'bg-gradient-to-r from-cyan-600/30 via-[#091529] to-amber-500/20 border-cyan-400'
          }`}
        >
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-white min-w-0">
            <BellRing className="w-4 h-4 text-cyan-300 shrink-0" />
            <span className="truncate">{activeAgendaAlert.headline}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveModule('agenda');
                updatePanelOpen(true);
              }}
              className="px-2.5 py-1 rounded-lg bg-cyan-500/25 border border-cyan-400/60 text-cyan-100 text-xs font-bold cursor-pointer hover:bg-cyan-500/35"
            >
              Ver Agenda
            </button>
            <button
              type="button"
              onClick={() => setActiveAgendaAlert(null)}
              className="px-2.5 py-1 rounded-lg bg-[#0A162B] border border-slate-600 text-slate-200 text-xs font-bold cursor-pointer hover:text-white"
            >
              Dispensar
            </button>
          </div>
        </div>
      )}

      {/* GAVETA DESLIZANTE ÚNICA [☰ PAINEL] — Módulos & Navegação fora da vista principal */}
      {isPanelOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="flex-1 bg-black/65"
            onClick={() => updatePanelOpen(false)}
          />
          <div
            ref={drawerRef}
            className="order-first w-[330px] sm:w-[365px] max-w-[92vw] h-full bg-[#040B1A] border-r border-cyan-500/35 shadow-[0_0_40px_rgba(0,229,255,0.22)] flex flex-col overflow-hidden"
          >
            {/* Cabeçalho da gaveta */}
            <div className="px-4 py-3 border-b border-cyan-500/25 bg-[#030814] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <LayoutDashboard className="w-4 h-4 text-[#00E5FF]" />
                <span className="text-xs font-mono font-bold tracking-widest uppercase text-cyan-200">
                  PAINEL DE CONTROLO SARA
                </span>
              </div>
              <button
                type="button"
                onClick={() => updatePanelOpen(false)}
                className="p-1.5 rounded-lg bg-[#08152B] border border-cyan-500/25 text-slate-300 hover:text-white cursor-pointer"
                title="Fechar painel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Navegação de Sistema: Assistente / Builder / Definições (para TODOS) */}
            <div className="p-2.5 grid gap-1.5 border-b border-cyan-500/20 bg-[#030815] shrink-0 grid-cols-3">
              <button
                type="button"
                onClick={() => {
                  setFocusMode(false);
                  updatePanelOpen(false);
                }}
                className="py-2 px-2 rounded-xl bg-cyan-500/15 border border-cyan-400/50 text-cyan-200 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer hover:bg-cyan-500/25"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Assistente</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  updatePanelOpen(false);
                  onSwitchMode('builder');
                }}
                className="py-2 px-2 rounded-xl bg-[#071126] border border-cyan-500/25 text-slate-200 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer hover:border-cyan-400"
              >
                <Hammer className="w-3.5 h-3.5 text-rose-400" />
                <span>Estúdio SARA</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  updatePanelOpen(false);
                  onOpenSettings?.();
                }}
                className="py-2 px-2 rounded-xl bg-[#071126] border border-cyan-500/25 text-slate-200 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer hover:border-cyan-400"
              >
                <Settings className="w-3.5 h-3.5 text-cyan-300" />
                <span>Definições</span>
              </button>
            </div>

            {/* Abas dos 6 módulos dentro da gaveta */}
            <div className="p-2 grid grid-cols-3 gap-1.5 border-b border-cyan-500/20 bg-[#040915] shrink-0">
              {moduleTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveModule(tab.id)}
                  className={`py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer border ${
                    activeModule === tab.id
                      ? 'bg-gradient-to-r from-cyan-500/20 to-[#FF2A4B]/20 border-[#00E5FF]/60 text-cyan-200 shadow-[0_0_12px_rgba(0,229,255,0.2)]'
                      : 'bg-[#071022] border-cyan-500/15 text-slate-400 hover:text-white'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            {/* Conteúdo interativo do módulo ativo */}
            <div className="flex-1 min-h-0 overflow-y-auto sara-scroll p-3 space-y-3">
              {activeModule === 'voz' && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-2xl bg-[#071126] border border-cyan-500/30 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-cyan-300">
                        Canal Vocal Neural
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          isCallMode
                            ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                            : isSaraSilenced
                            ? 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                            : isSaraSpeaking
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                            : isPreparingVoice
                            ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                            : isThinking || conversationPhase === 'thinking'
                            ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                            : conversationPhase === 'transcribing'
                            ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/40'
                            : isListening
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {isCallMode
                          ? 'MODO CHAMADA'
                          : isSaraSilenced
                          ? 'SILENCIADA'
                          : isSaraSpeaking
                          ? 'A FALAR'
                          : isPreparingVoice
                          ? 'A PREPARAR VOZ'
                          : isThinking || conversationPhase === 'thinking'
                          ? 'A PENSAR'
                          : conversationPhase === 'transcribing'
                          ? 'A TRANSCREVER'
                          : isListening
                          ? 'MICROFONE ATIVO'
                          : 'EM ESPERA'}
                      </span>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={onToggleMic}
                        className={`flex-1 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer border ${
                          isListening
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-cyan-500/15 border-cyan-400/60 text-cyan-100 hover:brightness-110'
                        }`}
                      >
                        {isListening ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                        <span>{isListening ? 'Mic Ativo' : 'Ligar Mic'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={onSilenceSara}
                        className="px-3 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold hover:bg-rose-500/25 cursor-pointer"
                        title="Calar / Reativar voz"
                      >
                        {isSaraSilenced ? (
                          <VolumeX className="w-4 h-4" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[10px] font-mono uppercase tracking-widest text-rose-300">
                      Comandos Rápidos
                    </div>
                    {[
                      'Explica física quântica de forma simples e depois profunda',
                      'Faz-me um teste de 4 perguntas de cultura geral e ciência',
                      'Cria 5 flashcards de inglês para negócios com pronúncia',
                      'Notícias de Moçambique e do mundo resumidas em 1 minuto',
                      'Quanto vale 1500 Meticais em ZAR, Dólar e Euro hoje?',
                      'Cria uma planilha de controlo de vendas e lucro em HTML',
                      'Toca música de Alan Walker no YouTube',
                    ].map((cmd) => (
                      <button
                        key={cmd}
                        type="button"
                        onClick={() => {
                          updatePanelOpen(false);
                          void sendJarvisPrompt(cmd, 'text');
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl bg-[#071126] border border-cyan-500/20 hover:border-cyan-400/60 text-xs text-slate-200 hover:text-cyan-200 transition cursor-pointer"
                      >
                        {cmd}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {activeModule === 'sistema' && (
                <div className="space-y-3">
                  {/* Definições da SARA: Forma de Falar + Área do Utilizador */}
                  <div className="p-3.5 rounded-2xl bg-[#071126] border border-cyan-500/35 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-cyan-300">
                        Definições da SARA
                      </span>
                      {isVigiaMode && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-[9px] font-mono text-emerald-300">
                          SARA em Vigia - 0 KB/min
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-white">Como queres que eu fale?</div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {SARA_SPEECH_STYLE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            saveSpeechStyle(opt.id);
                            setSpeechStyle(opt.id);
                            onNotify(`Forma de falar: ${opt.label}`);
                          }}
                          className={`text-left px-2.5 py-2 rounded-xl border text-xs transition cursor-pointer ${
                            speechStyle === opt.id
                              ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100 font-bold'
                              : 'bg-[#040916] border-cyan-500/20 text-slate-300 hover:border-cyan-400/50'
                          }`}
                        >
                          <div>{opt.label}</div>
                          <div className="text-[10px] text-slate-400 font-normal">{opt.description}</div>
                        </button>
                      ))}
                    </div>
                    <div className="pt-2 border-t border-cyan-500/20 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-cyan-200">
                          Motor de Voz (exclusivo, sem mistura)
                        </span>
                        <span
                          className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${
                            ttsStatus.engineMismatchWarning
                              ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                              : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                          }`}
                        >
                          {ttsStatus.engineModeLabel.toUpperCase()}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                        {(
                          [
                            { id: 'rhvoice', label: 'RHVoice' },
                            { id: 'sherpa', label: 'SherpaTTS' },
                          ] as Array<{ id: VoiceEngineMode; label: string }>
                        ).map((opt) => {
                          const active = ttsStatus.engineMode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setVoiceEngineMode(opt.id);
                                setDetectedVoicesList(listDetectedSpeechVoices());
                                setTtsStatus(getTtsStatusSnapshot());
                                onNotify(`Motor ativo: ${opt.label} (sem fallback)`);
                              }}
                              className={`px-2 py-1.5 rounded-lg border font-semibold transition cursor-pointer truncate ${
                                active
                                  ? 'bg-cyan-500/25 border-cyan-300 text-cyan-100'
                                  : 'bg-[#040916] border-cyan-500/20 text-slate-300 hover:border-cyan-400/50'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="p-2 rounded-lg bg-[#040916] border border-cyan-500/20 space-y-1 text-[10px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-300 truncate">
                            Voz ativa:{' '}
                            <span className="text-cyan-200 font-semibold">
                              {ttsStatus.selectedVoice}
                            </span>
                          </span>
                          <button
                            type="button"
                            disabled={refreshingVoices}
                            onClick={() => {
                              setRefreshingVoices(true);
                              void refreshDetectedSpeechVoices()
                                .then((list) => {
                                  setDetectedVoicesList(list);
                                  setTtsStatus(getTtsStatusSnapshot());
                                  onNotify(`${list.length} voz(es) detetada(s) no Android.`);
                                })
                                .finally(() => setRefreshingVoices(false));
                            }}
                            className="shrink-0 px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-100 font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {refreshingVoices ? 'A ler...' : 'Atualizar vozes'}
                          </button>
                        </div>
                        <div className="text-[9.5px] font-mono text-slate-400">
                          Motor Android detetado:{' '}
                          <span className="text-cyan-200 font-bold">
                            {ttsStatus.detectedAndroidEngine === 'rhvoice'
                              ? 'RHVoice'
                              : ttsStatus.detectedAndroidEngine === 'sherpa'
                              ? 'SherpaTTS'
                              : ttsStatus.detectedAndroidEngine === 'system'
                              ? 'Sistema/Outro'
                              : 'nenhuma voz ainda'}
                          </span>{' '}
                          • {ttsStatus.voiceOriginLabel}
                        </div>
                      </div>

                      {ttsStatus.engineMismatchWarning && (
                        <div className="px-2 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/50 text-[10px] text-amber-100 font-semibold leading-snug">
                          {ttsStatus.engineMismatchWarning}
                        </div>
                      )}

                      {ttsStatus.remoteWarning && !ttsStatus.engineMismatchWarning && (
                        <div className="px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-400/40 text-[9.5px] text-amber-200 leading-snug">
                          {ttsStatus.remoteWarning}
                        </div>
                      )}

                      {detectedVoicesList.length > 0 ? (
                        <div className="p-1.5 rounded-lg bg-[#040916] border border-cyan-500/15 space-y-1 max-h-24 overflow-y-auto sara-scroll">
                          <div className="text-[9px] font-mono text-slate-400 uppercase tracking-wider">
                            Vozes detetadas ({detectedVoicesList.length})
                          </div>
                          {detectedVoicesList.map((v, idx) => (
                            <div
                              key={`${v.name}-${v.lang}-${idx}`}
                              className="flex items-center justify-between gap-2 text-[9.5px] font-mono text-slate-300"
                            >
                              <span className="truncate">
                                {v.name} <span className="text-slate-500">({v.lang})</span>
                              </span>
                              <span
                                className={`shrink-0 px-1 rounded text-[8.5px] ${
                                  v.engine === 'rhvoice'
                                    ? 'bg-violet-500/20 text-violet-200'
                                    : v.engine === 'sherpa'
                                    ? 'bg-emerald-500/20 text-emerald-200'
                                    : 'bg-slate-700/50 text-slate-300'
                                }`}
                              >
                                {v.tag}•{v.localService ? 'LOCAL' : 'REMOTO'}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="px-2 py-1.5 rounded-lg bg-[#040916] border border-cyan-500/15 text-[9.5px] text-slate-400 leading-snug">
                          0 vozes listadas pelo Android — a Sara fala direto pelo motor preferido. Toca em{' '}
                          <span className="text-cyan-200 font-semibold">Atualizar vozes</span> para reler.
                        </div>
                      )}

                      {/* Sliders suaves de voz */}
                      <div className="pt-2 border-t border-cyan-500/15 space-y-2">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-semibold text-cyan-200">
                            Ajustes de Voz
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const reset = resetVoiceTuningSettings();
                              setVoiceTuning(reset);
                              onNotify(
                                `Voz reposta: vel=${reset.rate}, suav=${Math.round(
                                  reset.smoothness * 100
                                )}%, vol=${Math.round(reset.volume * 100)}%`
                              );
                            }}
                            className="text-slate-400 hover:text-cyan-200 cursor-pointer"
                          >
                            Repor
                          </button>
                        </div>
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] font-mono text-slate-300 tabular-nums">
                            <span>Velocidade</span>
                            <span className="text-cyan-200">{voiceTuning.rate.toFixed(2)}x</span>
                          </div>
                          <input
                            type="range"
                            min={0.7}
                            max={1.3}
                            step={0.01}
                            value={voiceTuning.rate}
                            onChange={(e) => {
                              const next = saveVoiceTuningSettings({ rate: Number(e.target.value) });
                              setVoiceTuning(next);
                            }}
                            className="w-full accent-cyan-400 cursor-pointer"
                          />
                        </div>
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] font-mono text-slate-300 tabular-nums">
                            <span>Suavidade (anti-metálico / sala)</span>
                            <span className="text-cyan-200">{Math.round(voiceTuning.smoothness * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={voiceTuning.smoothness}
                            onChange={(e) => {
                              const next = saveVoiceTuningSettings({ smoothness: Number(e.target.value) });
                              setVoiceTuning(next);
                            }}
                            className="w-full accent-cyan-400 cursor-pointer"
                          />
                        </div>
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] font-mono text-slate-300 tabular-nums">
                            <span>Volume da voz</span>
                            <span className="text-cyan-200">{Math.round(voiceTuning.volume * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min={0.3}
                            max={1}
                            step={0.05}
                            value={voiceTuning.volume}
                            onChange={(e) => {
                              const next = saveVoiceTuningSettings({ volume: Number(e.target.value) });
                              setVoiceTuning(next);
                            }}
                            className="w-full accent-cyan-400 cursor-pointer"
                          />
                        </div>
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] font-mono text-slate-300 tabular-nums">
                            <span>Tom {voiceTuning.pitchManuallySet ? '(manual)' : '(auto)'}</span>
                            <span className="text-cyan-200">{voiceTuning.pitch.toFixed(2)}</span>
                          </div>
                          <input
                            type="range"
                            min={0.75}
                            max={1.35}
                            step={0.01}
                            value={voiceTuning.pitch}
                            onChange={(e) => {
                              const next = saveVoiceTuningSettings({
                                pitch: Number(e.target.value),
                                pitchManuallySet: true,
                              });
                              setVoiceTuning(next);
                            }}
                            className="w-full accent-cyan-400 cursor-pointer"
                          />
                        </div>
                        <label className="flex items-center gap-2 text-[10px] text-slate-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={voiceTuning.duckMusicOnSpeak}
                            onChange={(e) => {
                              const next = saveVoiceTuningSettings({
                                duckMusicOnSpeak: e.target.checked,
                              });
                              setVoiceTuning(next);
                            }}
                            className="accent-cyan-400 rounded"
                          />
                          <span>Baixar música quando a Sara fala (ducking)</span>
                        </label>
                        <div className="pt-1.5 border-t border-cyan-500/15 space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-mono text-slate-300">
                            <span>Tempo de silêncio (Escuta)</span>
                            <span className="text-cyan-200 tabular-nums">
                              {LISTENING_PRESETS[listeningPreset].shortDesc}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1">
                            {(['fast', 'normal', 'patient'] as ListeningPreset[]).map((pid) => {
                              const meta = LISTENING_PRESETS[pid];
                              const active = listeningPreset === pid;
                              return (
                                <button
                                  key={pid}
                                  type="button"
                                  onClick={() => {
                                    saveListeningPreset(pid);
                                    setListeningPreset(pid);
                                    onNotify(`Escuta: ${meta.label} (${meta.shortDesc})`);
                                  }}
                                  className={`py-1 px-1.5 rounded-lg border text-[10px] font-mono font-bold transition cursor-pointer ${
                                    active
                                      ? 'bg-cyan-500/25 border-cyan-300 text-cyan-100'
                                      : 'bg-[#040a16] border-cyan-500/20 text-slate-400 hover:text-cyan-100'
                                  }`}
                                >
                                  {meta.label} {meta.shortDesc}
                                </button>
                              );
                            })}
                          </div>
                          <p className="text-[9.5px] text-slate-400 leading-snug">
                            Normal adapta automaticamente: ~0.9s em frases fechadas e até ~2.2s se
                            a frase ficar por terminar.
                          </p>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                          <span className="truncate">
                            Motor ativo:{' '}
                            <span className="text-cyan-200 font-semibold">
                              {ttsStatus.engineModeLabel}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => testSaraVoice(SARA_TEST_VOICE_PHRASE)}
                            className="shrink-0 px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/50 text-cyan-100 font-bold cursor-pointer"
                          >
                            Testar voz
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="pt-1 border-t border-cyan-500/20 space-y-1.5">
                      <label className="block text-[11px] font-semibold text-cyan-200">
                        Em que área trabalhas ou o que queres que eu te ajude?
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={userAreaInput}
                          onChange={(e) => setUserAreaInput(e.target.value)}
                          placeholder="Ex: comércio, estudos, cozinha, programação..."
                          className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#040916] border border-cyan-500/30 text-xs text-white focus:outline-none focus:border-cyan-400"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            saveUserAreaProfile({ asked: true, area: userAreaInput }, session.userId);
                            onNotify('Área guardada.');
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-cyan-500/25 border border-cyan-400/60 text-cyan-100 text-xs font-bold cursor-pointer"
                        >
                          Guardar
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-[#071126] border border-cyan-500/30 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-cyan-300">
                        Telemetria do Dispositivo
                      </span>
                      <Activity className="w-4 h-4 text-rose-400" />
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="p-2 rounded-xl bg-[#040916] border border-cyan-500/20">
                        <div className="text-[10px] text-slate-400 flex items-center gap-1">
                          <Cpu className="w-3 h-3 text-cyan-300" />
                          <span>CPU Lógica</span>
                        </div>
                        <div className="font-mono font-bold text-cyan-200 mt-0.5">
                          {telemetry.cpuCores ? `${telemetry.cpuCores} núcleos` : 'N/D'}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-[#040916] border border-cyan-500/20">
                        <div className="text-[10px] text-slate-400 flex items-center gap-1">
                          <HardDrive className="w-3 h-3 text-rose-300" />
                          <span>RAM Dispositivo</span>
                        </div>
                        <div className="font-mono font-bold text-rose-200 mt-0.5">
                          {telemetry.deviceMemoryGb ? `~${telemetry.deviceMemoryGb} GB` : 'N/D'}
                        </div>
                      </div>
                    </div>

                    <div className="p-2 rounded-xl bg-[#040916] border border-cyan-500/20 flex items-center justify-between text-[11px]">
                      <span className="text-slate-300">Heap JS da Aba</span>
                      <span className="font-mono text-cyan-300">
                        {telemetry.jsHeapUsedMb !== null && telemetry.jsHeapLimitMb !== null
                          ? `${telemetry.jsHeapUsedMb} / ${telemetry.jsHeapLimitMb} MB (${jsHeapPct}%)`
                          : 'N/D neste navegador'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        updatePanelOpen(false);
                        handleTriggerDailyRoutine();
                      }}
                      className="w-full py-2.5 px-3 rounded-xl bg-cyan-500/15 border border-cyan-400/50 text-cyan-200 text-xs font-bold flex items-center justify-center gap-2 hover:bg-cyan-500/25 cursor-pointer"
                    >
                      <Sun className="w-4 h-4" />
                      <span>Rotina Diária & Resumo do Dia</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setFocusMode(!focusMode);
                        setMood(!focusMode ? 'focus' : 'idle');
                        updatePanelOpen(false);
                      }}
                      className="w-full py-2.5 px-3 rounded-xl bg-rose-500/15 border border-rose-400/50 text-rose-200 text-xs font-bold flex items-center justify-center gap-2 hover:bg-rose-500/25 cursor-pointer"
                    >
                      <Focus className="w-4 h-4" />
                      <span>{focusMode ? 'Sair do Modo Foco' : 'Ativar Modo Foco'}</span>
                    </button>
                  </div>
                </div>
              )}

              {activeModule === 'agenda' && (
                <div className="space-y-4">
                  {upcomingAgenda && (
                    <div className="p-2.5 rounded-xl bg-cyan-500/15 border border-cyan-400/45 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-cyan-100 truncate">
                        {upcomingAgenda.badgeText}
                      </span>
                      <span className="font-mono text-[10px] text-cyan-300 shrink-0">
                        {upcomingAgenda.item.time}
                      </span>
                    </div>
                  )}

                  <div className="p-3 rounded-2xl bg-[#071126] border border-cyan-500/25 space-y-2">
                    <div className="text-[10px] font-mono uppercase tracking-widest text-cyan-300">
                      Novo Compromisso
                    </div>
                    <input
                      type="text"
                      value={newAgendaTitle}
                      onChange={(e) => setNewAgendaTitle(e.target.value)}
                      placeholder="Ex: Reunião de projeto"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#030815] border border-cyan-500/30 text-xs text-white focus:outline-none focus:border-cyan-400"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="date"
                        value={newAgendaDate}
                        onChange={(e) => setNewAgendaDate(e.target.value)}
                        className="px-2 py-1.5 rounded-lg bg-[#030815] border border-cyan-500/30 text-xs text-white"
                      />
                      <input
                        type="time"
                        value={newAgendaTime}
                        onChange={(e) => setNewAgendaTime(e.target.value)}
                        className="px-2 py-1.5 rounded-lg bg-[#030815] border border-cyan-500/30 text-xs text-white"
                      />
                    </div>
                    <input
                      type="text"
                      value={newAgendaNotes}
                      onChange={(e) => setNewAgendaNotes(e.target.value)}
                      placeholder="Notas (opcional)"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#030815] border border-cyan-500/30 text-xs text-white focus:outline-none focus:border-cyan-400"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newAgendaTitle.trim()) return;
                        const newItem: JarvisAgendaItem = {
                          id: `ag_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                          title: newAgendaTitle.trim(),
                          date: newAgendaDate || getMaputoNowParts().isoDate,
                          time: newAgendaTime || '09:00',
                          notes: newAgendaNotes.trim() || undefined,
                          completed: false,
                          createdAt: new Date().toISOString(),
                        };
                        const savedOk = commitAgendaUpdate((prev) => [...prev, newItem]);
                        if (!savedOk) {
                          speakAsSara('Não consegui guardar, tenta de novo.', voiceEnabled, {
                            level: 'short',
                            forceSpeak: true,
                          });
                          return;
                        }
                        setNewAgendaTitle('');
                        setNewAgendaNotes('');
                        const human = formatIsoDateToPtHuman(newItem.date, new Date());
                        onNotify(`Marcado: ${newItem.title}, ${human}, ${newItem.time}`);
                      }}
                      className="w-full py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer hover:bg-cyan-500/30"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Adicionar à Agenda</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[10px] font-mono uppercase tracking-widest text-slate-400">
                      Agenda ({agenda.length})
                    </div>
                    {agenda.length === 0 ? (
                      <p className="text-xs text-slate-400 py-3 text-center">
                        Agenda vazia. Pede por voz ou adiciona acima.
                      </p>
                    ) : (
                      sortAgendaItems(agenda).map((ag) => (
                        <div
                          key={ag.id}
                          className="p-2.5 rounded-xl bg-[#071126] border border-cyan-500/20 space-y-2"
                        >
                          {editingAgendaId === ag.id ? (
                            <div className="space-y-2">
                              <input
                                type="text"
                                value={editAgendaTitle}
                                onChange={(e) => setEditAgendaTitle(e.target.value)}
                                className="w-full px-2 py-1 rounded bg-[#030815] border border-cyan-400/50 text-xs text-white"
                              />
                              <div className="grid grid-cols-2 gap-1.5">
                                <input
                                  type="date"
                                  value={editAgendaDate}
                                  onChange={(e) => setEditAgendaDate(e.target.value)}
                                  className="px-2 py-1 rounded bg-[#030815] border border-cyan-500/30 text-xs text-white"
                                />
                                <input
                                  type="time"
                                  value={editAgendaTime}
                                  onChange={(e) => setEditAgendaTime(e.target.value)}
                                  className="px-2 py-1 rounded bg-[#030815] border border-cyan-500/30 text-xs text-white"
                                />
                              </div>
                              <input
                                type="text"
                                value={editAgendaNotes}
                                onChange={(e) => setEditAgendaNotes(e.target.value)}
                                placeholder="Notas"
                                className="w-full px-2 py-1 rounded bg-[#030815] border border-cyan-500/30 text-xs text-white"
                              />
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!editAgendaTitle.trim()) return;
                                    const ok = commitAgendaUpdate((prev) =>
                                      prev.map((x) =>
                                        x.id === ag.id
                                          ? {
                                              ...x,
                                              title: editAgendaTitle.trim(),
                                              date: editAgendaDate || x.date,
                                              time: editAgendaTime || x.time,
                                              notes: editAgendaNotes.trim() || undefined,
                                            }
                                          : x
                                      )
                                    );
                                    if (ok) {
                                      setEditingAgendaId(null);
                                      onNotify('Compromisso atualizado.');
                                    }
                                  }}
                                  className="flex-1 py-1 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-[11px] font-bold cursor-pointer"
                                >
                                  Guardar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingAgendaId(null)}
                                  className="px-2.5 py-1 rounded bg-[#040915] border border-slate-600 text-slate-300 text-[11px] cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  commitAgendaUpdate((prev) =>
                                    prev.map((x) =>
                                      x.id === ag.id ? { ...x, completed: !x.completed } : x
                                    )
                                  )
                                }
                                className="mt-0.5 text-cyan-300 hover:text-emerald-300 cursor-pointer shrink-0"
                                title={ag.completed ? 'Marcar pendente' : 'Concluir compromisso'}
                              >
                                {ag.completed ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <Circle className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <div className="flex-1 min-w-0">
                                <div
                                  className={`text-xs font-semibold truncate ${
                                    ag.completed ? 'line-through text-slate-500' : 'text-white'
                                  }`}
                                >
                                  {ag.title}
                                </div>
                                <div className="text-[10px] font-mono text-cyan-300">
                                  {formatIsoDateToPtHuman(ag.date, minuteNow)} • {ag.time}
                                </div>
                                {ag.notes && (
                                  <div className="text-[10px] text-slate-400 truncate mt-0.5">
                                    {ag.notes}
                                  </div>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingAgendaId(ag.id);
                                    setEditAgendaTitle(ag.title);
                                    setEditAgendaDate(ag.date);
                                    setEditAgendaTime(ag.time);
                                    setEditAgendaNotes(ag.notes || '');
                                  }}
                                  className="p-1 text-slate-400 hover:text-cyan-300 cursor-pointer"
                                  title="Editar compromisso"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    commitAgendaUpdate((prev) => prev.filter((x) => x.id !== ag.id));
                                    onNotify('Compromisso removido.');
                                  }}
                                  className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                                  title="Remover compromisso"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  <div className="p-3 rounded-2xl bg-[#071126] border border-rose-500/30 space-y-2">
                    <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-rose-300">
                      <AlarmClock className="w-3.5 h-3.5" />
                      <span>Alarmes & Despertador</span>
                    </div>
                    <div className="grid grid-cols-[90px_1fr] gap-2">
                      <input
                        type="time"
                        value={newAlarmTime}
                        onChange={(e) => setNewAlarmTime(e.target.value)}
                        className="px-2 py-1.5 rounded-lg bg-[#030815] border border-rose-500/30 text-xs text-white"
                      />
                      <input
                        type="text"
                        value={newAlarmLabel}
                        onChange={(e) => setNewAlarmLabel(e.target.value)}
                        placeholder="Etiqueta do alarme"
                        className="px-2.5 py-1.5 rounded-lg bg-[#030815] border border-rose-500/30 text-xs text-white"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const validHHmm = normalizeAlarmHHmm(newAlarmTime);
                        if (!validHHmm) {
                          onNotify('Não consegui criar, tenta de novo.');
                          return;
                        }
                        const item: JarvisAlarmItem = {
                          id: `al_${Date.now()}`,
                          time: validHHmm,
                          label: newAlarmLabel.trim() || 'Alarme SARA',
                          enabled: true,
                        };
                        const nextList = [item, ...alarms];
                        const ok = saveJarvisAlarms(nextList, session.userId, session.isGuest);
                        if (!ok) {
                          onNotify('Não consegui criar, tenta de novo.');
                          return;
                        }
                        setAlarms(nextList);
                        onNotify(`Alarme criado para ${validHHmm}`);
                      }}
                      className="w-full py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/50 text-rose-200 text-xs font-bold cursor-pointer"
                    >
                      Ativar Alarme
                    </button>
                    {alarms.map((al) => (
                      <div
                        key={al.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#040915] border border-rose-500/20 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setAlarms((prev) =>
                              prev.map((x) => (x.id === al.id ? { ...x, enabled: !x.enabled } : x))
                            )
                          }
                          className="flex items-center gap-2 text-left cursor-pointer"
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              al.enabled ? 'bg-emerald-400' : 'bg-slate-600'
                            }`}
                          />
                          <span className="font-mono font-bold text-cyan-200">{al.time}</span>
                          <span className="text-slate-300 truncate max-w-[110px]">{al.label}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setAlarms((prev) => prev.filter((x) => x.id !== al.id))}
                          className="text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeModule === 'musica' && (
                <div className="space-y-3">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const q = musicSearch.trim();
                      if (!q || isSearchingMusic) return;
                      setIsSearchingMusic(true);
                      const tr = await searchYouTubeTrack(q, 'music');
                      setIsSearchingMusic(false);
                      if (!tr || !tr.videoId) {
                        onNotify('Não consegui encontrar essa música no YouTube agora.');
                        return;
                      }
                      setPlaylist((prev) => [tr, ...prev.filter((x) => x.id !== tr.id)]);
                      setCurrentTrackIndex(0);
                      setMusicSearch('');
                      setStageContent({
                        id: `stg_music_${Date.now()}`,
                        kind: 'music',
                        title: tr.title,
                        track: tr,
                      });
                      updatePanelOpen(false);
                    }}
                    className="flex gap-1.5"
                  >
                    <input
                      type="text"
                      value={musicSearch}
                      onChange={(e) => setMusicSearch(e.target.value)}
                      placeholder="Pesquisar música real no YouTube..."
                      className="flex-1 px-2.5 py-2 rounded-xl bg-[#030815] border border-cyan-500/30 text-xs text-white focus:outline-none focus:border-cyan-400"
                    />
                    <button
                      type="submit"
                      disabled={isSearchingMusic || !musicSearch.trim()}
                      className="px-3 py-2 rounded-xl bg-cyan-500/25 border border-cyan-400/60 text-cyan-200 text-xs font-bold cursor-pointer disabled:opacity-45"
                    >
                      {isSearchingMusic ? '...' : 'Tocar'}
                    </button>
                  </form>

                  <div className="space-y-1.5">
                    {playlist.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-6">
                        Sem músicas na fila. Pede qualquer música por voz ou pesquisa acima.
                      </p>
                    ) : (
                      playlist.map((tr, idx) => (
                        <button
                          key={tr.id}
                          type="button"
                          onClick={() => {
                            handlePlayTrack(tr, idx);
                            updatePanelOpen(false);
                          }}
                          className={`w-full p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition cursor-pointer ${
                            stageContent?.kind === 'music' && stageContent.track.id === tr.id
                              ? 'bg-cyan-500/20 border-cyan-400 text-white'
                              : 'bg-[#071126] border-cyan-500/20 text-slate-300 hover:border-cyan-400/50'
                          }`}
                        >
                          <Music2 className="w-4 h-4 text-rose-400 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold truncate">{tr.title}</div>
                            <div className="text-[10px] text-cyan-300/80 truncate">
                              {tr.artist}
                              {tr.durationText ? ` • ${tr.durationText}` : ''}
                            </div>
                          </div>
                        </button>
                      ))
                    )}
                  </div>

                  {/* Secção Extra: Armazenamento Local (PC & Celular, Offline) */}
                  <div className="pt-2 border-t border-cyan-500/20 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-300">
                        Armazenamento Local ({localFiles.length})
                      </span>
                      {localHasPermission && (
                        <button
                          type="button"
                          onClick={() => {
                            void revokeLocalStorageAccess(session.userId);
                            setLocalHasPermission(false);
                            setLocalNeedsReconnect(false);
                            setLocalFiles([]);
                            onNotify('Permissão local revogada.');
                          }}
                          className="text-[10px] text-rose-300 hover:text-rose-200 cursor-pointer"
                        >
                          Revogar
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const input = localMusicFolderInputRef.current;
                        const supportsFolder =
                          typeof document !== 'undefined' &&
                          ('webkitdirectory' in document.createElement('input'));
                        if (input && supportsFolder) {
                          input.click();
                        } else if (localMusicInputRef.current) {
                          onNotify('O teu navegador não suporta seletor de pasta — seleciona várias músicas de uma vez.');
                          localMusicInputRef.current.click();
                        }
                      }}
                      className="w-full py-2.5 px-3 rounded-xl bg-emerald-500/25 border border-emerald-400/70 text-emerald-50 text-xs font-bold flex items-center justify-center gap-2 hover:bg-emerald-500/35 transition cursor-pointer"
                    >
                      <FolderOpen className="w-4 h-4" />
                      <span>Importar pasta de músicas</span>
                    </button>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void grantLocalPermissionInternal('music');
                        }}
                        className="py-2 px-2 rounded-xl bg-emerald-500/15 border border-emerald-400/45 text-emerald-100 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Music2 className="w-3.5 h-3.5" />
                        <span>Músicas</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void grantLocalPermissionInternal('video');
                        }}
                        className="py-2 px-2 rounded-xl bg-cyan-500/20 border border-cyan-400/50 text-cyan-100 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Film className="w-3.5 h-3.5" />
                        <span>Vídeos</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void grantLocalPermissionInternal('image');
                        }}
                        className="py-2 px-2 rounded-xl bg-purple-500/20 border border-purple-400/50 text-purple-100 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Imagens</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void grantLocalPermissionInternal('document');
                        }}
                        className="py-2 px-2 rounded-xl bg-amber-500/20 border border-amber-400/45 text-amber-100 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Documentos</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void grantLocalPermissionInternal('all');
                        }}
                        className="py-2 px-2 rounded-xl bg-[#071126] border border-cyan-500/40 text-cyan-100 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>Todos</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          filterLocalLibraryCommandInternal({ filter: 'all' });
                          updatePanelOpen(false);
                        }}
                        className="py-2 px-2 rounded-xl bg-[#040a16] border border-slate-500/40 text-slate-200 text-[11px] font-semibold cursor-pointer"
                      >
                        Biblioteca ({localFiles.length})
                      </button>
                    </div>

                    {/* Lista visível das músicas importadas localmente (IndexedDB) */}
                    {(() => {
                      const importedSongs = localFiles.filter(
                        (f) => f.kind === 'music' || f.kind === 'audio'
                      );
                      if (importedSongs.length === 0) return null;
                      return (
                        <div className="pt-2 space-y-1 max-h-52 overflow-y-auto sara-scroll">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-300">
                            Músicas importadas ({importedSongs.length})
                          </div>
                          {importedSongs.map((song) => (
                            <button
                              key={song.id}
                              type="button"
                              onClick={() => {
                                void openLocalFileOnStage(song, importedSongs);
                                updatePanelOpen(false);
                              }}
                              className="w-full p-2 rounded-xl bg-[#071126] border border-emerald-500/25 hover:border-emerald-400 text-left flex items-center gap-2 transition cursor-pointer"
                            >
                              <Music2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-semibold text-white truncate">
                                  {song.name.replace(/\.[^.]+$/, '')}
                                </div>
                                <div className="text-[9.5px] text-slate-400 truncate">
                                  {song.folderPath || 'Músicas'} • {song.extension.toUpperCase()}
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

              {activeModule === 'documentos' && (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => {
                      updatePanelOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full py-3 rounded-2xl bg-gradient-to-r from-cyan-500/20 to-rose-500/20 border border-dashed border-cyan-400/60 text-xs font-bold text-cyan-200 flex items-center justify-center gap-2 hover:bg-cyan-500/25 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Carregar PDF, Imagem ou Texto</span>
                  </button>

                  {documents.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-4">
                      Carrega qualquer PDF, contrato, fatura ou imagem para análise instantânea.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {documents.map((doc) => (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => {
                            setActiveDoc(doc);
                            setStageContent({
                              id: `stg_doc_open_${doc.id}`,
                              kind: 'document',
                              title: doc.name,
                              docId: doc.id,
                              mimeType: doc.mimeType,
                              summary:
                                doc.summary ||
                                'Documento pronto para consulta. Faz qualquer pergunta abaixo.',
                              keyPoints: doc.keyPoints || [],
                              extractedData: doc.extractedData || [],
                              previewUrl: doc.previewBlobUrl,
                              rawText: doc.textContent,
                            });
                            updatePanelOpen(false);
                          }}
                          className="w-full p-2.5 rounded-xl bg-[#071126] border border-cyan-500/25 hover:border-cyan-400 text-left transition cursor-pointer"
                        >
                          <div className="text-xs font-bold text-white truncate">{doc.name}</div>
                          <div className="text-[10px] text-cyan-300/75 mt-0.5 truncate">
                            {doc.summary ? doc.summary.slice(0, 75) + '...' : 'Pronto para análise'}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Documentos Locais do Dispositivo (Offline) */}
                  <div className="pt-2 border-t border-cyan-500/20 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-cyan-300">
                        Documentos do Dispositivo
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          filterLocalLibraryCommandInternal({ filter: 'documents' });
                          updatePanelOpen(false);
                        }}
                        className="text-[10px] text-cyan-300 hover:text-white cursor-pointer"
                      >
                        Ver todos
                      </button>
                    </div>
                    {!localHasPermission ? (
                      <button
                        type="button"
                        onClick={() => {
                          void grantLocalPermissionInternal('document');
                          updatePanelOpen(false);
                        }}
                        className="w-full py-2 rounded-xl bg-cyan-500/15 border border-cyan-400/45 text-cyan-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>Permitir Acesso a Docs Locais</span>
                      </button>
                    ) : (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto sara-scroll">
                        {localFiles
                          .filter((f) => f.kind === 'document')
                          .slice(0, 12)
                          .map((lf) => (
                            <button
                              key={lf.id}
                              type="button"
                              onClick={() => {
                                void openLocalFileOnStage(lf);
                                updatePanelOpen(false);
                              }}
                              className="w-full p-2 rounded-xl bg-[#040915] border border-cyan-500/20 hover:border-cyan-400 text-left transition cursor-pointer"
                            >
                              <div className="text-xs font-semibold text-white truncate">{lf.name}</div>
                              <div className="text-[10px] text-slate-400 truncate">
                                .{lf.extension} • {lf.folderPath}
                              </div>
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeModule === 'tarefas' && (
                <div className="space-y-3">
                  <div className="p-3 rounded-2xl bg-[#071126] border border-cyan-500/25 space-y-2">
                    <input
                      type="text"
                      value={newTaskTitle}
                      onChange={(e) => setNewTaskTitle(e.target.value)}
                      placeholder="Nova tarefa..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#030815] border border-cyan-500/30 text-xs text-white focus:outline-none focus:border-cyan-400"
                    />
                    <div className="flex gap-2">
                      <select
                        value={newTaskPriority}
                        onChange={(e) => setNewTaskPriority(e.target.value as any)}
                        className="px-2 py-1.5 rounded-lg bg-[#030815] border border-cyan-500/30 text-xs text-cyan-200"
                      >
                        <option value="alta">Alta</option>
                        <option value="media">Média</option>
                        <option value="baixa">Baixa</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          if (!newTaskTitle.trim()) return;
                          setTasks((prev) => [
                            {
                              id: `tsk_${Date.now()}`,
                              title: newTaskTitle.trim(),
                              priority: newTaskPriority,
                              done: false,
                              createdAt: new Date().toISOString(),
                            },
                            ...prev,
                          ]);
                          setNewTaskTitle('');
                        }}
                        className="flex-1 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-bold cursor-pointer"
                      >
                        Adicionar
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {tasks.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-4">
                        Sem tarefas pendentes.
                      </p>
                    ) : (
                      tasks.map((t) => (
                        <div
                          key={t.id}
                          className="p-2.5 rounded-xl bg-[#071126] border border-cyan-500/20 flex items-center justify-between gap-2"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setTasks((prev) =>
                                prev.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x))
                              )
                            }
                            className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
                          >
                            {t.done ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            ) : (
                              <Circle className="w-4 h-4 text-cyan-400 shrink-0" />
                            )}
                            <span
                              className={`text-xs truncate ${
                                t.done ? 'line-through text-slate-500' : 'text-white'
                              }`}
                            >
                              {t.title}
                            </span>
                          </button>
                          <span
                            className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded ${
                              t.priority === 'alta'
                                ? 'bg-rose-500/20 text-rose-300'
                                : t.priority === 'media'
                                ? 'bg-cyan-500/20 text-cyan-300'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {t.priority}
                          </span>
                          <button
                            type="button"
                            onClick={() => setTasks((prev) => prev.filter((x) => x.id !== t.id))}
                            className="text-slate-500 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeBottomTab === 'mapa' ? (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <ModuleErrorBoundary moduleName="o Mapa Radar">
            <React.Suspense
              fallback={
                <div className="flex-1 flex items-center justify-center bg-[#040916] text-cyan-300 text-xs font-mono gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  A carregar mapa...
                </div>
              }
            >
              <LazyRadarMapPanel
                session={session}
                appearOnMap={appearOnMap}
                ghostMode={ghostMode}
                myCoords={myCoords}
                devices={devices}
                incomingPending={incomingPending}
                outgoingGrants={outgoingGrants}
                sharedPeers={sharedPeers}
                isListening={isListening}
                isSaraSpeaking={isSaraSpeaking}
                onToggleMic={onToggleMic}
                onToggleAppearOnMap={() => onToggleAppearOnMap?.()}
                onActivateGhostMode={() => onActivateGhostMode?.()}
                onStopSharingAll={() => onStopSharingAll?.()}
                onUpdateMyCoords={(c) => onUpdateMyCoords?.(c)}
                onNotify={onNotify}
                onClose={() => onChangeBottomTab?.('assistente')}
                radarControlRef={radarControlRef}
              />
            </React.Suspense>
          </ModuleErrorBoundary>
        </div>
      ) : activeBottomTab === 'perfil' && bgSettings ? (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <ModuleErrorBoundary moduleName="o Perfil">
            <React.Suspense
              fallback={
                <div className="flex-1 flex items-center justify-center bg-[#040916] text-cyan-300 text-xs font-mono gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  A carregar perfil...
                </div>
              }
            >
              <LazyProfileAndFindPhonePanel
                session={session}
                initialTab={profileSubTab}
                devices={devices}
                bgSettings={bgSettings}
                reminders={reminders}
                notificationPermission={notificationPermission}
                onUpdateBgSettings={(patch) => onUpdateBgSettings?.(patch)}
                onPermitBackground={async () => {
                  if (onPermitBackground) await onPermitBackground();
                }}
                onStopBackground={async () => {
                  if (onStopBackground) await onStopBackground();
                }}
                onRefreshDeviceNow={async () => {
                  if (onRefreshDeviceNow) await onRefreshDeviceNow();
                }}
                onDeleteReminder={(id) => onDeleteReminder?.(id)}
                onNotify={onNotify}
                onClose={() => onChangeBottomTab?.('assistente')}
              />
            </React.Suspense>
          </ModuleErrorBoundary>
        </div>
      ) : (
        <>
          {/* Abas em Telemóvel (< lg) */}
          {!focusMode && (
            <nav className="lg:hidden grid grid-cols-3 bg-[#050C1D] border-b border-cyan-500/25 shrink-0">
              <button
                type="button"
                onClick={() => setMobileSection('stage')}
                className={`py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
                  mobileSection === 'stage'
                    ? 'border-[#00E5FF] text-cyan-300 bg-[#08152E]'
                    : 'border-transparent text-slate-400'
                }`}
              >
                Holograma 3D
              </button>
              <button
                type="button"
                onClick={() => setMobileSection('hud')}
                className={`py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
                  mobileSection === 'hud'
                    ? 'border-[#FF2A4B] text-rose-300 bg-[#08152E]'
                    : 'border-transparent text-slate-400'
                }`}
              >
                Telemetria & Clima
              </button>
              <button
                type="button"
                onClick={() => setMobileSection('log')}
                className={`py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
                  mobileSection === 'log'
                    ? 'border-[#00E5FF] text-cyan-300 bg-[#08152E]'
                    : 'border-transparent text-slate-400'
                }`}
              >
                Log & Rede
              </button>
            </nav>
          )}

          {/* GRADE PRINCIPAL STARK HUD: 3 COLUNAS DENSAS E VIVAS (SEM ABAS DE MÓDULOS EXPOSTAS) */}
          <div
            className={`flex-1 min-h-0 flex flex-col ${
              focusMode
                ? 'lg:flex'
                : 'lg:grid lg:grid-cols-[305px_1fr_335px] xl:grid-cols-[315px_1fr_370px]'
            } overflow-hidden`}
          >
        {/* =======================================================
            COLUNA ESQUERDA: NÚCLEO + DIAGNÓSTICO + CLIMA + TAREFAS + CALENDÁRIO + MOÇAMBIQUE AO VIVO
           ======================================================= */}
        {!focusMode && (
          <aside
            className={`h-full min-h-0 bg-[#040916] border-r border-cyan-500/25 flex-col overflow-y-auto sara-scroll p-2.5 space-y-2.5 ${
              mobileSection === 'hud' ? 'flex flex-1' : 'hidden lg:flex'
            }`}
          >
            {/* 1. NÚCLEO SISTEMA (3 anéis circulares SVG memoizados para evitar re-render da página toda) */}
            <SystemCoreGaugesCard
              isThinking={isThinking}
              isSaraSpeaking={isSaraSpeaking}
              isListening={isListening}
              jsHeapPct={jsHeapPct}
              isPaused={!isTelemetryTickActive}
            />

            {/* 2. DIAGNÓSTICO + GRÁFICO SPARKLINE CHART.JS AO VIVO */}
            <div className="p-2.5 rounded-2xl bg-[#071125]/90 border border-cyan-500/25 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest">
                <span className="text-cyan-300 font-bold flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-[#FF2A4B]" />
                  DIAGNÓSTICO
                </span>
                <span className={telemetry.online ? 'text-emerald-300' : 'text-rose-400'}>
                  {telemetry.online ? 'Rede ESTÁVEL' : 'OFFLINE'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
                <div className="px-2 py-1 rounded-lg bg-[#030814] border border-cyan-500/15">
                  <div className="text-[9px] text-slate-400">DOWNLINK</div>
                  <div className="text-cyan-200 font-bold tabular-nums">
                    {telemetry.downlinkMbps !== null ? `${telemetry.downlinkMbps} Mbps` : '10+ Mbps'}
                  </div>
                </div>
                <div className="px-2 py-1 rounded-lg bg-[#030814] border border-cyan-500/15">
                  <div className="text-[9px] text-slate-400">SEGURANÇA</div>
                  <div className="text-emerald-300 font-bold flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3" />
                    <span>ATIVO</span>
                  </div>
                </div>
                <div className="px-2 py-1 rounded-lg bg-[#030814] border border-cyan-500/15">
                  <div className="text-[9px] text-slate-400">LATÊNCIA</div>
                  <div className="text-rose-300 font-bold tabular-nums">
                    {telemetry.rttMs !== null ? `${telemetry.rttMs} ms` : '24 ms'}
                  </div>
                </div>
              </div>
              <div className="h-12 w-full pt-0.5">
                <canvas ref={diagChartCanvasRef} className="w-full h-full" />
              </div>
            </div>

            {/* 3. CLIMA AO VIVO REAL (INHAMBANE OPEN-METEO + UV + PREVISÃO 3H) */}
            <div className="p-2.5 rounded-2xl bg-[#071125]/90 border border-cyan-500/25 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-cyan-300 flex items-center gap-1">
                    <CloudSun className="w-3.5 h-3.5" />
                    <span>CLIMA AO VIVO</span>
                  </div>
                  <div className="text-[11px] font-bold text-white truncate max-w-[220px]">
                    {weather.city}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshWeatherNow(true)}
                  disabled={isRefreshingWeather}
                  className="p-1 rounded-lg bg-[#030814] border border-cyan-500/25 text-cyan-300 hover:text-white cursor-pointer disabled:opacity-50"
                  title="Atualizar clima real"
                >
                  <RefreshCw className={`w-3 h-3 ${isRefreshingWeather ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {weather.loadedFromApi && weather.tempC !== null ? (
                <>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-black text-cyan-200 tabular-nums">
                          {weather.tempC}°C
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Sens. {weather.feelsLikeC ?? weather.tempC}°C
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-200">{weather.condition}</div>
                    </div>
                    <div className="text-right text-[10px] font-mono text-slate-300 space-y-0.5">
                      <div>
                        HUM <span className="text-cyan-300">{weather.humidityPct ?? '--'}%</span>
                      </div>
                      <div>
                        VENTO{' '}
                        <span className="text-cyan-300">
                          {weather.windKmh ?? '--'}km/h {weather.windDirectionLabel || ''}
                        </span>
                      </div>
                      <div>
                        UV{' '}
                        <span className="text-rose-300 font-bold">
                          {weather.uvIndex !== null ? weather.uvIndex : '--'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {weather.hourlyForecast && weather.hourlyForecast.length > 0 && (
                    <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-cyan-500/15">
                      {weather.hourlyForecast.map((hf) => (
                        <div
                          key={hf.time}
                          className="px-1.5 py-1 rounded-lg bg-[#030814] border border-cyan-500/15 text-center"
                        >
                          <div className="text-[9px] font-mono text-slate-400">{hf.time}</div>
                          <div className="text-[11px] font-bold text-cyan-200 tabular-nums">
                            {hf.tempC}°C
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-[11px] text-slate-300">
                  {weather.errorMsg || 'Clima disponível sob pedido. Clica em atualizar se precisares.'}
                </div>
              )}
            </div>

            {/* 4. BARRA COMPACTA: BATERIA • INTERNET • HORA • DATA */}
            <div className="px-2.5 py-2 rounded-xl bg-[#071125]/90 border border-cyan-500/20 grid grid-cols-2 gap-1.5 text-[10px] font-mono">
              <div className="flex items-center gap-1.5 text-emerald-300">
                {telemetry.batteryCharging ? (
                  <BatteryCharging className="w-3.5 h-3.5" />
                ) : (
                  <BatteryMedium className="w-3.5 h-3.5 text-cyan-300" />
                )}
                <span>
                  BAT {telemetry.batteryPct !== null ? `${telemetry.batteryPct}%` : 'AC/LINE'}
                </span>
              </div>
              <div className="flex items-center justify-end gap-1.5 text-cyan-200">
                {telemetry.online ? (
                  <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5 text-rose-400" />
                )}
                <span>{telemetry.online ? telemetry.networkType || 'ONLINE' : 'OFFLINE'}</span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-300">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                <LiveHudClock isPaused={!isAssistenteVisible || effectivePaused} />
              </div>
              <div className="flex items-center justify-end gap-1.5 text-slate-400">
                <Calendar className="w-3 h-3 text-rose-400" />
                <span className="truncate">{todayFormatted}</span>
              </div>
            </div>

            {/* 5. TAREFAS PRIORITÁRIAS (REAIS) */}
            <div className="p-2.5 rounded-2xl bg-[#071125]/90 border border-cyan-500/25 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest">
                <span className="text-cyan-300 font-bold flex items-center gap-1.5">
                  <CheckSquare className="w-3.5 h-3.5" />
                  TAREFAS PRIORITÁRIAS
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModule('tarefas');
                    updatePanelOpen(true);
                  }}
                  className="text-[10px] text-rose-300 hover:text-white cursor-pointer"
                >
                  + Gerir
                </button>
              </div>
              {tasks.length === 0 ? (
                <div className="text-[11px] text-slate-400 py-1">
                  Sem tarefas ativas. Pede por voz ou abre{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModule('tarefas');
                      updatePanelOpen(true);
                    }}
                    className="text-cyan-300 underline cursor-pointer"
                  >
                    Tarefas
                  </button>
                  .
                </div>
              ) : (
                <div className="space-y-1">
                  {tasks.slice(0, 4).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        setTasks((prev) =>
                          prev.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x))
                        )
                      }
                      className="w-full px-2 py-1 rounded-lg bg-[#030814] border border-cyan-500/15 hover:border-cyan-400/50 flex items-center gap-2 text-left text-[11px] cursor-pointer"
                    >
                      {t.done ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <Circle className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      )}
                      <span
                        className={`truncate flex-1 ${
                          t.done ? 'line-through text-slate-500' : 'text-slate-200'
                        }`}
                      >
                        {t.title}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 6. CALENDÁRIO DO MÊS + AGENDA DE HOJE */}
            <div className="p-2.5 rounded-2xl bg-[#071125]/90 border border-cyan-500/25 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest">
                <span className="text-cyan-300 font-bold flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" />
                  {nowMaputo.monthFull} {nowMaputo.year}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModule('agenda');
                    updatePanelOpen(true);
                  }}
                  className="text-[10px] text-cyan-300 hover:text-white cursor-pointer"
                >
                  Agenda ({agenda.length})
                </button>
              </div>
              {upcomingAgenda && (
                <div className="px-2 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/40 text-[10px] font-mono text-cyan-200 truncate">
                  {upcomingAgenda.badgeText}
                </div>
              )}
              <div className="grid grid-cols-7 gap-0.5 text-center text-[9px] font-mono">
                {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
                  <div key={i} className="text-slate-500 pb-0.5">
                    {d}
                  </div>
                ))}
                {calendarCells.map((day, idx) => {
                  const isToday = day === nowMaputo.day;
                  return (
                    <div
                      key={idx}
                      className={`py-0.5 rounded ${
                        day === null
                          ? ''
                          : isToday
                          ? 'bg-[#00E5FF] text-[#020612] font-black shadow-[0_0_8px_rgba(0,229,255,0.6)]'
                          : 'text-slate-300'
                      }`}
                    >
                      {day ?? ''}
                    </div>
                  );
                })}
              </div>
              {todayAgendaItems.length > 0 && (
                <div className="pt-1 border-t border-cyan-500/15 space-y-1">
                  {todayAgendaItems.map((ag) => (
                    <div
                      key={ag.id}
                      className="text-[10px] flex items-center justify-between gap-2 text-cyan-200 bg-[#030814] px-2 py-1 rounded"
                    >
                      <span className="truncate">{ag.title}</span>
                      <span className="font-mono text-rose-300 shrink-0">{ag.time}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 7. NOTÍCIAS RÁPIDAS + COTAÇÃO MZN REAL + FRASE DO DIA */}
            <div className="p-2.5 rounded-2xl bg-[#071125]/90 border border-cyan-500/25 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest">
                <span className="text-cyan-300 font-bold flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-[#00E5FF]" />
                  MOÇAMBIQUE AO VIVO
                </span>
                <button
                  type="button"
                  onClick={() => void refreshHudFeedNow(true)}
                  className="text-slate-400 hover:text-cyan-300 cursor-pointer"
                  title="Atualizar cotação e notícias"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
              </div>

              {/* Cotação Metical (MZN) */}
              <div className="grid grid-cols-3 gap-1 text-center font-mono text-[10px]">
                <div className="px-1.5 py-1 rounded-lg bg-[#030814] border border-cyan-500/15">
                  <div className="text-[8px] text-slate-400">1 USD</div>
                  <div className="text-cyan-200 font-bold tabular-nums">
                    {hudFeed.fx?.mznPerUsd ? `${hudFeed.fx.mznPerUsd} MT` : '--'}
                  </div>
                </div>
                <div className="px-1.5 py-1 rounded-lg bg-[#030814] border border-cyan-500/15">
                  <div className="text-[8px] text-slate-400">1 EUR</div>
                  <div className="text-cyan-200 font-bold tabular-nums">
                    {hudFeed.fx?.mznPerEur ? `${hudFeed.fx.mznPerEur} MT` : '--'}
                  </div>
                </div>
                <div className="px-1.5 py-1 rounded-lg bg-[#030814] border border-cyan-500/15">
                  <div className="text-[8px] text-slate-400">1 ZAR</div>
                  <div className="text-rose-300 font-bold tabular-nums">
                    {hudFeed.fx?.mznPerZar ? `${hudFeed.fx.mznPerZar} MT` : '--'}
                  </div>
                </div>
              </div>

              {/* Notícia 1 linha RSS real */}
              <div className="px-2 py-1.5 rounded-lg bg-[#030814] border border-cyan-500/15 flex items-center gap-1.5 text-[10px]">
                <Newspaper className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                {activeHeadline ? (
                  <button
                    type="button"
                    onClick={() =>
                      void sendJarvisPrompt(`Resume esta notícia: ${activeHeadline}`, 'text')
                    }
                    className="truncate text-left text-slate-200 hover:text-cyan-200 flex-1 cursor-pointer"
                    title={activeHeadline}
                  >
                    {activeHeadline}
                  </button>
                ) : (
                  <span className="truncate text-slate-400">
                    Feed RSS Moçambique pronto quando online.
                  </span>
                )}
                {hudFeed.news.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setNewsIndex((i) => i + 1)}
                    className="text-cyan-400 hover:text-white shrink-0 cursor-pointer"
                    title="Próxima manchete"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Frase do Dia */}
              <div className="text-[10px] italic text-cyan-200/80 border-l-2 border-[#FF2A4B]/70 pl-2">
                “{DAILY_QUOTES[quoteIndex]}”
              </div>
            </div>
          </aside>
        )}

        {/* =======================================================
            CENTRO DO PALCO: HOLOGRAMA 3D STARK + TELEMETRIA HUD + PREVIEW DINÂMICO
           ======================================================= */}
        <section
          className={`h-full min-h-0 flex flex-col relative overflow-hidden bg-[radial-gradient(circle_at_50%_38%,rgba(0,229,255,0.12),rgba(4,9,22,0.98)_65%,#02050D)] ${
            focusMode || mobileSection === 'stage' ? 'flex flex-1' : 'hidden lg:flex'
          }`}
        >
          {/* Cantoneiras Stark azul elétrico + vermelho */}
          <div className="pointer-events-none absolute top-2 left-2 w-6 h-6 border-t-2 border-l-2 border-[#00E5FF] z-20" />
          <div className="pointer-events-none absolute top-2 right-2 w-6 h-6 border-t-2 border-r-2 border-[#FF2A4B] z-20" />
          <div className="pointer-events-none absolute bottom-16 left-2 w-5 h-5 border-b-2 border-l-2 border-[#FF2A4B] z-20" />
          <div className="pointer-events-none absolute bottom-16 right-2 w-5 h-5 border-b-2 border-r-2 border-[#00E5FF] z-20" />

          {/* Barra superior HUD do Palco Central */}
          <div className="px-4 py-2 border-b border-cyan-500/20 bg-[#040A17]/90 flex flex-wrap items-center justify-between gap-2 shrink-0 z-10">
            <div className="flex items-center gap-2.5 text-[10px] sm:text-[11px] font-mono">
              <span className="text-cyan-300 font-bold tracking-wider">IDENT: SARA v3.7.1</span>
              <span className="text-slate-600 hidden md:inline">|</span>
              <span className="text-slate-300 hidden md:inline">CLASSE: ASSISTENTE PESSOAL</span>
              <span className="text-slate-600 hidden xl:inline">|</span>
              <span className="text-emerald-300 hidden xl:inline">
                SINAL {telemetry.online ? '98%' : 'OFF'} • SYNC: ESTÁVEL
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              {isVigiaMode && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/45 text-[10px] font-mono font-bold text-emerald-300">
                  SARA em Vigia - 0 KB/min
                </span>
              )}
              <span
                className={`flex items-center gap-1 text-[10px] font-mono ${
                  weather.loadedFromApi ? 'text-rose-300' : 'text-slate-400'
                }`}
              >
                <CloudSun className="w-3.5 h-3.5" />
                {shortCityName}{' '}
                {weather.loadedFromApi && weather.tempC !== null ? `${weather.tempC}°C` : '--'}
              </span>

              <canvas
                ref={spectrumCanvasRef}
                width={112}
                height={18}
                className="w-24 h-4.5 rounded"
              />

              <button
                type="button"
                onClick={onToggleMic}
                className={`p-1.5 rounded-lg border text-[10px] font-mono font-bold flex items-center justify-center cursor-pointer transition ${
                  isListening
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                    : 'bg-[#071126] border-cyan-500/30 text-slate-400 hover:text-cyan-300 hover:border-cyan-400'
                }`}
                title={
                  isListening
                    ? 'Microfone ativo no canto (clica para desligar)'
                    : isMicAllowedSaved
                    ? 'Microfone em espera — clica para ligar'
                    : 'Ligar microfone'
                }
                aria-label="Alternar microfone"
              >
                {isListening ? <Mic className="w-3 h-3" /> : <MicOff className="w-3 h-3" />}
              </button>

              {(isThinking || isSaraSpeaking || readingStatus.active || effectivePaused || hasPausedSaraSpeech()) && (
                <button
                  type="button"
                  onClick={() => {
                    if (effectivePaused || readingStatus.paused || hasPausedSaraSpeech()) {
                      if (onResumeStudio) {
                        void onResumeStudio();
                      } else {
                        resumePausedSaraSpeech();
                      }
                    } else if (onPauseStudio) {
                      onPauseStudio(false);
                    } else {
                      pauseSaraSpeech();
                    }
                  }}
                  className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer transition ${
                    effectivePaused || readingStatus.paused || hasPausedSaraSpeech()
                      ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200 hover:bg-emerald-500/30'
                      : 'bg-amber-500/15 border-amber-400/50 text-amber-200 hover:bg-amber-500/25'
                  }`}
                  title={
                    effectivePaused || readingStatus.paused || hasPausedSaraSpeech()
                      ? 'Continuar de onde parou'
                      : 'Pausar fala ou geração atual'
                  }
                >
                  {effectivePaused || readingStatus.paused || hasPausedSaraSpeech() ? (
                    <>
                      <Play className="w-3 h-3" />
                      <span>Continuar</span>
                    </>
                  ) : (
                    <>
                      <Pause className="w-3 h-3" />
                      <span>Pausar</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const next = !focusMode;
                  setFocusMode(next);
                  setMood(next ? 'focus' : 'idle');
                }}
                className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer ${
                  focusMode
                    ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                    : 'bg-[#071126] border-cyan-500/30 text-cyan-300 hover:border-cyan-400'
                }`}
                title={focusMode ? 'Mostrar colunas laterais HUD' : 'Modo Foco no palco central'}
              >
                {focusMode ? <EyeOff className="w-3 h-3" /> : <Focus className="w-3 h-3" />}
                <span className="hidden sm:inline">{focusMode ? 'Sair Foco' : 'Foco'}</span>
              </button>
            </div>
          </div>

          {effectivePaused && (
            <div className="mx-3 mt-2 px-3 py-2 rounded-xl bg-amber-950/85 border border-amber-400/60 flex items-center justify-between gap-2 z-20 shrink-0">
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-amber-200">
                <Pause className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>⏸️ PAUSADO - à espera</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (onResumeStudio) {
                    void onResumeStudio();
                  } else {
                    resumePausedSaraSpeech();
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-emerald-500/25 border border-emerald-400/60 text-[11px] font-bold text-emerald-100 hover:bg-emerald-500/35 flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>Continuar</span>
              </button>
            </div>
          )}

          {/* Palco Principal Dinâmico */}
          <div className="flex-1 min-h-0 p-2.5 sm:p-3 overflow-hidden relative flex flex-col">
            {!stageContent ? (
              <div className="flex-1 min-h-0 flex flex-col items-center justify-between relative">
                {/* Colchetes de telemetria flutuantes nas laterais do holograma */}
                <div className="hidden xl:flex pointer-events-none absolute left-4 top-6 flex-col gap-1 text-[9px] font-mono text-cyan-300/75">
                  <span>// BIOMETRIA VOCAL: CALIBRADA</span>
                  <span>// {isVigiaMode ? 'SARA EM VIGIA - 0 KB/MIN' : 'ESTADO: UNIVERSAL · ATIVO'}</span>
                  <span>// MODO: {effectiveMood.toUpperCase()}</span>
                </div>
                <div className="hidden xl:flex pointer-events-none absolute right-4 top-6 flex-col items-end gap-1 text-[9px] font-mono text-rose-300/75">
                  <span>CORE MATRIX :: STARK_OS</span>
                  <span>ORBITALS: 3 ANÉIS ATIVOS</span>
                  <span>MEMÓRIA: {memory.facts.length} REGISTOS</span>
                </div>

                {/* CARDS FLUTUANTES TRANSPARENTES DE 2.º PLANO AO LADO DO HOLOGRAMA (NUNCA SOBRE A CABEÇA) */}
                {(isThinking ||
                  liveBuild?.isBuilding ||
                  completedBackgroundBuild ||
                  readingStatus.active ||
                  nextEnabledAlarm) && (
                  <div className="hidden sm:flex flex-col gap-2 absolute top-14 right-3 z-20 w-[228px] pointer-events-auto">

                    {liveBuild?.isBuilding && (
                      <div
                        className={`p-2.5 rounded-2xl bg-[#040B1A]/78 ${
                          smartPerf.allowBlur ? 'backdrop-blur-md' : ''
                        } border border-cyan-400/45 shadow-[0_0_22px_rgba(0,229,255,0.2)] space-y-1.5`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-cyan-300 font-bold flex items-center gap-1.5">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            ESTÚDIO SARA • 2.º PLANO
                          </span>
                          <span className="text-white font-bold tabular-nums">{builderProgressPct}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#091529] overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#00E5FF] to-[#FF2A4B] transition-all duration-500"
                            style={{ width: `${builderProgressPct}%` }}
                          />
                        </div>
                        <div className="text-[10px] text-slate-200 truncate">
                          {liveBuild.currentStepLabel ||
                            liveBuild.activeFile ||
                            `A construir ${activeBuilderProjectName || 'projeto'}...`}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="text-[9px] font-mono text-slate-400 tabular-nums">
                            {formatMiniMmSs(liveBuild.elapsedSeconds)} • {liveBuild.createdFiles.length} fich.
                          </span>
                          <button
                            type="button"
                            onClick={() => onSwitchMode('builder')}
                            className="px-2 py-0.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-[10px] font-bold text-cyan-200 hover:bg-cyan-500/30 cursor-pointer flex items-center gap-1"
                          >
                            <span>Abrir</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {!liveBuild?.isBuilding && completedBackgroundBuild && (
                      <div
                        className={`p-2.5 rounded-2xl bg-[#040B1A]/82 ${
                          smartPerf.allowBlur ? 'backdrop-blur-md' : ''
                        } border border-emerald-400/55 shadow-[0_0_22px_rgba(16,185,129,0.22)] space-y-1.5`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-emerald-300 font-bold flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            ESTÚDIO CONCLUÍDO
                          </span>
                          {onDismissCompletedBuild && (
                            <button
                              type="button"
                              onClick={onDismissCompletedBuild}
                              className="text-slate-400 hover:text-white cursor-pointer"
                              title="Fechar aviso"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <div className="text-[11px] font-semibold text-white truncate">
                          {completedBackgroundBuild.projectName}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[9px] font-mono text-slate-300">
                            {completedBackgroundBuild.filesCount} fich. •{' '}
                            {formatMiniMmSs(completedBackgroundBuild.elapsedSeconds)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onDismissCompletedBuild?.();
                              onSwitchMode('builder');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500/25 border border-emerald-400/60 text-[10px] font-bold text-emerald-100 hover:bg-emerald-500/35 cursor-pointer"
                          >
                            Ver no Estúdio
                          </button>
                        </div>
                      </div>
                    )}

                    {readingStatus.active && (
                      <div
                        className={`p-2.5 rounded-2xl bg-[#040B1A]/78 ${
                          smartPerf.allowBlur ? 'backdrop-blur-md' : ''
                        } border border-cyan-400/40 space-y-1.5`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-cyan-300 font-bold flex items-center gap-1">
                            <BookOpen className="w-3 h-3" />
                            LEITURA • {Math.min(readingStatus.totalChunks, readingStatus.currentIndex + 1)}/{readingStatus.totalChunks}
                          </span>
                          <span className="text-[9px] text-rose-300">
                            {readingStatus.paused ? 'PAUSA' : 'EM CURSO'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-200 truncate">{readingStatus.title}</div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              readingStatus.paused ? resumeVoiceReading() : pauseVoiceReading()
                            }
                            className="flex-1 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-[10px] font-bold text-cyan-200 flex items-center justify-center gap-1 cursor-pointer"
                          >
                            {readingStatus.paused ? (
                              <>
                                <Play className="w-2.5 h-2.5" />
                                <span>Continuar</span>
                              </>
                            ) : (
                              <>
                                <Pause className="w-2.5 h-2.5" />
                                <span>Pausar</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => stopVoiceReading()}
                            className="px-2 py-1 rounded-lg bg-rose-500/20 border border-rose-400/45 text-[10px] font-bold text-rose-200 cursor-pointer"
                          >
                            Parar
                          </button>
                        </div>
                      </div>
                    )}

                    {false && isThinking && (
                      <div
                        className={`p-2.5 rounded-2xl bg-[#040B1A]/78 ${
                          smartPerf.allowBlur ? 'backdrop-blur-md' : ''
                        } border border-rose-400/45 space-y-1`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-rose-300 font-bold flex items-center gap-1">
                            <Sparkles className="w-3 h-3 animate-spin" />
                            CÁLCULO / ANÁLISE
                          </span>
                          <span className="text-cyan-200 font-bold tabular-nums">{thinkingPercent}%</span>
                        </div>
                        <div className="h-1 rounded-full bg-[#091529] overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#00E5FF] to-[#FF2A4B] transition-all duration-300"
                            style={{ width: `${thinkingPercent}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {nextEnabledAlarm && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveModule('agenda');
                          updatePanelOpen(true);
                        }}
                        className={`p-2 rounded-2xl bg-[#040B1A]/75 ${
                          smartPerf.allowBlur ? 'backdrop-blur-md' : ''
                        } border border-rose-500/35 flex items-center justify-between gap-2 text-left hover:border-rose-400 transition cursor-pointer`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <AlarmClock className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-[10px] font-mono font-bold text-white">
                              ALARME {nextEnabledAlarm.time}
                            </div>
                            <div className="text-[10px] text-slate-300 truncate">
                              {nextEnabledAlarm.label} • Ativo
                            </div>
                          </div>
                        </div>
                      </button>
                    )}
                  </div>
                )}

                {/* Holograma 3D Real Centered */}
                <div className="flex-1 min-h-0 flex flex-col items-center justify-center w-full">
                  <ModuleErrorBoundary moduleName="o Holograma 3D" fallbackCompact>
                    <SaraJarvisHead
                      mood={effectiveMood}
                      isSpeaking={isSaraSpeaking}
                      isListening={isListening}
                      isThinking={isThinking}
                      isPaused={effectivePaused}
                      isSuspended={!isHologramVisible}
                      hasError={!telemetry.online}
                      conversationPhase={conversationPhase}
                      size="full"
                      onClickHead={() => {
                        unlockMobileAudio();
                        if (isSaraSpeaking) {
                          onBargeIn?.();
                        }
                      }}
                    />
                  </ModuleErrorBoundary>

                  {/* Faixa compacta mobile para processos em 2.º plano (sem cobrir o holograma) */}
                  {(liveBuild?.isBuilding || completedBackgroundBuild || readingStatus.active) && (
                    <div className="sm:hidden flex flex-wrap items-center justify-center gap-1.5 mt-2 px-2">
                      {liveBuild?.isBuilding && (
                        <button
                          type="button"
                          onClick={() => onSwitchMode('builder')}
                          className="px-2.5 py-1 rounded-xl bg-[#040B1A]/85 border border-cyan-400/50 text-[10px] font-mono text-cyan-200 flex items-center gap-1.5 cursor-pointer"
                        >
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>Estúdio {builderProgressPct}%</span>
                        </button>
                      )}
                      {!liveBuild?.isBuilding && completedBackgroundBuild && (
                        <button
                          type="button"
                          onClick={() => {
                            onDismissCompletedBuild?.();
                            onSwitchMode('builder');
                          }}
                          className="px-2.5 py-1 rounded-xl bg-emerald-500/20 border border-emerald-400/60 text-[10px] font-bold text-emerald-100 cursor-pointer"
                        >
                          Ver no Estúdio ({completedBackgroundBuild.projectName})
                        </button>
                      )}
                      {readingStatus.active && (
                        <button
                          type="button"
                          onClick={() =>
                            readingStatus.paused ? resumeVoiceReading() : pauseVoiceReading()
                          }
                          className="px-2.5 py-1 rounded-xl bg-cyan-500/20 border border-cyan-400/50 text-[10px] font-bold text-cyan-200 cursor-pointer"
                        >
                          {readingStatus.paused ? 'Continuar leitura' : 'Pausar leitura'}
                        </button>
                      )}
                    </div>
                  )}

                  {pendingDoc && (
                    <div className="mt-2 px-3.5 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-400/50 text-xs text-cyan-200 flex items-center gap-2">
                      <FileText className="w-3.5 h-3.5" />
                      <span>Anexado: {pendingDoc.name}</span>
                    </div>
                  )}

                  {wakeWordActive && !isSaraSpeaking && !isThinking && (
                    <div className="mt-2 px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-300/70 text-[11px] font-medium text-cyan-100 flex items-center gap-1.5 animate-pulse shadow-[0_0_16px_rgba(0,229,255,0.35)]">
                      <span className="w-2 h-2 rounded-full bg-[#00E5FF]" />
                      <span>Sara acordou — a ouvir o teu pedido...</span>
                    </div>
                  )}

                  {/* Identidade limpa e não clicável por baixo do holograma */}
                  <div className="mt-3 flex flex-col items-center text-center pointer-events-none select-none">
                    <div className="text-base sm:text-lg font-extrabold tracking-[0.28em] uppercase text-white drop-shadow-[0_0_12px_rgba(0,229,255,0.5)]">
                      SARA JARVIS
                    </div>
                    <div className="mt-1 text-[11px] sm:text-xs font-medium tracking-[0.22em] text-[#00E5FF] drop-shadow-[0_0_10px_rgba(0,229,255,0.95)]">
                      Sempre contigo
                    </div>
                  </div>
                </div>

                {/* Faixa de Telemetria Stark na Base do Palco Holográfico */}
                <div className="w-full shrink-0 space-y-1.5 z-10">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px] font-mono">
                    <div className="px-2.5 py-1.5 rounded-xl bg-[#040B1A]/90 border border-cyan-500/25 flex items-center gap-1.5">
                      <Radar className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[8px] text-slate-400">RADAR AMBIENTAL</div>
                        <div className="text-cyan-200 font-bold truncate">VARREDURA 360°</div>
                      </div>
                    </div>

                    <div className="px-2.5 py-1.5 rounded-xl bg-[#040B1A]/90 border border-cyan-500/25 flex items-center justify-between">
                      <div>
                        <div className="text-[8px] text-slate-400">PROC. NEURAL</div>
                        <NeuralProcPercent
                          isThinking={isThinking}
                          thinkingPercent={thinkingPercent}
                          isSaraSpeaking={isSaraSpeaking}
                          isPaused={!isHologramVisible || effectivePaused}
                        />
                      </div>
                      <div className="text-right">
                        <div className="text-[8px] text-slate-400">APRENDIZADO</div>
                        <div className="text-emerald-300 font-bold">ATIVO</div>
                      </div>
                    </div>

                    <div className="px-2.5 py-1.5 rounded-xl bg-[#040B1A]/90 border border-cyan-500/25">
                      <div className="text-[8px] text-slate-400">ÁUDIO SINTÉTICO</div>
                      <div className="text-rose-300 font-bold truncate">
                        44.1kHz |{' '}
                        {isCallMode
                          ? 'MODO CHAMADA'
                          : isSaraSilenced
                          ? 'SILENCIADA'
                          : isSaraSpeaking
                          ? 'A FALAR'
                          : isPreparingVoice
                          ? 'A PREPARAR VOZ'
                          : isThinking || conversationPhase === 'thinking'
                          ? 'A PENSAR'
                          : conversationPhase === 'transcribing'
                          ? 'A TRANSCREVER'
                          : conversationPhase === 'listening' || isListening
                          ? 'A OUVIR'
                          : 'DESLIGADO'}
                      </div>
                    </div>

                    <div className="px-2.5 py-1.5 rounded-xl bg-[#040B1A]/90 border border-cyan-500/25">
                      <div className="text-[8px] text-slate-400">CLIMA LOCAL ({shortCityName})</div>
                      <div className="text-cyan-200 font-bold truncate tabular-nums">
                        {weather.tempC !== null ? `${weather.tempC}°C` : '--'} | UV{' '}
                        {weather.uvIndex !== null ? weather.uvIndex : '--'} |{' '}
                        {weather.windKmh !== null ? `${weather.windKmh}km/h` : '--'}
                      </div>
                    </div>
                  </div>

                  <div className="px-3 py-1 rounded-lg bg-[#030815] border border-cyan-500/20 flex items-center justify-between text-[9px] font-mono tracking-widest text-slate-400">
                    <span className="text-cyan-300">HOLOGRAMA STARK ONLINE</span>
                    <span className="hidden sm:inline text-emerald-300">NÚCLEO ATIVO</span>
                    <span className="text-rose-300">ENCRIPTADO AES-256</span>
                  </div>
                </div>
              </div>
            ) : stageLayout === 'split' ? (
              <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[260px_1fr] gap-3 items-stretch">
                <div className="flex flex-col items-center justify-between gap-2 rounded-2xl bg-[#040916]/85 border border-cyan-500/20 p-2 overflow-y-auto sara-scroll">
                  <div className="flex-1 flex items-center justify-center">
                    <ModuleErrorBoundary moduleName="o Holograma 3D" fallbackCompact>
                      <SaraJarvisHead
                        mood={effectiveMood}
                        isSpeaking={isSaraSpeaking}
                        isListening={isListening}
                        isThinking={isThinking}
                        isPaused={effectivePaused}
                        isSuspended={!isAssistenteVisible}
                        hasError={!telemetry.online}
                        conversationPhase={conversationPhase}
                        size="split"
                        onClickHead={() => setStageLayout('focus')}
                      />
                    </ModuleErrorBoundary>
                  </div>
                  {(liveBuild?.isBuilding ||
                    completedBackgroundBuild ||
                    readingStatus.active ||
                    stageContent.kind === 'music' ||
                    stageContent.kind === 'video') && (
                    <div className="w-full space-y-1.5 shrink-0">
                      {(stageContent.kind === 'music' || stageContent.kind === 'video') && (
                        <div className="p-2 rounded-xl bg-[#071126]/85 border border-cyan-400/35 space-y-1">
                          <div className="flex items-center justify-between text-[9px] font-mono text-cyan-300">
                            <span>{mediaPaused ? 'MÚSICA PAUSADA' : 'A TOCAR'}</span>
                            <span className="tabular-nums">{formatMiniMmSs(musicElapsedSec)}</span>
                          </div>
                          <div className="text-[10px] font-semibold text-white truncate">
                            {stageContent.track.title}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setMediaPaused((p) => !p)}
                              className="flex-1 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-[10px] font-bold text-cyan-200 flex items-center justify-center gap-1 cursor-pointer"
                            >
                              {mediaPaused ? (
                                <Play className="w-2.5 h-2.5" />
                              ) : (
                                <Pause className="w-2.5 h-2.5" />
                              )}
                              <span>{mediaPaused ? 'Tocar' : 'Pausar'}</span>
                            </button>
                            {stageContent.kind === 'music' && (
                              <button
                                type="button"
                                onClick={handleNextTrack}
                                className="px-2 py-1 rounded-lg bg-rose-500/20 border border-rose-400/45 text-[10px] font-bold text-rose-200 cursor-pointer flex items-center gap-0.5"
                                title="Próxima faixa"
                              >
                                <SkipForward className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                      {liveBuild?.isBuilding && (
                        <button
                          type="button"
                          onClick={() => onSwitchMode('builder')}
                          className="w-full p-2 rounded-xl bg-[#071126]/85 border border-cyan-400/40 text-left space-y-1 cursor-pointer"
                        >
                          <div className="flex items-center justify-between text-[9px] font-mono text-cyan-300">
                            <span>ESTÚDIO 2.º PLANO</span>
                            <span>{builderProgressPct}%</span>
                          </div>
                          <div className="h-1 rounded-full bg-[#030815] overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-[#00E5FF] to-[#FF2A4B]"
                              style={{ width: `${builderProgressPct}%` }}
                            />
                          </div>
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <JarvisStageRenderer
                  content={stageContent}
                  layoutMode={stageLayout}
                  onChangeLayoutMode={setStageLayout}
                  onClose={() => {
                    setStageContent(null);
                    setMediaPaused(false);
                  }}
                  onNextTrack={handleNextTrack}
                  onPrevTrack={playPrevTrackInternal}
                  onAskAboutDocument={(title) => setInputText(`Sobre "${title}", `)}
                  playlist={playlist}
                  mediaPaused={mediaPaused}
                  mediaVolume={mediaVolume}
                  mediaDucking={Boolean(isSaraSpeaking && voiceTuning.duckMusicOnSpeak)}
                  mediaMuted={isMuted}
                  mediaShuffled={isShuffled}
                  mediaLooped={isLooped}
                  mediaLiked={currentMediaState.isLiked}
                  onToggleMediaPause={() => setMediaPaused((p) => !p)}
                  onChangeMediaVolume={(v) => {
                    const nv = Math.max(0, Math.min(100, v));
                    setMediaVolume(nv);
                    if (nv > 0) setIsMuted(false);
                  }}
                  onToggleMediaMute={() => externalMediaControlRef?.current?.toggleMute()}
                  onToggleMediaShuffle={() => externalMediaControlRef?.current?.toggleShuffle()}
                  onToggleMediaLoop={() => externalMediaControlRef?.current?.toggleLoop()}
                  onToggleMediaLike={() => {
                    const res = externalMediaControlRef?.current?.likeCurrent();
                    if (res?.liked) onNotify(`Favorita: ${res.title || 'Faixa'}`);
                  }}
                  localFiles={localFiles}
                  localHasPermission={localHasPermission}
                  localNeedsReconnect={localNeedsReconnect}
                  localIsMobile={localIsMobile}
                  localFavoritesSet={localFavoritesSet}
                  localSeekSignal={localSeekSignal}
                  localFullscreenSignal={localFullscreenSignal}
                  onGrantLocalPermission={(cat) => void grantLocalPermissionInternal(cat)}
                  onReconnectLocalPermission={() => void reconnectLocalPermissionInternal()}
                  onOpenLocalFile={(f) => void openLocalFileOnStage(f)}
                  onToggleLocalFavorite={(f) => {
                    const added = toggleLocalFavoriteInternal(f);
                    onNotify(added ? 'Guardado nos favoritos locais.' : 'Removido dos favoritos.');
                  }}
                  onFilterLocalBrowser={(filter) =>
                    filterLocalLibraryCommandInternal({
                      filter:
                        filter === 'video'
                          ? 'videos'
                          : filter === 'image'
                          ? 'images'
                          : filter === 'document'
                          ? 'documents'
                          : filter,
                    })
                  }
                  onOpenInOfficeApp={(localId, url) => {
                    const f = localFiles.find((x) => x.id === localId);
                    if (f) triggerDeviceOfficeAppAttempt(f, url);
                  }}
                  onNotify={onNotify}
                  onSelectGeneratedImageStyle={(prompt, style) => {
                    void runJarvisImageGeneration(prompt, {
                      targetMessageId:
                        stageContent.kind === 'generated_image' ? stageContent.id : undefined,
                      style,
                    });
                  }}
                  onDownloadGeneratedImage={(imgUrl, prompt) => {
                    downloadImageDataUrl(imgUrl, prompt);
                    onNotify('Imagem baixada!');
                  }}
                  onRegenerateGeneratedImage={(prompt, style, seed) => {
                    void runJarvisImageGeneration(prompt, {
                      targetMessageId:
                        stageContent.kind === 'generated_image' ? stageContent.id : undefined,
                      style: style || 'realistic',
                      previousSeed: seed,
                      spokenConfirmText: 'Já gerei outra para ti.',
                    });
                  }}
                  onCancelGeneratedImage={cancelActiveImageGeneration}
                  onTopQualityGeneratedImage={(prompt, style, seed) => {
                    void runJarvisImageGeneration(prompt, {
                      targetMessageId:
                        stageContent.kind === 'generated_image' ? stageContent.id : undefined,
                      style: style || 'realistic',
                      previousSeed: seed,
                      qualityTop: true,
                      spokenConfirmText: 'Aqui está a tua imagem em qualidade top.',
                    });
                  }}
                  onUseGeneratedImageAsProfile={async (imgUrl) => {
                    await saveUserProfilePhoto(session.userId, imgUrl);
                    onNotify('Foto de perfil atualizada!');
                  }}
                  onExpandCenteredFigure={setCenteredFigure}
                />
              </div>
            ) : (
              <div className="flex-1 min-h-0 relative flex flex-col">
                <JarvisStageRenderer
                  content={stageContent}
                  layoutMode={stageLayout}
                  onChangeLayoutMode={setStageLayout}
                  onClose={() => {
                    setStageContent(null);
                    setMediaPaused(false);
                  }}
                  onNextTrack={handleNextTrack}
                  onPrevTrack={playPrevTrackInternal}
                  onAskAboutDocument={(title) => setInputText(`Sobre "${title}", `)}
                  playlist={playlist}
                  mediaPaused={mediaPaused}
                  mediaVolume={mediaVolume}
                  mediaDucking={Boolean(isSaraSpeaking && voiceTuning.duckMusicOnSpeak)}
                  mediaMuted={isMuted}
                  mediaShuffled={isShuffled}
                  mediaLooped={isLooped}
                  mediaLiked={currentMediaState.isLiked}
                  onToggleMediaPause={() => setMediaPaused((p) => !p)}
                  onChangeMediaVolume={(v) => {
                    const nv = Math.max(0, Math.min(100, v));
                    setMediaVolume(nv);
                    if (nv > 0) setIsMuted(false);
                  }}
                  onToggleMediaMute={() => externalMediaControlRef?.current?.toggleMute()}
                  onToggleMediaShuffle={() => externalMediaControlRef?.current?.toggleShuffle()}
                  onToggleMediaLoop={() => externalMediaControlRef?.current?.toggleLoop()}
                  onToggleMediaLike={() => {
                    const res = externalMediaControlRef?.current?.likeCurrent();
                    if (res?.liked) onNotify(`Favorita: ${res.title || 'Faixa'}`);
                  }}
                  localFiles={localFiles}
                  localHasPermission={localHasPermission}
                  localNeedsReconnect={localNeedsReconnect}
                  localIsMobile={localIsMobile}
                  localFavoritesSet={localFavoritesSet}
                  localSeekSignal={localSeekSignal}
                  localFullscreenSignal={localFullscreenSignal}
                  onGrantLocalPermission={(cat) => void grantLocalPermissionInternal(cat)}
                  onReconnectLocalPermission={() => void reconnectLocalPermissionInternal()}
                  onOpenLocalFile={(f) => void openLocalFileOnStage(f)}
                  onToggleLocalFavorite={(f) => {
                    const added = toggleLocalFavoriteInternal(f);
                    onNotify(added ? 'Guardado nos favoritos locais.' : 'Removido dos favoritos.');
                  }}
                  onFilterLocalBrowser={(filter) =>
                    filterLocalLibraryCommandInternal({
                      filter:
                        filter === 'video'
                          ? 'videos'
                          : filter === 'image'
                          ? 'images'
                          : filter === 'document'
                          ? 'documents'
                          : filter,
                    })
                  }
                  onOpenInOfficeApp={(localId, url) => {
                    const f = localFiles.find((x) => x.id === localId);
                    if (f) triggerDeviceOfficeAppAttempt(f, url);
                  }}
                  onNotify={onNotify}
                  onSelectGeneratedImageStyle={(prompt, style) => {
                    void runJarvisImageGeneration(prompt, {
                      targetMessageId:
                        stageContent.kind === 'generated_image' ? stageContent.id : undefined,
                      style,
                    });
                  }}
                  onDownloadGeneratedImage={(imgUrl, prompt) => {
                    downloadImageDataUrl(imgUrl, prompt);
                    onNotify('Imagem baixada!');
                  }}
                  onRegenerateGeneratedImage={(prompt, style, seed) => {
                    void runJarvisImageGeneration(prompt, {
                      targetMessageId:
                        stageContent.kind === 'generated_image' ? stageContent.id : undefined,
                      style: style || 'realistic',
                      previousSeed: seed,
                      spokenConfirmText: 'Já gerei outra para ti.',
                    });
                  }}
                  onCancelGeneratedImage={cancelActiveImageGeneration}
                  onTopQualityGeneratedImage={(prompt, style, seed) => {
                    void runJarvisImageGeneration(prompt, {
                      targetMessageId:
                        stageContent.kind === 'generated_image' ? stageContent.id : undefined,
                      style: style || 'realistic',
                      previousSeed: seed,
                      qualityTop: true,
                      spokenConfirmText: 'Aqui está a tua imagem em qualidade top.',
                    });
                  }}
                  onUseGeneratedImageAsProfile={async (imgUrl) => {
                    await saveUserProfilePhoto(session.userId, imgUrl);
                    onNotify('Foto de perfil atualizada!');
                  }}
                  onExpandCenteredFigure={setCenteredFigure}
                />
                {/* Cabeça 3D encolhida no canto inferior esquerdo (sem backdrop-filter sobre WebGL) */}
                <div
                  className="hidden sm:flex absolute bottom-3 left-3 z-20 rounded-2xl bg-[#040916] border border-cyan-400/50 shadow-[0_0_24px_rgba(0,229,255,0.28)] p-1"
                  title="Clica para dividir o ecrã com a Sara"
                >
                  <ModuleErrorBoundary moduleName="o Holograma 3D" fallbackCompact>
                    <SaraJarvisHead
                      mood={effectiveMood}
                      isSpeaking={isSaraSpeaking}
                      isListening={isListening}
                      isThinking={isThinking}
                      isSuspended={!isAssistenteVisible}
                      hasError={!telemetry.online}
                      size="corner"
                      onClickHead={() => setStageLayout('split')}
                    />
                  </ModuleErrorBoundary>
                </div>
              </div>
            )}
          </div>

          {/* Barra Inferior: Microfone Grande + Interromper + Anexo + Input + Enviar */}
          <div className="p-2.5 sm:p-3 border-t border-cyan-500/25 bg-[#040A17]/95 shrink-0 z-10">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.json,.js,.ts,.py,.doc,.docx,.ppt,.pptx,.xls,.xlsx"
              onChange={handleUploadDocument}
              className="hidden"
            />
            <input
              ref={localDirInputRef}
              type="file"
              multiple
              {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
              onChange={(e) => void handleLocalFileInputChange(e, undefined, 'Pasta', 'directory')}
              className="hidden"
            />
            <input
              ref={localMusicInputRef}
              type="file"
              multiple
              accept="audio/*"
              onChange={(e) => void handleLocalFileInputChange(e, 'Músicas', 'Músicas', 'audio/*', true)}
              className="hidden"
            />
            <input
              ref={localMusicFolderInputRef}
              type="file"
              multiple
              {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
              onChange={(e) =>
                void handleLocalFileInputChange(e, 'Músicas', 'Pasta de Músicas', 'audio folder', true)
              }
              className="hidden"
            />
            <input
              ref={localVideoInputRef}
              type="file"
              multiple
              accept="video/*"
              onChange={(e) => void handleLocalFileInputChange(e, 'Vídeos', 'Vídeos', 'video/*')}
              className="hidden"
            />
            <input
              ref={localImageInputRef}
              type="file"
              multiple
              accept="image/*"
              onChange={(e) => void handleLocalFileInputChange(e, 'Imagens', 'Imagens', 'image/*')}
              className="hidden"
            />
            <input
              ref={localDocInputRef}
              type="file"
              multiple
              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv,.md,application/pdf"
              onChange={(e) => void handleLocalFileInputChange(e, 'Documentos', 'Documentos', 'documentos')}
              className="hidden"
            />
            <input
              ref={localAllInputRef}
              type="file"
              multiple
              onChange={(e) => void handleLocalFileInputChange(e, 'Telemóvel', 'Todos os ficheiros', '*/* (todos)')}
              className="hidden"
            />
            <input
              ref={localCatInputRef}
              type="file"
              multiple
              onChange={(e) => void handleLocalFileInputChange(e, localIsMobile ? 'Telemóvel' : 'Pasta Local', 'Todos os ficheiros', '*/*')}
              className="hidden"
            />
            {!isSecureContextForMic() && (
              <div className="mb-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-[10px] text-amber-200 flex items-center justify-between gap-2">
                <span>Microfone requer HTTPS no celular. Abre com https:// (podes continuar por texto).</span>
              </div>
            )}
            {(isListening || conversationPhase === 'listening') && (
              <ListeningSilenceRing
                silenceState={silenceState}
                interimText={interimVoiceText}
                onSendNow={() => {
                  triggerListeningFlushNow();
                }}
                onCancel={() => {
                  triggerListeningCancel();
                }}
              />
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                unlockMobileAudio();
                void sendJarvisPrompt(inputText, 'text');
              }}
              className="flex items-center gap-2"
            >
              <button
                type="button"
                onClick={() => {
                  unlockMobileAudio();
                  onToggleMic();
                }}
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border transition cursor-pointer ${
                  conversationPhase === 'listening' || isListening
                    ? 'bg-emerald-500/25 border-emerald-400 text-emerald-300 shadow-[0_0_22px_rgba(16,185,129,0.45)] animate-pulse'
                    : conversationPhase === 'speaking'
                    ? 'bg-cyan-500/25 border-cyan-300 text-cyan-100 shadow-[0_0_18px_rgba(0,229,255,0.45)]'
                    : 'bg-gradient-to-br from-cyan-500/25 to-[#FF2A4B]/20 border-[#00E5FF]/60 text-cyan-200 hover:shadow-[0_0_18px_rgba(0,229,255,0.35)]'
                }`}
                title={
                  conversationPhase === 'speaking'
                    ? 'A falar — toca para interromper / desligar'
                    : conversationPhase === 'listening' || isListening
                    ? 'A ouvir — toca para desligar Modo Conversa'
                    : 'Desligado — toca para ligar Modo Conversa'
                }
                aria-label={
                  conversationPhase && conversationPhase !== 'off'
                    ? `Modo Conversa: ${
                        conversationPhase === 'speaking' ? 'A falar' : 'A ouvir'
                      }. Toca para desligar.`
                    : 'Modo Conversa desligado. Toca para ligar.'
                }
              >
                {conversationPhase && conversationPhase !== 'off' ? (
                  <Mic className="w-5 h-5" />
                ) : isListening ? (
                  <Mic className="w-5 h-5" />
                ) : (
                  <MicOff className="w-5 h-5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-10 h-10 rounded-xl bg-[#071226] border border-cyan-500/30 text-cyan-300 hover:border-cyan-400 flex items-center justify-center shrink-0 cursor-pointer"
                title="Enviar PDF, Imagem ou Texto para a Sara analisar"
              >
                <Paperclip className="w-4 h-4" />
              </button>

              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onFocus={(e) => {
                  const el = e.currentTarget;
                  setTimeout(() => {
                    try {
                      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    } catch {
                      // ignore
                    }
                  }, 180);
                }}
                placeholder="Fala ou escreve à SARA (explicações, 3D, cálculos, música, vídeos, gráficos...)"
                className="flex-1 min-w-0 px-3 sm:px-4 py-2.5 sm:py-3 rounded-xl bg-[#061024] border border-cyan-500/30 text-[15px] tracking-normal [word-spacing:normal] text-white placeholder-slate-400 focus:outline-none focus:border-[#00E5FF]"
              />

              <button
                type="submit"
                disabled={!inputText.trim() && !pendingDoc}
                className="px-4 h-10 rounded-xl bg-gradient-to-r from-[#00E5FF] to-[#FF2A4B] text-[#020612] font-extrabold text-xs flex items-center gap-1.5 disabled:opacity-45 cursor-pointer shrink-0 shadow-[0_0_16px_rgba(0,229,255,0.3)]"
              >
                <Send className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Enviar</span>
              </button>
            </form>
          </div>
        </section>

        {/* =======================================================
            COLUNA DIREITA: REGISTRO DE COMUNICAÇÃO LIVE + MEMÓRIA + PROCESSOS/UPTIME + TRÁFEGO REDE CHART.JS
           ======================================================= */}
        {!focusMode && (
          <aside
            className={`h-full min-h-0 bg-[#040916] border-l border-cyan-500/25 flex-col overflow-hidden ${
              mobileSection === 'log' ? 'flex flex-1' : 'hidden lg:flex'
            }`}
          >
            {/* Log Tempo Real de Comunicação */}
            <div className="flex-1 min-h-0 overflow-y-auto sara-scroll p-2.5 space-y-2">
              <div className="p-2.5 rounded-2xl bg-[#071022] border border-emerald-400/35 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="text-emerald-300 font-bold tracking-wider uppercase">
                    Latência (Tempo Real)
                  </span>
                  {latencyLogs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => clearTurnLatencyLogs()}
                      className="text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                {latencyLogs.length === 0 ? (
                  <div className="text-[10px] font-mono text-slate-400">
                    Sem medições ainda. Envia uma pergunta por texto ou voz.
                  </div>
                ) : (
                  <div className="space-y-1 max-h-36 overflow-y-auto sara-scroll pr-0.5">
                    {latencyLogs.slice(0, 6).map((lat) => (
                      <div
                        key={lat.id}
                        className="px-2 py-1 rounded-lg bg-[#040916] border border-emerald-500/20 text-[10px] font-mono leading-snug text-slate-200 tabular-nums"
                      >
                        <div className="flex items-center justify-between text-[9px] text-slate-400">
                          <span className="text-cyan-300 font-bold">
                            {lat.source === 'voice' ? 'VOZ' : 'TEXTO'} • {lat.model}
                          </span>
                          <span>{lat.timestamp}</span>
                        </div>
                        {lat.source === 'voice' && (
                          <div>
                            Fim fala→Tr.:{' '}
                            <span className="text-cyan-200 font-bold">
                              {lat.speechEndToTranscriptMs != null ? `${lat.speechEndToTranscriptMs}ms` : '--'}
                            </span>{' '}
                            • Tr.→IA:{' '}
                            <span className="text-cyan-200 font-bold">
                              {lat.transcriptToAiSendMs != null ? `${lat.transcriptToAiSendMs}ms` : '--'}
                            </span>
                          </div>
                        )}
                        <div>
                          IA→1.ª pal.:{' '}
                          <span className="text-emerald-300 font-bold">
                            {lat.promptToFirstWordMs !== null ? `${lat.promptToFirstWordMs}ms` : '--'}
                          </span>{' '}
                          • 1.ª pal.→Som:{' '}
                          <span className="text-cyan-300 font-bold">
                            {lat.firstWordToRealAudioMs != null ? `${lat.firstWordToRealAudioMs}ms` : '--'}
                          </span>
                        </div>
                        <div>
                          Total→Som:{' '}
                          <span className="text-amber-300 font-bold">
                            {lat.speechEndToRealAudioMs != null
                              ? `${lat.speechEndToRealAudioMs}ms`
                              : lat.promptToFirstSpeechMs !== null
                              ? `${lat.promptToFirstSpeechMs}ms (pedido)`
                              : '--'}
                          </span>
                          {lat.imageStatus !== 'none' && (
                            <span className="text-rose-300">
                              {' '}• Img 2.º plano:{' '}
                              {lat.imageStatus === 'running'
                                ? 'em curso'
                                : lat.imageBgMs !== null
                                ? `${lat.imageBgMs}ms (${lat.imageStatus})`
                                : lat.imageStatus}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="p-2.5 rounded-2xl bg-[#071022] border border-cyan-400/35 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="text-cyan-300 font-bold tracking-wider uppercase flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5" />
                    Áudio / TTS
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        testSaraVoice(SARA_TEST_VOICE_PHRASE);
                        setTtsStatus(getTtsStatusSnapshot());
                        setTtsLogs(getTtsDiagnosticLogs());
                      }}
                      className="px-2 py-0.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-100 hover:bg-cyan-500/30 font-bold cursor-pointer"
                    >
                      Testar voz
                    </button>
                    {ttsLogs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          clearTtsDiagnosticLogs();
                          setTtsStatus(getTtsStatusSnapshot());
                          setTtsLogs([]);
                        }}
                        className="text-slate-400 hover:text-rose-300 cursor-pointer"
                      >
                        Limpar
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1 text-[10px] font-mono leading-tight">
                  <div className="px-1.5 py-1 rounded-lg bg-[#040916] border border-cyan-500/20 text-slate-200">
                    Som SARA:{' '}
                    <span className={voiceEnabled && !ttsStatus.silenced && !ttsStatus.callMode ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                      {!voiceEnabled ? 'Off' : ttsStatus.silenced ? 'Mutado' : ttsStatus.callMode ? 'Chamada' : 'On'}
                    </span>
                  </div>
                  <div className="px-1.5 py-1 rounded-lg bg-[#040916] border border-cyan-500/20 text-slate-200 truncate">
                    Motor:{' '}
                    <span className="text-cyan-200 font-bold">{ttsStatus.engineModeLabel}</span>
                  </div>
                  <div className="col-span-2 px-1.5 py-1 rounded-lg bg-[#040916] border border-cyan-500/20 text-slate-300 tabular-nums flex items-center justify-between gap-2">
                    <span>
                      Frases:{' '}
                      <span className="text-cyan-200 font-bold">
                        {ttsStatus.blocksTotal > 0
                          ? `${ttsStatus.callsLastTurn}/${ttsStatus.blocksTotal}`
                          : '0/0'}
                      </span>
                    </span>
                    <span className="text-emerald-300 font-bold">
                      1.º som:{' '}
                      {ttsStatus.firstAudioMs !== null ? `${ttsStatus.firstAudioMs}ms` : '—'}
                    </span>
                  </div>
                  <div className="col-span-2 px-1.5 py-1 rounded-lg bg-[#040916] border border-cyan-500/20 text-slate-300 break-words">
                    play():{' '}
                    <span
                      className={
                        ttsStatus.lastPlayStatus.startsWith('aceite')
                          ? 'text-emerald-300 font-bold'
                          : ttsStatus.lastPlayStatus.startsWith('erro') ||
                            ttsStatus.lastPlayStatus.startsWith('rejeitado') ||
                            ttsStatus.lastPlayStatus.startsWith('bloqueado')
                          ? 'text-rose-300 font-bold'
                          : 'text-slate-200'
                      }
                    >
                      {ttsStatus.lastPlayStatus}
                    </span>{' '}
                    • Motor:{' '}
                    <span className="text-cyan-200 font-bold">
                      {ttsStatus.engineModeLabel}
                    </span>
                  </div>
                  <div className="col-span-2 px-1.5 py-1 rounded-lg bg-[#040916] border border-cyan-500/20 text-slate-300 break-words">
                    Voz:{' '}
                    <span className="text-cyan-200 font-bold">{ttsStatus.lastVoiceUsed}</span>{' '}
                    • Idioma:{' '}
                    <span className="text-cyan-100 font-bold">{ttsStatus.lastVoiceLang}</span> •{' '}
                    <span
                      className={
                        ttsStatus.voiceOriginLabel.includes('REMOTO') ||
                        ttsStatus.voiceOriginLabel.includes('DIFERENTE')
                          ? 'text-amber-300 font-bold'
                          : 'text-emerald-300 font-bold'
                      }
                    >
                      {ttsStatus.voiceOriginLabel}
                    </span>
                  </div>
                  <div className="col-span-2 px-1.5 py-1 rounded-lg bg-[#040916] border border-cyan-500/20 text-slate-400 tabular-nums">
                    PT detetadas: {listDetectedPortugueseVoices().length} • Android: {ttsStatus.detectedAndroidEngine} • s={String(ttsStatus.speaking)}
                  </div>
                </div>
                {ttsLogs.length > 0 && (
                  <div className="space-y-1 max-h-48 overflow-y-auto sara-scroll pr-0.5">
                    {ttsLogs.map((l) => {
                      const isBlocked =
                        l.message.includes('[VOZ BLOQUEADO') ||
                        l.message.includes('[AVISO ORIGEM]') ||
                        l.message.includes('[AVISO MOTOR]');
                      const isSpoken =
                        l.message.includes('[VOZ FALADA]') ||
                        l.message.includes('[VOZ EXATA]');
                      return (
                        <div
                          key={l.id}
                          className={`px-2 py-1 rounded-lg border text-[10px] font-mono leading-snug break-words ${
                            l.level === 'error'
                              ? 'bg-rose-500/10 border-rose-400/40 text-rose-100'
                              : isBlocked
                              ? 'bg-rose-500/15 border-rose-400/50 text-rose-100'
                              : l.level === 'warn'
                              ? 'bg-amber-500/10 border-amber-400/35 text-amber-100'
                              : isSpoken
                              ? 'bg-cyan-500/10 border-cyan-400/40 text-cyan-100'
                              : 'bg-emerald-500/10 border-emerald-400/25 text-emerald-100'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[9px] text-slate-300">
                            <span className="uppercase font-bold">
                              {isBlocked ? 'BLOQUEADO' : isSpoken ? 'VOZ EXATA' : l.level}
                            </span>
                            <span className="tabular-nums">{l.timestamp}</span>
                          </div>
                          <div>{l.message}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <SaraAuditPanel
                online={telemetry.online}
                localMusicCount={
                  localFiles.filter((f) => f.kind === 'music' || f.kind === 'audio').length
                }
                conversationCount={conversation.length}
                speechStyle={speechStyle}
                lastTtsFirstMs={ttsStatus.firstAudioMs}
                lastImageStatus={imageDiagLogs[0]?.status}
              />
              {listeningLogs.length > 0 && (
                <div className="p-2.5 rounded-2xl bg-[#071022] border border-emerald-400/35 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-emerald-300 font-bold tracking-wider uppercase">
                      Escuta & VAD ({listeningLogs.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => clearListeningLogs()}
                      className="text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      Limpar
                    </button>
                  </div>
                  <div className="space-y-1 max-h-40 overflow-y-auto sara-scroll pr-0.5">
                    {listeningLogs.map((l) => (
                      <div
                        key={l.id}
                        className={`px-2 py-1 rounded-lg border text-[10px] font-mono leading-snug break-words ${
                          l.kind === 'flush'
                            ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-100'
                            : l.kind === 'error'
                            ? 'bg-rose-500/10 border-rose-400/40 text-rose-100'
                            : l.kind === 'restart' || l.kind === 'segment'
                            ? 'bg-cyan-500/10 border-cyan-400/30 text-cyan-100'
                            : l.kind === 'cancel' || l.kind === 'noise_ignored'
                            ? 'bg-amber-500/10 border-amber-400/30 text-amber-100'
                            : 'bg-slate-800/50 border-slate-600/30 text-slate-200'
                        }`}
                      >
                        <div className="flex justify-between gap-2 text-[9px] text-slate-300">
                          <span className="font-bold uppercase">
                            {l.kind}
                            {l.reason ? ` • ${l.reason}` : ''}
                            {l.silenceMs ? ` • ${(l.silenceMs / 1000).toFixed(1)}s` : ''}
                          </span>
                          <span className="tabular-nums">{l.timestamp}</span>
                        </div>
                        {l.detail && <div className="text-slate-200/90">{l.detail}</div>}
                        {l.text && <div className="text-emerald-200">"{l.text}"</div>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {imageDiagLogs.length > 0 && (
                <div className="p-2.5 rounded-2xl bg-[#071022] border border-purple-400/35 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-purple-300 font-bold tracking-wider uppercase">
                      Imagens ({imageDiagLogs.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => clearImageDiagnosticLogs()}
                      className="text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      Limpar
                    </button>
                  </div>
                  <div className="space-y-1 max-h-36 overflow-y-auto sara-scroll pr-0.5">
                    {imageDiagLogs.map((l) => (
                      <div
                        key={l.id}
                        className={`px-2 py-1 rounded-lg border text-[10px] font-mono leading-snug break-words ${
                          l.status === 'OK'
                            ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-100'
                            : /cancelado|iniciado/i.test(l.status)
                            ? 'bg-cyan-500/10 border-cyan-400/30 text-cyan-100'
                            : 'bg-rose-500/10 border-rose-400/40 text-rose-100'
                        }`}
                      >
                        <div className="flex justify-between gap-2 text-[9px] text-slate-300">
                          <span className="font-bold uppercase">{l.stage} • {l.status}</span>
                          <span className="tabular-nums">{l.elapsedMs}ms • {l.timestamp}</span>
                        </div>
                        <div className="text-cyan-200/90">Modelo: {l.model}</div>
                        {l.error && <div className="text-rose-200">{l.error}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {webActionLogs.length > 0 && (
                <div className="p-2.5 rounded-2xl bg-[#071022] border border-cyan-400/35 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-cyan-300 font-bold tracking-wider uppercase">
                      Pesquisa & Links ({webActionLogs.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => clearWebActionLogs()}
                      className="text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      Limpar
                    </button>
                  </div>
                  <div className="space-y-1 max-h-36 overflow-y-auto sara-scroll pr-0.5">
                    {webActionLogs.map((w) => (
                      <div
                        key={w.id}
                        className={`px-2 py-1 rounded-lg border text-[10px] font-mono leading-snug break-words ${
                          w.blocked
                            ? 'bg-amber-500/10 border-amber-400/35 text-amber-100'
                            : 'bg-emerald-500/10 border-emerald-400/30 text-emerald-100'
                        }`}
                      >
                        <div className="flex justify-between gap-2 text-[9px] text-slate-300">
                          <span className="font-bold">
                            {w.intent} • {w.blocked ? 'BLOQUEADO' : 'ABERTO'} • painel:{w.panelOpened ? 'sim' : 'não'}
                          </span>
                          <span className="tabular-nums">{w.timestamp}</span>
                        </div>
                        <div>Termo: {w.query} • pesquisa:{w.searchDone ? 'sim' : 'não'}</div>
                        {w.chosenVideo && <div className="text-emerald-200">Vídeo: {w.chosenVideo}</div>}
                        <div className="break-all text-cyan-200/80">{w.url}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {filePickerLogs.length > 0 && (
                <div className="p-2.5 rounded-2xl bg-[#071022] border border-purple-400/35 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-purple-300 font-bold tracking-wider uppercase">
                      Seletores de Ficheiros ({filePickerLogs.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => clearFilePickerLogs()}
                      className="text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      Limpar
                    </button>
                  </div>
                  <div className="space-y-1 max-h-36 overflow-y-auto sara-scroll pr-0.5">
                    {filePickerLogs.map((fp) => (
                      <div
                        key={fp.id}
                        className="px-2 py-1 rounded-lg border bg-purple-500/10 border-purple-400/30 text-purple-100 text-[10px] font-mono leading-snug"
                      >
                        <div className="flex justify-between gap-2 text-[9px] text-slate-300">
                          <span className="font-bold">{fp.buttonUsed} • {fp.requestedType}</span>
                          <span className="tabular-nums">{fp.timestamp}</span>
                        </div>
                        <div>+{fp.selectedCount} selecionado(s) | {fp.typesBreakdown}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {voiceDiagnostics.length > 0 && (
                <div className="p-2.5 rounded-2xl bg-[#071022] border border-amber-400/35 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-amber-300 font-bold tracking-wider uppercase">
                      Diagnóstico de Voz / Rede ({voiceDiagnostics.length})
                    </span>
                    {onClearVoiceDiagnostics && (
                      <button
                        type="button"
                        onClick={onClearVoiceDiagnostics}
                        className="text-slate-400 hover:text-rose-300 cursor-pointer"
                      >
                        Limpar
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto sara-scroll pr-0.5">
                    {voiceDiagnostics.map((d) => (
                      <div
                        key={d.id}
                        className={`p-2 rounded-xl border text-[10px] font-mono leading-snug break-words ${
                          d.ok
                            ? 'bg-emerald-500/10 border-emerald-400/35 text-emerald-100'
                            : 'bg-rose-500/10 border-rose-400/40 text-rose-100'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-bold mb-0.5">
                          <span>
                            {d.ok ? 'OK' : 'ERRO'} • {d.method} • HTTP {d.httpStatus ?? 'ERR'} • {d.model}
                          </span>
                          <span className="text-slate-300 tabular-nums shrink-0">{d.timestamp}</span>
                        </div>
                        <div className="text-cyan-200/90 break-all">
                          URL: {d.url}
                        </div>
                        <div className="text-slate-200/90">
                          Gravado: {d.recordedMimeType} → Enviado: {d.sentMimeType}
                          {d.convertedToWav ? ' (WAV 16kHz mono)' : ' (original)'}
                        </div>
                        <div className="text-slate-300 tabular-nums">
                          Tamanho: {d.sizeKb} KB • Duração: {d.durationSec}s • Tentativa: {d.attempt}
                        </div>
                        {d.error && (
                          <div className="mt-0.5 text-rose-200 break-words">Erro: {d.error}</div>
                        )}
                        {d.responseBody && !d.ok && d.responseBody !== d.error && (
                          <div className="mt-0.5 text-amber-200/90 break-all">
                            Resposta: {d.responseBody}
                          </div>
                        )}
                        {d.transcript && (
                          <div className="mt-0.5 text-emerald-200 break-words">“{d.transcript}”</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between border-b border-cyan-500/20 pb-1.5">
                <span className="text-[10px] font-mono uppercase tracking-widest text-cyan-300 font-bold">
                  REGISTRO // LOG LIVE
                </span>
                {conversation.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConversation([])}
                    className="text-[10px] font-mono text-slate-400 hover:text-rose-300 cursor-pointer"
                  >
                    Limpar
                  </button>
                )}
              </div>

              {conversation.length === 0 && !streamingReply ? (
                <div className="p-3 rounded-2xl bg-[#071126] border border-cyan-500/25 text-xs text-slate-300 leading-relaxed">
                  Voz ativa. Pede qualquer desenho 3D, cálculo, explicação, gráfico ou música e tudo aparece resumido aqui e completo no palco central.
                </div>
              ) : (
                <>
                  {conversation.map((entry) => (
                    <div
                      key={entry.id}
                      className={`p-2.5 rounded-2xl border text-xs leading-relaxed ${
                        entry.sender === 'user'
                          ? 'bg-[#091834] border-cyan-500/35 text-cyan-50 ml-3'
                          : 'bg-[#060E1F] border-rose-500/25 text-slate-200 mr-1'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1 text-[10px] font-mono">
                        <span
                          className={
                            entry.sender === 'user'
                              ? 'text-cyan-300 font-bold'
                              : 'text-rose-300 font-bold'
                          }
                        >
                          {entry.sender === 'user' ? 'Tu' : 'SARA'}
                        </span>
                        <div className="flex items-center gap-2 text-slate-400">
                          <span className="tabular-nums">{entry.timestamp}</span>
                          {entry.sender === 'sara' && (
                            <button
                              type="button"
                              onClick={() =>
                                speakAsSara(entry.text, true, {
                                  level: 'full',
                                  forceSpeak: true,
                                  source: 'user_replay',
                                })
                              }
                              className="text-cyan-300 hover:text-white cursor-pointer"
                              title="Ouvir resposta"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="whitespace-pre-wrap">
                        {entry.sender === 'sara'
                          ? sanitizeAssistantPlainText(entry.previewSummary || entry.text)
                          : entry.text}
                      </div>
                      {entry.sender === 'sara' && entry.isResearchingFigure && !entry.figureSvg && !entry.figureImageDataUrl && (
                        <div className="mt-2.5 p-3 rounded-xl bg-[#071429] border border-cyan-400/40 flex items-center gap-2.5 text-[11px] text-cyan-200">
                          <Sparkles className="w-4 h-4 text-cyan-300 animate-spin shrink-0" />
                          <span>
                            A preparar a figura ilustrativa deste tema...
                          </span>
                        </div>
                      )}
                      {entry.sender === 'sara' && (entry.figureSvg || entry.figureImageDataUrl) && (
                        <div className="mt-2.5 rounded-xl bg-[#040914] border border-cyan-400/40 overflow-hidden shadow-[0_0_20px_rgba(0,229,255,0.12)]">
                          {entry.figureTitle && (
                            <div className="px-2.5 py-1.5 bg-[#071226] border-b border-cyan-500/25 flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-cyan-200 truncate">
                                {entry.figureTitle}
                              </span>
                              <span className="text-[10px] font-mono text-cyan-300/80 shrink-0">
                                Clica para ampliar
                              </span>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setCenteredFigure({
                                id: entry.id,
                                title: entry.figureTitle || 'Figura Técnica',
                                subtitle: entry.figureSubtitle,
                                svgMarkup: entry.figureSvg,
                                imageDataUrl: entry.figureImageDataUrl,
                                description: entry.figureDescription || entry.text,
                              })
                            }
                            className="w-full aspect-[16/9] min-h-[175px] p-2 bg-[#FFFFFF] flex items-center justify-center cursor-pointer hover:brightness-[0.98] transition"
                            title="Clica na figura para ampliar em tela cheia"
                          >
                            {entry.figureSvg ? (
                              <div
                                className="w-full h-full flex items-center justify-center"
                                dangerouslySetInnerHTML={{
                                  __html: normalizeChatInlineSvg(entry.figureSvg),
                                }}
                              />
                            ) : (
                              <img
                                src={entry.figureImageDataUrl}
                                alt={entry.figureTitle || 'Figura do tema'}
                                className="max-w-full max-h-full object-contain"
                              />
                            )}
                          </button>
                          <div className="px-2.5 py-1.5 bg-[#071124] border-t border-cyan-500/20 flex items-center justify-end">
                            <button
                              type="button"
                              onClick={async () => {
                                let pngUrl: string | null = null;
                                if (entry.figureSvg) {
                                  pngUrl = await svgMarkupToPngDataUrlAsync(entry.figureSvg, 1440, 810);
                                } else if (entry.figureImageDataUrl) {
                                  pngUrl = entry.figureImageDataUrl;
                                }
                                if (pngUrl) {
                                  downloadImageDataUrl(pngUrl, entry.figureTitle || 'figura-estudo');
                                  onNotify('Imagem descarregada.');
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/45 text-[11px] font-bold text-cyan-100 hover:bg-cyan-500/25 transition flex items-center gap-1 cursor-pointer"
                            >
                              <span>⬇️ Baixar imagem</span>
                            </button>
                          </div>
                        </div>
                      )}
                      {entry.sender === 'sara' &&
                        entry.previewColumns &&
                        entry.previewColumns.length > 0 && (
                          <div
                            className={`mt-2.5 grid grid-cols-1 gap-2 ${
                              entry.previewColumns.length >= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
                            }`}
                          >
                            {entry.previewColumns.map((col, cIdx) => (
                              <div
                                key={cIdx}
                                className="p-2.5 rounded-xl bg-[#08152C] border border-cyan-500/25 flex flex-col justify-between gap-1.5"
                              >
                                <div className="space-y-1">
                                  <div className="text-[11px] font-bold text-cyan-300">
                                    {col.heading}
                                  </div>
                                  <div className="text-[11px] text-slate-200 leading-relaxed">
                                    {sanitizeAssistantPlainText(col.body)}
                                  </div>
                                </div>
                                {col.practicalExample && (
                                  <div className="pt-1 border-t border-cyan-500/20 text-[10px] text-emerald-200/95 leading-relaxed">
                                    <span className="font-bold text-emerald-300">Exemplo prático: </span>
                                    {sanitizeAssistantPlainText(col.practicalExample)}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      {entry.sender === 'sara' &&
                        (entry.previewFormula ||
                          entry.previewSimplifiedFormula ||
                          entry.previewSolvedExample ||
                          entry.previewEverydayExample) && (
                          <div className="mt-2.5 space-y-2">
                            {(entry.previewFormula || entry.previewSimplifiedFormula) && (
                              <div className="p-2.5 rounded-xl bg-[#071124] border border-cyan-400/35 space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-1">
                                  <span className="text-[10px] font-mono uppercase tracking-wider text-cyan-300 font-bold">
                                    Fórmulas e Legenda
                                  </span>
                                  {entry.previewSimplifiedFormulaNote && (
                                    <span className="text-[10px] text-cyan-200/80">
                                      {entry.previewSimplifiedFormulaNote}
                                    </span>
                                  )}
                                </div>
                                {entry.previewFormula && (
                                  <div className="space-y-0.5">
                                    <div className="text-[9px] font-mono uppercase text-cyan-300">
                                      Fórmula Completa
                                    </div>
                                    <div
                                      className="overflow-x-auto text-cyan-100 py-0.5 [&_.katex-display]:my-0.5"
                                      dangerouslySetInnerHTML={{
                                        __html: renderMathLatexToHtml(entry.previewFormula, true),
                                      }}
                                    />
                                  </div>
                                )}
                                {entry.previewSimplifiedFormula && (
                                  <div className="space-y-0.5 pt-1 border-t border-cyan-500/20">
                                    <div className="text-[9px] font-mono uppercase text-emerald-300">
                                      Fórmula Simplificada
                                    </div>
                                    <div
                                      className="overflow-x-auto text-emerald-100 py-0.5 [&_.katex-display]:my-0.5"
                                      dangerouslySetInnerHTML={{
                                        __html: renderMathLatexToHtml(entry.previewSimplifiedFormula, true),
                                      }}
                                    />
                                  </div>
                                )}
                                {entry.previewFormulaLegend &&
                                  entry.previewFormulaLegend.length > 0 && (
                                    <ul className="space-y-0.5 text-[11px] text-slate-300 pt-1 border-t border-cyan-500/20">
                                      {entry.previewFormulaLegend.map((leg, lIdx) => (
                                        <li key={lIdx} className="flex items-start gap-1">
                                          <span className="text-cyan-400 font-bold">•</span>
                                          <span>{leg}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                              </div>
                            )}
                            {entry.previewSolvedExample && (
                              <div className="p-2.5 rounded-xl bg-emerald-950/45 border border-emerald-400/45 space-y-1">
                                <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-300 font-bold">
                                  {entry.previewSolvedExample.title}
                                </div>
                                <div className="text-[11px] text-emerald-100 whitespace-pre-wrap leading-relaxed">
                                  {entry.previewSolvedExample.body}
                                </div>
                              </div>
                            )}
                            {entry.previewEverydayExample && (
                              <div className="p-2.5 rounded-xl bg-[#07182B] border border-sky-400/35 space-y-1">
                                <div className="text-[10px] font-mono uppercase tracking-wider text-sky-300 font-bold">
                                  Exemplo Simplificado do Dia a Dia
                                </div>
                                <div className="text-[11px] text-sky-100 leading-relaxed">
                                  {entry.previewEverydayExample}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      {entry.sender === 'sara' && entry.previewQuickQuestion && (
                        <div className="mt-2.5 p-2.5 rounded-xl bg-[#091830] border border-amber-400/40 space-y-0.5">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-amber-300 font-bold">
                            Pergunta Rápida
                          </div>
                          <div className="text-[11px] text-amber-100 leading-relaxed">
                            {entry.previewQuickQuestion}
                          </div>
                        </div>
                      )}
                      {entry.sender === 'sara' && entry.generatedDocument && (
                        <GeneratedDocumentCard doc={entry.generatedDocument} />
                      )}
                      {entry.sender === 'sara' &&
                        entry.webImages &&
                        entry.webImages.length > 0 && (
                          <WebImageResultCard
                            images={entry.webImages}
                            notice={entry.webImagesNotice}
                          />
                        )}
                      {entry.sender === 'sara' && entry.webActionUrl && (
                        <a
                          href={entry.webActionUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500/30 to-blue-500/30 border border-cyan-400/70 text-cyan-50 text-xs font-bold hover:brightness-110 transition"
                        >
                          <ExternalLink className="w-4 h-4 shrink-0" />
                          <span>{entry.webActionLabel || 'Abrir'}</span>
                        </a>
                      )}
                      {entry.sender === 'sara' &&
                        (entry.isGeneratingImage ||
                          entry.awaitingImageStyle ||
                          entry.imageUrl ||
                          (entry.generatedImagePrompt && /não foi possível|tempo esgotado|limite gratuito|cancelada|erro/i.test(entry.text))) && (
                          <GeneratedChatImageCard
                            imageUrl={entry.imageUrl}
                            isGenerating={entry.isGeneratingImage}
                            generationStageLabel={entry.generationStageLabel}
                            isTopQuality={entry.generatedImageTopQuality}
                            awaitingStyle={entry.awaitingImageStyle}
                            activeStyle={entry.generatedImageStyle}
                            prompt={entry.generatedImagePrompt || ''}
                            errorMessage={!entry.imageUrl && !entry.isGeneratingImage ? entry.text : undefined}
                            compact
                            onSelectStyle={(style) => {
                              if (entry.generatedImagePrompt) {
                                void runJarvisImageGeneration(entry.generatedImagePrompt, {
                                  targetMessageId: entry.id,
                                  style,
                                });
                              }
                            }}
                            onDownload={() =>
                              entry.imageUrl &&
                              downloadImageDataUrl(entry.imageUrl, entry.generatedImagePrompt)
                            }
                            onRegenerate={() => {
                              if (entry.generatedImagePrompt) {
                                void runJarvisImageGeneration(entry.generatedImagePrompt, {
                                  targetMessageId: entry.id,
                                  style: entry.generatedImageStyle || 'realistic',
                                  previousSeed: entry.generatedImageSeed,
                                  spokenConfirmText: 'Já gerei outra para ti.',
                                });
                              }
                            }}
                            onCancel={cancelActiveImageGeneration}
                            onTopQuality={
                              entry.generatedImagePrompt
                                ? () => {
                                    void runJarvisImageGeneration(entry.generatedImagePrompt!, {
                                      targetMessageId: entry.id,
                                      style: entry.generatedImageStyle || 'realistic',
                                      previousSeed: entry.generatedImageSeed,
                                      qualityTop: true,
                                      spokenConfirmText: 'Aqui está a tua imagem em qualidade top.',
                                    });
                                  }
                                : undefined
                            }
                            onUseAsProfilePhoto={async () => {
                              if (entry.imageUrl) {
                                await saveUserProfilePhoto(session.userId, entry.imageUrl);
                                onNotify('Foto de perfil atualizada!');
                              }
                            }}
                          />
                        )}
                    </div>
                  ))}

                  {streamingReply && (
                    <div className="p-2.5 rounded-2xl border bg-[#060E1F] border-cyan-400/50 text-slate-200 mr-1 text-xs leading-relaxed">
                      <div className="text-[10px] font-mono text-cyan-300 font-bold mb-1">
                        SARA (a transmitir...)
                      </div>
                      <div className="whitespace-pre-wrap">
                        {sanitizeAssistantPlainText(streamingReply)}
                      </div>
                    </div>
                  )}
                </>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Bloco Inferior Direito: Memória Persistente Compacta + Processos/Uptime + Tráfego Rede Chart.js */}
            <div className="p-2.5 border-t border-cyan-500/20 bg-[#030815] space-y-2 shrink-0">
              {/* Memória Persistente Expansível */}
              <div className="rounded-xl bg-[#071125] border border-cyan-500/20 p-2">
                <button
                  type="button"
                  onClick={() => setIsMemoryExpanded((v) => !v)}
                  className="w-full flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-rose-300 cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 font-bold">
                    <Brain className="w-3.5 h-3.5" />
                    MEMÓRIA PERSISTENTE ({memory.facts.length})
                  </span>
                  {isMemoryExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5 text-cyan-300" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 text-cyan-300" />
                  )}
                </button>

                {isMemoryExpanded && (
                  <div className="mt-2 space-y-1.5">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const clean = newMemoryFact.trim();
                        if (!clean) return;
                        setMemory((prev) => ({
                          ...prev,
                          facts: [...prev.facts, clean].slice(-25),
                        }));
                        setNewMemoryFact('');
                      }}
                      className="flex gap-1"
                    >
                      <input
                        type="text"
                        value={newMemoryFact}
                        onChange={(e) => setNewMemoryFact(e.target.value)}
                        placeholder="Guardar facto..."
                        className="flex-1 px-2 py-1 rounded-lg bg-[#030814] border border-cyan-500/25 text-[11px] text-white"
                      />
                      <button
                        type="submit"
                        className="px-2 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-[11px] font-bold cursor-pointer"
                      >
                        +
                      </button>
                    </form>
                    <div className="space-y-1 max-h-24 overflow-y-auto sara-scroll">
                      {memory.facts.slice(-4).map((fact, idx) => (
                        <div
                          key={`${fact}_${idx}`}
                          className="flex items-center justify-between gap-2 text-[10px] text-slate-300 bg-[#030814] px-2 py-1 rounded"
                        >
                          <span className="truncate">{fact}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setMemory((prev) => ({
                                ...prev,
                                facts: prev.facts.filter((f) => f !== fact),
                              }))
                            }
                            className="text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Processos Ativos + Threads + Uptime ao vivo */}
              <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
                <div className="px-2 py-1.5 rounded-lg bg-[#071125] border border-cyan-500/20">
                  <div className="text-[8px] text-slate-400">PROCESSOS</div>
                  <div className="text-cyan-200 font-bold tabular-nums">
                    {12 + (isThinking ? 4 : 0) + (stageContent ? 2 : 0)} ATIVOS
                  </div>
                </div>
                <div className="px-2 py-1.5 rounded-lg bg-[#071125] border border-cyan-500/20">
                  <div className="text-[8px] text-slate-400">THREADS</div>
                  <div className="text-rose-300 font-bold tabular-nums">
                    {telemetry.cpuCores || 8} THREADS
                  </div>
                </div>
                <div className="px-2 py-1.5 rounded-lg bg-[#071125] border border-cyan-500/20">
                  <div className="text-[8px] text-slate-400">UPTIME</div>
                  <div className="text-emerald-300 font-bold tabular-nums">
                    <LiveSessionUptime isPaused={!isAssistenteVisible || effectivePaused} />
                  </div>
                </div>
              </div>

              {/* Gráfico Tráfego de Rede ao Vivo (Chart.js) */}
              <div className="p-2 rounded-xl bg-[#071125] border border-cyan-500/25">
                <div className="flex items-center justify-between text-[9px] font-mono uppercase tracking-widest mb-1">
                  <span className="text-cyan-300 font-bold">TRÁFEGO REDE</span>
                  <span className="text-slate-400">
                    <span className="text-[#00E5FF]">RX</span> /{' '}
                    <span className="text-[#FF2A4B]">TX</span> (Mbps)
                  </span>
                </div>
                <div className="h-20 w-full">
                  <canvas ref={netChartCanvasRef} className="w-full h-full" />
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>
        </>
      )}

      {/* Barra Inferior Discreta: Assistente | Mapa | Perfil & Celular | 2.º Plano */}
      {onChangeBottomTab && (
        <nav className="shrink-0 bg-[#030814] border-t border-cyan-500/25 px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] grid grid-cols-4 gap-1 z-20">
          <button
            type="button"
            onClick={() => onChangeBottomTab('assistente')}
            className={`py-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeBottomTab === 'assistente'
                ? 'bg-cyan-500/20 border border-cyan-400/50 text-cyan-200'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Assistente</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeBottomTab('mapa')}
            className={`relative py-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeBottomTab === 'mapa'
                ? 'bg-cyan-500/20 border border-cyan-400/50 text-cyan-200'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <MapPin className="w-3.5 h-3.5 text-[#00E5FF]" />
            <span>Mapa</span>
            {incomingPending.length > 0 && (
              <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[9px] font-black">
                {incomingPending.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeBottomTab('perfil', 'perfil')}
            className={`py-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeBottomTab === 'perfil' && profileSubTab !== 'segundo_plano'
                ? 'bg-cyan-500/20 border border-cyan-400/50 text-cyan-200'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>Perfil</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeBottomTab('perfil', 'segundo_plano')}
            className={`py-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeBottomTab === 'perfil' && profileSubTab === 'segundo_plano'
                ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200'
                : bgSettings?.backgroundAllowed
                ? 'text-emerald-300 border border-emerald-500/25 bg-emerald-500/10'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <Radio
              className={`w-3.5 h-3.5 ${
                bgSettings?.backgroundAllowed ? 'text-emerald-400 animate-pulse' : ''
              }`}
            />
            <span className="truncate">2.º Plano</span>
          </button>
        </nav>
      )}

      {centeredFigure && (
        <ModuleErrorBoundary moduleName="a figura técnica" fallbackCompact>
          <React.Suspense fallback={null}>
            <LazyCenteredTechnicalFigureModal
              figure={centeredFigure}
              onClose={() => setCenteredFigure(null)}
              onNotify={onNotify}
            />
          </React.Suspense>
        </ModuleErrorBoundary>
      )}
    </div>
  );
};
