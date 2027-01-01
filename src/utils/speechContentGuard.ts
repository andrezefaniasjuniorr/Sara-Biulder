/**
 * Guarda de fonte única e filtro de conteúdo antes de qualquer texto chegar à voz da Sara.
 * Garante que a Sara fala APENAS a sua própria resposta — nunca notificações do Android,
 * avisos de Google Play, assinatura, remoto, pagamentos, permissões, erros técnicos,
 * menus, botões, logs, código ou prompts internos.
 */

export type SpeechSource =
  | 'assistant_reply'
  | 'assistant_stream'
  | 'user_replay'
  | 'voice_test'
  | 'voice_reading'
  | 'command_ack'
  | 'system_alert'
  | 'error_notice';

export interface BlockedSpeechFragment {
  text: string;
  reason: string;
}

export interface SpeechFilterResult {
  allowedText: string;
  blockedFragments: BlockedSpeechFragment[];
}

export const SAFE_SPOKEN_ERROR_FALLBACK = 'Tive um problema, tenta outra vez.';

interface GuardRule {
  id: string;
  reason: string;
  pattern: RegExp;
  /** Se true, só pode passar caso o utilizador tenha perguntado diretamente pelo assunto na mesma fala. */
  allowIfUserAsked?: RegExp;
}

const SPEECH_BLOCK_RULES: GuardRule[] = [
  {
    id: 'subscription_billing',
    reason: 'assinatura/subscrição/pagamento',
    pattern:
      /\b(assinatura|assinaturas|subscri[cç][aã]o|subscri[cç][oõ]es|assinar|subscrever|plano\s+premium|conta\s+premium|vers[aã]o\s+premium|renova[cç][aã]o\s+autom[aá]tica|fatura[cç][aã]o|cobran[cç]a|compra\s+integrada|compras\s+integradas)\b/i,
    allowIfUserAsked:
      /\b(assinatura|subscri[cç][aã]o|plano\s+premium|premium|fatura[cç][aã]o|cobran[cç]a|renova[cç][aã]o)\b/i,
  },
  {
    id: 'google_play_store',
    reason: 'Google Play / loja de apps',
    pattern:
      /\b(google\s+play|play\s+store|play\.google\.com|loja\s+de\s+aplicativos|google\s+play\s+services|servi[cç]os\s+do\s+google)\b/i,
    allowIfUserAsked: /\b(google\s+play|play\s+store|loja\s+de\s+aplicativos)\b/i,
  },
  {
    id: 'buy_pay_terms',
    reason: 'compra/pagamento não pedido',
    pattern:
      /\b(comprar|pagamento|pagamentos|pagar\s+agora|pagar\s+para|cart[aã]o\s+de\s+cr[eé]dito|checkout|m[eé]todo\s+de\s+pagamento)\b/i,
    allowIfUserAsked: /\b(comprar|compra|pagar|pagamento|pagamentos|cart[aã]o|pre[cç]o|custo|quanto\s+custa)\b/i,
  },
  {
    id: 'remote_access',
    reason: 'aviso remoto não pedido',
    pattern:
      /\b(acesso\s+remoto|alarme\s+remoto|bloqueio\s+remoto|controlo\s+remoto|controle\s+remoto|remotamente|remoto)\b/i,
    allowIfUserAsked: /\b(remoto|remotamente|acesso\s+remoto|bloqueio\s+remoto|controlo\s+remoto|controle\s+remoto)\b/i,
  },
  {
    id: 'app_update_system_notice',
    reason: 'aviso de sistema/atualização',
    pattern:
      /\b(atualizar\s+(?:a\s+)?app|atualizar\s+o\s+aplicativo|atualiza[cç][aã]o\s+dispon[ií]vel|nova\s+vers[aã]o\s+dispon[ií]vel|sistema\s+android|notifica[cç][aã]o\s+do\s+sistema|avisos?\s+do\s+sistema|permiss[aã]o\s+negada|permissoes?\s+negadas?|ativa\s+as\s+permiss[oõ]es)\b/i,
    allowIfUserAsked: /\b(atualizar|atualiza[cç][aã]o|permiss[aã]o|permiss[oõ]es|android|notifica[cç][aã]o)\b/i,
  },
  {
    id: 'technical_errors_secrets',
    reason: 'erro técnico / API / token / quota',
    pattern:
      /\b(erro\s+de\s+quota|quota\s+excedida|quota\s+exceeded|resource_exhausted|rate\s*limit|api\s*key|chave\s+de\s+api|access\s*token|refresh\s*token|bearer\s+token|token|tokens|prompt\s+interno|system\s+prompt|instru[cç][aã]o\s+interna|stack\s*trace|typeerror|referenceerror|syntaxerror|uncaught|failed\s+to\s+fetch|networkerror|http\s*(?:401|402|403|404|429|500|502|503|504)|erro\s*(?:401|402|403|404|429|500|502|503|504)|firebase|firestore|google\s+ai\s+studio|aistudio)\b/i,
  },
  {
    id: 'ui_api_word',
    reason: 'termo técnico interno (API)',
    pattern: /\bapi\b/i,
    allowIfUserAsked: /\bapi\b/i,
  },
];

