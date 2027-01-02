import type {
  JarvisActionPayload,
  JarvisAgendaItem,
  JarvisAlarmItem,
  JarvisAssistantResponse,
  JarvisBuilderContext,
  JarvisConversationEntry,
  JarvisDocumentItem,
  JarvisHeadMood,
  JarvisHudLiveFeed,
  JarvisMediaStateContext,
  JarvisMemoryState,
  JarvisModuleTab,
  JarvisSystemTelemetry,
  JarvisTaskItem,
  JarvisTrack,
  JarvisWeatherInfo,
} from '../types/jarvis';
import { getSavedGeminiKey } from './saraAiService';
import type { SaraUserIdentityPayload } from '../types/auth';
import { sanitizeNonOwnerAiReply } from './authService';
import {
  extractReadySentences,
  normalizePhoneticVoiceTranscript,
} from '../utils/voiceService';
import { getMaputoNowParts, resolvePortugueseDate } from '../utils/timeAgendaService';
import {
  CACHE_30_MIN_MS,
  getSavedSpeechStyle,
  getSavedUserAreaProfile,
  isUserJoking,
  isUserSadOrTired,
  isVigiaModeActive,
  isWeatherOrLocationQuery,
  nextReplyShouldIncludeLightHumor,
  pickNonRepeatingJoke,
  sanitizeOutgoingFormalText,
  SARA_ALARMS_SYNC_EVENT,
} from './saraPrefsService';
import type { DocumentDiagramKind } from '../types/builder';
import {
  hasKnownBuiltInDiagram,
  inferDetailedDiagramSubject,
  isSvgComplexEnough,
  resolveComplexSvgForDiagram,
  sanitizeSvgNoSara,
} from './technicalSvgEngine';

const ENGINEERING_DIAGRAM_KINDS = new Set<DocumentDiagramKind>([
  'coil',
  'magnet',
  'pneumatic_cylinder',
  'electric_motor',
  'transformer',
  'circuit_breaker',
  'grounding_schema',
  'electrical_panel',
  'overload_curve',
  'resistor_circuit',
  'capacitor',
  'relay_contactor',
  'pump_valve',
  'solar_battery',
  'electrostatics',
  'electrodynamics',
  'electrostatics_vs_electrodynamics',
  'oersted',
  'faraday_induction',
  'photosynthesis',
  'water_cycle',
  'joule_effect',
]);

const JARVIS_STORAGE_KEYS = {
  agenda: 'sara_jarvis_agenda_v1',
  alarms: 'sara_jarvis_alarms_v1',
  tasks: 'sara_jarvis_tasks_v1',
  memory: 'sara_jarvis_memory_v1',
  docs: 'sara_jarvis_docs_v1',
  chat: 'sara_jarvis_chat_v1',
  playlist: 'sara_jarvis_playlist_v1',
  weather: 'sara_jarvis_weather_v1',
  hudFeed: 'sara_jarvis_hud_feed_v1',
};

function scopedJarvisKey(baseKey: string, userId?: string): string {
  return userId ? `${baseKey}_${userId}` : baseKey;
}

const DEFAULT_WEATHER_COORDS = {
  lat: -23.865,
  lon: 35.3833,
  city: 'Localização sob pedido',
};

const LEGACY_MOCK_AGENDA_IDS = new Set(['ag_welcome']);
const LEGACY_MOCK_TASK_IDS = new Set(['tsk_1']);
const LEGACY_MOCK_TRACK_IDS = new Set(['synth_stark_pulse', 'yt_lofi_study', 'synth_neon_drive']);

export const DEFAULT_JARVIS_MEMORY: JarvisMemoryState = {
  userName: 'Utilizador',
  preferences: [],
  facts: [],
};

export const DEFAULT_JARVIS_TRACKS: JarvisTrack[] = [];

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): boolean {
  try {
    const serialized = JSON.stringify(value);
    localStorage.setItem(key, serialized);
    const readBack = localStorage.getItem(key);
    return readBack === serialized;
  } catch {
    return false;
  }
}

const OWNER_DEFAULT_PREFS = [
  'Estúdio SARA em 2.º plano automático para pedidos de site ou aplicação',
];

const OWNER_DEFAULT_FACTS = [
  'Criador e Dono: Eletro-Júnior',
  'Estilo de comunicação: português formal simples, sem gírias',
];

export function loadJarvisLocalBundle(
  userId?: string,
  callName?: string,
  isGuest = false,
  isOwner = false
) {
  const userArea = getSavedUserAreaProfile(userId).area;
  const areaFact = userArea ? [`Área de interesse/trabalho do utilizador: ${userArea}`] : [];
  const defaultMemory: JarvisMemoryState = isOwner && !isGuest
    ? {
        userName: callName || 'Eletro-Júnior',
        preferences: OWNER_DEFAULT_PREFS,
        facts: [...OWNER_DEFAULT_FACTS, ...areaFact],
        likedTracks: [],
        smartDevices: {
          luz: false,
          ventoinha: false,
          ac: false,
          porta: 'trancada',
          tomada: true,
        },
        lastDomain: 'general',
      }
    : {
        userName: callName || DEFAULT_JARVIS_MEMORY.userName,
        preferences: [],
        facts: areaFact,
        likedTracks: [],
        smartDevices: {
          luz: false,
          ventoinha: false,
          ac: false,
          porta: 'trancada',
          tomada: true,
        },
        lastDomain: 'general',
      };

  if (isGuest || (userId && userId.startsWith('guest_'))) {
    return {
      agenda: [] as JarvisAgendaItem[],
      alarms: [] as JarvisAlarmItem[],
      tasks: [] as JarvisTaskItem[],
      memory: defaultMemory,
      documents: [] as JarvisDocumentItem[],
      conversation: [] as JarvisConversationEntry[],
      playlist: [] as JarvisTrack[],
    };
  }

  const rawAgenda = safeReadJson<JarvisAgendaItem[]>(scopedJarvisKey(JARVIS_STORAGE_KEYS.agenda, userId), []);
  const agenda = Array.isArray(rawAgenda)
    ? rawAgenda.filter((item) => item && !LEGACY_MOCK_AGENDA_IDS.has(item.id))
    : [];

  const rawTasks = safeReadJson<JarvisTaskItem[]>(scopedJarvisKey(JARVIS_STORAGE_KEYS.tasks, userId), []);
  const tasks = Array.isArray(rawTasks)
    ? rawTasks.filter((item) => item && !LEGACY_MOCK_TASK_IDS.has(item.id))
    : [];

  const rawPlaylist = safeReadJson<JarvisTrack[]>(scopedJarvisKey(JARVIS_STORAGE_KEYS.playlist, userId), []);
  const playlist = Array.isArray(rawPlaylist)
    ? rawPlaylist.filter(
        (tr) =>
          tr &&
          tr.source === 'youtube' &&
          Boolean(tr.videoId) &&
          !LEGACY_MOCK_TRACK_IDS.has(tr.id) &&
          !tr.id.startsWith('synth_')
      )
    : [];

  const rawMem = safeReadJson<JarvisMemoryState>(
    scopedJarvisKey(JARVIS_STORAGE_KEYS.memory, userId),
    defaultMemory
  );
  const cleanedFacts = (rawMem?.facts || []).filter(
    (f) => !/\b(luanda|angola|matola|iicem|inhambane|eletricidade\s+industrial|g[ií]rias)\b/i.test(f)
  );
  const cleanedPrefs = (rawMem?.preferences || []).filter(
    (p) => !/\b(luanda|angola|matola|inhambane|g[ií]rias)\b/i.test(p)
  );
  const mergedOwnerFacts =
    isOwner && !isGuest
      ? Array.from(new Set([...OWNER_DEFAULT_FACTS, ...areaFact, ...cleanedFacts])).slice(-25)
      : Array.from(new Set([...areaFact, ...cleanedFacts])).slice(-25);

  const memory: JarvisMemoryState = {
    userName: callName || rawMem?.userName || defaultMemory.userName,
    preferences:
      cleanedPrefs.length > 0
        ? cleanedPrefs
        : defaultMemory.preferences,
    facts: mergedOwnerFacts,
    lastRoutineGreetingDate: rawMem?.lastRoutineGreetingDate,
    lastVisitDate: rawMem?.lastVisitDate,
    lastActiveProjectName: rawMem?.lastActiveProjectName,
    lastTopic: rawMem?.lastTopic,
    likedTracks: Array.isArray(rawMem?.likedTracks) ? rawMem.likedTracks : [],
    smartDevices: rawMem?.smartDevices || defaultMemory.smartDevices,
    lastDomain: rawMem?.lastDomain || 'general',
  };

  // Remove eventual cache antigo de Luanda/Angola/Matola
  try {
    const cachedW = safeReadJson<{ ts: number; data: JarvisWeatherInfo } | null>(
      JARVIS_STORAGE_KEYS.weather,
      null
    );
    if (cachedW?.data?.city && /\b(luanda|angola|matola)\b/i.test(cachedW.data.city)) {
      localStorage.removeItem(JARVIS_STORAGE_KEYS.weather);
    }
  } catch {
    // ignore
  }

  const rawChat = safeReadJson<JarvisConversationEntry[]>(
    scopedJarvisKey(JARVIS_STORAGE_KEYS.chat, userId),
    []
  );
  const conversation = Array.isArray(rawChat)
    ? rawChat.map((entry) => ({
        ...entry,
        isGeneratingImage: false,
        imageUrl: entry?.imageUrl?.startsWith('blob:') ? undefined : entry?.imageUrl,
      }))
    : [];

  return {
    agenda,
    alarms: safeReadJson<JarvisAlarmItem[]>(scopedJarvisKey(JARVIS_STORAGE_KEYS.alarms, userId), []),
    tasks,
    memory,
    documents: safeReadJson<JarvisDocumentItem[]>(scopedJarvisKey(JARVIS_STORAGE_KEYS.docs, userId), []),
    conversation,
    playlist,
  };
}

export function saveJarvisAgenda(items: JarvisAgendaItem[], userId?: string, isGuest = false): boolean {
  if (isGuest || userId?.startsWith('guest_')) return true;
  return safeWriteJson(scopedJarvisKey(JARVIS_STORAGE_KEYS.agenda, userId), items);
}

export function loadJarvisAlarms(userId?: string, isGuest = false): JarvisAlarmItem[] {
  if (isGuest || userId?.startsWith('guest_')) return [];
  const raw = safeReadJson<JarvisAlarmItem[]>(scopedJarvisKey(JARVIS_STORAGE_KEYS.alarms, userId), []);
  return Array.isArray(raw) ? raw : [];
}

export function saveJarvisAlarms(
  items: JarvisAlarmItem[],
  userId?: string,
  isGuest = false
): boolean {
  if (isGuest || userId?.startsWith('guest_')) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(SARA_ALARMS_SYNC_EVENT, { detail: { userId, items } })
      );
    }
    return true;
  }
  const ok = safeWriteJson(scopedJarvisKey(JARVIS_STORAGE_KEYS.alarms, userId), items);
  if (ok && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(SARA_ALARMS_SYNC_EVENT, { detail: { userId, items } })
    );
  }
  return ok;
}

export function saveJarvisTasks(items: JarvisTaskItem[], userId?: string, isGuest = false) {
  if (isGuest || userId?.startsWith('guest_')) return;
  safeWriteJson(scopedJarvisKey(JARVIS_STORAGE_KEYS.tasks, userId), items);
}

export function saveJarvisMemory(memory: JarvisMemoryState, userId?: string, isGuest = false) {
  if (isGuest || userId?.startsWith('guest_')) return;
  safeWriteJson(scopedJarvisKey(JARVIS_STORAGE_KEYS.memory, userId), memory);
}

export function saveJarvisDocuments(docs: JarvisDocumentItem[], userId?: string, isGuest = false) {
  if (isGuest || userId?.startsWith('guest_')) return;
  const compact = docs.slice(0, 20).map((d) => ({
    ...d,
    base64Data: undefined,
    previewBlobUrl: undefined,
    textContent: d.textContent ? d.textContent.slice(0, 6000) : undefined,
  }));
  safeWriteJson(scopedJarvisKey(JARVIS_STORAGE_KEYS.docs, userId), compact);
}

export function saveJarvisConversation(entries: JarvisConversationEntry[], userId?: string, isGuest = false) {
  if (isGuest || userId?.startsWith('guest_')) return;
  const recent = entries.slice(-40);
  let keptImages = 0;
  const compact: JarvisConversationEntry[] = [...recent]
    .reverse()
    .map((entry) => {
      if (entry.imageUrl && entry.imageUrl.startsWith('blob:')) {
        return { ...entry, imageUrl: undefined, isGeneratingImage: false };
      }
      if (entry.imageUrl && entry.imageUrl.startsWith('data:image/')) {
        if (keptImages < 2) {
          keptImages += 1;
          return { ...entry, isGeneratingImage: false };
        }
        return { ...entry, imageUrl: undefined, isGeneratingImage: false };
      }
      return entry.isGeneratingImage ? { ...entry, isGeneratingImage: false } : entry;
    })
    .reverse();
  safeWriteJson(scopedJarvisKey(JARVIS_STORAGE_KEYS.chat, userId), compact);
}

export function saveJarvisPlaylist(tracks: JarvisTrack[], userId?: string, isGuest = false) {
  if (isGuest || userId?.startsWith('guest_')) return;
  safeWriteJson(scopedJarvisKey(JARVIS_STORAGE_KEYS.playlist, userId), tracks.slice(0, 25));
}

function documentAttachmentMime(doc: JarvisDocumentItem): string {
  if (doc.mimeType) return doc.mimeType;
  const lower = doc.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'text/plain';
}

