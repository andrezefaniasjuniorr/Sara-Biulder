import { getInMemoryAdminVaultToken, setInMemoryAdminVaultToken } from './authService';
import { getCurrentFirebaseIdToken } from './firebaseService';

export const IMAGE_GENERIC_ERROR_MESSAGE =
  'Não consegui gerar agora, tenta de novo em alguns segundos.';
export const IMAGE_CREATING_MESSAGE = 'A criar a tua imagem...';
export const IMAGE_CREATING_TOP_MESSAGE =
  'A criar em Qualidade Top... pode demorar 20 segundos';
export const IMAGE_ASK_STYLE_MESSAGE = 'Escolhe o estilo da tua imagem:';
export const PROFILE_PHOTO_EVENT = 'sara-profile-photo-updated';
export const IMAGE_QUALITY_SUFFIX =
  'ultra detailed, sharp focus, high quality, 8k, professional lighting, no blur, no distortion';

export type SaraImageStyle = 'realistic' | 'drawing' | 'pixar3d';

export const IMAGE_STYLE_OPTIONS: Array<{
  id: SaraImageStyle;
  label: string;
  promptSuffix: string;
}> = [
  {
    id: 'realistic',
    label: 'Realista',
    promptSuffix:
      'ultra realistic, professional photography, detailed skin, cinematic lighting, 4k',
  },
  {
    id: 'drawing',
    label: 'Desenho',
    promptSuffix:
      'beautiful digital illustration, vibrant colors, detailed art, clean lines',
  },
  {
    id: 'pixar3d',
    label: '3D Pixar',
    promptSuffix:
      '3D pixar style, cute character, big expressive eyes, soft lighting, high quality 3D render',
  },
];

const LEGACY_IMAGE_KEY_STORAGE = 'sara_image_core_key_v1';
const PROFILE_PHOTO_PREFIX = 'sara_profile_photo_v1_';

// Limpa imediatamente qualquer chave antiga guardada localmente no navegador
try {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(LEGACY_IMAGE_KEY_STORAGE);
  }
} catch {
  // ignore
}

export function maskImageKeyPreview(rawKey: string): string {
  const clean = String(rawKey || '').trim();
  if (!clean) return '';
  const suffix = clean.length >= 4 ? clean.slice(-4) : '••••';
  return `hf_****${suffix}`;
}

export function generateNewImageSeed(previousSeed?: number): number {
  let candidate = Math.floor(Math.random() * 2000000000) + 1;
  if (previousSeed && candidate === previousSeed) {
    candidate = (candidate % 1999999999) + 1;
  }
  return candidate;
}

export function parseImageStyleReply(rawText: string): {
  matched: boolean;
  style: SaraImageStyle;
} {
  const norm = String(rawText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[!?.]+$/g, '')
    .trim();

  if (!norm) return { matched: false, style: 'realistic' };
  if (/^(?:1|realista|estilo realista|real|foto|fotografia|realismo)$/i.test(norm)) {
    return { matched: true, style: 'realistic' };
  }
  if (/^(?:2|desenho|estilo desenho|ilustracao|arte|desenha|cartoon)$/i.test(norm)) {
    return { matched: true, style: 'drawing' };
  }
  if (/^(?:3|3d pixar|pixar 3d|pixar|3d|estilo 3d|estilo pixar)$/i.test(norm)) {
    return { matched: true, style: 'pixar3d' };
  }
  if (
    /^(?:ok|sim|gera|gerar|pode ser|avanca|continua|tanto faz|qualquer um|qualquer|padrao|normal)$/i.test(
      norm
    )
  ) {
    return { matched: true, style: 'realistic' };
  }
  return { matched: false, style: 'realistic' };
}

export interface ExtractedImageGenRequest {
  prompt: string;
  qualityTop: boolean;
  style?: SaraImageStyle;
}

export type ImageVoiceAction =
  | { type: 'regenerate' }
  | { type: 'ask_style' }
  | { type: 'set_style'; style: SaraImageStyle }
  | { type: 'top_quality' }
  | { type: 'download' }
  | { type: 'use_profile_photo' }
  | { type: 'show_last_image' };

/**
 * Deteta pedidos espontâneos para gerar imagem no chat ou por voz.
 * Exemplo: "SARA, gera / cria / faz / mostra uma imagem de..."
 */
