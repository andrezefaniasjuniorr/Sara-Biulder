import type { AdaptiveDocumentBlueprint } from './builder';

export type WorkspaceMode = 'jarvis' | 'builder';

export type JarvisModuleTab = 'voz' | 'sistema' | 'agenda' | 'musica' | 'documentos' | 'tarefas';

export type JarvisHeadMood = 'idle' | 'listening' | 'thinking' | 'speaking' | 'happy' | 'focus';

export interface JarvisAgendaItem {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  notes?: string;
  completed?: boolean;
  createdAt: string;
}

export interface JarvisAlarmItem {
  id: string;
  time: string; // HH:mm
  label: string;
  enabled: boolean;
  triggeredTodayDate?: string;
  targetMs?: number;
}

export interface JarvisTaskItem {
  id: string;
  title: string;
  priority: 'alta' | 'media' | 'baixa';
  done: boolean;
  createdAt: string;
}

export type LocalMediaKind = 'music' | 'video' | 'image' | 'audio' | 'document';

export interface LocalDeviceFile {
  id: string;
  name: string;
  relativePath: string;
  folderPath: string;
  extension: string;
  mimeType: string;
  size: number;
  lastModified: number;
  lastOpenedAt?: string;
  kind: LocalMediaKind;
  sourcePlatform: 'pc' | 'mobile';
  subtitleName?: string;
}

export interface JarvisTrack {
  id: string;
  title: string;
  artist: string;
  videoId?: string;
  thumbnailUrl?: string;
  watchUrl?: string;
  durationText?: string;
  source: 'youtube' | 'local';
  localFileId?: string;
  localUrl?: string;
  subtitleUrl?: string;
  extension?: string;
  sizeBytes?: number;
  folderPath?: string;
  kind?: 'music' | 'audio' | 'video';
}

export interface JarvisDocumentItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  textContent?: string;
  base64Data?: string;
  previewBlobUrl?: string;
  summary?: string;
  keyPoints?: string[];
  extractedData?: Array<{ label: string; value: string }>;
}

export interface JarvisMathStep {
  step: string;
  expression: string;
  explanation: string;
  partialResult?: string;
}

export interface JarvisExplanationSection {
  heading: string;
  body: string;
  practicalExample?: string;
}

export type Jarvis3DShape =
  | 'cube'
  | 'cuboid'
  | 'sphere'
  | 'cylinder'
  | 'cone'
  | 'pyramid'
  | 'prism'
  | 'torus'
  | 'octahedron'
  | 'atom'
  | 'car'
  | 'molecule'
  | 'vectors'
  | 'chart3d'
  | 'cartesian';