export function sanitizeAssistantPlainText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<\/?JARVIS_[A-Z_]+>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/```[\s\S]*$/g, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/https?:\/\/[^\s)>"']+/gi, '')
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/\*\*([\s\S]*?)\*\*/g, '$1')
    .replace(/__([\s\S]*?)__/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|$|[.,!?;:])/g, '$1$2')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[*•]\s+/gm, '- ')
    .replace(/\*/g, '')
    .replace(/\|/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeJarvisAction(act: any): JarvisActionPayload {
  const normalized: JarvisActionPayload = { ...act };
  if (normalized.type === 'open_module' && !normalized.moduleTab && act?.module) {
    normalized.moduleTab = act.module as JarvisModuleTab;
  }
  if (normalized.type === 'add_agenda') {
    const rawDate = String(act?.date || '').trim();
    const resolved = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? { dateIso: rawDate }
      : resolvePortugueseDate(`${rawDate} ${act?.title || ''} ${act?.notes || ''}`);
    normalized.date = resolved.dateIso || getMaputoNowParts().isoDate;
    normalized.time = String(act?.time || '09:00').trim();
    normalized.title = String(act?.title || 'Compromisso').trim();
  }
  if (normalized.type === 'show_3d') {
    normalized.shape = (act?.shape || 'cube') as JarvisActionPayload['shape'];
    normalized.unit = act?.unit || 'cm';
    if (act?.dimensions && typeof act.dimensions === 'object') {
      const cleanDims: Record<string, number> = {};
      for (const [k, v] of Object.entries(act.dimensions)) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0) cleanDims[k] = n;
      }
      normalized.dimensions = cleanDims;
    }
  }
  if (normalized.type === 'generate_image') {
    normalized.prompt = String(act?.prompt || act?.query || act?.title || '').trim();
    normalized.style = String(act?.style || 'realistic').trim();
  }
  if (normalized.type === 'show_explanation') {
    normalized.summary = act?.summary ? sanitizeAssistantPlainText(String(act.summary)) : undefined;
    normalized.visualImageDataUrl =
      typeof act?.visualImageDataUrl === 'string' && act.visualImageDataUrl.startsWith('data:image/')
        ? act.visualImageDataUrl
        : undefined;
    normalized.sections = Array.isArray(act?.sections)
      ? act.sections
          .filter((s: any) => s && (s.heading || s.body))
          .slice(0, 5)
          .map((s: any) => ({
            heading: sanitizeAssistantPlainText(String(s?.heading || 'Conceito')),
            body: sanitizeAssistantPlainText(String(s?.body || '')),
            practicalExample: s?.practicalExample
              ? sanitizeAssistantPlainText(String(s.practicalExample))
              : undefined,
          }))
      : [];
    normalized.formula = act?.formula ? String(act.formula).trim() : undefined;
    normalized.simplifiedFormula = act?.simplifiedFormula
      ? String(act.simplifiedFormula).trim()
      : undefined;
    normalized.simplifiedFormulaNote = act?.simplifiedFormulaNote
      ? sanitizeAssistantPlainText(String(act.simplifiedFormulaNote))
      : undefined;
    normalized.formulaLegend = Array.isArray(act?.formulaLegend)
      ? act.formulaLegend.map((item: any) => sanitizeAssistantPlainText(String(item || ''))).filter(Boolean)
      : undefined;
    normalized.exampleTitle = act?.exampleTitle
      ? sanitizeAssistantPlainText(String(act.exampleTitle))
      : undefined;
    normalized.exampleBody = act?.exampleBody
      ? sanitizeAssistantPlainText(String(act.exampleBody))
      : undefined;
    normalized.everydayExample = act?.everydayExample
      ? sanitizeAssistantPlainText(String(act.everydayExample))
      : undefined;
    normalized.researchSources = undefined;
    if (act?.quickQuestion) {
      normalized.quickQuestion = sanitizeAssistantPlainText(String(act.quickQuestion));
    }
  }
  if (normalized.type === 'show_quiz') {
    normalized.questions = Array.isArray(act?.questions)
      ? act.questions.map((q: any) => ({
          question: String(q?.question || ''),
          options: Array.isArray(q?.options) ? q.options.map(String) : [],
          correctIndex: typeof q?.correctIndex === 'number' ? q.correctIndex : 0,
          explanation: String(q?.explanation || ''),
        }))
      : [];
  }
  if (normalized.type === 'show_flashcards') {
    normalized.cards = Array.isArray(act?.cards)
      ? act.cards.map((c: any) => ({
          front: String(c?.front || ''),
          back: String(c?.back || ''),
          hint: c?.hint ? String(c.hint) : undefined,
          lang: c?.lang || undefined,
        }))
      : [];
  }
  if (normalized.type === 'show_ideation') {
    normalized.cards = Array.isArray(act?.cards) ? act.cards : [];
  }
  if (normalized.type === 'read_aloud') {
    normalized.text = String(act?.text || act?.summary || '');
    normalized.title = String(act?.title || 'Leitura SARA');
  }
  if (normalized.type === 'set_volume') {
    if (typeof act?.volume === 'number') normalized.volume = act.volume;
    if (typeof act?.delta === 'number') normalized.delta = act.delta;
  }
  if (normalized.type === 'build_in_builder') {
    normalized.goal = String(act?.goal || act?.title || '').trim();
  }
  return normalized;
}

/**
 * Deteta pedidos de construção completa (site, aplicativo, sistema, jogo, loja, portfólio)
 * que devem correr em segundo plano no Builder sem sair do Modo Assistente.
 */
export function isFullBuilderAppRequest(prompt: string): boolean {
  const normalized = normalizePhoneticVoiceTranscript(String(prompt || ''));
  const lower = normalized
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!lower) return false;

  // Pedidos rápidos próprios do palco Assistente ficam no Assistente (HTML planilha/CV, gráficos, 3D, explicações, quizzes)
  if (
    /\b(planilha|orcamento|curriculo|cv|fatura|recibo|carta|apresentacao|slides|teste|quiz|flashcards|grafico|cubo|esfera|cone|cilindro|piramide|prisma|octaedro|equacao|explica|resumo)\b/i.test(
      lower
    ) &&
    !/\b(sistema\s+de|plataforma\s+de|site\s+completo|aplicativo|ecommerce|loja\s+online)\b/i.test(lower)
  ) {
    return false;
  }

  // Se pede explicação/pergunta, não é build
  if (/^(sara[,\s]+)?(o\s+que\s+e|como\s+funciona|explica|me\s+explica|qual\s+e)\b/i.test(lower)) {
    return false;
  }

  return /\b(faz|fazer|cria|criar|constroi|construir|desenvolve|desenvolver|monta|montar|gera|gerar)\s+(um|uma)?\s*(novo\s+|nova\s+)?(site|website|web\s*site|pagina\s+web|landing\s*page|loja(\s+online|\s+virtual|\s+de\s+vendas)?|e-?commerce|site\s+de\s+vendas|aplicativo|app(\s+web|\s+mobile)?|aplicacao|sistema(\s+web|\s+de\s+\w+)?|plataforma|portal|portfolio|jogo|game|dashboard\s+completo)\b/i.test(
    lower
  );
}

export function buildQuickElectricalCalcStageAction(params: {
  voltage?: number;
  current?: number;
  resistance?: number;
  power?: number;
  reconstructed?: string;
}): {
  action: JarvisActionPayload;
  voiceReply: string;
  chatSummary: string;
} {
  let V = params.voltage;
  let I = params.current;
  let R = params.resistance;
  let P = params.power;

  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : Number(n.toFixed(2)).toString().replace('.', ','));

  if (V !== undefined && I !== undefined) {
    P = V * I;
    R = I > 0 ? V / I : undefined;
    const kw = P / 1000;
    const suggestedBreaker = I <= 10 ? 10 : I <= 16 ? 16 : I <= 20 ? 20 : I <= 25 ? 25 : I <= 32 ? 32 : I <= 40 ? 40 : 63;
    const suggestedCable = I <= 15 ? '1,5 mm²' : I <= 21 ? '2,5 mm²' : I <= 28 ? '4 mm²' : I <= 36 ? '6 mm²' : '10 mm²';

    return {
      action: {
        type: 'show_math',
        title: `Cálculo Elétrico: ${fmt(V)} V × ${fmt(I)} A`,
        problem: `Dados: Tensão V = ${fmt(V)} V e Corrente I = ${fmt(I)} A`,
        formulas: ['P = V \\cdot I', 'R = \\frac{V}{I}'],
        steps: [
          {
            step: '1. Potência Ativa (P)',
            expression: `P = ${V} \\cdot ${I} = ${Number(P.toFixed(2))}\\text{ W} = ${Number(kw.toFixed(2))}\\text{ kW}`,
            explanation: `Multiplicamos ${fmt(V)} volts por ${fmt(I)} amperes para obter ${fmt(P)} watts (${fmt(kw)} kW).`,
          },
          ...(R !== undefined
            ? [
                {
                  step: '2. Resistência Equivalente (Lei de Ohm)',
                  expression: `R = \\frac{${V}}{${I}} = ${Number(R.toFixed(2))}\\,\\Omega`,
                  explanation: `Pela Lei de Ohm, a resistência da carga é ${fmt(R)} ohms.`,
                },
              ]
            : []),
          {
            step: '3. Dimensionamento de Proteção Sugerido',
            expression: `\\text{Disjuntor } \\ge ${suggestedBreaker}\\text{ A} \\quad | \\quad \\text{Cabo } \\ge \\text{${suggestedCable}}`,
            explanation: `Referência prática para circuito monofásico em cobre (verificar distância e queda de tensão).`,
          },
        ],
        finalAnswer: `P = ${fmt(P)}\\text{ W} (${fmt(kw)}\\text{ kW}) \\quad | \\quad R = ${R !== undefined ? fmt(R) : '--'}\\,\\Omega`,
        notes: `Calculado com base na Lei de Ohm e Potência Elétrica. ${params.reconstructed || ''}`.trim(),
      },
      voiceReply: `${fmt(V)} volts vezes ${fmt(I)} amperes dá ${fmt(P)} watts, ou ${fmt(kw)} quilowatts, com resistência de ${R !== undefined ? fmt(R) : 'zero'} ohms. Já deixei os passos no preview.`,
      chatSummary: `Cálculo elétrico: ${fmt(V)}V × ${fmt(I)}A = ${fmt(P)}W (${fmt(kw)}kW).`,
    };
  }

  if (V !== undefined && R !== undefined && R > 0) {
    I = V / R;
    P = V * I;
    return {
      action: {
        type: 'show_math',
        title: `Lei de Ohm: ${fmt(V)} V / ${fmt(R)} Ω`,
        problem: `Dados: Tensão V = ${fmt(V)} V e Resistência R = ${fmt(R)} Ω`,
        formulas: ['I = \\frac{V}{R}', 'P = V \\cdot I'],
        steps: [
          {
            step: '1. Corrente Elétrica (I)',
            expression: `I = \\frac{${V}}{${R}} = ${Number(I.toFixed(2))}\\text{ A}`,
            explanation: `Dividimos a tensão pela resistência para achar ${fmt(I)} amperes.`,
          },
          {
            step: '2. Potência Dissipada (P)',
            expression: `P = ${V} \\cdot ${Number(I.toFixed(2))} = ${Number(P.toFixed(2))}\\text{ W}`,
            explanation: `A carga consome ${fmt(P)} watts.`,
          },
        ],
        finalAnswer: `I = ${fmt(I)}\\text{ A} \\quad | \\quad P = ${fmt(P)}\\text{ W}`,
      },
      voiceReply: `Com ${fmt(V)} volts e ${fmt(R)} ohms, a corrente é ${fmt(I)} amperes e a potência dá ${fmt(P)} watts.`,
      chatSummary: `Lei de Ohm: ${fmt(V)}V / ${fmt(R)}Ω = ${fmt(I)}A (${fmt(P)}W).`,
    };
  }

  if (P !== undefined && V !== undefined && V > 0) {
    I = P / V;
    R = I > 0 ? V / I : undefined;
    return {
      action: {
        type: 'show_math',
        title: `Corrente Elétrica: ${fmt(P)} W em ${fmt(V)} V`,
        problem: `Dados: Potência P = ${fmt(P)} W e Tensão V = ${fmt(V)} V`,
        formulas: ['I = \\frac{P}{V}', 'R = \\frac{V}{I}'],
        steps: [
          {
            step: '1. Corrente (I)',
            expression: `I = \\frac{${P}}{${V}} = ${Number(I.toFixed(2))}\\text{ A}`,
            explanation: `Dividindo a potência pela tensão obtemos ${fmt(I)} amperes.`,
          },
          ...(R !== undefined
            ? [
                {
                  step: '2. Resistência (R)',
                  expression: `R = \\frac{${V}}{${Number(I.toFixed(2))}} = ${Number(R.toFixed(2))}\\,\\Omega`,
                  explanation: `Impedância equivalente aproximada.`,
                },
              ]
            : []),
        ],
        finalAnswer: `I = ${fmt(I)}\\text{ A}`,
      },
      voiceReply: `${fmt(P)} watts a ${fmt(V)} volts puxa ${fmt(I)} amperes.`,
      chatSummary: `Corrente: ${fmt(P)}W / ${fmt(V)}V = ${fmt(I)}A.`,
    };
  }

  return {
    action: {
      type: 'show_math',
      title: 'Lei de Ohm e Potência Elétrica',
      formulas: ['V = R \\cdot I', 'P = V \\cdot I'],
      steps: [],
      finalAnswer: 'P = V \\cdot I',
    },
    voiceReply: 'Qual é a tensão e a corrente para eu calcular?',
    chatSummary: 'Fórmulas elétricas no preview.',
  };
}

function isEngineeringSvgSubject(text: string): DocumentDiagramKind | null {
  const inferred = inferDetailedDiagramSubject(text);
  return ENGINEERING_DIAGRAM_KINDS.has(inferred) ? inferred : null;
}

function detect3DShapeIntent(text: string): JarvisActionPayload['shape'] | null {
  const s = String(text || '').toLowerCase();
  const sNorm = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  // Objetos e componentes técnicos/engenharia devem ir para SVG complexo, nunca sólido 3D pobre
  if (
    /\b(pneumatic|simples acao|dupla acao|hidraulic|valvula|embolo|pistao|mola|ar comprimido|bobina|enrolamento|espiras|solenoide|indutor|iman|magneto|ferradura|campo magnetico|motor eletric|transformador|disjuntor|quadro eletric|aterramento|contator|contactor|condensador|capacitor|resistor|lei de ohm|bomba|compressor|fotovoltaico|painel solar)\b/.test(
      sNorm
    )
  ) {
    return null;
  }

  if (/\b(carro|viatura|autom[oó]vel|ve[ií]culo|desportivo|carrinha)\b/.test(s)) return 'car';
  if (/\b(mol[eé]cula|h2o|co2|ch4|[aá]gua qu[ií]mica)\b/.test(s)) return 'molecule';
  if (/\b(vetores?|for[çc]as? 3d|resultante 3d)\b/.test(s)) return 'vectors';
  if (/\b(gr[aá]fico 3d|barras 3d|colunas 3d)\b/.test(s)) return 'chart3d';
  if (/\b(plano cartesiano|eixos 3d|coordenadas 3d|cartesiano 3d)\b/.test(s)) return 'cartesian';
  if (/\b(cubo|hexaedro)\b/.test(s)) return 'cube';
  if (/\b(paralelep[ií]pedo|bloco retangular)\b/.test(s)) return 'cuboid';
  if (/\b(esfera|globo)\b/.test(s)) return 'sphere';
  if (/\b(cilindro)\b/.test(s) && /\b(volume|area|superficie|raio|altura|diametro|geometria|solido|3d|cm|dm|mm)\b/.test(sNorm)) {
    return 'cylinder';
  }
  if (/\b(cone)\b/.test(s)) return 'cone';
  if (/\b(pir[aâ]mide)\b/.test(s)) return 'pyramid';
  if (/\b(prisma)\b/.test(s)) return 'prism';
  if (/\b(octaedro)\b/.test(s)) return 'octahedron';
  if (/\b(toro)\b/.test(s)) return 'torus';
  if (/\b([aá]tomo)\b/.test(s)) return 'atom';
  return null;
}

function buildAuto3DAction(
  shape: NonNullable<JarvisActionPayload['shape']>,
  prompt: string,
  baseAct?: Partial<JarvisActionPayload>
): JarvisActionPayload {
  const numMatch = prompt.match(/(\d+(?:[.,]\d+)?)\s*(mm|cm|dm|m|km)?/i);
  const sideVal =
    baseAct?.dimensions?.lado ??
    baseAct?.dimensions?.a ??
    baseAct?.dimensions?.raio ??
    (numMatch ? Number(numMatch[1].replace(',', '.')) : 5);
  const safeVal = Number.isFinite(sideVal) && sideVal > 0 ? sideVal : 5;
  const unit = baseAct?.unit || numMatch?.[2] || 'cm';

  let formulas = baseAct?.formulas;
  let steps = baseAct?.steps;
  let finalAnswer = baseAct?.finalAnswer;
  let dimensions = baseAct?.dimensions;
  let simpleExplanation = baseAct?.simpleExplanation;
  let studyTip = baseAct?.studyTip;

  if (shape === 'cube' && (!formulas || !formulas.length)) {
    const a = safeVal;
    const areaTotal = Number((6 * a * a).toFixed(2));
    const volume = Number((a * a * a).toFixed(2));
    const perimetroArestas = Number((12 * a).toFixed(2));
    dimensions = dimensions || { lado: a };
    formulas = [
      'A_{total} = 6 \\cdot a^2',
      'V = a^3',
    ];
    steps = [
      {
        step: 'Passo 1 — Área Total das 6 faces',
        expression: `A_{total} = 6 \\cdot ${a}^2 = 6 \\cdot ${Number((a * a).toFixed(2))}`,
        partialResult: `${areaTotal}\\text{ ${unit}}^2`,
        explanation: `Cada face quadrada mede ${a} × ${a} ${unit}, logo 6 faces somam ${areaTotal} ${unit}².`,
      },
      {
        step: 'Passo 2 — Volume do Cubo',
        expression: `V = ${a}^3 = ${a} \\cdot ${a} \\cdot ${a}`,
        partialResult: `${volume}\\text{ ${unit}}^3`,
        explanation: `Soma das 12 arestas: 12 × ${a} = ${perimetroArestas} ${unit}.`,
      },
    ];
    finalAnswer = `V = ${volume}\\text{ ${unit}}^3 \\quad | \\quad A_{total} = ${areaTotal}\\text{ ${unit}}^2`;
    simpleExplanation = `Um cubo tem 6 faces quadradas iguais de aresta ${a} ${unit}.`;
    studyTip = 'O volume cresce ao cubo: duplicar a aresta multiplica o volume por 8.';
  } else if (shape === 'sphere' && (!formulas || !formulas.length)) {
    const r = safeVal;
    const area = Number((4 * Math.PI * r * r).toFixed(2));
    const vol = Number(((4 / 3) * Math.PI * r * r * r).toFixed(2));
    dimensions = dimensions || { raio: r };
    formulas = ['A = 4\\pi r^2', 'V = \\frac{4}{3}\\pi r^3'];
    steps = [
      {
        step: 'Passo 1 — Área da Superfície',
        expression: `A = 4\\pi \\cdot ${r}^2`,
        partialResult: `${area}\\text{ ${unit}}^2`,
        explanation: `Substituímos o raio r = ${r} ${unit}.`,
      },
      {
        step: 'Passo 2 — Volume da Esfera',
        expression: `V = \\frac{4}{3}\\pi \\cdot ${r}^3`,
        partialResult: `${vol}\\text{ ${unit}}^3`,
        explanation: `Cálculo exato do volume tridimensional.`,
      },
    ];
    finalAnswer = `V \\approx ${vol}\\text{ ${unit}}^3 \\quad | \\quad A \\approx ${area}\\text{ ${unit}}^2`;
  } else if (shape === 'car') {
    dimensions = dimensions || { comprimento: 4.5, largura: 1.9, altura: 1.4 };
    simpleExplanation =
      simpleExplanation ||
      'Modelo 3D de veículo aerodinâmico composto por chassi metálico, cabine envidraçada, quatro rodas com jantes e iluminação LED.';
    studyTip = studyTip || 'Podes girar 360°, aproximar ou ativar as etiquetas das peças na barra inferior.';
  } else if (shape === 'molecule') {
    dimensions = dimensions || { angulo: 104.5 };
    simpleExplanation =
      simpleExplanation ||
      'Representação tridimensional da estrutura molecular mostrando os átomos ligados e os ângulos de ligação.';
  } else if (shape === 'vectors') {
    dimensions = dimensions || { vx: 3, vy: 2, vz: 2 };
    formulas = formulas || ['|\\vec{R}| = \\sqrt{V_x^2 + V_y^2 + V_z^2}'];
    finalAnswer =
      finalAnswer ||
      `|\\vec{R}| = \\sqrt{${dimensions.vx ?? 3}^2 + ${dimensions.vy ?? 2}^2 + ${dimensions.vz ?? 2}^2} \\approx ${Math.sqrt((dimensions.vx ?? 3) ** 2 + (dimensions.vy ?? 2) ** 2 + (dimensions.vz ?? 2) ** 2).toFixed(2)}`;
  } else if (!dimensions) {
    dimensions = shape === 'cylinder' || shape === 'cone' ? { raio: safeVal, altura: safeVal * 2 } : { lado: safeVal };
  }

  const shapeTitleMap: Record<string, string> = {
    car: 'Carro Desportivo 3D',
    molecule: 'Estrutura Molecular 3D',
    vectors: 'Vetores de Força no Espaço 3D',
    chart3d: 'Gráfico de Colunas 3D',
    cartesian: 'Plano Cartesiano 3D',
    cube: `Cubo 3D (${safeVal} ${unit})`,
    sphere: `Esfera 3D (${safeVal} ${unit})`,
  };

  return {
    type: 'show_3d',
    shape,
    title: baseAct?.title || shapeTitleMap[shape] || `Modelo 3D: ${prompt.slice(0, 42)}`,
    subtitle: baseAct?.subtitle || 'Arrasta para girar em 3D, aproxima e explora os eixos XYZ.',
    dimensions,
    unit: shape === 'car' ? 'm' : unit,
    simpleExplanation,
    studyTip,
    formulas,
    steps,
    finalAnswer,
    description: baseAct?.description,
    autoRotate: true,
  };
}

interface DomainExplanationPreset {
  title: string;
  summary: string;
  sections: Array<{ heading: string; body: string; practicalExample: string }>;
  formula: string;
  simplifiedFormula: string;
  simplifiedFormulaNote: string;
  formulaLegend: string[];
  exampleTitle: string;
  exampleBody: string;
  everydayExample: string;
  quickQuestion: string;
}

function getDomainExplanationPreset(kind: DocumentDiagramKind | null, ctxText: string): DomainExplanationPreset | null {
  const norm = ctxText.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (kind === 'electrostatics_vs_electrodynamics' || (/\beletrostatic/.test(norm) && /\beletrodinamic/.test(norm))) {
    return {
      title: 'Eletrostática vs Eletrodinâmica',
      summary:
        'A eletrostática estuda cargas elétricas paradas acumuladas num corpo, enquanto a eletrodinâmica estuda essas mesmas cargas em movimento contínuo e ordenado através de fios.',
      sections: [
        {
          heading: '1. Eletrostática (Cargas Paradas)',
          body: 'Ocorre quando cargas positivas (+) e negativas (-) ficam presas na superfície de um material isolante após atrito ou contacto. Como não há fio fechado ligando os dois lados, as cargas não circulam e criam apenas força de atração ou repulsão.',
          practicalExample: 'Esfregar um balão no cabelo seco e vê-lo puxar os fios de cabelo sem nenhum fio elétrico ligado.',
        },
        {
          heading: '2. Eletrodinâmica (Cargas em Movimento)',
          body: 'Quando ligamos uma pilha ou tomada num circuito fechado (caminho contínuo sem quebras), cria-se tensão elétrica (a força que empurra os eletrões) e nasce uma corrente contínua que transporta energia.',
          practicalExample: 'A energia que sai da bateria e viaja pelo fio até acender uma lanterna ou carregar o telemóvel.',
        },
        {
          heading: '3. Diferença Essencial na Prática',
          body: 'Na eletrostática a corrente contínua é zero (I = 0 A) e acontecem faíscas breves de milissegundos; na eletrodinâmica existe fluxo constante mensurável em amperes durante horas seguidas.',
          practicalExample: 'Choque rápido ao tocar numa maçaneta metálica (eletrostática) vs frigorífico ligado 24 horas (eletrodinâmica).',
        },
      ],
      formula: 'F = k_e \\frac{|q_1 \\cdot q_2|}{d^2} \\qquad \\text{e} \\qquad I = \\frac{\\Delta Q}{\\Delta t}',
      simplifiedFormula: 'I = \\frac{Q}{t} \\qquad \\text{(fluxo direto de carga no tempo)}',
      simplifiedFormulaNote: 'Fórmula padrão dos manuais de Física',
      formulaLegend: [
        'F = força elétrica entre duas cargas paradas, medida em Newton (N)',
        'kₑ = constante eletrostática no vácuo, vale cerca de 8,99 × 10⁹ N·m²/C²',
        'q₁ e q₂ = tamanho das duas cargas elétricas paradas, em Coulomb (C)',
        'd = distância entre os centros das cargas, em metro (m)',
        'I = intensidade da corrente elétrica na eletrodinâmica, em Ampere (A)',
        'ΔQ (ou Q) = quantidade total de carga que passa no fio, em Coulomb (C)',
        'Δt (ou t) = tempo gasto durante a passagem da carga, em segundo (s)',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Passo 1 — Eletrostática: duas cargas q₁ = 2 μC (2×10⁻⁶ C) e q₂ = 3 μC (3×10⁻⁶ C) estão a d = 0,3 m.\nSubstituição: F = 8,99×10⁹ · (2×10⁻⁶ · 3×10⁻⁶) / (0,3)² = 8,99×10⁹ · 6×10⁻¹² / 0,09 ≈ 0,60 N.\nPasso 2 — Eletrodinâmica: num fio de lanterna passam Q = 12 C em t = 4 s.\nCálculo: I = 12 / 4 = 3 A contínuos.',
      everydayExample:
        'Imagina a água dentro de um balde parado: tem pressão mas não corre (eletrostática). Quando abres a torneira ligada a uma mangueira fechada até à horta, a água passa a correr sem parar (eletrodinâmica).',
      quickQuestion:
        'Quando ligas uma lanterna com pilha e a lâmpada permanece acesa, o fenómeno principal é eletrostática ou eletrodinâmica?',
    };
  }
  if (kind === 'electrostatics' || /\beletrostatic|coulomb/.test(norm)) {
    return {
      title: 'Eletrostática e Lei de Coulomb',
      summary:
        'A eletrostática explica o comportamento das cargas elétricas quando estão paradas num corpo, causando atração, repulsão e pequenas descargas por atrito.',
      sections: [
        {
          heading: '1. O que são Sinais e Interação',
          body: 'Toda a matéria tem cargas positivas (+, protões) e negativas (-, eletrões). Sinais iguais (+ com + ou - com -) empurram-se para longe (repulsão), enquanto sinais contrários (+ com -) puxam-se um para o outro (atração).',
          practicalExample: 'Duas tiras de plástico esfregadas com papel afastam-se uma da outra por terem ficado com o mesmo sinal.',
        },
        {
          heading: '2. Como o Corpo Fica Eletrizado',
          body: 'Por atrito (esfregar dois materiais faz eletrões saltarem de um para o outro), por contacto (tocar num corpo já carregado) ou por indução (aproximar sem tocar para separar cargas internas).',
          practicalExample: 'Passar um pente plástico no cabelo seco e depois encostá-lo perto de pedacinhos leves de papel.',
        },
        {
          heading: '3. O Efeito da Distância (Lei de Coulomb)',
          body: 'Quanto mais perto duas cargas paradas estão, muito mais forte é o puxão ou empurrão entre elas; como a distância d está ao quadrado no divisor, afastar para o dobro reduz a força 4 vezes.',
          practicalExample: 'A faísca estática só salta do dedo para o carro quando ficas a poucos milímetros da porta.',
        },
      ],
      formula: 'F = k_e \\frac{|q_1 \\cdot q_2|}{d^2}',
      simplifiedFormula: 'F \\propto \\frac{1}{d^2} \\qquad \\text{(dobrar a distância divide a força por 4)}',
      simplifiedFormulaNote: 'Fórmula padrão dos manuais (Lei de Coulomb)',
      formulaLegend: [
        'F = força elétrica de atração ou repulsão, em Newton (N)',
        'kₑ = constante eletrostática do vácuo (8,99 × 10⁹ N·m²/C²)',
        'q₁ e q₂ = quantidade de carga elétrica de cada corpo, em Coulomb (C)',
        'd = distância em linha reta entre os centros das cargas, em metro (m)',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Dados: q₁ = +4 μC = 4×10⁻⁶ C, q₂ = -2 μC = -2×10⁻⁶ C, d = 0,20 m.\nPasso 1: Multiplicar os módulos das cargas -> |q₁ · q₂| = 4×10⁻⁶ · 2×10⁻⁶ = 8×10⁻¹² C².\nPasso 2: Elevar a distância ao quadrado -> d² = (0,20)² = 0,04 m².\nPasso 3: Aplicar a fórmula -> F = 8,99×10⁹ · (8×10⁻¹² / 0,04) = 8,99×10⁹ · 2×10⁻¹⁰ = 1,80 N (atração, pois os sinais são opostos).',
      everydayExample:
        'Ao tirar uma camisola de lã ou poliéster no escuro, ouve-se pequenos estalidos e sentem-se fios a atrair o braço: são eletrões acumulados pela fricção que procuram equilibrar-se.',
      quickQuestion:
        'Se aproximarmos duas cargas elétricas para metade da distância inicial, a força entre elas duplica ou quadruplica?',
    };
  }
  if (kind === 'electrodynamics' || /\beletrodinamic/.test(norm)) {
    return {
      title: 'Eletrodinâmica e Corrente Elétrica',
      summary:
        'A eletrodinâmica estuda o movimento ordenado de cargas elétricas (corrente elétrica) dentro de fios condutores num circuito fechado por ação de uma pilha ou gerador.',
      sections: [
        {
          heading: '1. O que faz a Corrente Circular',
          body: 'Num fio desligado, os eletrões (partículas negativas livres do cobre) movem-se ao acaso em todas as direções. Quando ligamos uma fonte de tensão (DDP, a "pressão elétrica" da pilha), todos passam a marchar na mesma direção.',
          practicalExample: 'Ligar um fio de cobre dos dois polos de uma pilha AA até aos contactos de uma lâmpada.',
        },
        {
          heading: '2. Circuito Fechado vs Circuito Aberto',
          body: 'Para existir corrente contínua, o caminho tem de sair do polo da fonte, passar pelo aparelho e regressar ao outro polo. Um interruptor aberto corta essa ponte e trava todas as cargas.',
          practicalExample: 'Carregar no interruptor da parede interrompe o fio e a lâmpada do quarto apaga imediatamente.',
        },
        {
          heading: '3. Grandezas que Controlam o Circuito',
          body: 'A tensão V empurra os eletrões, a resistência R dificulta a passagem para proteger e limitar o fluxo, e a corrente I mede quantas cargas passam por segundo num ponto do fio.',
          practicalExample: 'O carregador de 5 V limita a corrente certa para não queimar a bateria delicada do telefone.',
        },
      ],
      formula: 'I = \\frac{\\Delta Q}{\\Delta t} \\qquad \\text{e} \\qquad V = R \\cdot I',
      simplifiedFormula: 'I = \\frac{V}{R}',
      simplifiedFormulaNote: 'Fórmula padrão dos manuais',
      formulaLegend: [
        'I = intensidade da corrente elétrica no fio, em Ampere (A)',
        'ΔQ = quantidade total de carga elétrica deslocada, em Coulomb (C)',
        'Δt = duração da passagem da carga, em segundo (s)',
        'V = tensão ou diferença de potencial aplicada pela fonte, em Volt (V)',
        'R = resistência elétrica oferecida pelo aparelho/fio, em Ohm (Ω)',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Dados: uma lâmpada de resistência R = 24 Ω está ligada a uma fonte de V = 12 V durante Δt = 10 s.\nPasso 1 (Corrente): I = V / R = 12 / 24 = 0,5 A.\nPasso 2 (Carga total): ΔQ = I · Δt = 0,5 · 10 = 5 C.\nResultado: circulam 0,5 amperes contínuos, somando 5 coulombs de carga em 10 segundos.',
      everydayExample:
        'Pensa numa pista circular de carros: a bateria é a rampa que empurra os carros (tensão V), a largura da estrada é a resistência (R) e o número de carros que passam na meta por minuto é a corrente (I).',
      quickQuestion:
        'Se abrires o interruptor de um circuito ligado à pilha, a corrente elétrica I continua a circular ou passa a 0 A?',
    };
  }
  if (kind === 'coil') {
    return {
      title: 'Bobina Elétrica e Indutância',
      summary:
        'Uma bobina é um fio condutor enrolado em várias voltas (espiras) para concentrar um campo magnético forte no seu interior sempre que passa corrente elétrica.',
      sections: [
        {
          heading: '1. O que é e Como é Construída',
          body: 'Consiste em dezenas ou milhares de voltas (espiras) de fio de cobre com verniz isolante enroladas à volta de um núcleo (tubo vazio ou barra de ferro que multiplica a força do campo magnético).',
          practicalExample: 'Enrolar 40 voltas de fio de cobre num prego de ferro e ligar numa pilha cria um eletroíman capaz de levantar clipes.',
        },
        {
          heading: '2. Porque Enrolar o Fio em Espiras',
          body: 'Um fio esticado cria um campo magnético fraco à sua volta; ao enrolar o fio em espiras juntas, o campo de cada volta soma-se no centro da bobina multiplicando a força magnética.',
          practicalExample: 'Os relés de carro e campainhas antigas usam bobinas compactas para puxar contactos metálicos com força.',
        },
        {
          heading: '3. O que é Indutância (Inércia Elétrica)',
          body: 'Indutância (L) é a propriedade de a bobina resistir a mudanças bruscas na corrente, guardando energia temporariamente no campo magnético e devolvendo-a quando a corrente tenta cair.',
          practicalExample: 'Os motores de ventoinhas, bombas de água e carregadores sem fios funcionam com bobinas.',
        },
      ],
      formula: 'L = \\frac{\\mu \\cdot N^2 \\cdot A}{l} \\qquad \\text{e} \\qquad E = \\frac{1}{2} L \\cdot I^2',
      simplifiedFormula: 'B \\approx \\frac{\\mu \\cdot N \\cdot I}{l} \\qquad \\text{(campo interno da bobina)}',
      simplifiedFormulaNote: 'Fórmula padrão dos manuais',
      formulaLegend: [
        'L = indutância da bobina, medida em Henry (H)',
        'μ = permeabilidade magnética do núcleo (facilidade em conduzir magnetismo), em T·m/A',
        'N = número total de voltas (espiras) enroladas',
        'A = área da secção transversal da bobina, em metro quadrado (m²)',
        'l = comprimento total do enrolamento, em metro (m)',
        'E = energia armazenada no campo magnético, em Joule (J)',
        'I = corrente elétrica que passa pelo fio, em Ampere (A)',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Dados: bobina com indutância L = 0,4 H atravessada por corrente I = 2,5 A.\nPasso 1: Elevar a corrente ao quadrado -> I² = (2,5)² = 6,25 A².\nPasso 2: Aplicar na fórmula da energia -> E = 0,5 · 0,4 · 6,25 = 0,2 · 6,25 = 1,25 J.\nResultado Final: a bobina armazena 1,25 Joules de energia magnética.',
      everydayExample:
        'Na cozinha de indução, uma bobina escondida por baixo do vidro gera campo magnético variável que aquece diretamente a panela de ferro sem chama nem placa quente.',
      quickQuestion:
        'Se duplicares o número de espiras N mantendo o comprimento e a área, a indutância L duplica ou aumenta 4 vezes?',
    };
  }
  if (kind === 'magnet') {
    return {
      title: 'Íman e Campo Magnético',
      summary:
        'Um íman é um objeto que cria à sua volta um campo magnético invisível com dois polos inseparáveis (Norte e Sul), capaz de atrair materiais como ferro, níquel e cobalto.',
      sections: [
        {
          heading: '1. Polos Norte e Sul (Atração e Repulsão)',
          body: 'Todo o íman tem dois polos opostos nas pontas: Norte (N) e Sul (S). Polos iguais (N-N ou S-S) repelem-se com força e polos diferentes (N-S) atraem-se imediatamente.',
          practicalExample: 'Aproximar dois ímanes de altifalante pelo lado errado faz um empurrar o outro sem se deixarem tocar.',
        },
        {
          heading: '2. Linhas de Campo Magnético',
          body: 'São caminhos invisíveis de força que envolvem o íman no espaço: por convenção saem sempre do polo Norte e entram pelo polo Sul, sendo mais fortes junto às pontas.',
          practicalExample: 'Espalhar limalha (pó) de ferro numa folha por cima de um íman revela os arcos perfeitos de linhas à sua volta.',
        },
        {
          heading: '3. Polos Inseparáveis e Aplicação na Terra',
          body: 'Nunca existe um polo Norte sozinho: se partires um íman ao meio, cada metade vira imediatamente dois ímanes completos com novo Norte e Sul. A própria Terra funciona como um íman gigante.',
          practicalExample: 'A agulha de uma bússola alinha-se sozinha com os polos magnéticos da Terra para guiar navegadores.',
        },
      ],
      formula: '\\Phi_B = B \\cdot A \\cdot \\cos\\theta',
      simplifiedFormula: '\\Phi_B = B \\cdot A \\qquad \\text{(quando perpendicular, } \\theta = 0^\\circ\\text{)}',
      simplifiedFormulaNote: 'Fórmula padrão dos manuais',
      formulaLegend: [
        'Φ_B = fluxo magnético (quantidade de linhas de campo que atravessa a área), em Weber (Wb)',
        'B = intensidade/densidade do campo magnético, em Tesla (T)',
        'A = área da superfície atravessada pelas linhas, em metro quadrado (m²)',
        'θ = ângulo entre as linhas do campo e a direção perpendicular à superfície, em graus (°)',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Dados: campo B = 0,8 T atravessa de frente (θ = 0°, logo cos 0° = 1) uma bobina de área A = 0,02 m².\nPasso 1: Substituir valores -> Φ_B = 0,8 · 0,02 · 1.\nPasso 2: Calcular -> Φ_B = 0,016 Wb = 16 mWb.\nResultado Final: atravessam a área 0,016 Weber de fluxo magnético.',
      everydayExample:
        'Os fechos magnéticos da porta do frigorífico, as colunas de som e os suportes de telemóvel no carro usam ímanes permanentes que seguram metal sem gastar eletricidade.',
      quickQuestion:
        'Se partires um íman de barra exatamente ao meio, ficas com um polo Norte isolado ou com dois ímanes completos?',
    };
  }
  if (kind === 'pneumatic_cylinder') {
    return {
      title: 'Cilindro Pneumático (Simples e Dupla Ação)',
      summary:
        'O cilindro pneumático é um atuador mecânico que transforma a pressão do ar comprimido em força e movimento em linha reta para empurrar, prender ou levantar peças.',
      sections: [
        {
          heading: '1. Estrutura Interna Principal',
          body: 'Tem um tubo fechado chamado camisa, um disco interno deslizante chamado êmbolo (pistão) vedado com anéis de borracha (O-rings) para o ar não escapar e uma haste metálica que sai para fazer o trabalho.',
          practicalExample: 'As portas automáticas de autocarros abrem e fecham suavemente com um cilindro pneumático escondido acima da porta.',
        },
        {
          heading: '2. Cilindro de Simples Ação (com Mola)',
          body: 'Recebe ar comprimido por apenas 1 entrada para empurrar a haste para fora (avanço); quando a válvula fecha e solta o ar, uma mola interna empurra o êmbolo de volta à posição inicial.',
          practicalExample: 'Grampos rápidos de bancada ou carimbos automáticos que batem e recolhem logo de seguida.',
        },
        {
          heading: '3. Cilindro de Dupla Ação',
          body: 'Possui 2 entradas de ar (uma atrás e outra à frente do êmbolo) comandadas por válvula direcional: envia ar atrás para avançar com força e ar à frente para recuar também com força.',
          practicalExample: 'Braços de máquinas de embalagem e linhas de fábrica que movem caixas pesadas nos dois sentidos.',
        },
      ],
      formula: 'F = P \\cdot A = P \\cdot \\frac{\\pi \\cdot D^2}{4}',
      simplifiedFormula: 'F = P \\cdot A',
      simplifiedFormulaNote: 'Fórmula padrão dos manuais de Pneumática',
      formulaLegend: [
        'F = força mecânica produzida pela haste no avanço, em Newton (N)',
        'P = pressão do ar comprimido dentro da câmara, em Pascal (Pa = N/m²)',
        'A = área da face do êmbolo empurrada pelo ar, em metro quadrado (m²)',
        'D = diâmetro interno da camisa/êmbolo, em metro (m)',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Dados: ar a P = 6 bar = 600 000 Pa (6×10⁵ Pa) num cilindro de diâmetro D = 40 mm = 0,04 m.\nPasso 1 (Calcular área): A = π · (0,04)² / 4 = 3,1416 · 0,0016 / 4 ≈ 0,001257 m².\nPasso 2 (Calcular força): F = 600 000 · 0,001257 ≈ 754 N (cerca de 77 kg de força).',
      everydayExample:
        'Funciona como uma seringa sem agulha: quando sopras ar com força por trás, o êmbolo avança e empurra o que estiver à frente.',
      quickQuestion:
        'Num cilindro de dupla ação, a força de recuo é igual à força de avanço ou ligeiramente menor devido à área da haste?',
    };
  }
  if (kind === 'resistor_circuit' || /\blei\s+de\s+ohm|resist[eê]ncia|circuito\s+el[eé]trico/.test(norm)) {
    return {
      title: 'Lei de Ohm e Circuito Elétrico',
      summary:
        'A Lei de Ohm mostra a ligação direta entre tensão (força que empurra a eletricidade), corrente (fluxo de cargas) e resistência (dificuldade à passagem) num circuito.',
      sections: [
        {
          heading: '1. Os Três Elementos da Lei de Ohm',
          body: 'Tensão (V) é a pressão elétrica fornecida pela bateria/tomada; Corrente (I) é a quantidade de eletrões a passar pelo fio; Resistência (R) é o "aperto" que trava parte da corrente para proteger componentes.',
          practicalExample: 'Num LED ligado a uma pilha de 9 V, coloca-se uma resistência em série para o LED não receber corrente a mais e queimar.',
        },
        {
          heading: '2. Proporção Direta com a Tensão',
          body: 'Mantendo o mesmo aparelho (mesma resistência R), quanto maior a tensão V aplicada, maior será a corrente elétrica I que atravessa o circuito.',
          practicalExample: 'Uma lâmpada de lanterna brilha fraco com 1 pilha (1,5 V) e brilha muito mais com 2 pilhas em série (3 V).',
        },
        {
          heading: '3. Papel Limitador da Resistência',
          body: 'Se a tensão ficar fixa (ex.: 220 V da tomada) e ligares um aparelho com resistência maior, passa menos corrente; se houver curto-circuito (R quase zero), a corrente sobe muito e dispara o disjuntor.',
          practicalExample: 'O regulador giratório de uma ventoinha varia a resistência para reduzir a corrente e fazê-la girar mais devagar.',
        },
      ],
      formula: 'V = R \\cdot I \\qquad \\text{e} \\qquad P = V \\cdot I',
      simplifiedFormula: 'I = \\frac{V}{R} \\qquad \\text{(para achar a corrente direto)}',
      simplifiedFormulaNote: 'Fórmula padrão dos manuais (1.ª Lei de Ohm)',
      formulaLegend: [
        'V = tensão elétrica aplicada no componente, medida em Volt (V)',
        'R = resistência elétrica do condutor ou resistor, em Ohm (Ω)',
        'I = intensidade da corrente elétrica que passa, em Ampere (A)',
        'P = potência elétrica consumida ou dissipada, em Watt (W)',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Dados: resistor de R = 44 Ω ligado a uma tomada de V = 220 V.\nPasso 1 (Achar corrente): I = V / R = 220 / 44 = 5 A.\nPasso 2 (Achar potência): P = V · I = 220 · 5 = 1100 W (1,1 kW).\nResultado Final: circulam 5 A de corrente e consome-se 1100 W.',
      everydayExample:
        'Imagina água numa mangueira: a pressão da torneira é a tensão (V), apertar a ponta da mangueira com o dedo é a resistência (R) e o jato que consegue sair é a corrente (I).',
      quickQuestion:
        'Se mantiveres a tensão em 220 V e duplicares a resistência do circuito, a corrente elétrica aumenta ou cai para metade?',
    };
  }
  if (kind === 'capacitor' || /\bcondensador|capacitor/.test(norm)) {
    return {
      title: 'Condensador (Capacitor) e Campo Elétrico',
      summary:
        'O condensador é um componente eletrónico que guarda energia elétrica rapidamente entre duas placas metálicas separadas por um material isolante, funcionando como uma mini-bateria rápida.',
      sections: [
        {
          heading: '1. Como é Feito por Dentro',
          body: 'Tem duas chapas condutoras paralelas face a face sem se tocarem, separadas por um material isolante chamado dielétrico (ar, papel, plástico ou cerâmica) que impede curto-circuito entre elas.',
          practicalExample: 'Dentro de qualquer carregador ou placa de TV há pequenos cilindros pretos ou azuis que são condensadores.',
        },
        {
          heading: '2. Como Carrega e Descarrega',
          body: 'Ao ligar a uma pilha, uma placa fica cheia de carga positiva (+Q) e a outra de carga negativa (-Q), guardando energia num campo elétrico até atingir a tensão da pilha e libertando tudo num instante quando necessário.',
          practicalExample: 'O flash forte da câmara fotográfica precisa de energia num milésimo de segundo que a pilha não dá sozinha — o condensador dispara tudo de uma vez.',
        },
        {
          heading: '3. Onde Ajuda nos Circuitos',
          body: 'Mantém a tensão estável quando há quedas momentâneas na energia, limpa ruídos elétricos em fontes de áudio e ajuda motores monofásicos de bombas de água e ventoinhas a arrancar.',
          practicalExample: 'O cilindro branco ao lado do motor de uma bomba de água doméstica é o condensador de arranque.',
        },
      ],
      formula: 'Q = C \\cdot V \\qquad \\text{e} \\qquad E = \\frac{1}{2} C \\cdot V^2',
      simplifiedFormula: 'C = \\frac{Q}{V}',
      simplifiedFormulaNote: 'Fórmula padrão dos manuais',
      formulaLegend: [
        'Q = carga elétrica guardada nas placas, em Coulomb (C)',
        'C = capacitância (capacidade de guardar carga), em Farad (F)',
        'V = tensão elétrica entre as duas placas, em Volt (V)',
        'E = energia elétrica armazenada no campo elétrico, em Joule (J)',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Dados: condensador C = 1000 μF (0,001 F) carregado a V = 12 V.\nPasso 1 (Carga): Q = 0,001 · 12 = 0,012 C.\nPasso 2 (Energia): E = 0,5 · 0,001 · (12)² = 0,0005 · 144 = 0,072 J.\nResultado Final: armazena 0,012 C de carga e 0,072 J de energia.',
      everydayExample:
        'É como uma pequena caixa de água auxiliar no telhado: enche devagar quando a pressão da rede está boa e solta bastante água de repente quando precisas.',
      quickQuestion:
        'O condensador armazena energia em campo magnético ou em campo elétrico entre as suas placas?',
    };
  }
  if (kind === 'transformer') {
    return {
      title: 'Transformador Elétrico',
      summary:
        'O transformador aumenta ou reduz a tensão alternada da rede elétrica sem peças móveis, transferindo energia entre duas bobinas ligadas apenas por magnetismo.',
      sections: [
        {
          heading: '1. Os Dois Enrolamentos e o Núcleo',
          body: 'Possui duas bobinas separadas de cobre enroladas num mesmo bloco de ferro laminado (núcleo): a entrada chama-se enrolamento primário (N₁ voltas) e a saída chama-se secundário (N₂ voltas).',
          practicalExample: 'Os caixotes cinzentos nos postes da rua são transformadores que descem a alta tensão da rede para 220 V nas casas.',
        },
        {
          heading: '2. Transferência por Indução Magnética',
          body: 'A corrente alternada (que sobe, desce e inverte o sentido 50 vezes por segundo) cria um campo magnético vibrante no ferro; essa vibração magnética gera automaticamente corrente na segunda bobina sem tocar nos fios.',
          practicalExample: 'Porque depende de variação contínua do campo, um transformador não funciona ligado direto a uma pilha comum (corrente contínua).',
        },
        {
          heading: '3. Transformador Elevador vs Abaixador',
          body: 'A mudança da tensão segue exatamente a proporção de voltas de fio: se o secundário tiver mais espiras que o primário (N₂ > N₁), a tensão sobe; se tiver menos (N₂ < N₁), a tensão desce.',
          practicalExample: 'Dentro de carregadores antigos e micro-ondas há transformadores abaixadores para 12 V ou elevadores para mais de 2000 V.',
        },
      ],
      formula: '\\frac{V_1}{V_2} = \\frac{N_1}{N_2} = \\frac{I_2}{I_1}',
      simplifiedFormula: 'V_2 = V_1 \\cdot \\frac{N_2}{N_1}',
      simplifiedFormulaNote: 'Fórmula padrão dos manuais (Transformador Ideal)',
      formulaLegend: [
        'V₁ = tensão alternada de entrada no primário, em Volt (V)',
        'V₂ = tensão alternada de saída no secundário, em Volt (V)',
        'N₁ = número de voltas (espiras) na bobina de entrada',
        'N₂ = número de voltas (espiras) na bobina de saída',
        'I₁ e I₂ = correntes elétricas no primário e no secundário, em Ampere (A)',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Dados: tomada V₁ = 220 V, bobina primária N₁ = 1000 espiras e secundária N₂ = 100 espiras.\nPasso 1 (Razão de voltas): N₂ / N₁ = 100 / 1000 = 0,1.\nPasso 2 (Calcular saída V₂): V₂ = 220 · 0,1 = 22 V.\nResultado Final: reduz a tensão de 220 V para 22 V (10 vezes menor).',
      everydayExample:
        'Funciona como as mudanças de uma bicicleta: troca força por velocidade — um transformador troca tensão alta com pouca corrente por tensão baixa com mais corrente (ou vice-versa).',
      quickQuestion:
        'Um transformador convencional funciona com corrente contínua constante de uma pilha ou apenas com corrente alternada?',
    };
  }
  if (kind === 'grounding_schema') {
    return {
      title: 'Aterramento Elétrico de Proteção',
      summary:
        'O aterramento cria um caminho seguro de fio verde-amarelo até uma barra enterrada no solo para desviar eletricidade perdida de carcaças metálicas, protegendo pessoas contra choques.',
      sections: [
        {
          heading: '1. O Problema da Fuga de Corrente',
          body: 'Se um fio elétrico soltar ou perder isolamento dentro da máquina de lavar ou frigorífico e tocar na chapa metálica exterior, toda a carcaça fica energizada e pode dar um choque grave em quem tocar.',
          practicalExample: 'Sentir um formigueiro ou choque leve ao tocar na torneira elétrica ou no computador de caixa metálica.',
        },
        {
          heading: '2. Como o Fio Terra Protege',
          body: 'O fio de proteção (PE, verde e amarelo) liga a carcaça metálica direto a uma haste de cobre fincada na terra. Como o cobre conduz muito melhor que o corpo humano, a eletricidade perigosa corre logo para o solo.',
          practicalExample: 'O terceiro pino central ou lateral das tomadas modernas liga diretamente à linha do terra do quadro elétrico.',
        },
        {
          heading: '3. Parceria com o Disjuntor Diferencial (DR)',
          body: 'O interruptor diferencial residual (DR, sensível a 30 mA) vigia se toda a corrente que entra pela fase volta pelo neutro; ao sentir fuga para o fio terra, desliga a energia da casa em menos de 0,03 segundos.',
          practicalExample: 'Se cair água dentro de uma torradeira ligada ao terra, o diferencial dispara imediatamente evitando acidentes.',
        },
      ],
      formula: 'U_c = R_T \\cdot I_f \\le 50\\text{ V}',
      simplifiedFormula: 'U_c = R_T \\cdot I_f',
      simplifiedFormulaNote: 'Fórmula padrão dos manuais de Segurança Elétrica',
      formulaLegend: [
        'U_c = tensão de contacto perigosa que pode aparecer na carcaça, em Volt (V)',
        'R_T = resistência elétrica da haste de terra com o solo, em Ohm (Ω)',
        'I_f = corrente de fuga ou corrente de disparo do diferencial, em Ampere (A)',
        '50 V = limite máximo de tensão segura em locais secos',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Dados: haste de terra bem instalada com R_T = 8 Ω e diferencial de proteção I_f = 30 mA = 0,03 A.\nPasso 1: Multiplicar resistência de terra pela corrente -> U_c = 8 · 0,03 = 0,24 V.\nPasso 2: Comparar com o limite seguro (50 V) -> 0,24 V é mais de 200 vezes abaixo do perigo!',
      everydayExample:
        'É como o ralo de segurança na borda da pia: se a água transbordar do sítio normal, o ralo escoa tudo direto para o esgoto antes de molhar o chão da cozinha.',
      quickQuestion:
        'Qual é a cor normalizada do condutor de proteção elétrica (terra) numa instalação?',
    };
  }
  if (kind === 'oersted') {
    return {
      title: 'Experiência de Oersted (Eletromagnetismo)',
      summary:
        'Em 1820, o físico Hans Christian Oersted descobriu que eletricidade a passar num fio cria automaticamente um campo magnético circular à sua volta, capaz de girar a agulha de uma bússola.',
      sections: [
        {
          heading: '1. O que é e o que Oersted Descobriu',
          body: 'Antes de 1820 pensava-se que eletricidade e magnetismo não tinham nada em comum. Oersted provou durante uma aula que qualquer corrente elétrica em movimento gera magnetismo à volta do fio, nascendo aí o eletromagnetismo.',
          practicalExample: 'Um fio ligado a uma pilha comum atrai e desvia a agulha magnética de uma bússola sem nenhum íman perto.',
        },
        {
          heading: '2. Como Funciona a Experiência Passo a Passo',
          body: 'Estica-se um fio de cobre em linha reta por cima de uma bússola alinhada ao Norte, ligado a uma pilha e a um interruptor. Com interruptor aberto (I = 0 A), a agulha não mexe. Ao fechar o circuito (I > 0), nasce um campo magnético circular à volta do fio e a agulha roda 90° ficando atravessada ao fio.',
          practicalExample: 'Se desligarmos o interruptor, a agulha volta logo ao Norte; se trocarmos os polos + e - da pilha, a agulha roda para o lado oposto.',
        },
        {
          heading: '3. O que Isto Prova e Regra da Mão Direita',
          body: 'Prova que cargas elétricas paradas não mexem na bússola, só cargas em movimento criam campo magnético. Pela Regra da Mão Direita, apontas o polegar direito no sentido da corrente (+ para -) e os outros dedos dobrados mostram o círculo do campo magnético.',
          practicalExample: 'Quanto maior a corrente na pilha e mais perto estiver o fio da bússola, mais forte e rápido é o desvio da agulha.',
        },
        {
          heading: '4. Onde Usamos Isto Hoje',
          body: 'Esta única descoberta tornou possível transformar eletricidade em movimento mecânico em grande escala: é a base de eletroímanes industriais, campainhas, altifalantes, relés automáticos e de todos os motores elétricos.',
          practicalExample: 'O motor da ventoinha, do liquidificador, do elevador e do carro elétrico gira porque correntes elétricas geram campos magnéticos controlados.',
        },
      ],
      formula: 'B = \\frac{\\mu_0 \\cdot I}{2\\pi \\cdot r}',
      simplifiedFormula: 'B \\approx \\frac{2 \\times 10^{-7} \\cdot I}{r}',
      simplifiedFormulaNote: 'Fórmula padrão dos manuais (simplificada substituindo μ₀ / 2π)',
      formulaLegend: [
        'B = força do campo magnético criado ao redor do fio, medida em Tesla (T)',
        'μ₀ = permeabilidade magnética do vácuo (constante fixa igual a 4π × 10⁻⁷ T·m/A)',
        'I = intensidade da corrente elétrica que corre no fio, em Ampere (A)',
        'π = constante matemática Pi (aproximadamente 3,1416)',
        'r = distância perpendicular do fio até à bússola, em metro (m)',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Dados: fio reto conduz corrente I = 5 A a uma distância r = 2 cm = 0,02 m acima de uma bússola.\nPasso 1 (Converter distância): 2 cm ÷ 100 = 0,02 m.\nPasso 2 (Usar a fórmula simplificada B ≈ 2×10⁻⁷ · I / r): B = (2×10⁻⁷ · 5) / 0,02 = 1×10⁻⁶ / 0,02.\nPasso 3 (Dividir): 1×10⁻⁶ ÷ 0,02 = 5×10⁻⁵ T = 50 μT.\nResultado Final: 50 microteslas — valor semelhante ao campo magnético natural da Terra, desviando fortemente a agulha.',
      everydayExample:
        'Quando colocas um cabo de áudio perto de uma coluna de som ou bússola e o ligas à energia, a corrente elétrica invisível dentro do cabo cria magnetismo em círculo à sua volta e interfere logo com os ímanes perto dele.',
      quickQuestion:
        'Se invertermos os polos da pilha na experiência de Oersted, a agulha da bússola desvia para o mesmo lado ou para o lado oposto?',
    };
  }
  if (kind === 'faraday_induction') {
    return {
      title: 'Lei de Faraday e Indução Eletromagnética',
      summary:
        'A Lei de Faraday mostra o inverso de Oersted: movimentar um íman ou mudar o campo magnético perto de uma bobina gera eletricidade (tensão induzida) sem precisar de nenhuma pilha.',
      sections: [
        {
          heading: '1. O que é Indução Eletromagnética',
          body: 'É a produção de corrente elétrica apenas pelo movimento relativo entre um íman e um enrolamento de fio (bobina). O termo "induzida" significa eletricidade criada à distância pelo magnetismo variável sem contacto físico.',
          practicalExample: 'Mexer rapidamente um íman dentro de um rolo de fio de cobre faz piscar um pequeno LED ligado às pontas.',
        },
        {
          heading: '2. Íman Parado vs Íman em Movimento',
          body: 'Se deixares o íman completamente imóvel dentro da bobina, o fluxo magnético não muda (ΔΦ = 0) e o medidor marca 0 volts. Só nasce eletricidade nos momentos em que o íman entra, sai ou gira depressa.',
          practicalExample: 'A luz do dínamo da bicicleta só acende enquanto a roda está a rodar; quando a bicicleta para, a luz apaga.',
        },
        {
          heading: '3. O Papel da Rapidez e das Espiras (Lenz)',
          body: 'Quanto mais voltas de fio (N) tiver a bobina e mais rápido for o movimento do íman (menor Δt), maior é a tensão produzida. O sinal menos na fórmula (Lei de Lenz) indica que a corrente criada resiste ao movimento, cumprindo a conservação da energia.',
          practicalExample: 'As centrais hidroelétricas (como Cahora Bassa) usam a força da água para rodar enormes ímanes dentro de bobinas gigantes e abastecer cidades inteiras.',
        },
      ],
      formula: '\\varepsilon = -N \\frac{\\Delta \\Phi_B}{\\Delta t}',
      simplifiedFormula: '|\\varepsilon| = N \\cdot \\frac{\\Delta \\Phi_B}{\\Delta t} \\qquad \\text{(valor positivo direto da tensão)}',
      simplifiedFormulaNote: 'Fórmula padrão dos manuais (Lei de Faraday-Lenz)',
      formulaLegend: [
        'ε = força eletromotriz (tensão elétrica gerada nos terminais da bobina), em Volt (V)',
        '- = sinal negativo da Lei de Lenz (indica oposição à mudança do fluxo magnético)',
        'N = número de espiras (voltas de fio) da bobina',
        'ΔΦ_B = variação do fluxo magnético através da bobina, em Weber (Wb)',
        'Δt = tempo que demorou a mudança do campo magnético, em segundo (s)',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Dados: bobina com N = 200 espiras sofre variação de fluxo ΔΦ_B = 0,015 Wb em Δt = 0,5 s.\nPasso 1 (Taxa de variação): ΔΦ_B / Δt = 0,015 / 0,5 = 0,03 Wb/s.\nPasso 2 (Multiplicar pelas voltas): |ε| = 200 · 0,03 = 6 V.\nResultado Final: gera-se uma tensão elétrica útil de 6 Volts sem bateria.',
      everydayExample:
        'Os carregadores sem fios, placas de indução e todas as barragens hidroelétricas produzem eletricidade aplicando exatamente este princípio de campo magnético em movimento.',
      quickQuestion:
        'Se deixares o íman completamente parado dentro da bobina, o galvanómetro continua a indicar corrente ou volta a zero?',
    };
  }
  if (kind === 'photosynthesis') {
    return {
      title: 'Fotossíntese nas Plantas',
      summary:
        'A fotossíntese é o processo em que as plantas usam a luz do Sol para transformar água das raízes e dióxido de carbono do ar no seu próprio alimento (glicose) e libertar oxigénio.',
      sections: [
        {
          heading: '1. O que Entra na Planta (Reagentes)',
          body: 'As raízes sugam água (H₂O) do solo até às folhas; minúsculos poros chamados estomas respiram dióxido de carbono (CO₂) do ar; e a clorofila (o pigmento que dá a cor verde) captura energia da luz solar.',
          practicalExample: 'Regar uma planta ao sol faz a água subir pelo caule até às folhas verdes onde começa a reação.',
        },
        {
          heading: '2. Onde Acontece (Cloroplastos)',
          body: 'Dentro das células das folhas existem pequenas "fábricas" verdes chamadas cloroplastos. É lá dentro que a energia luminosa quebra e reorganiza os átomos da água e do CO₂ em açúcar energético.',
          practicalExample: 'Folhas que ficam no escuro total perdem o verde vivo e murcham por não conseguirem ativar os cloroplastos.',
        },
        {
          heading: '3. O que Sai e Porque nos Mantém Vivos',
          body: 'O resultado são dois produtos vitais: glicose (C₆H₁₂O₆, açúcar que alimenta frutos, raízes e crescimento da planta) e gás oxigénio (O₂), libertado para a atmosfera para animais e humanos respirarem.',
          practicalExample: 'As florestas e algas marinhas renovam o oxigénio da Terra e reduzem o excesso de CO₂ do ar.',
        },
      ],
      formula: '6\\,\\text{CO}_2 + 6\\,\\text{H}_2\\text{O} \\xrightarrow{\\text{Luz + Clorofila}} \\text{C}_6\\text{H}_{12}\\text{O}_6 + 6\\,\\text{O}_2',
      simplifiedFormula: '\\text{CO}_2 + \\text{H}_2\\text{O} + \\text{Luz} \\longrightarrow \\text{Glicose} + \\text{O}_2',
      simplifiedFormulaNote: 'Equação padrão dos manuais de Biologia',
      formulaLegend: [
        '6 CO₂ = seis moléculas de dióxido de carbono absorvido do ar pelos estomas',
        '6 H₂O = seis moléculas de água puxadas pelas raízes do solo',
        'Luz + Clorofila = fonte de energia solar captada pelo pigmento verde da folha',
        'C₆H₁₂O₆ = molécula de glicose (açúcar nutritivo da planta)',
        '6 O₂ = seis moléculas de gás oxigénio libertado para o ar',
      ],
      exampleTitle: 'Exemplo Numérico (Balanço Estequiométrico Real)',
      exampleBody:
        'Para produzir 1 mole de glicose (180 g de açúcar vegetal):\nPasso 1 (Entradas): a planta combina 6 moles de CO₂ (6 × 44 g = 264 g) com 6 moles de H₂O (6 × 18 g = 108 g), somando 372 g de reagentes.\nPasso 2 (Saídas): obtém exatamente 180 g de glicose + 6 moles de O₂ (6 × 32 g = 192 g libertados para o ar).\nVerificação: 180 g + 192 g = 372 g (conservação total de massa!).',
      everydayExample:
        'Uma mangueira ou milho ao sol funciona como uma cozinha solar natural: bebe água do chão, respira o ar usado por nós e fabrica açúcar doce nos frutos devolvendo ar puro.',
      quickQuestion:
        'Qual é o organelo celular rico em clorofila onde ocorre a fotossíntese dentro das células da folha?',
    };
  }
  if (kind === 'water_cycle') {
    return {
      title: 'Ciclo Hidrológico (Ciclo da Água)',
      summary:
        'O ciclo da água é o movimento contínuo da água na Terra entre oceanos, nuvens, chuva e rios, movido pelo calor do Sol e pela força da gravidade.',
      sections: [
        {
          heading: '1. Evaporação e Transpiração',
          body: 'O calor do Sol aquece oceanos, lagos e rios transformando a água líquida em vapor invisível que sobe leve para o céu; plantas também libertam vapor pelas folhas (transpiração).',
          practicalExample: 'Poças de água na estrada depois da chuva desaparecem rapidamente quando sai o sol forte.',
        },
        {
          heading: '2. Condensação (Formação das Nuvens)',
          body: 'Quando o vapor sobe muito alto na atmosfera, encontra ar frio, arrefece e volta a transformar-se em milhões de gotículas microscópicas líquidas ou cristais de gelo que juntos formam as nuvens.',
          practicalExample: 'É igual ao vapor de água quente na cozinha que encosta na tampa fria da panela e vira gotinhas.',
        },
        {
          heading: '3. Precipitação, Infiltração e Escoamento',
          body: 'Quando as gotinhas da nuvem se juntam e ficam pesadas, a gravidade puxa-as como chuva (precipitação). Parte infiltra-se na terra alimentando lençóis subterrâneos/poços e o resto corre pelos rios de volta ao mar.',
          practicalExample: 'A água que bebemos dos furos e dos rios vem diretamente desta reciclagem natural infinita.',
        },
      ],
      formula: 'P = E + Q + \\Delta S',
      simplifiedFormula: 'Q = P - E \\qquad \\text{(escoamento útil anual com solo estável, } \\Delta S = 0\\text{)}',
      simplifiedFormulaNote: 'Equação padrão do Balanço Hídrico nos manuais',
      formulaLegend: [
        'P = precipitação (chuva total caída na região), em milímetros (mm)',
        'E = evapotranspiração (água que volta a evaporar para o céu), em milímetros (mm)',
        'Q = escoamento superficial e subterrâneo até aos rios e oceanos, em milímetros (mm)',
        'ΔS = variação da água guardada nos solos e aquíferos, em milímetros (mm)',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Dados: numa bacia hidrográfica chove P = 1200 mm num ano, evaporam E = 700 mm e a reserva do solo mantém-se estável (ΔS = 0 mm).\nPasso 1 (Aplicar P = E + Q + ΔS): 1200 = 700 + Q + 0.\nPasso 2 (Isolar Q): Q = 1200 - 700 = 500 mm/ano.\nResultado Final: 500 mm escoam todos os anos para abastecer rios e barragens.',
      everydayExample:
        'Funciona como uma panela fechada a ferver: a água de baixo evapora com o calor, condensa-se na tampa fria em cima e escorre em gotas de volta para o fundo sem acabar.',
      quickQuestion:
        'Que fonte de energia natural provoca a evaporação contínua da água dos oceanos para iniciar o ciclo?',
    };
  }
  if (kind === 'joule_effect') {
    return {
      title: 'Efeito Joule (Dissipação Térmica)',
      summary:
        'O efeito Joule é o aquecimento de qualquer fio ou resistência quando passa corrente elétrica, causado pelo choque dos eletrões em movimento contra os átomos do material.',
      sections: [
        {
          heading: '1. Porque o Fio Aquece',
          body: 'Quando ligamos a corrente, milhões de eletrões tentam atravessar o metal e colidem continuamente com os átomos parados do fio. Cada choque agita os átomos e transforma energia elétrica em calor.',
          practicalExample: 'Um fio de cobre muito fino aquece rápido se ligares nele um aparelho muito potente.',
        },
        {
          heading: '2. O Peso do Quadrado da Corrente (I²)',
          body: 'A fórmula mostra I elevado ao quadrado: isto significa que duplicar a corrente elétrica multiplica o calor gerado por 4 vezes (2² = 4), razão pela qual fios finos aquecem perigosamente em sobrecargas.',
          practicalExample: 'Ligar ferro de engomar, aquecedor e chaleira na mesma ficha tripla fina pode derreter a tomada por efeito Joule.',
        },
        {
          heading: '3. Onde Ajuda e Onde É Perda',
          body: 'Em chuveiros, fornos, torradeiras e ferros de engomar, usamos fios especiais (níquel-cromo) para gerar calor de propósito. Já nos cabos da casa ou carregadores, esse calor é perda indesejada e exige cabos bem dimensionados.',
          practicalExample: 'As espirais vermelhas brilhantes de uma torradeira aquecem o pão graças ao efeito Joule controlado.',
        },
      ],
      formula: 'Q = R \\cdot I^2 \\cdot t \\qquad \\text{e} \\qquad P_J = R \\cdot I^2',
      simplifiedFormula: 'P_J = R \\cdot I^2 \\qquad \\text{(potência de calor gerada a cada segundo)}',
      simplifiedFormulaNote: 'Fórmula padrão dos manuais (Lei de Joule)',
      formulaLegend: [
        'Q = energia térmica total (calor) libertada pelo condutor, em Joule (J)',
        'R = resistência elétrica do fio ou aparelho, em Ohm (Ω)',
        'I = intensidade da corrente elétrica que atravessa, em Ampere (A)',
        't = tempo que o aparelho fica ligado, em segundo (s)',
        'P_J = potência térmica dissipada por segundo, em Watt (W)',
      ],
      exampleTitle: 'Exemplo Numérico Resolvido Passo a Passo',
      exampleBody:
        'Dados: resistência de aquecimento R = 20 Ω percorrida por corrente I = 5 A durante t = 60 s.\nPasso 1 (Elevar corrente ao quadrado): I² = 5² = 25 A².\nPasso 2 (Potência térmica P_J): P_J = 20 · 25 = 500 W (500 Joules por segundo).\nPasso 3 (Calor total em 60 s): Q = 500 · 60 = 30 000 J (30 kJ).',
      everydayExample:
        'Quando esfregas as duas mãos com força no frio, o atrito aquece a pele. No fio elétrico, os eletrões "esfregam-se" nos átomos do metal e aquecem a torradeira ou o ferro de passar roupa.',
      quickQuestion:
        'Se a corrente elétrica num cabo duplicar (2× I), o calor libertado por efeito Joule duplica ou aumenta 4 vezes?',
    };
  }
  return null;
}

function extractCleanVisualTopic(prompt: string, titleHint?: string): string {
  const raw = sanitizeSvgNoSara(titleHint || prompt || '').trim();
  const stripped = raw
    .replace(/^(?:ol[aá][,\s]+|oi[,\s]+|por\s+favor[,\s]+)*/i, '')
    .replace(/^(?:sara[,\s]+)+/i, '')
    .replace(
      /^(?:o\s+que\s+[eé]|explica(?:-me)?|como\s+funciona\w*|desenha(?:-me)?|mostra(?:-me)?|cria(?:-me)?|faz(?:-me)?|qual\s+[eé]\s+a\s+diferen[çc]a\s+entre|fala(?:-me)?\s+sobre)\s+/i,
      ''
    )
    .replace(/[?!.]+$/g, '')
    .trim();
  return stripped || raw.slice(0, 80);
}

function enrichScientificExplanation(
  prompt: string,
  act: JarvisActionPayload,
  replyFallback?: string
): JarvisActionPayload {
  const ctx = `${prompt} ${act.title || ''} ${act.summary || act.description || ''}`;
  const inferred = inferDetailedDiagramSubject(ctx, act.title);
  const preset = getDomainExplanationPreset(inferred, ctx);
  const cleanTopic = extractCleanVisualTopic(prompt, act.title);

  const rawSvg = act.visualSvg || act.svgCode;
  const resolvedSvg =
    rawSvg && isSvgComplexEnough(rawSvg)
      ? rawSvg
      : resolveComplexSvgForDiagram(
          {
            kind: inferred,
            title: act.title || preset?.title || cleanTopic.slice(0, 64),
            caption: act.summary || act.description || preset?.summary,
            nodes: [],
          },
          ctx
        );
  const needsResearch = !resolvedSvg && !act.visualImageDataUrl;

  const rawSections = Array.isArray(act.sections)
    ? act.sections
        .filter((s) => s && (s.heading || s.body))
        .map((s) => ({
          heading: sanitizeAssistantPlainText(String(s.heading || '')),
          body: sanitizeAssistantPlainText(String(s.body || '')),
          practicalExample: s.practicalExample
            ? sanitizeAssistantPlainText(String(s.practicalExample))
            : undefined,
        }))
    : [];

  let sections = rawSections.slice(0, 5);
  if (sections.length === 0 && preset?.sections) {
    sections = preset.sections;
  } else if (sections.length < 3) {
    if (preset?.sections) {
      const existingLower = new Set(sections.map((s) => s.heading.toLowerCase()));
      for (const ps of preset.sections) {
        if (sections.length >= 4) break;
        if (!existingLower.has(ps.heading.toLowerCase())) {
          sections.push(ps);
        }
      }
    }
    const topicLabel = sanitizeAssistantPlainText(act.title || preset?.title || cleanTopic || 'este tema').slice(0, 60);
    const topicFallbacks = [
      {
        heading: `1. O que é ${topicLabel}`,
        body:
          sanitizeAssistantPlainText(act.description || replyFallback || '').slice(0, 260) ||
          `Ideia central de ${topicLabel} explicada de forma direta, ligando a definição básica ao fenómeno real observado.`,
        practicalExample: `Situação do dia a dia onde ${topicLabel.toLowerCase()} pode ser observado facilmente.`,
      },
      {
        heading: '2. Como Funciona Passo a Passo',
        body: `Identifica os elementos físicos ou intervenientes principais de ${topicLabel}, o que inicia a ação e o efeito final produzido.`,
        practicalExample: `Observa o estado inicial antes de começar e o resultado claro depois que o processo acontece.`,
      },
      {
        heading: '3. Onde Se Aplica na Prática',
        body: `Importância técnica e científica de ${topicLabel} em equipamentos reais, natureza ou rotinas modernas.`,
        practicalExample: `Utilização prática em objetos comuns de casa, escola ou indústria.`,
      },
    ];
    for (const fb of topicFallbacks) {
      if (sections.length >= 3) break;
      sections.push(fb);
    }
  }

  const summary =
    sanitizeAssistantPlainText(String(act.summary || act.simpleExplanation || act.description || '')) ||
    preset?.summary ||
    sanitizeAssistantPlainText(replyFallback || '').split(/(?<=[.!?])\s+/).slice(0, 2).join(' ') ||
    `Explicação visual estruturada sobre ${act.title || cleanTopic.slice(0, 56)}.`;

  const formula = act.formula || act.formulas?.[0] || preset?.formula;
  const simplifiedFormula = act.simplifiedFormula || (formula ? preset?.simplifiedFormula : undefined);
  const simplifiedFormulaNote =
    act.simplifiedFormulaNote ||
    (formula || simplifiedFormula ? preset?.simplifiedFormulaNote || 'Fórmula padrão dos manuais' : undefined);
  const formulaLegend =
    act.formulaLegend && act.formulaLegend.length > 0
      ? act.formulaLegend
      : formula || simplifiedFormula
      ? preset?.formulaLegend
      : undefined;

  const exampleTitle = act.exampleTitle || (preset?.exampleBody ? preset.exampleTitle : undefined);
  const exampleBody = sanitizeAssistantPlainText(act.exampleBody || '') || preset?.exampleBody;
  const everydayExample =
    sanitizeAssistantPlainText(act.everydayExample || '') || preset?.everydayExample;
  const quickQuestion =
    sanitizeAssistantPlainText(act.quickQuestion || '') ||
    preset?.quickQuestion ||
    `Podes dar um exemplo do dia a dia onde observas ${(act.title || preset?.title || cleanTopic || 'este fenómeno').toLowerCase()}?`;

  return {
    ...act,
    type: 'show_explanation',
    title: sanitizeAssistantPlainText(act.title || preset?.title || cleanTopic || 'Explicação Visual'),
    summary,
    visualSvg: resolvedSvg || undefined,
    visualImageDataUrl: act.visualImageDataUrl,
    needsResearch,
    researchTopic: needsResearch ? cleanTopic : undefined,
    researchSources: undefined,
    sections,
    formula,
    simplifiedFormula,
    simplifiedFormulaNote,
    formulaLegend,
    exampleTitle,
    exampleBody,
    everydayExample,
    quickQuestion,
  };
}

export function maybeExtractVisualActions(
  prompt: string,
  reply: string,
  actions: JarvisActionPayload[]
): JarvisActionPayload[] {
  let list = [...actions];
  const engSubject = isEngineeringSvgSubject(prompt);
  const asksConceptualExplanation =
    /\b(o\s+que\s+[eé]|explic\w*|como\s+funciona\w*|diferen[çc]a\s+entre|compara\w*|experi[eê]ncia\s+de|efeito\s+de?|ciclo\s+d[aeo]|lei\s+de|teorema\s+de|fotoss[ií]ntese|oersted|faraday|eletrost[aá]tic\w*|eletrodin[aâ]mic\w*|coulomb|anatomia|qu[ií]mica|f[ií]sica|biologia|geografia|hist[oó]ria|sistema\s+\w+)\b/i.test(
      prompt
    );
  const cleanTopic = extractCleanVisualTopic(prompt);

  // 0) Valida e eleva qualquer show_svg / show_explanation com SVG pobre ou genérico
  list = list.map((act) => {
    if (act.type === 'show_svg') {
      const ctx = `${prompt} ${act.title || ''}`;
      const inferred = inferDetailedDiagramSubject(ctx, act.title);
      const complexSvg = isSvgComplexEnough(act.svgCode)
        ? act.svgCode!
        : resolveComplexSvgForDiagram(
            { kind: inferred, title: act.title || cleanTopic.slice(0, 64), svgMarkup: act.svgCode, nodes: [] },
            ctx
          );
      if (asksConceptualExplanation) {
        return enrichScientificExplanation(
          prompt,
          {
            ...act,
            type: 'show_explanation',
            visualSvg: complexSvg || undefined,
          },
          reply
        );
      }
      const needsResearch = !complexSvg;
      return {
        ...act,
        title: act.title || cleanTopic || 'Esquema Técnico Vetorial',
        svgCode: complexSvg,
        needsResearch,
        researchTopic: needsResearch ? extractCleanVisualTopic(prompt, act.title) : undefined,
      };
    }

    if (act.type === 'show_explanation') {
      return enrichScientificExplanation(prompt, act, reply);
    }

    if (act.type === 'show_3d' && engSubject && act.shape === 'cylinder') {
      const complexSvg = resolveComplexSvgForDiagram(
        { kind: engSubject, title: act.title || cleanTopic.slice(0, 64), nodes: [] },
        prompt
      );
      return enrichScientificExplanation(
        prompt,
        {
          type: 'show_explanation',
          title: act.title || 'Esquema Técnico em Corte Longitudinal',
          summary: act.simpleExplanation || act.description,
          visualSvg: complexSvg || undefined,
          formula: act.formulas?.[0],
          studyTip: act.studyTip,
        },
        reply
      );
    }

    return act;
  });

  // 1) Se já existe show_3d (geometria/veículo/molécula), garante dimensões e cálculos preenchidos
  const idx3d = list.findIndex((a) => a.type === 'show_3d');
  if (idx3d !== -1) {
    const act = list[idx3d];
    list[idx3d] = buildAuto3DAction(act.shape || 'cube', prompt, act);
    return list;
  }

  // 2) Se o utilizador pediu desenho/figura 3D puramente geométrico
  const requested3DShape = detect3DShapeIntent(prompt);
  const asksToDrawOrShow = /(desenh|mostr|faz|cria|calcul|volume|[aá]rea|figura|3d|explic|como funciona|no preview|preview)/i.test(prompt);
  if (requested3DShape && asksToDrawOrShow) {
    const existingSvgIdx = list.findIndex((a) => a.type === 'show_svg');
    const existingMathIdx = list.findIndex((a) => a.type === 'show_math');
    const carrier = existingSvgIdx !== -1 ? list[existingSvgIdx] : existingMathIdx !== -1 ? list[existingMathIdx] : undefined;
    const upgraded = buildAuto3DAction(requested3DShape, prompt, carrier);
    if (existingSvgIdx !== -1) {
      list[existingSvgIdx] = upgraded;
    } else if (existingMathIdx !== -1) {
      list[existingMathIdx] = upgraded;
    } else {
      list.push(upgraded);
    }
    return list;
  }

  // 3) Se houver <svg> no texto sem show_svg, extrai e garante complexidade mínima (zero template genérico)
  const hasSvgAction = list.some(
    (a) => (a.type === 'show_svg' && Boolean(a.svgCode)) || (a.type === 'show_explanation' && Boolean(a.visualSvg))
  );
  if (!hasSvgAction) {
    const svgMatch = reply.match(/<svg\b[\s\S]*?<\/svg>/i);
    if (svgMatch?.[0]) {
      const ctx = prompt || reply;
      const inferred = inferDetailedDiagramSubject(ctx);
      const complexSvg = isSvgComplexEnough(svgMatch[0])
        ? svgMatch[0]
        : resolveComplexSvgForDiagram(
            { kind: inferred, title: cleanTopic.slice(0, 60), svgMarkup: svgMatch[0], nodes: [] },
            ctx
          );
      if (asksConceptualExplanation) {
        list.push(
          enrichScientificExplanation(
            prompt,
            {
              type: 'show_explanation',
              title: cleanTopic.slice(0, 64),
              visualSvg: complexSvg || undefined,
            },
            reply
          )
        );
      } else {
        const needsResearch = !complexSvg;
        list.push({
          type: 'show_svg',
          title: cleanTopic.slice(0, 60) || 'Ilustração Vetorial',
          svgCode: complexSvg,
          needsResearch,
          researchTopic: needsResearch ? cleanTopic : undefined,
        });
      }
      return list;
    }
  }

  // 4) Se pediu explicação/desenho de componente técnico/físico/científico e ainda não há figura real válida,
  //    injeta show_explanation completa (5 partes) ou show_svg com pesquisa online automática se necessário
  const hasExplanationOrMath = list.some(
    (a) => a.type === 'show_explanation' || a.type === 'show_math' || a.type === 'show_3d'
  );
  const stillMissingVisual = !list.some(
    (a) =>
      (a.type === 'show_svg' && isSvgComplexEnough(a.svgCode)) ||
      (a.type === 'show_explanation' && (isSvgComplexEnough(a.visualSvg) || a.needsResearch))
  );
  if ((engSubject || asksConceptualExplanation || (asksToDrawOrShow && !hasKnownBuiltInDiagram(prompt))) && !hasExplanationOrMath && stillMissingVisual) {
    const inferred = engSubject || inferDetailedDiagramSubject(prompt);
    const complexSvg = resolveComplexSvgForDiagram(
      { kind: inferred, title: cleanTopic.slice(0, 64), nodes: [] },
      prompt
    );
    if (asksConceptualExplanation) {
      list.push(
        enrichScientificExplanation(
          prompt,
          {
            type: 'show_explanation',
            title: cleanTopic.slice(0, 64),
            visualSvg: complexSvg || undefined,
          },
          reply
        )
      );
    } else if (asksToDrawOrShow) {
      const needsResearch = !complexSvg;
      list.push({
        type: 'show_svg',
        title: cleanTopic.slice(0, 64) || 'Esquema Técnico Detalhado',
        description: reply ? reply.slice(0, 240) : undefined,
        svgCode: complexSvg,
        needsResearch,
        researchTopic: needsResearch ? cleanTopic : undefined,
      });
    }
  }

  return list;
}

function parseStreamingJarvisTags(buffer: string): {
  speak: string;
  speakComplete: boolean;
  chatSummary: string;
  reply: string;
  transcript: string;
  transcriptComplete: boolean;
  actions: JarvisActionPayload[];
  mood?: JarvisHeadMood;
} {
  const trOpen = buffer.indexOf('<JARVIS_TRANSCRIPT>');
  const trClose = buffer.indexOf('</JARVIS_TRANSCRIPT>');
  let transcript = '';
  let transcriptComplete = false;
  if (trOpen !== -1) {
    if (trClose !== -1) {
      transcript = buffer.slice(trOpen + 19, trClose).trim();
      transcriptComplete = true;
    } else {
      transcript = buffer.slice(trOpen + 19).trim();
    }
  }

  const speakOpen = buffer.indexOf('<JARVIS_SPEAK>');
  const speakClose = buffer.indexOf('</JARVIS_SPEAK>');
  let speak = '';
  let speakComplete = false;
  if (speakOpen !== -1) {
    if (speakClose !== -1) {
      speak = buffer.slice(speakOpen + 14, speakClose).trim();
      speakComplete = true;
    } else {
      speak = buffer.slice(speakOpen + 14).trim();
    }
  }

  let chatSummary = '';
  const chatOpen = buffer.indexOf('<JARVIS_CHAT>');
  const chatClose = buffer.indexOf('</JARVIS_CHAT>');
  if (chatOpen !== -1) {
    chatSummary =
      chatClose !== -1
        ? buffer.slice(chatOpen + 13, chatClose).trim()
        : buffer.slice(chatOpen + 13).trim();
  }

  let reply = '';
  const replyOpen = buffer.indexOf('<JARVIS_REPLY>');
  const replyClose = buffer.indexOf('</JARVIS_REPLY>');
  if (replyOpen !== -1) {
    reply =
      replyClose !== -1
        ? buffer.slice(replyOpen + 14, replyClose).trim()
        : buffer.slice(replyOpen + 14).trim();
  }

  let actions: JarvisActionPayload[] = [];
  const actMatch = buffer.match(/<JARVIS_ACTIONS>([\s\S]*?)<\/JARVIS_ACTIONS>/i);
  if (actMatch?.[1]) {
    try {
      const parsed = JSON.parse(actMatch[1].trim());
      if (Array.isArray(parsed)) {
        actions = parsed.map(normalizeJarvisAction);
      }
    } catch {
      // ignore invalid partial JSON
    }
  }

  const moodMatch = buffer.match(/<JARVIS_MOOD>\s*(idle|listening|thinking|speaking|happy|focus)\s*<\/JARVIS_MOOD>/i);
  const mood = moodMatch?.[1] as JarvisHeadMood | undefined;

  return { speak, speakComplete, chatSummary, reply, transcript, transcriptComplete, actions, mood };
}

export interface TurnLatencyEntry {
  id: string;
  timestamp: string;
  source: 'voice' | 'text';
  model: string;
  speechEndToTranscriptMs?: number | null;
  transcriptToAiSendMs?: number | null;
  aiToFirstWordMs?: number | null;
  firstWordToRealAudioMs?: number | null;
  speechEndToRealAudioMs?: number | null;
  promptToFirstWordMs: number | null;
  firstWordToFirstSpeechMs: number | null;
  promptToFirstSpeechMs: number | null;
  imageBgMs: number | null;
  imageStatus: 'none' | 'running' | 'ok' | 'erro' | 'cancelado';
}

const latencyEntries: TurnLatencyEntry[] = [];
const latencyListeners = new Set<(entries: TurnLatencyEntry[]) => void>();

function notifyLatencyListeners(): void {
  const snapshot = latencyEntries.slice();
  latencyListeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // ignore
    }
  });
}

export function getTurnLatencyLogs(): TurnLatencyEntry[] {
  return latencyEntries.slice();
}

export function subscribeTurnLatencyLogs(
  cb: (entries: TurnLatencyEntry[]) => void
): () => void {
  latencyListeners.add(cb);
  cb(latencyEntries.slice());
  return () => {
    latencyListeners.delete(cb);
  };
}

export function clearTurnLatencyLogs(): void {
  latencyEntries.length = 0;
  notifyLatencyListeners();
}

export function recordTurnLatency(
  entry: Omit<TurnLatencyEntry, 'id' | 'timestamp'>
): string {
  const id = `lat_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
  const timestamp = new Date().toLocaleTimeString('pt-PT', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  latencyEntries.unshift({ ...entry, id, timestamp });
  if (latencyEntries.length > 15) {
    latencyEntries.length = 15;
  }
  notifyLatencyListeners();
  return id;
}

