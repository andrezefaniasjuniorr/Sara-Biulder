export type FileKey = string;

export type ProjectFiles = Record<string, string>;

export type ProjectType = 'Site' | 'App' | 'Jogo';

export type AgentMode = 'manual' | 'automatic';

export type VoiceLevel = 'short' | 'medium' | 'full';

export type ProjectStatus = 'Em construção' | 'Pausado' | 'Pronto';

export interface VersionSnapshot {
  id: string;
  label: string;
  timestamp: string;
  files: ProjectFiles;
}

export interface DocumentVersionSnapshot {
  id: string;
  versionNumber: number;
  label: string;
  title?: string;
  format?: DocumentFormat;
  timestamp: string;
  createdAt?: string;
  blueprint: AdaptiveDocumentBlueprint;
}

export interface ProjectRecord {
  id: string;
  name: string;
  type: ProjectType;
  status?: ProjectStatus;
  files: ProjectFiles;
  createdAt: string;
  updatedAt: string;
  syncedToFirebase?: boolean;
  versions?: VersionSnapshot[];
  documentVersions?: DocumentVersionSnapshot[];
}

export interface AttachedFile {
  name: string;
  size: number;
  type: string;
  content?: string;
  imageData?: {
    data: string;
    mimeType: string;
    previewUrl: string;
  };
}

export interface BuildStep {
  id: number;
  label: string;
  status: 'pending' | 'running' | 'done';
}

export interface LiveBuildInfo {
  isBuilding: boolean;
  phase: 'idle' | 'thinking' | 'planning' | 'building' | 'testing' | 'fixing';
  elapsedSeconds: number;
  planSentence?: string;
  currentStepLabel?: string;
  steps: BuildStep[];
  activeFile?: string;
  createdFiles: string[];
  completedFiles?: string[];
  modelUsed?: string;
}

export type SaraPlatformActionType =
  | 'open_editor'
  | 'open_editor_fullscreen'
  | 'open_files'
  | 'open_console'
  | 'show_preview'
  | 'open_preview_fullscreen'
  | 'close_preview_fullscreen'
  | 'toggle_presentation'
  | 'close_overlay'
  | 'preview_mobile'
  | 'preview_tablet'
  | 'preview_desktop'
  | 'open_projects'
  | 'open_settings'
  | 'open_deploy'
  | 'create_project'
  | 'open_project'
  | 'delete_project'
  | 'rename_project'
  | 'duplicate_project'
  | 'save_project'
  | 'focus_file'
  | 'delete_file'
  | 'refresh_preview'
  | 'undo_version'
  | 'download_zip'
  | 'push_github'
  | 'clear_chat'
  | 'switch_manual'
  | 'switch_automatic'
  | 'pause_mission'
  | 'resume_mission'
  | 'open_report'
  | 'fix_error'
  | 'open_builder_mode'
  | 'open_jarvis_mode';

export interface SaraPlatformAction {
  type: SaraPlatformActionType;
  name?: string;
  path?: string;
  projectType?: ProjectType;
}

export interface ScreenContextInfo {
  activeTab: RightPanelTab;
  previewDevice: PreviewDevice;
  activeFile: string;
  projectName: string;
  isEditorFullscreen: boolean;
  isPreviewFullscreen?: boolean;
  hasExistingCode: boolean;
  availableProjects?: string[];
  openModal?: 'projects' | 'settings' | 'deploy' | 'presentation' | null;
}

export interface SmartIdeaItem {
  title: string;
  reason: string;
}

export interface PendingVoiceConfirmation {
  id: string;
  title: string;
  question: string;
  action:
    | { type: 'push_github' }
    | { type: 'clear_chat' }
    | { type: 'destructive_prompt'; prompt: string; source: 'text' | 'voice' }
    | { type: 'smart_ideas'; ideas: SmartIdeaItem[]; projectName?: string };
}

export type BuilderStackType = 'nextjs-vite-tsx' | 'android-kotlin' | 'hybrid-web-android';