export type JarvisStageContent =
  | {
      id: string;
      kind: '3d';
      title: string;
      subtitle?: string;
      shape: Jarvis3DShape;
      dimensions?: Record<string, number>;
      unit?: string;
      labelLines?: string[];
      description?: string;
      simpleExplanation?: string;
      studyTip?: string;
      formulas?: string[];
      steps?: JarvisMathStep[];
      finalAnswer?: string;
      autoRotate?: boolean;
    }
  | {
      id: string;
      kind: 'svg';
      title: string;
      subtitle?: string;
      svgCode: string;
      visualImageDataUrl?: string;
      description?: string;
      simpleExplanation?: string;
      studyTip?: string;
      formulas?: string[];
      steps?: JarvisMathStep[];
      finalAnswer?: string;
      needsResearch?: boolean;
      researchSources?: Array<{ title: string; uri: string }>;
    }
  | {
      id: string;
      kind: 'math';
      title: string;
      problem?: string;
      simpleExplanation?: string;
      svgCode?: string;
      formulas?: string[];
      steps: JarvisMathStep[];
      finalAnswer: string;
      notes?: string;
      studyTip?: string;
    }
  | {
      id: string;
      kind: 'explanation';
      title: string;
      subtitle?: string;
      summary: string;
      simpleExplanation?: string;
      visualSvg?: string;
      visualImageDataUrl?: string;
      formula?: string;
      simplifiedFormula?: string;
      simplifiedFormulaNote?: string;
      formulaLegend?: string[];
      sections: JarvisExplanationSection[];
      exampleTitle?: string;
      exampleBody?: string;
      everydayExample?: string;
      studyTip?: string;
      quickQuestion?: string;
      needsResearch?: boolean;
      researchSources?: Array<{ title: string; uri: string }>;
    }
  | {
      id: string;
      kind: 'chart';
      title: string;
      subtitle?: string;
      chartType: 'bar' | 'line' | 'doughnut' | 'radar';
      labels: string[];
      datasets: Array<{
        label: string;
        data: number[];
        color?: string;
      }>;
      summary?: string;
    }
  | {
      id: string;
      kind: 'document';
      title: string;
      docId?: string;
      mimeType: string;
      summary: string;
      keyPoints: string[];
      extractedData: Array<{ label: string; value: string }>;
      previewUrl?: string;
      rawText?: string;
      formattedHtml?: string;
      slides?: Array<{ title: string; bullets: string[] }>;
      sheets?: Array<{ name: string; rows: string[][] }>;
      fileExtension?: string;
      fileSizeBytes?: number;
      lastOpenedAt?: string;
      relativePath?: string;
      isLocalDeviceFile?: boolean;
      localFileId?: string;
    }
  | {
      id: string;
      kind: 'html';
      title: string;
      subkind: 'site' | 'planilha' | 'apresentacao' | 'visual';
      html: string;
    }
  | {
      id: string;
      kind: 'music' | 'video';
      title: string;
      track: JarvisTrack;
    }
  | {
      id: string;
      kind: 'local_gallery';
      title: string;
      subtitle?: string;
      items: Array<{
        id: string;
        name: string;
        url: string;
        folderPath: string;
        lastModified: number;
        size: number;
        relativePath: string;
      }>;
      activeIndex: number;
    }
  | {
      id: string;
      kind: 'local_browser';
      title: string;
      subtitle?: string;
      filter: 'all' | 'music' | 'video' | 'image' | 'document' | 'pdfs' | 'recents' | 'favorites';
      query?: string;
      needsPermission?: boolean;
      items: LocalDeviceFile[];
    }
  | {
      id: string;
      kind: 'ideation';
      title: string;
      subtitle?: string;
      cards: Array<{ title: string; tag: string; detail: string; audioText?: string; audioLang?: 'pt-PT' | 'en-US' | 'fr-FR' }>;
    }
  | {
      id: string;
      kind: 'quiz';
      title: string;
      subtitle?: string;
      questions: Array<{
        question: string;
        options: string[];
        correctIndex: number;
        explanation: string;
      }>;
    }
  | {
      id: string;
      kind: 'flashcards';
      title: string;
      subtitle?: string;
      cards: Array<{
        front: string;
        back: string;
        hint?: string;
        lang?: 'pt-PT' | 'en-US' | 'fr-FR';
      }>;
    }
  | {
      id: string;
      kind: 'generated_image';
      title: string;
      prompt: string;
      imageUrl?: string;
      isGenerating?: boolean;
      generationStageLabel?: string;
      isTopQuality?: boolean;
      awaitingStyle?: boolean;
      style?: 'realistic' | 'drawing' | 'pixar3d';
      seed?: number;
      errorMessage?: string;
    };

export interface JarvisConversationEntry {
  id: string;
  sender: 'user' | 'sara';
  text: string;
  timestamp: string;
  stageAttachedTitle?: string;
  imageUrl?: string;
  generatedImagePrompt?: string;
  generatedImageStyle?: 'realistic' | 'drawing' | 'pixar3d';
  generatedImageSeed?: number;
  generatedImageTopQuality?: boolean;
  awaitingImageStyle?: boolean;
  isGeneratingImage?: boolean;
  generationStageLabel?: string;
  webActionUrl?: string;
  webActionLabel?: string;
  webActionBlocked?: boolean;
  figureSvg?: string;
  figureImageDataUrl?: string;
  figureTitle?: string;
  figureSubtitle?: string;
  figureDescription?: string;
  isResearchingFigure?: boolean;
  researchSources?: Array<{ title: string; uri: string }>;
  previewSummary?: string;
  previewColumns?: JarvisExplanationSection[];
  previewFormula?: string;
  previewSimplifiedFormula?: string;
  previewSimplifiedFormulaNote?: string;
  previewFormulaLegend?: string[];
  previewSolvedExample?: { title: string; body: string };
  previewEverydayExample?: string;
  previewQuickQuestion?: string;
  generatedDocument?: AdaptiveDocumentBlueprint;
  webImages?: Array<{
    imageUrl: string;
    thumbnailUrl?: string;
    sourceUrl: string;
    title: string;
    sourceDomain?: string;
  }>;
  webImagesNotice?: string;
}

export type JarvisDomainTopic =
  | 'music'
  | 'builder'
  | 'electricity'
  | 'home'
  | 'study'
  | 'agenda'
  | 'system'
  | 'general';

export interface JarvisMemoryState {
  userName: string;
  preferences: string[];
  facts: string[];
  likedTracks?: JarvisTrack[];
  smartDevices?: Record<string, boolean | string>;
  preferredMediaSource?: 'internet' | 'local';
  localFavorites?: string[];
  localRecents?: Array<{
    id: string;
    name: string;
    relativePath: string;
    kind: LocalMediaKind;
    lastOpenedAt: string;
  }>;
  lastRoutineGreetingDate?: string;
  lastVisitDate?: string;
  lastActiveProjectName?: string;
  lastTopic?: string;
  lastDomain?: JarvisDomainTopic;
}