export function updateLatestImageLatency(
  id: string | null,
  imageBgMs: number,
  imageStatus: 'ok' | 'erro' | 'cancelado'
): void {
  if (id) {
    const found = latencyEntries.find((e) => e.id === id);
    if (found) {
      found.imageBgMs = Math.round(imageBgMs);
      found.imageStatus = imageStatus;
      notifyLatencyListeners();
      return;
    }
  }
  const running = latencyEntries.find((e) => e.imageStatus === 'running');
  if (running) {
    running.imageBgMs = Math.round(imageBgMs);
    running.imageStatus = imageStatus;
    notifyLatencyListeners();
  }
}

export function updateLatestRealAudioLatency(
  id: string | null,
  metrics: { firstWordToRealAudioMs?: number | null; speechEndToRealAudioMs?: number | null }
): void {
  const target = id ? latencyEntries.find((e) => e.id === id) : latencyEntries[0];
  if (!target) return;
  if (target.firstWordToRealAudioMs != null && target.speechEndToRealAudioMs != null) return;
  if (typeof metrics.firstWordToRealAudioMs === 'number' && metrics.firstWordToRealAudioMs >= 0) {
    target.firstWordToRealAudioMs = Math.round(metrics.firstWordToRealAudioMs);
  }
  if (typeof metrics.speechEndToRealAudioMs === 'number' && metrics.speechEndToRealAudioMs >= 0) {
    target.speechEndToRealAudioMs = Math.round(metrics.speechEndToRealAudioMs);
  }
  notifyLatencyListeners();
}