export function extractImageGenRequest(rawText: string): ExtractedImageGenRequest | null {
  const clean = String(rawText || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return null;

  const normalized = clean
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Nunca rouba comandos de galeria local do dispositivo nem edição de ficheiros de código
  if (
    /\b(?:minhas?\s+(?:fotos|imagens)|do\s+meu\s+pc|no\s+meu\s+pc|do\s+telemovel|do\s+celular|da\s+pasta)\b/i.test(
      normalized
    ) ||
    /^(?:sara[,\s]+)?(?:edita|apaga|apagar|elimina|remove)\b/i.test(normalized)
  ) {
    return null;
  }

  // Comandos sobre a última imagem ("mostra/mostre a imagem", "outra imagem", "baixa a imagem") não criam assunto novo
  if (
    /^(?:(?:ei|ol[aá]|oi|hey)\s+)?(?:sara[,\s.:;-]+)?(?:por\s+favor[,\s]+)?(?:mostra|mostre|mostrar|abre|abra|ver|baixa|baixe|baixar|guarda|guarde|guardar|descarrega|descarregue|usa|use|usar|define|defina|mete|meta|coloca|coloque|gera|gere|cria|crie|faz|faca)?(?:-me|\s+me)?\s*(?:a\s+|essa\s+|esta\s+|uma\s+)?(?:ultima\s+|outra\s+)?(?:imagem|foto)(?:\s+como\s+foto\s+de\s+perfil)?[.!?]*$/i.test(
      normalized
    )
  ) {
    return null;
  }

  const patterns: RegExp[] = [
    /^(?:(?:ei|ol[aá]|oi|hey)\s+)?(?:sara[,\s.:;-]+)?(?:por\s+favor[,\s]+)?(?:podes\s+|pode\s+|quero\s+que\s+)?(?:gerar|gera|cria|criar|faz|fazer|mostra|mostrar|desenha|desenhar|produz|produzir|inventa|imagina)(?:-me|\s+me|\s+para\s+mim)?\s+(?:uma?\s+)?(?:nova\s+)?(?:imagem|foto|ilustra[cç][aã]o|figura|arte|desenho|retrato)(?:\s+(?:em|com)\s+qualidade\s+top)?(?:\s+(?:estilo|no\s+estilo)\s+(?:realista|desenho|3d\s*pixar|pixar))?(?:\s+(?:de|da|do|das|dos|com|sobre|em))?\s+(.+)$/i,
    /^(?:(?:ei|ol[aá]|oi|hey)\s+)?(?:sara[,\s.:;-]+)?(?:quero|preciso\s+de|manda(?:-me|\s+me)?)\s+(?:uma?\s+)?(?:nova\s+)?(?:imagem|foto|ilustra[cç][aã]o|arte|desenho|retrato)(?:\s+(?:em|com)\s+qualidade\s+top)?(?:\s+(?:de|da|do|das|dos|com|sobre|em))?\s+(.+)$/i,
    /^(?:(?:ei|ol[aá]|oi|hey)\s+)?(?:sara[,\s.:;-]+)?(?:por\s+favor[,\s]+)?(?:podes\s+|pode\s+)?(?:desenha|desenhar)(?:-me|\s+me|\s+para\s+mim)?\s+(.+)$/i,
  ];

  for (let idx = 0; idx < patterns.length; idx += 1) {
    const rx = patterns[idx];
    const m = clean.match(rx);
    if (m && m[1]) {
      let subject = m[1].replace(/[.!?]+$/g, '').trim();
      // Para "desenha ...", ignora se estiver a pedir desenho de app/site/sistema
      if (
        idx === 2 &&
        /\b(?:site|sistema|app|aplicativo|aplicacao|jogo|interface|layout|pagina|formulario|painel)\b/i.test(
          subject
        )
      ) {
        return null;
      }

      const fullNorm = normalized;
      let qualityTop = /\b(?:em|com)?\s*qualidade\s+top\b/i.test(fullNorm);
      let style: SaraImageStyle | undefined;

      if (/\b(?:no\s+)?estilo\s+(?:3d\s*pixar|pixar)\b/i.test(fullNorm)) {
        style = 'pixar3d';
      } else if (/\b(?:no\s+)?estilo\s+desenho\b/i.test(fullNorm)) {
        style = 'drawing';
      } else if (/\b(?:no\s+)?estilo\s+realista\b/i.test(fullNorm)) {
        style = 'realistic';
      }

      if (/\b(?:em|com)?\s*qualidade\s+top\b/i.test(subject)) {
        qualityTop = true;
        subject = subject.replace(/\b(?:em|com)?\s*qualidade\s+top\b/gi, '').trim();
      }
      subject = subject
        .replace(/\b(?:no\s+)?estilo\s+(?:3d\s*pixar|pixar|desenho|realista)\b/gi, '')
        .replace(/^(?:de|da|do|das|dos)\s+/i, '')
        .replace(/[,;:\s]+$/g, '')
        .trim();

      if (subject.length >= 2) {
        return { prompt: subject, qualityTop, style };
      }
    }
  }

  return null;
}

export function extractImageGenPrompt(rawText: string): string | null {
  return extractImageGenRequest(rawText)?.prompt || null;
}

export function parseImageVoiceCommand(rawText: string): ImageVoiceAction | null {
  const norm = String(rawText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[!?.]+$/g, '')
    .trim();

  if (!norm) return null;

  // Remove prefixo conversacional opcional "sara, ..."
  const body = norm
    .replace(/^(?:(?:ei|oi|ola|hey)\s+)?sara[,\s.:;-]+/i, '')
    .replace(/^por\s+favor[,\s]+/i, '')
    .trim();
  if (!body) return null;

  if (
    /^(?:(?:gera|gere|gerar|cria|crie|criar|faz|faca|fazer|manda|mande|tenta|tente)(?:-me|\s+me)?\s+)?(?:uma?\s+)?outra(?:\s+(?:imagem|foto))?$|^gera\s+mais\s+uma(?:\s+(?:imagem|foto))?$/i.test(
      body
    )
  ) {
    return { type: 'regenerate' };
  }

  if (
    /^(?:muda|mude|mudar|altera|altere|alterar|troca|troque|trocar)\s+(?:o\s+|de\s+)?estilo(?:\s+(?:da\s+)?imagem)?$/i.test(
      body
    )
  ) {
    return { type: 'ask_style' };
  }

  const styleCmd = body.match(
    /^(?:(?:muda|mude|mudar|altera|altere|alterar|troca|troque|trocar|faz|faca|gera|gere)\s+(?:o\s+estilo\s+)?(?:para\s+|em\s+)?)?(?:o\s+)?(?:estilo\s+)?(realista|desenho|3d\s*pixar|pixar\s*3d|pixar)$/i
  );
  if (styleCmd && styleCmd[1]) {
    const val = styleCmd[1].toLowerCase();
    // Só dispara comando explícito de mudança de estilo se contiver "estilo" ou verbo de troca
    if (/\b(?:estilo|muda|mude|mudar|altera|altere|alterar|troca|troque|trocar)\b/i.test(body)) {
      if (val.includes('desenho')) return { type: 'set_style', style: 'drawing' };
      if (val.includes('pixar') || val.includes('3d')) return { type: 'set_style', style: 'pixar3d' };
      return { type: 'set_style', style: 'realistic' };
    }
  }

  if (
    /^(?:(?:gera|gere|gerar|cria|crie|criar|faz|faca|fazer|usa|use|usar|ativa|ative|ativar)\s+(?:em\s+|com\s+)?)?qualidade\s+top(?:\s+(?:na\s+|nessa\s+|nesta\s+)?imagem)?$/i.test(
      body
    )
  ) {
    return { type: 'top_quality' };
  }

  if (
    /^(?:baixa|baixe|baixar|guarda|guarde|guardar|descarrega|descarregue|descarregar|salva|salve|salvar|faz\s+download\s+d[ao])\s+(?:a\s+|essa\s+|esta\s+|ultima\s+)?(?:imagem|foto)$/i.test(
      body
    ) ||
    /^baixar\s+imagem$|^guardar\s+imagem$/i.test(body)
  ) {
    return { type: 'download' };
  }

  if (
    /^(?:usa|use|usar|define|defina|definir|mete|meta|meter|coloca|coloque|colocar|poe|por|aplica|aplique|aplicar)\s+(?:esta\s+|essa\s+|a\s+)?(?:imagem\s+)?como\s+(?:a\s+|minha\s+)?foto\s+de\s+perfil$/i.test(
      body
    )
  ) {
    return { type: 'use_profile_photo' };
  }

  if (
    /^(?:mostra|mostre|mostrar|abre|abra|abrir|ver|exibe|exiba|exibir)(?:-me|\s+me)?\s+(?:a\s+|essa\s+|esta\s+)?(?:ultima\s+)?(?:imagem|foto)$/i.test(
      body
    )
  ) {
    return { type: 'show_last_image' };
  }

  return null;
}

/**
 * Gera a fala imediata de professora para tocar EM PARALELO enquanto a imagem está a ser criada,
 * mantendo a voz natural, a boca sincronizada e zero espera silenciosa.
 */
export function buildParallelImageExplanationSpeech(
  subjectPrompt: string,
  style: SaraImageStyle = 'realistic'
): string {
  const cleanSubject = String(subjectPrompt || 'este tema')
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/g, '')
    .trim();
  const norm = cleanSubject
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const styleNote =
    style === 'pixar3d'
      ? 'Estou a montar tudo com iluminação suave em três dimensões para dar volume real.'
      : style === 'drawing'
      ? 'Estou a traçar as linhas e os detalhes principais num desenho bem claro para facilitar a visualização.'
      : 'Estou a compor a cena com luz natural e foco nítido nos detalhes principais.';

  let domainDetail =
    `Olha, imagina todos os elementos de ${cleanSubject} organizados no ponto central para se perceber logo como funciona. ` +
    'Repara nisto: num bom esquema visual, a forma principal destaca-se primeiro e as ligações em volta mostram o efeito na prática.';

  if (/\b(aterramento|terra|choque|disjuntor|quadro|tomada)\b/i.test(norm)) {
    domainDetail =
      'Olha, imagina que a corrente elétrica que escapa da carcaça precisa de um caminho muito fácil até ao solo. ' +
      'Repara nisto: a haste fincada na terra recebe essa energia por um fio verde e amarelo para proteger quem toca no aparelho.';
  } else if (/\b(bobina|indutor|solenoide|espiras|eletroiman|oersted|faraday)\b/i.test(norm)) {
    domainDetail =
      'Olha, imagina um fio de cobre enrolado várias vezes em volta de um núcleo central. ' +
      'Repara nisto: quando a corrente passa pelas espiras, cada volta soma força e cria um campo magnético concentrado no meio.';
  } else if (/\b(iman|magnet|polo norte|polo sul|campo magnetico)\b/i.test(norm)) {
    domainDetail =
      'Olha, imagina forças invisíveis a sair do polo Norte e a entrar no polo Sul em arcos contínuos. ' +
      'Repara nisto: é exatamente ao longo dessas linhas curvas que os metais ferromagnéticos são puxados.';
  } else if (/\b(fotossintese|planta|folha|cloroplasto)\b/i.test(norm)) {
    domainDetail =
      'Olha, imagina a folha como uma pequena cozinha movida a luz solar. ' +
      'Repara nisto: ela junta água das raízes com gás carbónico do ar para produzir alimento e libertar oxigénio.';
  } else if (/\b(cilindro|pneumatico|pistao|embolo|hidraulic)\b/i.test(norm)) {
    domainDetail =
      'Olha, imagina uma seringa bem resistente onde o ar comprimido empurra a peça interna para a frente. ' +
      'Repara nisto: o êmbolo desliza com vedantes para não perder pressão e uma mola ajuda no retorno.';
  } else if (/\b(motor|gerador|turbina|carro|veiculo)\b/i.test(norm)) {
    domainDetail =
      'Olha, imagina a energia a entrar numa ponta e a transformar-se em movimento contínuo na outra. ' +
      'Repara nisto: as peças encaixam por ordem para aproveitar cada força sem desperdiçar esforço.';
  } else if (/\b(coracao|pulmao|celula|atomo|molecula|agua|dna)\b/i.test(norm)) {
    domainDetail =
      'Olha, imagina ampliar esta estrutura milhões de vezes para ver cada parte no seu lugar certo. ' +
      'Repara nisto: cada secção tem uma função específica e todas trabalham em conjunto ao mesmo tempo.';
  }

  return (
    `Boa, já estou a preparar essa imagem de ${cleanSubject} para ti, enquanto isso deixa-me explicar. ` +
    `${domainDetail} ` +
    `${styleNote}`
  );
}