export type BuilderAgentRole = 'ARQUITETA' | 'CONSTRUTORA' | 'DESIGNER' | 'TESTADORA' | 'GESTORA';

export interface BuilderAgentTelemetry {
  role: BuilderAgentRole;
  keySlot: number;
  modelUsed?: string;
  status: 'idle' | 'working' | 'done' | 'failover';
}

export type BuilderV2Phase =
  | 'idle'
  | 'briefing'
  | 'awaiting_approval'
  | 'building_parts'
  | 'completed';

export interface BuilderProjectPart {
  id: number;
  title: string;
  description: string;
  targetFiles: string[];
  status: 'pending' | 'running' | 'done' | 'error';
  attempts: number;
}

export interface BuilderProjectContract {
  projectName: string;
  stack: BuilderStackType;
  audience: string;
  purpose: string;
  colors: string;
  designTokens?: Record<string, string>;
  pages: string[];
  functions: string[];
  userFlow?: string[];
  folderTree: string[];
  partsQueue: BuilderProjectPart[];
  currentPartIndex: number;
  completedParts: string[];
  phase: BuilderV2Phase;
  locked: boolean;
  initialPrompt?: string;
  imageAnalysisSummary?: string;
  updatedAt: string;
  lastAuditSummary?: string;
}

export interface BuilderV2DeliveryReport {
  doneItems: string[];
  missingItems: string[];
  createdFiles: string[];
  testPassed: boolean;
  testSummary: string;
  simplifiedNotice?: string;
  addedDependencies?: string[];
  hasNextPart: boolean;
  nextPartTitle?: string;
}

export type DocumentFormat = 'pdf' | 'slides' | 'word' | 'excel';

export type DocumentEditorialStyle =
  | 'tecnico_profissional'
  | 'executivo_moderno'
  | 'academico_formal'
  | 'criativo_visual';

export type DocumentCoverVariant =
  | 'band_top'
  | 'split_left'
  | 'centered_formal'
  | 'full_dark_accent';

export type DocumentConclusionVariant =
  | 'checklist'
  | 'perguntas_chave'
  | 'plano_acao'
  | 'resumo_visual';

export interface DocumentTypographyConfig {
  fontFamily: 'times' | 'helvetica' | 'courier' | 'calibri' | 'montserrat';
  bodyFontSizePt: number;
  titleFontSizePt: number;
  noteFontSizePt: number;
  lineSpacing: number;
  marginCm: number;
  alignment: 'justify' | 'left' | 'center';
}

export type DocumentThemeCategory =
  | 'resume'
  | 'company_report'
  | 'school_presentation'
  | 'business_proposal'
  | 'quick_summary'
  | 'marketing_pitch'
  | 'site_capture'
  | 'financial_ledger'
  | 'technical_manual'
  | 'custom';

export interface DocumentChartSpec {
  type: 'bar' | 'line' | 'pie';
  title: string;
  labels: string[];
  series: Array<{
    name: string;
    values: number[];
  }>;
  unit?: string;
}

export type DocumentDiagramKind =
  | 'flowchart'
  | 'electrostatics'
  | 'electrodynamics'
  | 'electrostatics_vs_electrodynamics'
  | 'oersted'
  | 'faraday_induction'
  | 'photosynthesis'
  | 'water_cycle'
  | 'joule_effect'
  | 'electrical_panel'
  | 'grounding_schema'
  | 'overload_curve'
  | 'coil'
  | 'magnet'
  | 'pneumatic_cylinder'
  | 'electric_motor'
  | 'transformer'
  | 'circuit_breaker'
  | 'resistor_circuit'
  | 'capacitor'
  | 'relay_contactor'
  | 'pump_valve'
  | 'solar_battery'
  | 'architecture'
  | 'cycle';

export interface DocumentDiagramSpec {
  kind: DocumentDiagramKind;
  title: string;
  caption?: string;
  svgMarkup?: string;
  legend?: string[];
  nodes: Array<{
    title: string;
    detail?: string;
    badge?: string;
  }>;
}

export interface DocumentTableSpec {
  title?: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  summaryRow?: Array<string | number>;
}