let lastWarmupAt = 0;
export function warmupJarvisConnection(force = false): void {
  if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return;
  }
  const now = Date.now();
  if (!force && now - lastWarmupAt < 25000) return;
  lastWarmupAt = now;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const apiKey = getSavedGeminiKey();
  if (apiKey) headers['x-gemini-api-key'] = apiKey;
  void fetch('/api/jarvis', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'warmup' }),
    keepalive: true,
  }).catch(() => {
    // ignore silent warmup failure
  });
}

export interface JarvisStreamCallbacks {
  onTranscriptPartial?: (partial: string) => void;
  onTranscript?: (transcript: string) => void;
  onFirstWord?: (ms: number, model: string) => void;
  onSpeakSentence?: (sentence: string) => void;
  onSpeakReady?: (speakText: string) => void;
  onReplyPartial?: (partialReply: string) => void;
  onModelStatus?: (model: string) => void;
  onBusyRetry?: (message: string, attempt: number) => void;
}

const BUSY_RETRY_MESSAGE = 'Núcleo ocupado. Tenta novamente.';

function isBusyStatusOrText(status?: number, errText?: string, retryable?: boolean): boolean {
  if (retryable) return true;
  if (status === 429 || status === 502 || status === 503 || status === 504) return true;
  const s = String(errText || '');
  return /ocupado|a tentar de novo|429|503|504|timeout|rate.?limit|quota|overloaded/i.test(s);
}