export interface JarvisActionPayload {
  type:
    | 'add_agenda'
    | 'add_alarm'
    | 'add_task'
    | 'complete_task'
    | 'play_music'
    | 'play_video'
    | 'pause_music'
    | 'resume_music'
    | 'next_music'
    | 'prev_music'
    | 'mute_music'
    | 'toggle_shuffle'
    | 'toggle_loop'
    | 'like_music'
    | 'identify_music'
    | 'close_media'
    | 'set_volume'
    | 'close_stage'
    | 'open_module'
    | 'open_panel'
    | 'close_panel'
    | 'show_3d'
    | 'show_svg'
    | 'show_math'
    | 'show_explanation'
    | 'show_chart'
    | 'show_document'
    | 'show_html'
    | 'show_ideation'
    | 'show_quiz'
    | 'show_flashcards'
    | 'read_aloud'
    | 'remember_fact'
    | 'toggle_focus'
    | 'switch_mode'
    | 'build_in_builder'
    | 'generate_image'
    | 'show_google_image';
  prompt?: string;
  style?: string;
  goal?: string;
  title?: string;
  subtitle?: string;
  shape?: Jarvis3DShape;
  dimensions?: Record<string, number>;
  unit?: string;
  labelLines?: string[];
  autoRotate?: boolean;
  date?: string;
  time?: string;
  notes?: string;
  label?: string;
  priority?: 'alta' | 'media' | 'baixa';
  query?: string;
  artist?: string;
  videoId?: string;
  thumbnailUrl?: string;
  watchUrl?: string;
  durationText?: string;
  delta?: number;
  volume?: number;
  moduleTab?: JarvisModuleTab;
  svgCode?: string;
  visualSvg?: string;
  visualImageDataUrl?: string;
  needsResearch?: boolean;
  researchTopic?: string;
  researchSources?: Array<{ title: string; uri: string }>;
  description?: string;
  problem?: string;
  simpleExplanation?: string;
  studyTip?: string;
  formula?: string;
  simplifiedFormula?: string;
  simplifiedFormulaNote?: string;
  formulaLegend?: string[];
  formulas?: string[];
  steps?: JarvisMathStep[];
  finalAnswer?: string;
  sections?: JarvisExplanationSection[];
  exampleTitle?: string;
  exampleBody?: string;
  everydayExample?: string;
  quickQuestion?: string;
  chartType?: 'bar' | 'line' | 'doughnut' | 'radar';
  labels?: string[];
  datasets?: Array<{ label: string; data: number[]; color?: string }>;
  summary?: string;
  keyPoints?: string[];
  extractedData?: Array<{ label: string; value: string }>;
  subkind?: 'site' | 'planilha' | 'apresentacao' | 'visual';
  html?: string;
  cards?: Array<Record<string, any>>;
  questions?: Array<{
    question: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }>;
  text?: string;
  fact?: string;
  enabled?: boolean;
  target?: WorkspaceMode;
}

export interface JarvisBuilderContext {
  activeProjectName?: string;
  activeProjectFiles?: string[];
  isBuilding?: boolean;
  phase?: string;
  progressPct?: number;
  currentStepLabel?: string;
  activeFile?: string;
  elapsedSeconds?: number;
}

export interface JarvisAssistantResponse {
  reply: string;
  chatSummary?: string;
  voiceSummary: string;
  mood?: JarvisHeadMood;
  actions?: JarvisActionPayload[];
  modelUsed?: string;
}

export interface JarvisWeatherInfo {
  tempC: number | null;
  feelsLikeC: number | null;
  humidityPct: number | null;
  windKmh: number | null;
  windDirectionDeg?: number | null;
  windDirectionLabel?: string | null;
  uvIndex?: number | null;
  hourlyForecast?: Array<{
    time: string;
    tempC: number;
    condition: string;
    uv?: number | null;
  }>;
  condition: string;
  city: string;
  isDay?: boolean;
  loadedFromApi: boolean;
  updatedAt?: string;
  errorMsg?: string;
}

export interface JarvisHudLiveFeed {
  fx: {
    mznPerUsd: string | null;
    mznPerEur: string | null;
    mznPerZar: string | null;
    updatedAt?: string;
  } | null;
  news: string[];
  loadedAt: string;
}

export interface JarvisSystemTelemetry {
  cpuCores: number | null;
  deviceMemoryGb: number | null;
  jsHeapUsedMb: number | null;
  jsHeapLimitMb: number | null;
  batteryPct: number | null;
  batteryCharging: boolean | null;
  online: boolean;
  networkType: string | null;
  downlinkMbps: number | null;
  rttMs: number | null;
  timezone: string;
}

export interface JarvisMediaStateContext {
  hasActiveMedia: boolean;
  mediaKind?: 'music' | 'video';
  mediaSource?: 'youtube' | 'local';
  mediaTitle?: string;
  mediaArtist?: string;
  isPaused: boolean;
  volume: number;
  isMuted?: boolean;
  isShuffled?: boolean;
  isLooped?: boolean;
  isLiked?: boolean;
  activeStageKind?: JarvisStageContent['kind'];
  activeStageTitle?: string;
}