const INTERNAL_TAG_REGEX =
  /<\/?(?:JARVIS_REPLY|JARVIS_SPEAK|JARVIS_ACTIONS|JARVIS_META|SARA_REPLY|SARA_META|SARA_ACTIONS|SARA_FILE|button|nav|menu|header|footer|script|style)[^>]*>/gi;

const HIDDEN_UI_ATTR_REGEX = /\b(?:aria-label|aria-live|data-testid|role)\s*=\s*["'][^"']*["']/gi;

let speechResponseCounter = 0;
let lastUserQuery = '';

export function createSpeechResponseId(prefix = 'resp'): string {
  speechResponseCounter += 1;
  return `${prefix}_${speechResponseCounter}_${Date.now().toString(36).slice(-5)}`;
}

export function setLastUserQueryForSpeech(query: string): void {
  lastUserQuery = String(query || '').trim();
}

export function getLastUserQueryForSpeech(): string {
  return lastUserQuery;
}

/**
 * Decide se um aviso de fundo/sistema deve ser silenciado na voz.
 * Regra absoluta: nunca interromper uma resposta ativa da Sara com avisos ou notificações.
 */
export function shouldBlockBackgroundSpeech(
  source: SpeechSource,
  activeSource: SpeechSource | null,
  isActivelySpeaking: boolean
): boolean {
  if (source !== 'system_alert') return false;
  if (!isActivelySpeaking) return false;
  return (
    activeSource === 'assistant_reply' ||
    activeSource === 'assistant_stream' ||
    activeSource === 'user_replay' ||
    activeSource === 'voice_reading' ||
    activeSource === 'command_ack' ||
    activeSource === 'voice_test'
  );
}

/**
 * Divide em frases preservando pontuação para poder remover apenas o trecho proibido
 * sem apagar o resto da resposta útil.
 */