export type SaraImageStage = 'preparing' | 'generating' | 'fallback' | 'loading';

export interface ImageDiagnosticLogEntry {
  id: string;
  timestamp: string;
  stage: string;
  model: string;
  elapsedMs: number;
  status: string;
  error?: string;
}

const MAX_IMAGE_LOGS = 20;
let imageDiagnosticLogs: ImageDiagnosticLogEntry[] = [];
const imageLogListeners = new Set<() => void>();

function emitImageLogs() {
  for (const fn of imageLogListeners) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

export function subscribeImageDiagnosticLogs(listener: () => void): () => void {
  imageLogListeners.add(listener);
  return () => imageLogListeners.delete(listener);
}

export function getImageDiagnosticLogs(): ImageDiagnosticLogEntry[] {
  return [...imageDiagnosticLogs];
}

export function clearImageDiagnosticLogs(): void {
  imageDiagnosticLogs = [];
  emitImageLogs();
}

export function pushImageDiagnosticLog(entry: Omit<ImageDiagnosticLogEntry, 'id' | 'timestamp'>): void {
  const full: ImageDiagnosticLogEntry = {
    id: `imglog_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toLocaleTimeString('pt-PT', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    ...entry,
  };
  imageDiagnosticLogs = [full, ...imageDiagnosticLogs].slice(0, MAX_IMAGE_LOGS);
  emitImageLogs();
}

export type GenerateSaraImageResult =
  | {
      ok: true;
      dataUrl: string;
      seed: number;
      style: SaraImageStyle;
      isTopQuality: boolean;
      modelUsed?: string;
      elapsedMs?: number;
    }
  | {
      ok: false;
      error: string;
      code?: string;
      status?: number;
      modelUsed?: string;
      elapsedMs?: number;
      cancelled?: boolean;
      retryAfterSec?: number | null;
    };

async function detectImageMimeFromBlob(
  blob: Blob,
  headerContentType?: string | null
): Promise<string | null> {
  if (!blob || blob.size === 0) return null;

  try {
    const headBuf = await blob.slice(0, 32).arrayBuffer();
    const bytes = new Uint8Array(headBuf);

    // JPEG / JFIF (FF D8 FF ...)
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
    let ascii = '';
    for (let i = 0; i < bytes.length; i += 1) {
      ascii += String.fromCharCode(bytes[i]);
    }
    if (ascii.includes('JFIF') || ascii.includes('Exif')) {
      return 'image/jpeg';
    }

    // PNG (89 50 4E 47)
    if (
      bytes.length >= 4 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return 'image/png';
    }

    // GIF (GIF8)
    if (ascii.startsWith('GIF8')) {
      return 'image/gif';
    }

    // WEBP (RIFF....WEBP)
    if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') {
      return 'image/webp';
    }
  } catch {
    // fallback para cabeçalho/tipo
  }

  const normalizedType = String(headerContentType || blob.type || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (normalizedType.startsWith('image/')) {
    return normalizedType;
  }

  return null;
}

function blobToPersistentDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onload = () => {
        resolve(typeof reader.result === 'string' ? reader.result : '');
      };
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    } catch {
      resolve('');
    }
  });
}

export async function generateSaraImage(
  prompt: string,
  options?: {
    style?: SaraImageStyle;
    seed?: number;
    previousSeed?: number;
    qualityMode?: 'fast' | 'top' | 'auto';
    signal?: AbortSignal;
    onProgress?: (stage: SaraImageStage, label: string) => void;
  }
): Promise<GenerateSaraImageResult> {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) {
    return {
      ok: false,
      error: 'Descrição da imagem está vazia.',
      code: 'EMPTY_PROMPT',
    };
  }

  const style: SaraImageStyle = options?.style || 'realistic';
  const seed = options?.seed || generateNewImageSeed(options?.previousSeed);
  const qualityMode = options?.qualityMode || 'auto';
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsedNow = () =>
    Math.max(0, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt));

  options?.onProgress?.('preparing', 'A preparar descrição da imagem...');
  pushImageDiagnosticLog({
    stage: 'preparar',
    model: qualityMode === 'top' ? 'hf-top' : 'pollinations.ai/flux',
    elapsedMs: 0,
    status: 'iniciado',
  });

  if (options?.signal?.aborted) {
    return { ok: false, error: 'Geração de imagem cancelada.', code: 'CANCELLED', cancelled: true, elapsedMs: elapsedNow() };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const msg = 'Sem ligação à internet para gerar imagens agora.';
    pushImageDiagnosticLog({ stage: 'rede', model: 'offline', elapsedMs: elapsedNow(), status: 'erro', error: msg });
    return { ok: false, error: msg, code: 'OFFLINE', elapsedMs: elapsedNow() };
  }

  // Pedido único ao servidor (/api/image/generate) com timeout de segurança de 32s e fallback automático interno.
  // Evita esperar 45s no cliente + 45s no servidor em série!
  const backendController = new AbortController();
  let timedOut = false;
  let userCancelled = false;

  const onExternalAbort = () => {
    userCancelled = true;
    backendController.abort();
  };
  options?.signal?.addEventListener('abort', onExternalAbort, { once: true });

  const backendTimer = setTimeout(() => {
    timedOut = true;
    backendController.abort();
  }, qualityMode === 'top' ? 35000 : 32000);

  const fallbackStageTimer = setTimeout(() => {
    if (!backendController.signal.aborted) {
      options?.onProgress?.('fallback', 'A tentar modelo alternativo...');
    }
  }, 15000);

  options?.onProgress?.('generating', qualityMode === 'top' ? 'A gerar em Qualidade Top...' : 'A gerar imagem...');

  try {
    const res = await fetch('/api/image/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt: cleanPrompt,
        style,
        seed,
        mode: qualityMode,
      }),
      signal: backendController.signal,
    });

    clearTimeout(backendTimer);
    clearTimeout(fallbackStageTimer);

    const modelHeader = res.headers.get('x-image-model') || (qualityMode === 'top' ? 'hf-top' : 'pollinations.ai/flux');
    const fallbackUsed = res.headers.get('x-image-fallback-used') === '1';
    const rawBlob = await res.blob();
    const detectedMime = await detectImageMimeFromBlob(rawBlob, res.headers.get('content-type'));

    if (res.ok && detectedMime) {
      options?.onProgress?.('loading', 'A carregar imagem...');
      const typedBlob = rawBlob.type?.startsWith('image/')
        ? rawBlob
        : new Blob([rawBlob], { type: detectedMime });
      // Converte para data URL persistente (comprimida se grande) para ficar guardada no histórico!
      const rawDataUrl = await blobToPersistentDataUrl(typedBlob);
      const persistentUrl = rawDataUrl
        ? rawDataUrl.length > 480000
          ? await compressImageForStorage(rawDataUrl, 768, 0.84)
          : rawDataUrl
        : URL.createObjectURL(typedBlob);
      const elapsedMs = elapsedNow();
      pushImageDiagnosticLog({
        stage: fallbackUsed ? 'concluida (alternativo)' : 'concluida',
        model: modelHeader,
        elapsedMs,
        status: 'OK',
      });
      return {
        ok: true,
        dataUrl: persistentUrl,
        seed,
        style,
        isTopQuality: qualityMode === 'top',
        modelUsed: modelHeader,
        elapsedMs,
      };
    }

    // Parse erro estruturado JSON vindo do servidor
    let errCode = `HTTP_${res.status}`;
    let errMsg = '';
    let errDetail = '';
    let errModel = modelHeader;
    let retryAfterSec: number | null = null;
    try {
      const textPayload = await rawBlob.text();
      if (textPayload && textPayload.trim().startsWith('{')) {
        const parsed = JSON.parse(textPayload) as {
          code?: string;
          error?: string;
          detail?: string;
          model?: string;
          retryAfterSec?: number | null;
          dataUrl?: string;
          image?: string;
          b64_json?: string;
          data?: Array<{ b64_json?: string }>;
          images?: Array<{ b64_json?: string; url?: string }>;
        };
        const candidate =
          parsed.dataUrl ||
          parsed.image ||
          parsed.b64_json ||
          parsed.data?.[0]?.b64_json ||
          parsed.images?.[0]?.b64_json ||
          parsed.images?.[0]?.url;
        const normalized = normalizeImageDisplaySrc(candidate);
        if (normalized) {
          const elapsedMs = elapsedNow();
          pushImageDiagnosticLog({ stage: 'concluida', model: errModel, elapsedMs, status: 'OK' });
          return {
            ok: true,
            dataUrl: normalized,
            seed,
            style,
            isTopQuality: qualityMode === 'top',
            modelUsed: errModel,
            elapsedMs,
          };
        }
        if (parsed.code) errCode = parsed.code;
        if (parsed.error) errMsg = parsed.error;
        if (parsed.detail) errDetail = parsed.detail;
        if (parsed.model) errModel = parsed.model;
        if (typeof parsed.retryAfterSec === 'number') retryAfterSec = parsed.retryAfterSec;
      } else if (textPayload) {
        errMsg = textPayload.trim().slice(0, 220);
      }
    } catch {
      // ignore
    }

    const finalError =
      errMsg ||
      (res.status === 402
        ? 'Limite gratuito de imagens atingido neste momento (HTTP 402). Aguarda alguns segundos e tenta outra vez.'
        : res.status === 429
        ? 'Muitos pedidos de imagem seguidos (HTTP 429). Aguarda um pouco e tenta outra vez.'
        : res.status === 401 || res.status === 403
        ? `Serviço de imagem exige chave válida ou bloqueou o acesso (HTTP ${res.status}).`
        : res.status === 504
        ? 'Tempo esgotado no servidor ao gerar imagem (HTTP 504). Tenta outra vez.'
        : `Erro do serviço de imagem (HTTP ${res.status}). Tenta outra vez.`);

    const elapsedMs = elapsedNow();
    pushImageDiagnosticLog({
      stage: 'erro',
      model: errModel,
      elapsedMs,
      status: `${errCode} (HTTP ${res.status})`,
      error: errDetail || finalError,
    });
    return {
      ok: false,
      error: finalError,
      code: errCode,
      status: res.status,
      modelUsed: errModel,
      elapsedMs,
      retryAfterSec,
    };
  } catch (err: unknown) {
    clearTimeout(backendTimer);
    clearTimeout(fallbackStageTimer);
    const elapsedMs = elapsedNow();

    if (userCancelled || options?.signal?.aborted) {
      pushImageDiagnosticLog({ stage: 'cancelado', model: '—', elapsedMs, status: 'cancelado' });
      return {
        ok: false,
        error: 'Geração de imagem cancelada.',
        code: 'CANCELLED',
        cancelled: true,
        elapsedMs,
      };
    }

    const errorMessage = timedOut
      ? 'Tempo esgotado ao gerar a imagem (32s). Tenta outra vez.'
      : err instanceof Error
      ? `Falha de ligação ao serviço de imagem: ${err.message}`
      : IMAGE_GENERIC_ERROR_MESSAGE;

    pushImageDiagnosticLog({
      stage: timedOut ? 'timeout' : 'erro_rede',
      model: qualityMode === 'top' ? 'hf-top' : 'pollinations.ai/flux',
      elapsedMs,
      status: timedOut ? 'TIMEOUT' : 'ERRO',
      error: errorMessage,
    });

    return {
      ok: false,
      error: errorMessage,
      code: timedOut ? 'TIMEOUT' : 'NETWORK_ERROR',
      elapsedMs,
    };
  } finally {
    clearTimeout(backendTimer);
    clearTimeout(fallbackStageTimer);
    options?.signal?.removeEventListener('abort', onExternalAbort);
  }
}

// =========================================================================
// FUNÇÕES PRIVADAS EXCLUSIVAS DO PAINEL DO ADMIN
// =========================================================================

async function resolveAdminBearerToken(): Promise<string | null> {
  const fbToken = await getCurrentFirebaseIdToken();
  if (fbToken) return fbToken;
  return getInMemoryAdminVaultToken();
}

export interface AdminImageCoreStatus {
  ok: boolean;
  needsUnlock?: boolean;
  configured: boolean;
  maskedKey: string | null;
  updatedAt: string | null;
  lastError?: string | null;
  lastErrorStatus?: number | null;
  lastErrorAt?: string | null;
  lastModel?: string | null;
  error?: string;
}

export async function unlockAdminImageCoreWithPassword(
  email: string,
  password: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch('/api/admin/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      token?: string;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok || !data.token) {
      return { ok: false, error: data?.error || 'Senha de administrador incorreta.' };
    }
    setInMemoryAdminVaultToken(data.token);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Serviço indisponível neste momento.' };
  }
}

export async function fetchAdminImageCoreStatus(): Promise<AdminImageCoreStatus> {
  const token = await resolveAdminBearerToken();
  if (!token) {
    return { ok: false, needsUnlock: true, configured: false, maskedKey: null, updatedAt: null };
  }
  try {
    const res = await fetch('/api/admin/core-image-key', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      code?: string;
      configured?: boolean;
      maskedKey?: string | null;
      updatedAt?: string | null;
      lastError?: string | null;
      lastErrorStatus?: number | null;
      lastErrorAt?: string | null;
      lastModel?: string | null;
      error?: string;
    } | null;

    if (res.status === 401 || data?.code === 'ADMIN_AUTH_REQUIRED') {
      return { ok: false, needsUnlock: true, configured: false, maskedKey: null, updatedAt: null };
    }
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        configured: false,
        maskedKey: null,
        updatedAt: null,
        error: data?.error || 'Erro ao consultar a configuração de imagem.',
      };
    }
    return {
      ok: true,
      configured: Boolean(data.configured),
      maskedKey: data.maskedKey || null,
      updatedAt: data.updatedAt || null,
      lastError: data.lastError || null,
      lastErrorStatus: typeof data.lastErrorStatus === 'number' ? data.lastErrorStatus : null,
      lastErrorAt: data.lastErrorAt || null,
      lastModel: data.lastModel || null,
    };
  } catch {
    return {
      ok: false,
      configured: false,
      maskedKey: null,
      updatedAt: null,
      error: 'Sem ligação ao servidor.',
    };
  }
}

export async function saveAdminImageCoreKey(rawKey: string): Promise<AdminImageCoreStatus> {
  const token = await resolveAdminBearerToken();
  if (!token) {
    return { ok: false, needsUnlock: true, configured: false, maskedKey: null, updatedAt: null };
  }
  try {
    const res = await fetch('/api/admin/core-image-key', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ key: rawKey.trim() }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      code?: string;
      configured?: boolean;
      maskedKey?: string | null;
      updatedAt?: string | null;
      lastError?: string | null;
      lastErrorStatus?: number | null;
      lastErrorAt?: string | null;
      lastModel?: string | null;
      error?: string;
    } | null;

    if (res.status === 401 || data?.code === 'ADMIN_AUTH_REQUIRED') {
      return { ok: false, needsUnlock: true, configured: false, maskedKey: null, updatedAt: null };
    }
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        configured: false,
        maskedKey: null,
        updatedAt: null,
        error: data?.error || 'Não foi possível guardar a Chave de Imagem SARA.',
      };
    }
    return {
      ok: true,
      configured: Boolean(data.configured),
      maskedKey: data.maskedKey || null,
      updatedAt: data.updatedAt || null,
      lastError: data.lastError || null,
      lastErrorStatus: typeof data.lastErrorStatus === 'number' ? data.lastErrorStatus : null,
      lastErrorAt: data.lastErrorAt || null,
      lastModel: data.lastModel || null,
    };
  } catch {
    return {
      ok: false,
      configured: false,
      maskedKey: null,
      updatedAt: null,
      error: 'Sem ligação ao servidor.',
    };
  }
}

export async function clearAdminImageCoreKey(): Promise<AdminImageCoreStatus> {
  const token = await resolveAdminBearerToken();
  if (!token) {
    return { ok: false, needsUnlock: true, configured: false, maskedKey: null, updatedAt: null };
  }
  try {
    const res = await fetch('/api/admin/core-image-key', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      configured?: boolean;
      maskedKey?: string | null;
      updatedAt?: string | null;
      lastError?: string | null;
      lastErrorStatus?: number | null;
      lastErrorAt?: string | null;
      lastModel?: string | null;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        configured: false,
        maskedKey: null,
        updatedAt: null,
        error: data?.error || 'Não foi possível remover a Chave de Imagem SARA.',
      };
    }
    return {
      ok: true,
      configured: Boolean(data.configured),
      maskedKey: data.maskedKey || null,
      updatedAt: data.updatedAt || null,
      lastError: data.lastError || null,
      lastErrorStatus: typeof data.lastErrorStatus === 'number' ? data.lastErrorStatus : null,
      lastErrorAt: data.lastErrorAt || null,
      lastModel: data.lastModel || null,
    };
  } catch {
    return {
      ok: false,
      configured: false,
      maskedKey: null,
      updatedAt: null,
      error: 'Sem ligação ao servidor.',
    };
  }
}

export function normalizeImageDisplaySrc(input?: string | Blob | null): string | undefined {
  if (!input) return undefined;
  if (typeof Blob !== 'undefined' && input instanceof Blob) {
    return input.size > 0 ? URL.createObjectURL(input) : undefined;
  }
  const raw = String(input).trim();
  if (!raw) return undefined;
  if (raw.startsWith('blob:') || raw.startsWith('data:image/')) {
    return raw;
  }
  if (/^https?:\/\//i.test(raw)) {
    return raw;
  }
  const compactB64 = raw.replace(/\s+/g, '');
  if (compactB64.length >= 64 && /^[A-Za-z0-9+/=]+$/.test(compactB64)) {
    const mime = compactB64.startsWith('iVBOR')
      ? 'image/png'
      : compactB64.startsWith('UklGR')
      ? 'image/webp'
      : compactB64.startsWith('R0lGOD')
      ? 'image/gif'
      : 'image/jpeg';
    return `data:${mime};base64,${compactB64}`;
  }
  return undefined;
}

function isSupportedGeneratedImageUrl(url?: string | null): boolean {
  const normalized = normalizeImageDisplaySrc(url);
  return Boolean(
    normalized && (normalized.startsWith('data:image/') || normalized.startsWith('blob:'))
  );
}

export function downloadImageDataUrl(dataUrl: string, promptLabel?: string): void {
  const safeSrc = normalizeImageDisplaySrc(dataUrl);
  if (!safeSrc || !isSupportedGeneratedImageUrl(safeSrc)) return;
  const slug = (promptLabel || 'imagem-sara')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  const mimeMatch = safeSrc.match(/^data:image\/([a-z0-9+.-]+);/i);
  const ext = mimeMatch?.[1] === 'jpeg' ? 'jpg' : mimeMatch?.[1] || 'jpg';
  const a = document.createElement('a');
  a.href = safeSrc;
  a.download = `${slug || 'imagem-sara'}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function compressImageForStorage(
  dataUrl: string,
  maxSide = 320,
  quality = 0.84
): Promise<string> {
  return new Promise((resolve) => {
    const safeSrc = normalizeImageDisplaySrc(dataUrl);
    if (typeof document === 'undefined' || !safeSrc || !isSupportedGeneratedImageUrl(safeSrc)) {
      resolve(dataUrl);
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxSide / Math.max(img.width || maxSide, img.height || maxSide));
        const w = Math.max(1, Math.round((img.width || maxSide) * scale));
        const h = Math.max(1, Math.round((img.height || maxSide) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = safeSrc;
  });
}

export async function saveUserProfilePhoto(userId: string, rawDataUrl: string): Promise<string | null> {
  const safeSrc = normalizeImageDisplaySrc(rawDataUrl);
  if (!userId || !safeSrc || !isSupportedGeneratedImageUrl(safeSrc)) return null;
  const compact = await compressImageForStorage(safeSrc, 256, 0.85);
  if (!compact.startsWith('data:image/')) return null;
  try {
    localStorage.setItem(`${PROFILE_PHOTO_PREFIX}${userId}`, compact);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PROFILE_PHOTO_EVENT, { detail: { userId } }));
    }
    return compact;
  } catch {
    return null;
  }
}

export function getUserProfilePhoto(userId?: string | null): string | null {
  if (!userId) return null;
  try {
    const val = localStorage.getItem(`${PROFILE_PHOTO_PREFIX}${userId}`);
    return val && val.startsWith('data:image/') ? val : null;
  } catch {
    return null;
  }
}