async function runSingleJarvisAttempt(
  requestBody: string,
  headers: Record<string, string>,
  prompt: string,
  callbacks: JarvisStreamCallbacks | undefined,
  isOwner: boolean,
  signal?: AbortSignal,
  hasDirectAudio = false
): Promise<
  | { ok: true; response: JarvisAssistantResponse }
  | { ok: false; busy: boolean; aborted?: boolean; errorMessage?: string }
> {
  let streamRetryable = false;
  let streamError = '';

  if (signal?.aborted) {
    return { ok: false, busy: false, aborted: true };
  }

  try {
    const resp = await fetch('/api/jarvis-stream', {
      method: 'POST',
      headers,
      body: requestBody,
      signal,
    });

    if (!resp.ok) {
      if (isBusyStatusOrText(resp.status)) {
        streamRetryable = true;
      }
    } else if (resp.body) {
      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let sseBuffer = '';
      let rawAccum = '';
      let modelUsed = '';
      let speakEmitted = false;
      let speakRawCursor = 0;
      let replyRawCursor = 0;
      let sentenceCountEmitted = 0;
      let lastPartialReply = '';
      let lastTranscript = '';
      let firstWordSent = false;
      const attemptStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      let enrichedActionsFromServer: JarvisActionPayload[] | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split('\n');
        sseBuffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const rawJson = line.slice(6).trim();
          if (!rawJson) continue;
          try {
            const evt = JSON.parse(rawJson);
            if (evt.type === 'status' && evt.model) {
              modelUsed = evt.model;
              callbacks?.onModelStatus?.(evt.model);
            } else if (evt.type === 'chunk' && evt.text) {
              rawAccum += evt.text;
              const parsed = parseStreamingJarvisTags(rawAccum);

              if (parsed.transcript && parsed.transcript !== lastTranscript) {
                callbacks?.onTranscriptPartial?.(parsed.transcript);
                if (parsed.transcriptComplete) {
                  lastTranscript = parsed.transcript;
                  callbacks?.onTranscript?.(parsed.transcript);
                }
              }

              if (!firstWordSent && (parsed.speak || parsed.reply)) {
                firstWordSent = true;
                const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - attemptStartMs;
                callbacks?.onFirstWord?.(Math.round(elapsed), modelUsed || 'flash');
              }

              // Regra de Ouro Parte 5: fala IMEDIATAMENTE frase a frase assim que terminar em . ! ?
              if (parsed.speak && callbacks?.onSpeakSentence) {
                const { sentences, nextIndex } = extractReadySentences(
                  parsed.speak,
                  speakRawCursor,
                  parsed.speakComplete
                );
                speakRawCursor = nextIndex;
                for (const rawSent of sentences) {
                  const cleanSent = sanitizeOutgoingFormalText(
                    sanitizeNonOwnerAiReply(sanitizeAssistantPlainText(rawSent), isOwner)
                  );
                  if (cleanSent) {
                    sentenceCountEmitted += 1;
                    speakEmitted = true;
                    callbacks.onSpeakSentence(cleanSent);
                  }
                }
              } else if (
                !parsed.speak &&
                parsed.reply &&
                !rawAccum.includes('<JARVIS_SPEAK>') &&
                parsed.reply.length > 18 &&
                callbacks?.onSpeakSentence
              ) {
                const { sentences, nextIndex } = extractReadySentences(
                  parsed.reply,
                  replyRawCursor,
                  false
                );
                replyRawCursor = nextIndex;
                for (const rawSent of sentences) {
                  const cleanSent = sanitizeOutgoingFormalText(
                    sanitizeNonOwnerAiReply(sanitizeAssistantPlainText(rawSent), isOwner)
                  );
                  if (cleanSent) {
                    sentenceCountEmitted += 1;
                    speakEmitted = true;
                    callbacks.onSpeakSentence(cleanSent);
                  }
                }
              }

              if (!speakEmitted && parsed.speakComplete && parsed.speak) {
                const cleanSpeak = sanitizeNonOwnerAiReply(
                  sanitizeAssistantPlainText(parsed.speak),
                  isOwner
                );
                if (cleanSpeak) {
                  speakEmitted = true;
                  callbacks?.onSpeakReady?.(cleanSpeak);
                }
              }
              const partialText = parsed.reply || parsed.speak;
              if (partialText) {
                const cleanPartial = sanitizeNonOwnerAiReply(
                  sanitizeAssistantPlainText(partialText),
                  isOwner
                );
                if (cleanPartial && cleanPartial !== lastPartialReply) {
                  lastPartialReply = cleanPartial;
                  callbacks?.onReplyPartial?.(cleanPartial);
                }
              }
            } else if (evt.type === 'enriched_actions' && Array.isArray(evt.actions)) {
              enrichedActionsFromServer = evt.actions.map(normalizeJarvisAction);
            } else if (evt.type === 'error' && evt.error) {
              streamError = String(evt.error);
              if (evt.retryable === false || evt.code === 'AUTH_INVALID') {
                streamRetryable = false;
                return { ok: false, busy: false, errorMessage: streamError };
              }
              if (isBusyStatusOrText(undefined, streamError, Boolean(evt.retryable))) {
                streamRetryable = true;
              }
            }
          } catch {
            // ignore incomplete SSE line
          }
        }
      }

      if (rawAccum.trim()) {
        const finalParsed = parseStreamingJarvisTags(rawAccum);
        const strippedFallback = rawAccum
          .replace(/<JARVIS_TRANSCRIPT>[\s\S]*?<\/JARVIS_TRANSCRIPT>/gi, '')
          .replace(/<JARVIS_SPEAK>[\s\S]*?<\/JARVIS_SPEAK>/gi, '')
          .replace(/<JARVIS_CHAT>[\s\S]*?<\/JARVIS_CHAT>/gi, '')
          .replace(/<JARVIS_ACTIONS>[\s\S]*?<\/JARVIS_ACTIONS>/gi, '')
          .replace(/<JARVIS_MOOD>[\s\S]*?<\/JARVIS_MOOD>/gi, '')
          .replace(/<\/?JARVIS_REPLY>/gi, '')
          .trim();

        const rawActions = enrichedActionsFromServer || finalParsed.actions;
        const finalActions = maybeExtractVisualActions(
          prompt,
          finalParsed.reply || strippedFallback,
          rawActions
        );
        const cleanReply =
          sanitizeOutgoingFormalText(
            sanitizeNonOwnerAiReply(
              sanitizeAssistantPlainText(finalParsed.reply || strippedFallback || finalParsed.speak),
              isOwner
            )
          ) || 'Mostrei no preview.';
        const cleanChatSummary = sanitizeOutgoingFormalText(
          sanitizeNonOwnerAiReply(
            sanitizeAssistantPlainText(finalParsed.chatSummary || ''),
            isOwner
          )
        );
        const cleanSpeakBase =
          sanitizeOutgoingFormalText(
            sanitizeNonOwnerAiReply(
              sanitizeAssistantPlainText(finalParsed.speak || cleanReply),
              isOwner
            )
          ) || cleanReply;

        const hasCenteredFigureAction = finalActions.some(
          (a) =>
            (a.type === 'show_svg' && Boolean(a.svgCode)) ||
            (a.type === 'show_explanation' && Boolean(a.visualSvg))
        );
        const figureAck = 'Deixei a figura logo aqui no chat por baixo da explicação; se quiseres ampliar, basta clicar nela.';
        const cleanSpeak =
          hasCenteredFigureAction && !/(figura|chat|ampliar|clicar)/i.test(cleanSpeakBase)
            ? `${cleanSpeakBase} ${figureAck}`.trim()
            : cleanSpeakBase;

        // Flush qualquer última frase pendente de <JARVIS_SPEAK> (ou fallback se não usou tags)
        if (callbacks?.onSpeakSentence) {
          if (finalParsed.speak) {
            const { sentences } = extractReadySentences(finalParsed.speak, speakRawCursor, true);
            for (const rawSent of sentences) {
              const cleanSent = sanitizeOutgoingFormalText(
                sanitizeNonOwnerAiReply(sanitizeAssistantPlainText(rawSent), isOwner)
              );
              if (cleanSent) {
                sentenceCountEmitted += 1;
                speakEmitted = true;
                callbacks.onSpeakSentence(cleanSent);
              }
            }
            if (hasCenteredFigureAction && !/(figura|chat|ampliar|clicar)/i.test(finalParsed.speak)) {
              sentenceCountEmitted += 1;
              speakEmitted = true;
              callbacks.onSpeakSentence(figureAck);
            }
          } else if (sentenceCountEmitted === 0 && cleanSpeak) {
            const { sentences } = extractReadySentences(cleanSpeak, 0, true);
            for (const s of sentences) {
              sentenceCountEmitted += 1;
              speakEmitted = true;
              callbacks.onSpeakSentence(s);
            }
          }
        }

        if (!speakEmitted && cleanSpeak) {
          callbacks?.onSpeakReady?.(cleanSpeak);
        }

        return {
          ok: true,
          response: {
            reply: cleanReply,
            chatSummary: cleanChatSummary || undefined,
            voiceSummary: cleanSpeak,
            mood: finalParsed.mood || 'speaking',
            actions: finalActions,
            modelUsed,
          },
        };
      }
    }
  } catch (err: any) {
    if (signal?.aborted || err?.name === 'AbortError') {
      return { ok: false, busy: false, aborted: true };
    }
    // fallback para /api/jarvis padrão abaixo
  }

  if (signal?.aborted) {
    return { ok: false, busy: false, aborted: true };
  }

  if (hasDirectAudio) {
    return {
      ok: false,
      busy: streamRetryable,
      errorMessage: streamError || 'Stream de áudio direto indisponível.',
    };
  }

  return askJarvisAssistantFallbackJson(requestBody, headers, prompt, callbacks, isOwner, streamRetryable, streamError, signal);
}