export type DocumentBlockType =
  | 'heading'
  | 'subheading'
  | 'paragraph'
  | 'bullets'
  | 'numbered_list'
  | 'callout'
  | 'kpi_row'
  | 'table'
  | 'chart'
  | 'diagram'
  | 'two_column'
  | 'timeline'
  | 'pricing_cards'
  | 'contract_signature'
  | 'visual_banner'
  | 'page_break';

export interface DocumentBlock {
  type: DocumentBlockType;
  title?: string;
  text?: string;
  items?: string[];
  accentLabel?: string;
  caption?: string;
  figureNumber?: number;
  kpis?: Array<{ label: string; value: string; note?: string }>;
  table?: DocumentTableSpec;
  chart?: DocumentChartSpec;
  diagram?: DocumentDiagramSpec;
  leftColumn?: { title: string; items: string[] };
  rightColumn?: { title: string; items: string[] };
  timelineSteps?: Array<{ step: string; title: string; detail: string }>;
  pricingTiers?: Array<{ name: string; price: string; highlight?: boolean; features: string[] }>;
  contractParties?: { provider: string; client: string; termsSummary: string; validity?: string };
}

export type SlideLayoutVariant =
  | 'hero_cover'
  | 'agenda_grid'
  | 'split_visual'
  | 'kpi_metrics'
  | 'comparison_table'
  | 'chart_focus'
  | 'diagram_flow'
  | 'big_number'
  | 'full_image_quote'
  | 'timeline_steps'
  | 'quote_highlight'
  | 'two_column'
  | 'pricing_cards'
  | 'closing_cta';

export interface DocumentSlideSpec {
  slideNumber: number;
  layout: SlideLayoutVariant;
  title: string;
  subtitle?: string;
  accentTag?: string;
  bodyText?: string;
  bullets?: string[];
  bigNumber?: { value: string; label: string; impactPhrase: string };
  kpis?: Array<{ label: string; value: string; note?: string }>;
  table?: DocumentTableSpec;
  chart?: DocumentChartSpec;
  diagram?: DocumentDiagramSpec;
  leftColumn?: { title: string; items: string[] };
  rightColumn?: { title: string; items: string[] };
  timelineSteps?: Array<{ step: string; title: string; detail: string }>;
  pricingTiers?: Array<{ name: string; price: string; highlight?: boolean; features: string[] }>;
  callout?: string;
  visualCaption?: string;
  speakerNotes?: string;
}

export interface ExcelSheetSpec {
  name: string;
  subtitle?: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  summaryNote?: string;
  highlightTotals?: boolean;
}

export interface DocumentPalette {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  surface: string;
  text: string;
  mutedText: string;
}

export interface DocumentQualityCheckItem {
  id: string;
  label: string;
  ok: boolean;
  detail?: string;
}

export interface DocumentQualityAudit {
  passed: boolean;
  checks: DocumentQualityCheckItem[];
  autoFixed: string[];
}

export interface AdaptiveDocumentBlueprint {
  id: string;
  format: DocumentFormat;
  title: string;
  subtitle?: string;
  authorOrOrg?: string;
  dateLabel: string;
  themeCategory: DocumentThemeCategory;
  editorialStyle?: DocumentEditorialStyle;
  coverVariant?: DocumentCoverVariant;
  conclusionVariant?: DocumentConclusionVariant;
  typography?: DocumentTypographyConfig;
  complexity: 'simple' | 'moderate' | 'complex';
  thinkingSummary: string;
  structureSignature: string;
  requestedCount?: number;
  estimatedPages?: number;
  includeCover: boolean;
  includeToc: boolean;
  palette: DocumentPalette;
  blocks: DocumentBlock[];
  slides: DocumentSlideSpec[];
  sheets: ExcelSheetSpec[];
  references?: string[];
  qualityAudit?: DocumentQualityAudit;
  savedStoragePath?: string;
  savedFileName?: string;
  engineUsed?: string;
  sourceSiteName?: string;
  versionNumber?: number;
  projectId?: string;
  isLiveDraft?: boolean;
  createdAt: string;
}