function splitIntoSentencesForFilter(text: string): string[] {
  const normalized = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return [];
  return normalized
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function findBlockReason(
  fragment: string,
  effectiveUserQuery: string,
  allowRestrictedTopics: boolean
): string | null {
  for (const rule of SPEECH_BLOCK_RULES) {
    if (!rule.pattern.test(fragment)) continue;
    if (allowRestrictedTopics && rule.allowIfUserAsked) continue;
    if (rule.allowIfUserAsked && effectiveUserQuery && rule.allowIfUserAsked.test(effectiveUserQuery)) {
      continue;
    }
    return rule.reason;
  }
  return null;
}

/**
 * Limpa e valida qualquer texto antes de enviar ao motor de voz.
 * Remove tags internas/UI e descarta frases ou cláusulas com temas proibidos
 * (Google Play, assinatura, subscrição, remoto, pagamentos, erros técnicos, API, token, etc.).
 */
export function validateAndFilterSpeechText(
  rawText: string,
  options?: {
    source?: SpeechSource;
    userQuery?: string;
    allowRestrictedTopics?: boolean;
  }
): SpeechFilterResult {
  const source: SpeechSource = options?.source || 'assistant_reply';
  const effectiveQuery = String(options?.userQuery ?? lastUserQuery ?? '').trim();
  const allowRestricted = Boolean(options?.allowRestrictedTopics);
  const blockedFragments: BlockedSpeechFragment[] = [];

  if (!rawText || typeof rawText !== 'string') {
    return { allowedText: '', blockedFragments };
  }

  let preCleaned = rawText;

  // Remove tags internas de protocolo / HTML de UI escondido (sem estado lastIndex)
  const afterTags = preCleaned.replace(INTERNAL_TAG_REGEX, ' ');
  if (afterTags !== preCleaned) {
    blockedFragments.push({ text: '<tags internas/UI>', reason: 'tag interna/UI' });
    preCleaned = afterTags;
  }
  const afterAttrs = preCleaned.replace(HIDDEN_UI_ATTR_REGEX, ' ');
  if (afterAttrs !== preCleaned) {
    blockedFragments.push({ text: 'atributos UI', reason: 'atributo HTML/UI escondido' });
    preCleaned = afterAttrs;
  }

  // Mensagem de erro explícita vinda da app: nunca ler detalhes técnicos
  if (source === 'error_notice') {
    const errReason = findBlockReason(preCleaned, '', false);
    if (errReason) {
      blockedFragments.push({ text: preCleaned.slice(0, 140), reason: `erro técnico (${errReason})` });
      return { allowedText: SAFE_SPOKEN_ERROR_FALLBACK, blockedFragments };
    }
  }

  // Teste de voz controlado passa apenas pela verificação básica de termos bloqueados
  const sentences = splitIntoSentencesForFilter(preCleaned);
  if (sentences.length === 0) {
    return { allowedText: '', blockedFragments };
  }

  const keptSentences: string[] = [];

  for (const sentence of sentences) {
    const sentenceReason = findBlockReason(sentence, effectiveQuery, allowRestricted);
    if (!sentenceReason) {
      keptSentences.push(sentence);
      continue;
    }

    // Se a frase inteira tem várias cláusulas separadas por ';' ou ' — ' ou ' | ',
    // tenta salvar apenas as partes úteis sem o conteúdo proibido.
    const subParts = sentence
      .split(/\s*(?:;|\||—|–|\s-\s)\s*/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (subParts.length > 1) {
      const keptParts: string[] = [];
      for (const part of subParts) {
        const partReason = findBlockReason(part, effectiveQuery, allowRestricted);
        if (partReason) {
          blockedFragments.push({ text: part.slice(0, 140), reason: partReason });
        } else {
          keptParts.push(part);
        }
      }
      if (keptParts.length > 0) {
        const joined = keptParts.join(', ');
        keptSentences.push(/[.!?]$/.test(joined) ? joined : `${joined}.`);
      }
    } else {
      blockedFragments.push({ text: sentence.slice(0, 140), reason: sentenceReason });
    }
  }

  const allowedText = keptSentences.join(' ').replace(/\s+/g, ' ').trim();
  return { allowedText, blockedFragments };
}

/**
 * Formata uma frase curta segura para avisos de erro por voz (sem detalhes técnicos).
 */
export function ensureSafeSpokenError(rawMsg: string): string {
  const res = validateAndFilterSpeechText(rawMsg, { source: 'error_notice' });
  if (!res.allowedText) return SAFE_SPOKEN_ERROR_FALLBACK;
  if (res.allowedText.length > 120) return SAFE_SPOKEN_ERROR_FALLBACK;
  return res.allowedText;
}