export async function askJarvisAssistantStream(
  params: {
    prompt: string;
    history: JarvisConversationEntry[];
    memory: JarvisMemoryState;
    agenda: JarvisAgendaItem[];
    tasks: JarvisTaskItem[];
    alarms: JarvisAlarmItem[];
    weather?: JarvisWeatherInfo | null;
    telemetry?: JarvisSystemTelemetry | null;
    mediaState?: JarvisMediaStateContext | null;
    documentAttachment?: JarvisDocumentItem | null;
    activeDocument?: JarvisDocumentItem | null;
    builderContext?: JarvisBuilderContext | null;
    userIdentity?: SaraUserIdentityPayload | null;
    recentUserUtterances?: string[];
    lastDomain?: string;
    audioBase64?: string;
    audioMimeType?: string;
    isComplex?: boolean;
    signal?: AbortSignal;
  },
  callbacks?: JarvisStreamCallbacks
): Promise<JarvisAssistantResponse & { aborted?: boolean; failed?: boolean; error?: string; transcript?: string }> {
  const isOwner = Boolean(params.userIdentity?.isOwner);
  const apiKey = getSavedGeminiKey();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers['x-gemini-api-key'] = apiKey;

  const pText = params.prompt || '';
  const hasDirectAudio = Boolean(params.audioBase64);
  const wantsWeatherContext = !hasDirectAudio && isWeatherOrLocationQuery(pText);
  const wantsAgendaContext = hasDirectAudio || /(agenda|compromisso|reuni[aã]o|evento|amanh[aã]|marcar|hor[aá]rio)/i.test(pText);
  const wantsTasksContext = hasDirectAudio || /(tarefa|lista|pendente|fazer|afazer)/i.test(pText);
  const wantsAlarmsContext = /(alarme|despertador|lembrete|acordar)/i.test(pText);
  const wantsTelemetryContext = /(cpu|ram|bateria|rede|sistema|mem[oó]ria|telemetria|estado)/i.test(pText);
  const wantsMediaContext = /(m[uú]sica|tocar|pausar|som|v[ií]deo|volume|faixa|playlist)/i.test(pText);
  const wantsBuilderContext = /(projeto|app|site|c[oó]digo|ficheiro|est[uú]dio|build|html|react)/i.test(pText);
  const wantsActiveDocContext =
    Boolean(params.documentAttachment) ||
    /(documento|pdf|ficheiro|anexo|resumir|texto|p[aá]gina)/i.test(pText);

  const slimHistory = (params.history || []).slice(-6).map((h) => ({
    id: h.id,
    sender: h.sender,
    text: String(h.text || '').slice(0, 260),
    timestamp: h.timestamp,
  }));

  const speechStyle = getSavedSpeechStyle();
  const userArea = getSavedUserAreaProfile(params.userIdentity?.userId).area;
  const includeLightHumor = nextReplyShouldIncludeLightHumor(pText);
  const requestBody = JSON.stringify({
    prompt: params.prompt,
    audioBase64: params.audioBase64 || undefined,
    audioMimeType: params.audioMimeType || undefined,
    isComplex: Boolean(params.isComplex || params.documentAttachment),
    history: slimHistory,
    memory: {
      lastDomain: params.memory?.lastDomain,
      lastTopic: params.memory?.lastTopic,
      lastVisitDate: params.memory?.lastVisitDate,
      lastActiveProjectName: params.memory?.lastActiveProjectName,
    },
    agenda: wantsAgendaContext ? params.agenda.slice(0, 8) : [],
    tasks: wantsTasksContext ? params.tasks.slice(0, 10) : [],
    alarms: wantsAlarmsContext ? params.alarms.slice(0, 8) : [],
    weather: wantsWeatherContext ? params.weather || null : null,
    telemetry: wantsTelemetryContext ? params.telemetry || null : null,
    mediaState: wantsMediaContext ? params.mediaState || null : null,
    builderContext: wantsBuilderContext && params.builderContext
      ? {
          activeProjectName: params.builderContext.activeProjectName,
          activeProjectFiles: (params.builderContext.activeProjectFiles || []).slice(0, 20),
          isBuilding: params.builderContext.isBuilding,
          phase: params.builderContext.phase,
          progressPct: params.builderContext.progressPct,
          currentStepLabel: params.builderContext.currentStepLabel,
        }
      : null,
    userIdentity: params.userIdentity || null,
    speechStyle,
    userArea,
    humorHint: includeLightHumor ? pickNonRepeatingJoke() : null,
    userEmotion: isUserSadOrTired(pText)
      ? 'sad_or_tired'
      : isUserJoking(pText)
      ? 'joking'
      : 'neutral',
    recentUserUtterances: params.recentUserUtterances?.slice(-3) || [],
    lastDomain: params.lastDomain || params.memory?.lastDomain || 'general',
    documentAttachment: params.documentAttachment
      ? {
          name: params.documentAttachment.name,
          mimeType: documentAttachmentMime(params.documentAttachment),
          textContent: params.documentAttachment.textContent,
          base64Data: params.documentAttachment.base64Data,
        }
      : null,
    activeDocument: wantsActiveDocContext && params.activeDocument
      ? {
          name: params.activeDocument.name,
          summary: params.activeDocument.summary,
          textContent: params.activeDocument.textContent,
        }
      : null,
    nowIso: new Date().toISOString(),
  });

  if (params.signal?.aborted) {
    return {
      reply: '',
      chatSummary: '',
      voiceSummary: '',
      mood: 'idle',
      actions: [],
      aborted: true,
    };
  }

  let capturedTranscript = '';
  const wrappedCallbacks: JarvisStreamCallbacks = {
    ...callbacks,
    onTranscript: (tr) => {
      capturedTranscript = tr;
      callbacks?.onTranscript?.(tr);
    },
  };

  // Chamada única rápida (sem loop oculto de retries nem atrasos de 3s)
  const attemptResult = await runSingleJarvisAttempt(
    requestBody,
    headers,
    params.prompt,
    wrappedCallbacks,
    isOwner,
    params.signal,
    hasDirectAudio
  );

  if (attemptResult.ok) {
    return {
      ...attemptResult.response,
      transcript: capturedTranscript || undefined,
    };
  }

  if (attemptResult.aborted || params.signal?.aborted) {
    return {
      reply: '',
      chatSummary: '',
      voiceSummary: '',
      mood: 'idle',
      actions: [],
      aborted: true,
    };
  }

  const finalUnavailable =
    attemptResult.errorMessage ||
    (attemptResult.busy
      ? BUSY_RETRY_MESSAGE
      : 'Núcleo indisponível neste momento.');
  // Em áudio direto, não fala erro genérico para permitir fallback limpo para transcribe_audio
  if (!hasDirectAudio) {
    callbacks?.onSpeakReady?.(finalUnavailable);
  }
  return {
    reply: finalUnavailable,
    chatSummary: finalUnavailable,
    voiceSummary: finalUnavailable,
    mood: 'idle',
    actions: [],
    failed: true,
    error: finalUnavailable,
    transcript: capturedTranscript || undefined,
  };
}

