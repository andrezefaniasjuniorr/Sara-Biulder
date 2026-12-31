export type WebOpenTarget =
  | 'youtube'
  | 'google'
  | 'maps'
  | 'wikipedia'
  | 'site';

export interface ParsedWebOpenCommand {
  intent: 'open_search' | 'open_site';
  target: WebOpenTarget;
  label: string;
  query: string;
  url: string;
  confirmSpoken: string;
  preferDirectVideo?: boolean;
}

export interface WebActionLogEntry {
  id: string;
  timestamp: string;
  intent: string;
  query: string;
  url: string;
  blocked: boolean;
  searchDone?: boolean;
  chosenVideo?: string;
  panelOpened?: boolean;
  note?: string;
}

export interface FilePickerLogEntry {
  id: string;
  timestamp: string;
  buttonUsed: string;
  requestedType: string;
  selectedCount: number;
  typesBreakdown: string;
}

const MAX_WEB_LOGS = 30;
let webActionLogs: WebActionLogEntry[] = [];
const webLogListeners = new Set<() => void>();

function notifyWebLogs() {
  for (const fn of webLogListeners) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

export function subscribeWebActionLogs(listener: () => void): () => void {
  webLogListeners.add(listener);
  return () => webLogListeners.delete(listener);
}

export function getWebActionLogs(): WebActionLogEntry[] {
  return [...webActionLogs];
}

export function clearWebActionLogs(): void {
  webActionLogs = [];
  notifyWebLogs();
}

export function recordWebActionLog(entry: Omit<WebActionLogEntry, 'id' | 'timestamp'>): WebActionLogEntry {
  const full: WebActionLogEntry = {
    id: `web_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toLocaleTimeString('pt-PT', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    ...entry,
  };
  webActionLogs = [full, ...webActionLogs].slice(0, MAX_WEB_LOGS);
  notifyWebLogs();
  return full;
}

let filePickerLogs: FilePickerLogEntry[] = [];
const filePickerListeners = new Set<() => void>();

function notifyFilePickerLogs() {
  for (const fn of filePickerListeners) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

export function subscribeFilePickerLogs(listener: () => void): () => void {
  filePickerListeners.add(listener);
  return () => filePickerListeners.delete(listener);
}

export function getFilePickerLogs(): FilePickerLogEntry[] {
  return [...filePickerLogs];
}

export function clearFilePickerLogs(): void {
  filePickerLogs = [];
  notifyFilePickerLogs();
}

export function recordFilePickerLog(
  entry: Omit<FilePickerLogEntry, 'id' | 'timestamp'>
): FilePickerLogEntry {
  const full: FilePickerLogEntry = {
    id: `fp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toLocaleTimeString('pt-PT', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    ...entry,
  };
  filePickerLogs = [full, ...filePickerLogs].slice(0, MAX_WEB_LOGS);
  notifyFilePickerLogs();
  return full;
}

const KNOWN_SITES: Record<string, { label: string; url: string }> = {
  youtube: { label: 'YouTube', url: 'https://www.youtube.com/' },
  google: { label: 'Google', url: 'https://www.google.com/' },
  maps: { label: 'Google Maps', url: 'https://www.google.com/maps' },
  'google maps': { label: 'Google Maps', url: 'https://www.google.com/maps' },
  mapa: { label: 'Google Maps', url: 'https://www.google.com/maps' },
  mapas: { label: 'Google Maps', url: 'https://www.google.com/maps' },
  wikipedia: { label: 'Wikipédia', url: 'https://pt.wikipedia.org/' },
  wiki: { label: 'Wikipédia', url: 'https://pt.wikipedia.org/' },
  instagram: { label: 'Instagram', url: 'https://www.instagram.com/' },
  facebook: { label: 'Facebook', url: 'https://www.facebook.com/' },
  whatsapp: { label: 'WhatsApp Web', url: 'https://web.whatsapp.com/' },
  spotify: { label: 'Spotify', url: 'https://open.spotify.com/' },
  tiktok: { label: 'TikTok', url: 'https://www.tiktok.com/' },
  twitter: { label: 'X (Twitter)', url: 'https://x.com/' },
  x: { label: 'X (Twitter)', url: 'https://x.com/' },
  github: { label: 'GitHub', url: 'https://github.com/' },
  gmail: { label: 'Gmail', url: 'https://mail.google.com/' },
  tradutor: { label: 'Google Tradutor', url: 'https://translate.google.com/' },
};

function stripAccents(str: string): string {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function cleanQueryTerm(raw: string): string {
  return String(raw || '')
    .replace(/^["'«»“”]+|["'«»“”]+$/g, '')
    .replace(/^(?:sobre|por|para|de|da|do|das|dos|o|a|os|as|um|uma)\s+/i, '')
    .replace(/[.!?]+$/g, '')
    .trim();
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function buildSearchUrl(target: WebOpenTarget, query: string): string {
  const encoded = encodeURIComponent(query.trim());
  switch (target) {
    case 'youtube':
      return `https://www.youtube.com/results?search_query=${encoded}`;
    case 'maps':
      return `https://www.google.com/maps/search/?api=1&query=${encoded}`;
    case 'wikipedia':
      return `https://pt.wikipedia.org/wiki/Special:Search?search=${encoded}`;
    case 'google':
    default:
      return `https://www.google.com/search?q=${encoded}`;
  }
}

/**
 * Distingue claramente:
 * - "procura/abre/pesquisa/mostra no YouTube X" -> ação real de abrir link
 * - "o que sabes sobre X" / "explica X" -> devolve null para a Sara responder com pesquisa web
 */
export function parseWebOpenCommand(rawText: string): ParsedWebOpenCommand | null {
  const raw = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!raw || raw.length < 4) return null;

  const withoutPrefix = raw
    .replace(/^(?:(?:ei|ol[aá]|oi|hey)\s+)?sara[,\s.:;-]+/i, '')
    .replace(/^por\s+favor[,\s]+/i, '')
    .trim();
  const norm = stripAccents(withoutPrefix).replace(/[.!?]+$/g, '').trim();
  if (!norm) return null;

  // Perguntas puramente informativas devem ser respondidas pela Sara (nunca redirecionar!)
  if (
    /^(?:o\s+que\s+(?:sabes|e|sao|significa)|quem\s+(?:e|foi|sao)|explica(?:-me)?|fala(?:-me)?|conta(?:-me)?|diz(?:-me)?|como\s+(?:funciona|fazer|posso)|por\s*que|porque|qual\s+e|quais\s+sao)\b/i.test(
      norm
    ) &&
    !/\b(?:e\s+abre|e\s+mostra\s+no\s+youtube|abre\s+no\s+youtube|abre\s+no\s+google)\b/i.test(norm)
  ) {
    return null;
  }

  // Não roubar comandos de galeria/ficheiros locais, música local ou imagem gerada
  if (
    /\b(?:minhas?\s+(?:musicas?|fotos?|imagens?|ficheiros?|arquivos?)|do\s+(?:meu\s+)?(?:pc|celular|telemovel)|da\s+pasta|gerar?\s+imagem|cria(?:r)?\s+imagem|faz(?:er)?\s+imagem|painel\s+admin|configura[cç][oõ]es|definicoes)\b/i.test(
      norm
    )
  ) {
    return null;
  }

  // 1) Pedido explícito com YouTube ("toca X no youtube", "mostra no youtube X", "procura no youtube X", "abre no youtube X")
  let m = withoutPrefix.match(
    /(?:procura(?:r)?|pesquisa(?:r)?|busca(?:r)?|abre|abrir|abra|mostra(?:r)?|ver|veja|poe|põe|bota|mete|toca(?:r)?|reproduz(?:ir)?|ouve|ouvir)\s+(?:e\s+abre\s+)?(?:um\s+|o\s+|a\s+)?(?:video|vídeo|clipe|canal|musica|música|som)?\s*(?:de\s+|do\s+|da\s+)?(?:no|na|do)\s+youtube\s+(?:por\s+|sobre\s+|de\s+)?(.+)$/i
  );
  if (!m) {
    m = withoutPrefix.match(
      /(?:procura(?:r)?|pesquisa(?:r)?|busca(?:r)?|abre|abrir|abra|mostra(?:r)?|ver|veja|poe|põe|bota|mete|toca(?:r)?|reproduz(?:ir)?|ouve|ouvir)\s+(?:e\s+abre\s+)?(?:o\s+video\s+|o\s+vídeo\s+|o\s+clipe\s+|a\s+musica\s+|a\s+música\s+|uma\s+musica\s+|uma\s+música\s+|o\s+som\s+)?(.+?)\s+(?:no|na|do)\s+youtube$/i
    );
  }
  if (!m) {
    m = withoutPrefix.match(
      /^(?:no\s+)?youtube\s+(?:pesquisa|procura|busca|mostra|abre|toca|reproduz|poe|põe|bota|mete)\s+(.+)$/i
    );
  }
  if (!m) {
    m = withoutPrefix.match(/^(.+?)\s+no\s+youtube$/i);
    if (m && m[1]) {
      const candidate = stripAccents(m[1]).trim();
      if (/^(?:abre|abrir|vai|entra|painel|musica|musicas|o que|como|porque)$/.test(candidate)) {
        m = null;
      }
    }
  }
  if (m && m[1]) {
    const query = cleanQueryTerm(
      m[1].replace(/^(?:o\s+video|o\s+vídeo|a\s+musica|a\s+música|clipe)\s+(?:de\s+|da\s+|do\s+)?/i, '')
    );
    if (query.length >= 2) {
      return {
        intent: 'open_search',
        target: 'youtube',
        label: 'YouTube',
        query,
        url: buildSearchUrl('youtube', query),
        confirmSpoken: `Abri o YouTube com resultados de ${query}.`,
        preferDirectVideo: true,
      };
    }
  }

  // 2) Google Maps ("abre no maps X", "procura no maps X", "onde fica X no mapa")
  m = withoutPrefix.match(
    /(?:procura(?:r)?|pesquisa(?:r)?|busca(?:r)?|abre|abrir|abra|mostra(?:r)?|ver)\s+(?:no|na|em)\s+(?:google\s+)?(?:maps|mapa|mapas)\s+(?:por\s+|de\s+)?(.+)$/i
  );
  if (!m) {
    m = withoutPrefix.match(
      /(?:procura(?:r)?|pesquisa(?:r)?|busca(?:r)?|abre|abrir|abra|mostra(?:r)?)\s+(.+?)\s+no\s+(?:google\s+)?(?:maps|mapa|mapas)$/i
    );
  }
  if (m && m[1]) {
    const query = cleanQueryTerm(m[1]);
    if (query.length >= 2) {
      return {
        intent: 'open_search',
        target: 'maps',
        label: 'Google Maps',
        query,
        url: buildSearchUrl('maps', query),
        confirmSpoken: `Abri o Google Maps com resultados de ${query}.`,
      };
    }
  }

  // 3) Wikipédia ("procura na wikipédia X", "pesquisa X na wikipédia")
  m = withoutPrefix.match(
    /(?:procura(?:r)?|pesquisa(?:r)?|busca(?:r)?|abre|abrir|abra|mostra(?:r)?)\s+(?:na|no)\s+wikip[eé]dia\s+(?:por\s+|sobre\s+|de\s+)?(.+)$/i
  );
  if (!m) {
    m = withoutPrefix.match(
      /(?:procura(?:r)?|pesquisa(?:r)?|busca(?:r)?|abre|abrir|abra|mostra(?:r)?)\s+(.+?)\s+na\s+wikip[eé]dia$/i
    );
  }
  if (m && m[1]) {
    const query = cleanQueryTerm(m[1]);
    if (query.length >= 2) {
      return {
        intent: 'open_search',
        target: 'wikipedia',
        label: 'Wikipédia',
        query,
        url: buildSearchUrl('wikipedia', query),
        confirmSpoken: `Abri a Wikipédia com resultados de ${query}.`,
      };
    }
  }

  // 4) Google explícito ("pesquisa no google X", "procura X no google", "abre no google X")
  m = withoutPrefix.match(
    /(?:procura(?:r)?|pesquisa(?:r)?|busca(?:r)?|abre|abrir|abra|mostra(?:r)?)\s+(?:e\s+abre\s+)?(?:no|na)\s+google\s+(?:por\s+|sobre\s+|de\s+)?(.+)$/i
  );
  if (!m) {
    m = withoutPrefix.match(
      /(?:procura(?:r)?|pesquisa(?:r)?|busca(?:r)?|abre|abrir|abra|mostra(?:r)?)\s+(.+?)\s+no\s+google$/i
    );
  }
  if (m && m[1]) {
    const query = cleanQueryTerm(m[1]);
    if (query.length >= 2) {
      return {
        intent: 'open_search',
        target: 'google',
        label: 'Google',
        query,
        url: buildSearchUrl('google', query),
        confirmSpoken: `Abri o Google com a pesquisa por ${query}.`,
      };
    }
  }

  // 5) "abre [site conhecido]" (ex: "abre o youtube", "abre google maps", "abre a wikipédia", "abre github")
  m = norm.match(/^(?:abre|abrir|abra|vai\s+para|acessa|acede\s+a)\s+(?:o\s+|a\s+|os\s+|as\s+)?([a-z0-9\s.-]+)$/);
  if (m && m[1]) {
    const targetName = m[1].trim();
    if (KNOWN_SITES[targetName]) {
      const site = KNOWN_SITES[targetName];
      return {
        intent: 'open_site',
        target:
          targetName === 'youtube'
            ? 'youtube'
            : targetName === 'google'
            ? 'google'
            : targetName.includes('map')
            ? 'maps'
            : targetName.includes('wiki')
            ? 'wikipedia'
            : 'site',
        label: site.label,
        query: targetName,
        url: site.url,
        confirmSpoken: `Abri o ${site.label}.`,
      };
    }
    // Domínio explícito (ex: "abre bbc.com")
    if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(targetName) && targetName.includes('.')) {
      const url = `https://${targetName}`;
      return {
        intent: 'open_site',
        target: 'site',
        label: targetName,
        query: targetName,
        url,
        confirmSpoken: `Abri ${targetName}.`,
      };
    }
  }

  // 6) "procura e abre X" / "procura X" / "pesquisa X" (genérico -> Google)
  m = withoutPrefix.match(
    /^(?:procura(?:r)?\s+e\s+abre|pesquisa(?:r)?\s+e\s+abre|procura(?:r)?|pesquisa(?:r)?|busca(?:r)?)\s+(?:por\s+|sobre\s+|no\s+site\s+)?(.+)$/i
  );
  if (m && m[1]) {
    const query = cleanQueryTerm(m[1]);
    if (query.length >= 2 && !/\b(?:na\s+agenda|no\s+historico|nos\s+ficheiros|na\s+biblioteca|uma\s+musica|musica\s+local)\b/i.test(norm)) {
      return {
        intent: 'open_search',
        target: 'google',
        label: 'Google',
        query,
        url: buildSearchUrl('google', query),
        confirmSpoken: `Abri o Google com a pesquisa por ${query}.`,
      };
    }
  }

  return null;
}

export function tryOpenExternalUrl(url: string): {
  opened: boolean;
  blocked: boolean;
  url: string;
} {
  if (typeof window === 'undefined' || !isSafeHttpUrl(url)) {
    return { opened: false, blocked: true, url };
  }
  try {
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    if (win) {
      return { opened: true, blocked: false, url };
    }
    return { opened: false, blocked: true, url };
  } catch {
    return { opened: false, blocked: true, url };
  }
}