export interface DocumentStorageEntry {
  id: string;
  nome: string;
  titulo: string;
  tipo: DocumentFormat | 'image' | 'upload';
  data: string;
  createdAt: string;
  tema: string;
  caminho: string;
  sizeBytes?: number;
  engineUsed?: string;
  savedImages?: string[];
  blueprint?: AdaptiveDocumentBlueprint;
  dataUrl?: string;
}

export interface DocumentDependencyStatus {
  ok: boolean;
  activeEngine: string;
  pythonReady: boolean;
  python: {
    available: boolean;
    pythonVersion: string | null;
    packages: Record<string, boolean>;
    missing: string[];
    installCommand: string;
  };
  nodePackages: Record<string, boolean>;
  storageReady: boolean;
  checkedAt: string;
}

export interface ChatCodeBlock {
  path: string;
  code: string;
  language: string;
}

export interface ChatMessage {
  id: string;
  sender: 'sara' | 'user';
  text: string;
  imageUrl?: string;
  generatedImagePrompt?: string;
  generatedImageStyle?: 'realistic' | 'drawing' | 'pixar3d';
  generatedImageSeed?: number;
  generatedImageTopQuality?: boolean;
  awaitingImageStyle?: boolean;
  isGeneratingImage?: boolean;
  generatedDocument?: AdaptiveDocumentBlueprint;
  attachedFileName?: string;
  timestamp: string;
  mode?: 'conversation' | 'builder' | 'mission' | 'error-fix' | 'manual-proposal' | 'contract-proposal' | 'briefing' | 'scope-guard' | 'document';
  suggestion?: string;
  architectureSummary?: string;
  strategicImprovements?: string[];
  smartIdeas?: SmartIdeaItem[];
  imageAnalysisSummary?: string;
  voiceDelivered?: boolean;
  hasCodeUpdate?: boolean;
  engineLabel?: string;
  errorContext?: string;
  codeBlocks?: ChatCodeBlock[];
  contractCard?: BuilderProjectContract;
  deliveryReport?: BuilderV2DeliveryReport;
  agentTelemetry?: BuilderAgentTelemetry[];
  scopeDriftPrompt?: {
    pendingUserRequest: string;
    summary: string;
  };
  buildSummary?: {
    elapsedSeconds: number;
    filesCreated: string[];
    steps: BuildStep[];
    modelUsed?: string;
  };
}

export type ConsoleLevel = 'log' | 'info' | 'warn' | 'error' | 'success' | 'command';

export interface ConsoleEntry {
  id: string;
  level: ConsoleLevel;
  message: string;
  timestamp: string;
  source?: string;
}

export type PreviewDevice = 'desktop' | 'tablet' | 'mobile';
export type RightPanelTab = 'files' | 'editor' | 'console';
export type MobilePanelTab = 'chat' | 'preview' | 'code' | 'console';

export interface MissionTask {
  id: number;
  title: string;
  description: string;
  status: 'pending' | 'running' | 'done' | 'error';
  attempts: number;
}

export interface MissionReport {
  goal: string;
  projectName: string;
  startedAt: string;
  finishedAt: string;
  elapsedSeconds: number;
  completedCount: number;
  totalCount: number;
  errorsFixed: number;
  remainingErrors: number;
  githubUrl?: string;
  firebaseSynced: boolean;
  notes: string[];
  sleptOvernight?: boolean;
}

export interface MissionState {
  active: boolean;
  paused: boolean;
  goal: string;
  tasks: MissionTask[];
  currentIndex: number;
  errorCount: number;
  errorsFixed: number;
  elapsedSeconds: number;
  startedAt?: string;
  notes: string[];
  finished: boolean;
  report?: MissionReport;
}

export interface ManualProposalState {
  active: boolean;
  goal: string;
  currentStepIndex: number;
  totalEstimatedSteps: number;
  stepsQueue: Array<{ title: string; description: string }>;
  pendingPromptForSara: string;
}

export interface FirebaseUserProfile {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}