async function askJarvisAssistantFallbackJson(
  requestBody: string,
  headers: Record<string, string>,
  prompt: string,
  callbacks?: JarvisStreamCallbacks,
  isOwner = false,
  priorBusyHint = false,
  priorErrorText = '',
  signal?: AbortSignal
): Promise<{ ok: true; response: JarvisAssistantResponse } | { ok: false; busy: boolean; aborted?: boolean; errorMessage?: string }> {
  try {
    const resp = await fetch('/api/jarvis', {
      method: 'POST',
      headers,
      body: requestBody,
      signal,
    });
    if (resp.ok) {
      const data = (await resp.json()) as JarvisAssistantResponse;
      if (data && typeof data.reply === 'string') {
        const extractedActions = maybeExtractVisualActions(
          prompt,
          data.reply,
          (data.actions || []).map(normalizeJarvisAction)
        );
        const cleanReply =
          sanitizeOutgoingFormalText(
            sanitizeNonOwnerAiReply(sanitizeAssistantPlainText(data.reply), isOwner)
          ) || 'Feito.';
        const cleanChat = sanitizeOutgoingFormalText(
          sanitizeNonOwnerAiReply(
            sanitizeAssistantPlainText(data.chatSummary || ''),
            isOwner
          )
        );
        const spokenBase =
          sanitizeOutgoingFormalText(
            sanitizeNonOwnerAiReply(
              sanitizeAssistantPlainText(data.voiceSummary || cleanReply),
              isOwner
            )
          ) || cleanReply;
        const hasCenteredFigureAction = extractedActions.some(
          (a) =>
            (a.type === 'show_svg' && Boolean(a.svgCode)) ||
            (a.type === 'show_explanation' && Boolean(a.visualSvg))
        );
        const spoken =
          hasCenteredFigureAction && !/(figura|chat|ampliar|clicar)/i.test(spokenBase)
            ? `${spokenBase} Deixei a figura logo aqui no chat por baixo da explicação; se quiseres ampliar, basta clicar nela.`.trim()
            : spokenBase;
        callbacks?.onSpeakReady?.(spoken);
        return {
          ok: true,
          response: {
            ...data,
            reply: cleanReply,
            chatSummary: cleanChat || undefined,
            voiceSummary: spoken,
            actions: extractedActions,
          },
        };
      }
    } else {
      const errBody = await resp.json().catch(() => ({} as any));
      const errMsg = String(errBody?.error || priorErrorText || '').trim();
      const nonRetryable =
        resp.status === 401 || errBody?.retryable === false || errBody?.code === 'AUTH_INVALID';
      const busy =
        !nonRetryable &&
        isBusyStatusOrText(
          resp.status,
          errMsg,
          Boolean(errBody?.retryable) || priorBusyHint
        );
      return { ok: false, busy, errorMessage: errMsg || undefined };
    }
  } catch {
    // offline or timeout/abort failure
  }

  return { ok: false, busy: priorBusyHint, errorMessage: priorErrorText || undefined };
}

export async function askJarvisAssistant(params: {
  prompt: string;
  history: JarvisConversationEntry[];
  memory: JarvisMemoryState;
  agenda: JarvisAgendaItem[];
  tasks: JarvisTaskItem[];
  alarms: JarvisAlarmItem[];
  weather?: JarvisWeatherInfo | null;
  telemetry?: JarvisSystemTelemetry | null;
  mediaState?: JarvisMediaStateContext | null;
  documentAttachment?: JarvisDocumentItem | null;
  activeDocument?: JarvisDocumentItem | null;
  builderContext?: JarvisBuilderContext | null;
  userIdentity?: SaraUserIdentityPayload | null;
  recentUserUtterances?: string[];
  lastDomain?: string;
}): Promise<JarvisAssistantResponse> {
  return askJarvisAssistantStream(params);
}

export async function searchYouTubeTrack(
  query: string,
  kind: 'music' | 'video' = 'music'
): Promise<JarvisTrack | null> {
  const clean = query.trim();
  if (!clean) return null;
  try {
    const resp = await fetch('/api/jarvis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'youtube_search', query: clean, kind }),
    });
    if (resp.ok) {
      const json = await resp.json();
      if (json?.track?.videoId) {
        return {
          ...(json.track as JarvisTrack),
          watchUrl:
            json.track.watchUrl || `https://www.youtube.com/watch?v=${json.track.videoId}`,
          source: 'youtube',
        };
      }
    }
  } catch {
    // sem fallback fictício
  }
  return null;
}

export interface WebImageSearchResult {
  images: Array<{
    imageUrl: string;
    thumbnailUrl?: string;
    sourceUrl: string;
    title: string;
    sourceDomain?: string;
  }>;
  provider: string;
  notice: string;
}

export async function searchGoogleImages(query: string): Promise<WebImageSearchResult> {
  const clean = String(query || '').trim();
  if (!clean) return { images: [], provider: 'none', notice: '' };
  try {
    const resp = await fetch('/api/jarvis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'google_images', query: clean }),
    });
    if (resp.ok) {
      const json = await resp.json();
      if (Array.isArray(json?.images) && json.images.length > 0) {
        return {
          images: json.images,
          provider: String(json.provider || 'google'),
          notice: String(json.notice || ''),
        };
      }
    }
  } catch {
    // silêncio sem travar a Sara
  }
  return { images: [], provider: 'none', notice: '' };
}

export function inferGoogleImageQuery(
  userText: string,
  actions?: JarvisActionPayload[]
): string | null {
  const explicit = actions?.find((a) => a.type === 'show_google_image' && (a.query || a.title));
  if (explicit) {
    return String(explicit.query || explicit.title || '').trim() || null;
  }

  // Não duplica se a resposta já está a gerar imagem AI ou a abrir vídeo/música/mapa/cálculo
  if (
    actions?.some((a) =>
      ['generate_image', 'play_music', 'play_video', 'show_math', 'show_chart', 'show_quiz'].includes(
        a.type
      )
    )
  ) {
    return null;
  }

  const raw = String(userText || '')
    .replace(/^(?:(?:ei|ol[aá]|oi|hey|ok)\s+)?s[aá]r[aá]h?[,\s.:;-]+/i, '')
    .replace(/[?!.]+$/g, '')
    .trim();
  if (!raw || raw.length < 3) return null;

  // Padrões comuns onde o utilizador pergunta sobre algo visual (pessoa, lugar, produto, animal, carro, etc.)
  const patterns: RegExp[] = [
    /(?:mostra(?:-me)?|quero\s+ver|manda(?:-me)?)\s+(?:uma\s+|a\s+)?(?:foto|imagem|fotografia)\s+(?:de|do|da|dos|das)\s+(.+)/i,
    /^(?:foto|imagem|fotografia)\s+(?:de|do|da|dos|das)\s+(.+)/i,
    /^(?:quem\s+(?:[eé]|foi))\s+(?:o|a)?\s*(.+)/i,
    /^(?:como\s+[eé]|qual\s+[eé]\s+o\s+aspeto\s+(?:de|do|da)|parece\s+como)\s+(?:o|a|um|uma)?\s*(.+)/i,
    /^(?:o\s+que\s+[eé]|fala(?:-me)?\s+sobre)\s+(?:um|uma|o|a)\s+(.+)/i,
  ];

  for (const re of patterns) {
    const m = raw.match(re);
    if (m && m[1]) {
      const candidate = m[1].trim();
      // Ignora conceitos puramente abstratos / comandos / cumprimentos
      if (
        candidate.length < 3 ||
        candidate.length > 75 ||
        /^(isto|isso|aquilo|tudo|horas|dia|tempo|clima|temperatura|piada|amor|vida|saude|saúde|dinheiro|codigo|código|matematica|matemática|equacao|equação|lei\s+de\s+ohm|javascript|python|html|css|react|youtube|google|whatsapp)$/i.test(
          candidate
        )
      ) {
        return null;
      }
      return candidate;
    }
  }
  return null;
}

function mapWeatherCodeToCondition(code: number, isDay?: boolean): string {
  if (code === 0) return isDay === false ? 'Noite limpa' : 'Sol limpo';
  if (code === 1) return isDay === false ? 'Céu pouco nublado' : 'Predomínio de sol';
  if (code <= 3) return 'Parcialmente nublado';
  if (code <= 48) return 'Neblina';
  if (code <= 57) return 'Chuvisco ligeiro';
  if (code <= 67) return 'Chuva moderada';
  if (code <= 77) return 'Granizo';
  if (code <= 82) return 'Aguaceiros fortes';
  return 'Trovoada';
}

async function reverseGeocodeCityName(lat: number, lon: number): Promise<string | null> {
  try {
    const resp = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat.toFixed(
        4
      )}&longitude=${lon.toFixed(4)}&localityLanguage=pt`
    );
    if (!resp.ok) return null;
    const data = await resp.json();
    const cityPart = data?.city || data?.locality || '';
    const subPart = data?.principalSubdivision || '';
    const countryPart = data?.countryName || '';
    const joined = [cityPart, subPart, countryPart].filter(Boolean).join(', ');
    if (!joined || /\b(luanda|angola|matola)\b/i.test(joined)) return null;
    return joined;
  } catch {
    return null;
  }
}

function degToCompassLabel(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export async function fetchLiveWeather(forceRefresh = false): Promise<JarvisWeatherInfo> {
  const cached = safeReadJson<{ ts: number; data: JarvisWeatherInfo } | null>(
    JARVIS_STORAGE_KEYS.weather,
    null
  );
  const cacheIsValidLocation =
    cached?.data?.city &&
    !/\b(luanda|angola|matola)\b/i.test(cached.data.city) &&
    cached.data.uvIndex !== undefined;

  if (!forceRefresh && cached && cacheIsValidLocation && Date.now() - cached.ts < CACHE_30_MIN_MS) {
    return cached.data;
  }

  // Em Modo Vigia, não faz pedidos de rede (0 KB/min)
  if (!forceRefresh && isVigiaModeActive()) {
    return (
      cached?.data || {
        tempC: null,
        feelsLikeC: null,
        humidityPct: null,
        windKmh: null,
        windDirectionDeg: null,
        windDirectionLabel: null,
        uvIndex: null,
        hourlyForecast: [],
        condition: 'Modo Vigia (0 KB/min)',
        city: DEFAULT_WEATHER_COORDS.city,
        loadedFromApi: false,
      }
    );
  }

  let lat = DEFAULT_WEATHER_COORDS.lat;
  let lon = DEFAULT_WEATHER_COORDS.lon;
  let city = DEFAULT_WEATHER_COORDS.city;

  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          timeout: 2800,
          maximumAge: 5 * 60 * 1000,
          enableHighAccuracy: false,
        });
      });
      const gLat = pos.coords.latitude;
      const gLon = pos.coords.longitude;
      if (Number.isFinite(gLat) && Number.isFinite(gLon)) {
        lat = gLat;
        lon = gLon;
        const resolvedName = await reverseGeocodeCityName(gLat, gLon);
        if (resolvedName) {
          city = resolvedName;
        }
      }
    } catch {
      // Permissão negada ou indisponível -> fallback fixo: Inhambane Cidade, Inhambane, Moçambique
    }
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(
      4
    )}&longitude=${lon.toFixed(
      4
    )}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,uv_index,is_day&hourly=temperature_2m,weather_code,uv_index&forecast_hours=4&timezone=auto`;
    const resp = await fetch(url);
    if (resp.ok) {
      const json = await resp.json();
      const curr = json?.current;
      if (curr && typeof curr.temperature_2m === 'number') {
        const isDay = curr.is_day !== 0;
        const windDeg =
          typeof curr.wind_direction_10m === 'number' ? Math.round(Number(curr.wind_direction_10m)) : null;
        const uvVal = typeof curr.uv_index === 'number' ? Number(Number(curr.uv_index).toFixed(1)) : null;

        const hourlyTimes: string[] = Array.isArray(json?.hourly?.time) ? json.hourly.time : [];
        const hourlyTemps: number[] = Array.isArray(json?.hourly?.temperature_2m) ? json.hourly.temperature_2m : [];
        const hourlyCodes: number[] = Array.isArray(json?.hourly?.weather_code) ? json.hourly.weather_code : [];
        const hourlyUvs: number[] = Array.isArray(json?.hourly?.uv_index) ? json.hourly.uv_index : [];

        const hourlyForecast = hourlyTimes.slice(1, 4).map((iso, i) => {
          const idx = i + 1;
          const hhmm = typeof iso === 'string' && iso.includes('T') ? iso.split('T')[1].slice(0, 5) : `+${idx}h`;
          return {
            time: hhmm,
            tempC: Math.round(Number(hourlyTemps[idx] ?? curr.temperature_2m)),
            condition: mapWeatherCodeToCondition(Number(hourlyCodes[idx] ?? curr.weather_code ?? 0), isDay),
            uv: typeof hourlyUvs[idx] === 'number' ? Number(Number(hourlyUvs[idx]).toFixed(1)) : null,
          };
        });

        const info: JarvisWeatherInfo = {
          tempC: Math.round(Number(curr.temperature_2m)),
          feelsLikeC:
            typeof curr.apparent_temperature === 'number'
              ? Math.round(Number(curr.apparent_temperature))
              : Math.round(Number(curr.temperature_2m)),
          humidityPct:
            typeof curr.relative_humidity_2m === 'number'
              ? Math.round(Number(curr.relative_humidity_2m))
              : null,
          windKmh:
            typeof curr.wind_speed_10m === 'number'
              ? Math.round(Number(curr.wind_speed_10m))
              : null,
          windDirectionDeg: windDeg,
          windDirectionLabel: windDeg !== null ? degToCompassLabel(windDeg) : null,
          uvIndex: uvVal,
          hourlyForecast,
          condition: mapWeatherCodeToCondition(Number(curr.weather_code ?? 0), isDay),
          city,
          isDay,
          loadedFromApi: true,
          updatedAt: new Date().toISOString(),
        };
        safeWriteJson(JARVIS_STORAGE_KEYS.weather, { ts: Date.now(), data: info });
        return info;
      }
    }
  } catch {
    // Sem rede ou erro na Open-Meteo
  }

  if (cached && cacheIsValidLocation && Date.now() - cached.ts < 30 * 60 * 1000) {
    return cached.data;
  }

  return {
    tempC: null,
    feelsLikeC: null,
    humidityPct: null,
    windKmh: null,
    windDirectionDeg: null,
    windDirectionLabel: null,
    uvIndex: null,
    hourlyForecast: [],
    condition: 'Clima indisponível',
    city,
    loadedFromApi: false,
    errorMsg: 'Não consegui buscar o clima real agora',
  };
}

export async function fetchLiveHudFeed(forceRefresh = false): Promise<JarvisHudLiveFeed> {
  const cached = safeReadJson<{ ts: number; data: JarvisHudLiveFeed } | null>(
    JARVIS_STORAGE_KEYS.hudFeed,
    null
  );
  if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_30_MIN_MS) {
    return cached.data;
  }

  if (!forceRefresh && isVigiaModeActive()) {
    return (
      cached?.data || {
        fx: null,
        news: [],
        loadedAt: new Date().toISOString(),
      }
    );
  }

  try {
    const resp = await fetch('/api/jarvis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'hud_live_feed' }),
    });
    if (resp.ok) {
      const json = (await resp.json()) as JarvisHudLiveFeed;
      if (json && (json.fx || Array.isArray(json.news))) {
        safeWriteJson(JARVIS_STORAGE_KEYS.hudFeed, { ts: Date.now(), data: json });
        return json;
      }
    }
  } catch {
    // offline fallback
  }

  if (cached) return cached.data;
  return {
    fx: null,
    news: [],
    loadedAt: new Date().toISOString(),
  };
}

export function readSyncSystemTelemetry(batteryInfo?: {
  pct: number | null;
  charging: boolean | null;
}): JarvisSystemTelemetry {
  if (typeof navigator === 'undefined') {
    return {
      cpuCores: null,
      deviceMemoryGb: null,
      jsHeapUsedMb: null,
      jsHeapLimitMb: null,
      batteryPct: null,
      batteryCharging: null,
      online: true,
      networkType: null,
      downlinkMbps: null,
      rttMs: null,
      timezone: 'Africa/Maputo',
    };
  }

  const navAny = navigator as any;
  const perfMem = typeof performance !== 'undefined' ? (performance as any)?.memory : null;
  const conn = navAny?.connection || navAny?.mozConnection || navAny?.webkitConnection;

  return {
    cpuCores: typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : null,
    deviceMemoryGb: typeof navAny.deviceMemory === 'number' ? navAny.deviceMemory : null,
    jsHeapUsedMb:
      perfMem?.usedJSHeapSize ? Math.round(perfMem.usedJSHeapSize / (1024 * 1024)) : null,
    jsHeapLimitMb:
      perfMem?.jsHeapSizeLimit ? Math.round(perfMem.jsHeapSizeLimit / (1024 * 1024)) : null,
    batteryPct: batteryInfo?.pct ?? null,
    batteryCharging: batteryInfo?.charging ?? null,
    online: navigator.onLine,
    networkType: conn?.effectiveType ? String(conn.effectiveType).toUpperCase() : null,
    downlinkMbps: typeof conn?.downlink === 'number' ? Number(conn.downlink.toFixed(1)) : null,
    rttMs: typeof conn?.rtt === 'number' ? conn.rtt : null,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Maputo',
  };
}

export async function readDocumentFile(file: File): Promise<JarvisDocumentItem> {
  const mime = file.type || '';
  const isBinaryMedia =
    mime === 'application/pdf' ||
    mime.startsWith('image/') ||
    /\.(pdf|png|jpg|jpeg|webp)$/i.test(file.name);

  if (isBinaryMedia) {
    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Erro ao ler ficheiro.'));
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
    const previewBlobUrl = typeof URL !== 'undefined' ? URL.createObjectURL(file) : undefined;
    return {
      id: `doc_${Date.now()}`,
      name: file.name,
      mimeType:
        mime ||
        (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
      size: file.size,
      uploadedAt: new Date().toISOString(),
      base64Data,
      previewBlobUrl,
    };
  }

  const textContent = await file.text();
  return {
    id: `doc_${Date.now()}`,
    name: file.name,
    mimeType: mime || 'text/plain',
    size: file.size,
    uploadedAt: new Date().toISOString(),
    textContent: textContent.slice(0, 35000),
  };
}

export function playJarvisAlarmSound(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const pattern = [880, 1174.66, 880, 1318.51];
    pattern.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.16;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.28);
    });
  } catch {
    // ignore audio restrictions
  }
}
