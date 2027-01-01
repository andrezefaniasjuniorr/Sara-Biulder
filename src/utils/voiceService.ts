import type { ProjectType } from '../types/builder';
import { extractImageGenRequest, parseImageVoiceCommand } from '../services/imageGenService';
import {
  getSavedSpeechStyle,
  pickNonRepeatingOption,
  sanitizeOutgoingFormalText,
} from '../services/saraPrefsService';
import {
  clearSilenceCountdown,
  computeAdaptiveSilenceMs,
  emitSilenceCountdown,
  isIncompletePortugueseUtterance,
  recordListeningLog,
  registerListeningControls,
} from './listeningSettings';
import {
  createSpeechResponseId,
  ensureSafeSpokenError,
  SAFE_SPOKEN_ERROR_FALLBACK,
  setLastUserQueryForSpeech,
  shouldBlockBackgroundSpeech,
  validateAndFilterSpeechText,
  type SpeechSource,
} from './speechContentGuard';
import {
  prepareSpeechTextNaturalPt,
  splitIntoShortNaturalPhrases,
} from './speechTextNormalizerPt';
import {
  applyAudioSmoothingChain,
  triggerShortFadeIn,
  triggerShortFadeOut,
} from './voiceAudioChain';

export { createSpeechResponseId, ensureSafeSpokenError, setLastUserQueryForSpeech };
export type { SpeechSource };

export const SARA_TEST_VOICE_PHRASE = 'Olá, sou a Sara. Estou aqui contigo, fala comigo.';

/**
 * Perfil fixo e estável de alvo para Sherpa TTS (Piper/VITS) em português.
 * Valores baixos/moderados determinísticos (nunca aleatórios) para evitar tremida e som metálico.
 */
export const SHERPA_TTS_FIXED_PROFILE = {
  model: 'sherpa-onnx/piper-vits-pt',
  preferredSpeakerOrder: ['dii', 'leticia', 'letícia', 'cadu', 'faber'] as const,
  noiseScale: 0.45,
  noiseScaleW: 0.55,
  defaultRate: 0.93,
  defaultSmoothness: 0.65,
  defaultVolume: 0.95,
} as const;

export type VoiceLevel = 'short' | 'medium' | 'full';

export type VoiceCommandAction =
  | { type: 'background_smalltalk'; reply: string; raw: string }
  | { type: 'interrupt_sara'; trailingCommand?: string; raw: string }
  | { type: 'silence_sara'; raw: string }
  | { type: 'unsilence_sara'; raw: string }
  | {
      type: 'enter_call_mode';
      reason?: 'chamada' | 'reuniao' | 'aula' | 'ocupado';
      raw: string;
    }
  | { type: 'stop_all_and_pause'; raw: string }
  | { type: 'pause_current_activity'; raw: string }
  | { type: 'resume_project_build'; raw: string }
  | { type: 'show_builder_progress'; raw: string }
  | { type: 'confirm_pending'; raw: string }
  | { type: 'cancel_pending'; raw: string }
  | { type: 'voice_level'; level: VoiceLevel; raw: string }
  | { type: 'voice_speed'; direction: 'faster' | 'slower' | 'normal'; raw: string }
  | { type: 'switch_manual'; raw: string }
  | { type: 'exit_manual'; raw: string }
  | { type: 'switch_automatic'; goal?: string; contextCue?: 'sleep' | 'leave'; raw: string }
  | { type: 'exit_automatic'; raw: string }
  | { type: 'clean_project'; raw: string }
  | { type: 'deploy_project'; raw: string }
  | { type: 'pause_mission' }
  | { type: 'resume_mission' }
  | { type: 'open_report' }
  | { type: 'continue_project'; raw: string }
  | { type: 'query_status'; raw: string }
  | { type: 'query_report'; raw: string }
  | { type: 'open_editor' }
  | { type: 'open_editor_fullscreen' }
  | { type: 'open_files' }
  | { type: 'focus_file'; filePath: string }
  | { type: 'delete_file'; filePath: string }
  | { type: 'close_editor_or_back' }
  | { type: 'open_console' }
  | { type: 'show_preview' }
  | { type: 'open_preview_fullscreen' }
  | { type: 'toggle_presentation' }
  | { type: 'fix_error' }
  | { type: 'preview_mobile' }
  | { type: 'preview_tablet' }
  | { type: 'preview_desktop' }
  | { type: 'open_deploy' }
  | { type: 'push_github'; preAuthorized?: boolean }
  | { type: 'save_project' }
  | { type: 'download_zip' }
  | { type: 'clear_chat'; preAuthorized?: boolean }
  | { type: 'open_projects' }
  | { type: 'create_project'; name?: string; projectType?: ProjectType }
  | { type: 'open_named_project'; name: string }
  | { type: 'delete_project'; name?: string }
  | { type: 'duplicate_project'; name?: string }
  | { type: 'rename_project'; name: string }
  | { type: 'open_settings' }
  | { type: 'start_listening' }
  | { type: 'stop_listening' }
  | { type: 'undo_version' }
  | { type: 'refresh_preview' }
  | { type: 'open_builder_mode'; raw: string }
  | { type: 'open_jarvis_mode'; raw: string }
  | {
      type: 'open_jarvis_module';
      moduleTab: 'voz' | 'sistema' | 'agenda' | 'musica' | 'documentos' | 'tarefas';
      raw: string;
    }
  | { type: 'open_panel'; raw: string }
  | { type: 'close_panel'; raw: string }
  | { type: 'pause_music'; raw: string }
  | { type: 'resume_music'; raw: string }
  | { type: 'close_music'; raw: string }
  | { type: 'volume_up'; raw: string }
  | { type: 'volume_down'; raw: string }
  | { type: 'close_stage'; raw: string }
  | { type: 'repeat_sara'; raw: string }
  | { type: 'continue_sara'; raw: string }
  | { type: 'pause_reading'; raw: string }
  | { type: 'resume_reading'; raw: string }
  | { type: 'stop_reading'; raw: string }
  | { type: 'focus_mode_on'; raw: string }
  | { type: 'focus_mode_off'; raw: string }
  | { type: 'open_admin'; raw: string }
  | { type: 'logout_session'; raw: string }
  | { type: 'wake_ack'; reply: string; raw: string }
  | { type: 'unintelligible_clarify'; reply: string; raw: string }
  | { type: 'next_music'; raw: string }
  | { type: 'prev_music'; raw: string }
  | { type: 'mute_music'; raw: string }
  | { type: 'shuffle_music'; raw: string }
  | { type: 'loop_music'; raw: string }
  | { type: 'like_music'; raw: string }
  | { type: 'identify_music'; raw: string }
  | {
      type: 'smart_home_control';
      device: 'luz' | 'ventoinha' | 'ac' | 'porta' | 'tomada' | 'modo';
      state: 'on' | 'off' | 'scene';
      room?: string;
      sceneName?: string;
      reply: string;
      raw: string;
    }
  | {
      type: 'electric_calc';
      voltage?: number;
      current?: number;
      resistance?: number;
      power?: number;
      reconstructed: string;
      raw: string;
    }
  | { type: 'switch_media_source'; source: 'internet' | 'local'; raw: string }
  | {
      type: 'play_local_media';
      kind: 'music' | 'video' | 'image' | 'audio' | 'any';
      query?: string;
      folderOrDate?: string;
      raw: string;
    }
  | {
      type: 'open_local_document';
      docCategory: 'pdf' | 'word' | 'ppt' | 'excel' | 'recent' | 'any';
      query?: string;
      raw: string;
    }
  | {
      type: 'filter_local_library';
      filter: 'all' | 'pdfs' | 'videos' | 'music' | 'images' | 'documents' | 'recents' | 'favorites';
      query?: string;
      raw: string;
    }
  | { type: 'media_seek'; seconds: number; raw: string }
  | { type: 'media_fullscreen'; enabled: boolean; raw: string }
  | { type: 'ask_media_source_ambiguity'; query?: string; kind: 'music' | 'video'; raw: string }
  | { type: 'open_radar_map'; raw: string }
  | { type: 'open_profile_devices'; raw: string }
  | { type: 'open_find_phone'; raw: string }
  | { type: 'open_background_settings'; raw: string }
  | { type: 'stop_location_sharing'; raw: string }
  | { type: 'activate_ghost_mode'; raw: string }
  | { type: 'show_on_map_on'; raw: string }
  | { type: 'enable_background_mode'; raw: string }
  | { type: 'stop_background_mode'; raw: string }
  | { type: 'radar_track_target'; query: string; raw: string }
  | { type: 'radar_view_mode'; mode: 'roadmap' | 'hybrid' | 'terrain'; raw: string }
  | { type: 'radar_ask_target_street'; raw: string }
  | { type: 'radar_show_route'; raw: string }
  | { type: 'radar_stop_tracking'; raw: string }
  | {
      type: 'create_alarm';
      timeHHmm?: string;
      offsetMinutes?: number;
      offsetSeconds?: number;
      label?: string;
      invalid?: boolean;
      raw: string;
    }
  | { type: 'dismiss_alarm'; raw: string }
  | { type: 'snooze_alarm'; minutes: number; raw: string }
  | { type: 'prompt'; text: string };

export type VoiceDomainTopic =
  | 'music'
  | 'builder'
  | 'electricity'
  | 'home'
  | 'study'
  | 'agenda'
  | 'system'
  | 'general';

export interface VoiceParseContext {
  workspaceMode?: 'jarvis' | 'builder';
  activeTab?: 'files' | 'editor' | 'console';
  previewDevice?: 'desktop' | 'tablet' | 'mobile';
  isEditorFullscreen?: boolean;
  isPreviewFullscreen?: boolean;
  hasOpenOverlay?: boolean;
  hasPendingConfirm?: boolean;
  hasRingingAlarm?: boolean;
  hasActiveMedia?: boolean;
  mediaSource?: 'youtube' | 'local';
  isMediaPaused?: boolean;
  hasActiveStage?: boolean;
  activeLocalKind?: 'music' | 'video' | 'image' | 'document' | 'browser';
  hasActiveReading?: boolean;
  isReadingPaused?: boolean;
  hasLocalPermission?: boolean;
  preferredMediaSource?: 'internet' | 'local';
  isOffline?: boolean;
  projectFiles?: string[];
  availableProjects?: string[];
  isMissionActive?: boolean;
  isMissionPaused?: boolean;
  isStudioPaused?: boolean;
  recentUserUtterances?: string[];
  lastTopic?: VoiceDomainTopic;
  lastTrackTitle?: string;
  lastTrackArtist?: string;
  isOwner?: boolean;
  callName?: string;
  isSilenced?: boolean;
  isCallMode?: boolean;
}

export interface ReconstructedVoiceResult {
  original: string;
  cleaned: string;
  reconstructed: string;
  wasDistorted: boolean;
  domainHint: VoiceDomainTopic;
  unintelligible: boolean;
  clarifierSpeech?: string;
}

function getTimePeriod(): 'morning' | 'afternoon' | 'night' {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 19) return 'afternoon';
  return 'night';
}

const recentSpontaneousReplies: string[] = [];

function pickNonRepeating(options: string[]): string {
  return pickNonRepeatingOption(options, 'voice_phrases');
}

function getStylePhraseSet(
  sets: {
    formal_simples: string[];
    formal_profissional: string[];
    amigavel_simples: string[];
  }
): string {
  const style = getSavedSpeechStyle();
  return pickNonRepeating(sets[style] || sets.formal_simples);
}

export function getLoginGreetingSpeech(
  callName: string,
  isOwner: boolean,
  unreadAlertsCount = 0,
  isGuest = false,
  isNewAccount = false
): string {
  const style = getSavedSpeechStyle();
  if (isOwner) {
    if (unreadAlertsCount > 0) {
      return `Bem-vindo de volta. Tem ${unreadAlertsCount} alerta${unreadAlertsCount > 1 ? 's' : ''} para verificar no painel administrativo.`;
    }
    return style === 'formal_profissional'
      ? 'Sessão iniciada. Todos os sistemas estão operacionais e prontos.'
      : style === 'amigavel_simples'
      ? 'Olá, bem-vindo de volta! Está tudo pronto por aqui.'
      : 'Bem-vindo de volta. Todos os sistemas estão prontos para o ajudar.';
  }
  if (isGuest) {
    return 'Modo convidado ativo por cinco minutos. Pode conversar ou experimentar as funções normalmente.';
  }
  const cleanName = callName.trim() || 'visitante';
  if (isNewAccount) {
    return `Olá, ${cleanName}. A sua conta foi criada com sucesso. Como posso ajudar hoje?`;
  }
  const welcomeWord = cleanName.toLowerCase().endsWith('a') ? 'bem-vinda' : 'bem-vindo';
  if (style === 'formal_profissional') {
    return pickNonRepeating([
      `Bom regresso, ${cleanName}. Como posso colaborar hoje?`,
      `Sessão ativa, ${cleanName}. Indique o que pretende realizar.`,
    ]);
  }
  if (style === 'amigavel_simples') {
    return pickNonRepeating([
      `Olá, ${cleanName}, ${welcomeWord} de volta! O que vamos fazer hoje?`,
      `Que bom vê-lo novamente, ${cleanName}. Em que posso ajudar agora?`,
    ]);
  }
  return pickNonRepeating([
    `Olá, ${cleanName}, ${welcomeWord} de volta.`,
    `Olá, ${cleanName}. Em que posso ajudar hoje?`,
  ]);
}

export function getInactivityLogoutSpeech(): string {
  return 'Sessão terminada.';
}

export function getGuestExpirySpeech(): string {
  return 'O tempo do modo convidado terminou. Até à próxima.';
}

export function getInstantSmallTalkReply(
  normalizedLower: string,
  callName?: string,
  isOwner = false
): string | null {
  const period = getTimePeriod();
  const clean = normalizedLower
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[!?,.;:]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const safeName = callName?.trim();
  const nameChunk = safeName ? `, ${safeName}` : '';
  const ownerTitle = isOwner ? ', Senhor Júnior' : nameChunk;

  // Se começou com "SARA ..." seguido de qualquer pedido/pergunta real, NUNCA responder "Estou aqui"
  if (
    /^(?:(?:ei|ola|oi|hey|eh)\s+)?sara\b/i.test(clean) &&
    !/^(?:(?:ei|ola|oi|hey|eh)\s+)?sara(?:\s+(?:acorda|estas ai|tas ai|ouves me|esta me a ouvir|me ouves|como estas|tudo bem|como vai|esta tudo bem|como tas|obrigado|obrigada|valeu|tchau|ate logo|ate ja|adeus|bom dia|boa tarde|boa noite))?$/i.test(
      clean
    )
  ) {
    return null;
  }

  // Chamamentos rápidos isolados (sem pedido após o nome)
  if (/^(?:sara|ei sara|hey sara|oi sara|acorda|acorda sara|sara acorda)$/i.test(clean)) {
    return 'Estou aqui.';
  }

  if (
    /^(ei|pssst|psst|olha|escuta|sou eu|chefe aqui)$/i.test(clean)
  ) {
    return getStylePhraseSet({
      formal_simples: [
        `Estou aqui${ownerTitle}. Como posso ajudar?`,
        `Estou a ouvir${nameChunk}. Pode dizer o que precisa.`,
        `Estou disponível${nameChunk}. Qual é o pedido?`,
      ],
      formal_profissional: [
        `À sua disposição${ownerTitle}. Indique a tarefa.`,
        `Sistema atento${nameChunk}. Pode prosseguir.`,
      ],
      amigavel_simples: [
        `Estou aqui${nameChunk}! O que precisa agora?`,
        `Já estou a ouvir${nameChunk}. Em que posso ajudar?`,
      ],
    });
  }

  if (
    /^(ola|oi|hey|ei)(\s+sara)?(\s+(tudo bem|como estas|como vai|esta tudo bem|ta se bem|tasse bem))?$/i.test(
      clean
    ) ||
    /^(bom dia|boa tarde|boa noite)(\s+sara)?(\s+(tudo bem|como estas|ta se bem))?$/i.test(clean)
  ) {
    if (period === 'night') {
      return getStylePhraseSet({
        formal_simples: [
          `Boa noite${nameChunk}. Em que posso ajudar hoje?`,
          `Olá${nameChunk}. Estou disponível para o ajudar esta noite.`,
        ],
        formal_profissional: [
          `Boa noite${ownerTitle}. Estou preparada para auxiliar nas suas tarefas.`,
          `Boa noite${nameChunk}. Indique o que pretende tratar.`,
        ],
        amigavel_simples: [
          `Boa noite${nameChunk}! Que bom falar consigo. Em que posso ajudar?`,
          `Olá${nameChunk}! Estou por aqui para o que precisar esta noite.`,
        ],
      });
    }
    if (period === 'morning') {
      return getStylePhraseSet({
        formal_simples: [
          `Bom dia${nameChunk}. Como posso ajudar nesta manhã?`,
          `Olá${nameChunk}. Por onde gostaria de começar hoje?`,
        ],
        formal_profissional: [
          `Bom dia${ownerTitle}. Os sistemas estão prontos para o trabalho de hoje.`,
          `Bom dia${nameChunk}. Qual é a prioridade para agora?`,
        ],
        amigavel_simples: [
          `Bom dia${nameChunk}! Desejo um ótimo dia. O que vamos fazer hoje?`,
          `Olá${nameChunk}! Pronta para ajudar nesta manhã.`,
        ],
      });
    }
    return getStylePhraseSet({
      formal_simples: [
        `Boa tarde${nameChunk}. Em que posso ajudar agora?`,
        `Olá${nameChunk}. Diga-me o que precisa de fazer.`,
      ],
      formal_profissional: [
        `Boa tarde${ownerTitle}. Estou ao dispor para a próxima tarefa.`,
        `Olá${nameChunk}. Indique o assunto em que posso ajudar.`,
      ],
      amigavel_simples: [
        `Olá${nameChunk}! Como tem passado? Em que posso ajudar agora?`,
        `Boa tarde${nameChunk}! Estou pronta para o acompanhar no que precisar.`,
      ],
    });
  }

  // Expressões casuais / confirmações (compreende se o utilizador usar, mas responde SEM gírias)
  if (
    /^(sara\s+)?(ya|yeah|pode ser|exato|isso mesmo|e isso|dale|bora|bora la|manda vir|toca a fazer|ta se bem|ta-se bem|tasse bem|tasse|esta bem|na boa|fixe|nice|top|dope|ta a bater|bater maningue|maningue fixe|bue fixe)$/i.test(
      clean
    )
  ) {
    return getStylePhraseSet({
      formal_simples: [
        'Muito bem. O que gostaria de fazer a seguir?',
        'Certo. Estou pronta para o próximo pedido.',
        'Combinado. Diga-me qual é o próximo passo.',
      ],
      formal_profissional: [
        'Compreendido. Aguardo a sua próxima instrução.',
        'Registado. Indique como pretende avançar.',
      ],
      amigavel_simples: [
        'Muito bem! O que fazemos a seguir?',
        'Combinado! Estou pronta para continuar consigo.',
      ],
    });
  }

  if (/^(epa|ih|jura|serio|estas a ver|tas a ver)(\s+sara)?$/i.test(clean)) {
    return getStylePhraseSet({
      formal_simples: [
        'Estou a acompanhar com atenção. Pode continuar.',
        'Compreendo. Conte-me mais detalhes, por favor.',
      ],
      formal_profissional: [
        'Estou a acompanhar. Prossiga com os detalhes, por favor.',
      ],
      amigavel_simples: [
        'Estou a acompanhar tudo! Pode contar-me o resto.',
      ],
    });
  }

  if (
    /^(deixa|deixa la|deixa pra la|nao e isso|nao era isso|errado|nao|nada|esquece|cancela|chega|basta|ja chega)(\s+sara)?$/i.test(
      clean
    )
  ) {
    return getStylePhraseSet({
      formal_simples: [
        'Está bem, cancelei esse ponto. O que prefere fazer agora?',
        'Sem problema, deixamos isso de lado. Como posso ajudar?',
      ],
      formal_profissional: [
        'Ação cancelada. Indique a nova orientação, por favor.',
      ],
      amigavel_simples: [
        'Não faz mal, deixamos isso de lado. O que gostaria de tentar agora?',
      ],
    });
  }

  if (/^(vou bazar|bazar|estou a bazar|to a bazar)(\s+sara)?$/i.test(clean)) {
    return getStylePhraseSet({
      formal_simples: [
        `Até breve${nameChunk}. Fico por aqui caso precise.`,
        'Vá com calma. Quando voltar, basta chamar.',
      ],
      formal_profissional: [
        `Até breve${nameChunk}. Tudo ficará guardado com segurança.`,
      ],
      amigavel_simples: [
        `Até já${nameChunk}! Bom descanso e até ao regresso.`,
      ],
    });
  }

  if (/^(nao ta a dar|nao esta a dar|ta dificil|esta dificil)(\s+sara)?$/i.test(clean)) {
    return getStylePhraseSet({
      formal_simples: [
        'Com calma. Diga-me exatamente onde parou para tentarmos resolver juntos.',
        'Não se preocupe. Explique-me a dificuldade que eu ajudo a ultrapassar.',
      ],
      formal_profissional: [
        'Descreva o obstáculo encontrado para analisarmos a melhor solução.',
      ],
      amigavel_simples: [
        'Respire fundo, vamos resolver isto juntos. O que está a falhar neste momento?',
      ],
    });
  }

  if (
    /^(sara\s+)?(estas ai|tas ai|ouves me|esta me a ouvir|me ouves|sara)$/i.test(clean) ||
    /^(sara\s+)?(como estas|tudo bem|como vai|esta tudo bem|como tas)(\s+sara)?$/i.test(clean)
  ) {
    return getStylePhraseSet({
      formal_simples: [
        `Estou aqui${nameChunk}, tudo ótimo por aqui. Em que posso ajudar?`,
        'Estou a funcionar perfeitamente e atenta. O que deseja tratar?',
        `Sim, estou a ouvir bem${nameChunk}. Como posso ser útil?`,
      ],
      formal_profissional: [
        'Operacional e atenta. Indique o que pretende realizar.',
        'Todos os módulos estão estáveis. Em que posso assistir?',
      ],
      amigavel_simples: [
        `Estou por aqui${nameChunk}! Tudo corre bem desse lado? Como posso ajudar?`,
        'Sim, estou a ouvir muito bem! O que vamos preparar hoje?',
      ],
    });
  }

  if (/^(obrigado|obrigada|valeu|muito obrigado|brigad[oa])(\s+sara)?$/i.test(clean)) {
    return getStylePhraseSet({
      formal_simples: [
        'De nada. Sempre às ordens.',
        'Com todo o gosto. Se precisar de mais alguma coisa, basta pedir.',
        'Não tem de quê. Estou aqui para ajudar.',
      ],
      formal_profissional: [
        'Sempre ao dispor. Indique se houver mais alguma tarefa.',
        'Com certeza. Caso necessite de apoio adicional, estou disponível.',
      ],
      amigavel_simples: [
        'De nada! É sempre um prazer ajudar.',
        'Com muito gosto! Sempre que precisar, estou aqui.',
      ],
    });
  }

  if (/^(tchau|ate logo|ate ja|ate amanha|adeus)(\s+sara)?$/i.test(clean)) {
    if (period === 'night') {
      return getStylePhraseSet({
        formal_simples: [
          `Boa noite e bom descanso${nameChunk}. Até amanhã.`,
          'Até logo. Fica tudo guardado por aqui.',
        ],
        formal_profissional: [
          `Votos de bom descanso${nameChunk}. Até à próxima sessão.`,
        ],
        amigavel_simples: [
          `Até amanhã${nameChunk}! Descanse bem.`,
        ],
      });
    }
    return getStylePhraseSet({
      formal_simples: [
        `Até já${nameChunk}. Quando precisar, é só chamar.`,
        'Até breve. Estarei por aqui.',
      ],
      formal_profissional: [
        `Até breve${nameChunk}. Permanecerei disponível.`,
      ],
      amigavel_simples: [
        `Até já${nameChunk}! Tenha um excelente resto de dia.`,
      ],
    });
  }

  return null;
}

export function getBuildAcceptanceSpeech(
  prompt: string,
  agentMode: 'manual' | 'automatic',
  _isOwner = false
): string {
  const lower = prompt
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  let coreIdea = 'uma estrutura organizada por módulos';
  let suggestion = 'posso incluir um desenho adaptado a telemóvel e computador com transições suaves';

  if (/(loja|e-?commerce|mercado|venda|produtos|roupa|padaria|restaurante)/i.test(lower)) {
    coreIdea = 'uma loja completa com catálogo, carrinho e finalização de pedido';
    suggestion = 'sugiro incluir filtros por categoria, carrinho guardado e resumo do pedido';
  } else if (/(escola|aluno|turma|professor|nota|academi)/i.test(lower)) {
    coreIdea = 'um sistema escolar organizado por alunos, notas, presenças e relatórios';
    suggestion = 'recomendo gráficos de desempenho e pesquisa rápida de fichas';
  } else if (/(jogo|game|arcade|corrida|tiro|puzzle|carro|nave)/i.test(lower)) {
    coreIdea = 'um jogo organizado com controlo de movimento, áudio e tabela de pontuação';
    suggestion = 'posso adicionar efeitos sonoros e registo da melhor pontuação';
  } else if (/(dashboard|painel|financeir|analytics|grafico|kpi|relatorio)/i.test(lower)) {
    coreIdea = 'um painel com indicadores claros e gráficos interativos';
    suggestion = 'recomendo gráficos simples de ler e opção para exportar os dados';
  } else if (/(filme|serie|stream|video|cinema|musica)/i.test(lower)) {
    coreIdea = 'uma plataforma organizada com catálogo, pesquisa e leitor integrado';
    suggestion = 'podemos destacar os itens principais, filtros rápidos e lista de favoritos';
  } else if (/(chat|mensag|conversa|whatsapp)/i.test(lower)) {
    coreIdea = 'uma aplicação de mensagens dividida por contactos e conversas';
    suggestion = 'sugiro estado de leitura e pesquisa rápida de mensagens';
  } else if (/(clinica|hospital|consulta|medico|saude)/i.test(lower)) {
    coreIdea = 'um sistema clínico com agenda de consultas e fichas de pacientes';
    suggestion = 'posso organizar um calendário visual e alertas das próximas consultas';
  }

  if (agentMode === 'automatic') {
    return pickNonRepeating([
      `Vou preparar ${coreIdea}, e ${suggestion}. Inicio agora a construção e os testes no painel.`,
      `Excelente pedido. Para este projeto vou montar ${coreIdea}, e ${suggestion}. Começo já em modo automático.`,
    ]);
  }

  return pickNonRepeating([
    `Boa proposta. Sugiro ${coreIdea}, e ${suggestion}. Concorda em avançarmos com a primeira etapa ou prefere ajustar algo antes?`,
    `Vamos trabalhar nisto passo a passo. Proponho ${coreIdea}, e ${suggestion}. Posso iniciar a primeira parte?`,
  ]);
}

export function getContinuationSpeech(
  projectName: string,
  agentMode: 'manual' | 'automatic' = 'automatic',
  _isOwner = false
): string {
  if (agentMode === 'manual') {
    return pickNonRepeating([
      `Já analisei os ficheiros atuais de ${projectName}, mantendo o que já funciona. Posso aplicar esta melhoria por etapas ou prefere ajustar algum detalhe primeiro?`,
      `Já revi a estrutura de ${projectName}. Vou integrar esta melhoria sem alterar o que já está correto. Posso avançar?`,
    ]);
  }
  return pickNonRepeating([
    `Já li os ficheiros atuais de ${projectName} e vou integrar esta atualização mantendo a base intacta. Começo agora e testo no painel.`,
    `Vou trabalhar na atualização de ${projectName}, preservando o que já funciona bem e validando tudo no preview.`,
  ]);
}

export function getManualStepApprovalSpeech(stepTitle: string, _isOwner = false): string {
  return pickNonRepeating([
    `Combinado. Estou a construir agora a etapa ${stepTitle} no editor e no preview.`,
    `Muito bem. Vou implementar a etapa ${stepTitle} passo a passo.`,
  ]);
}

export function getPlatformCommandSpeech(action: string, detail?: string): string {
  switch (action) {
    case 'open_editor':
      return pickNonRepeating(['Editor aberto.', 'Abri o editor de código ao lado.']);
    case 'open_editor_fullscreen':
      return pickNonRepeating(['Editor em ecrã inteiro.', 'Expandi o editor para trabalhar com mais espaço.']);
    case 'open_files':
      return pickNonRepeating(['Aqui estão os ficheiros do projeto.', 'Abri a lista de ficheiros.']);
    case 'open_console':
      return pickNonRepeating(['Consola aberta.', 'Mostrei a consola de execução.']);
    case 'show_preview':
      return pickNonRepeating(['Preview focado.', 'Aqui está o preview atualizado.']);
    case 'open_preview_fullscreen':
      return pickNonRepeating(['Preview em ecrã inteiro.', 'Expandi o preview ao máximo.']);
    case 'close_editor_or_back':
      return pickNonRepeating(['Fechei e voltei ao painel principal.', 'Regressei à vista principal.']);
    case 'preview_mobile':
      return pickNonRepeating(['Vista alterada para telemóvel.', 'Agora está a ver a versão de telemóvel.']);
    case 'preview_tablet':
      return pickNonRepeating(['Preview ajustado para tablet.', 'Vista de tablet ativa.']);
    case 'preview_desktop':
      return pickNonRepeating(['Voltei para a vista de computador.', 'Preview em ecrã de computador.']);
    case 'save_project':
      return pickNonRepeating(['Projeto guardado com sucesso.', 'Alterações guardadas com segurança.']);
    case 'open_projects':
      return pickNonRepeating(['Aqui estão os seus projetos.', 'Abri a lista de projetos.']);
    case 'open_settings':
      return pickNonRepeating(['Definições abertas.', 'Aqui estão as definições da SARA.']);
    case 'open_deploy':
      return pickNonRepeating(['Painel de publicação aberto.', 'Abri a área de publicação.']);
    case 'refresh_preview':
      return pickNonRepeating(['Preview atualizado.', 'Recarreguei a vista do projeto.']);
    default:
      return detail || 'Feito.';
  }
}

export function getWorkspaceSwitchSpeech(target: 'jarvis' | 'builder', projectName?: string): string {
  if (target === 'builder') {
    return pickNonRepeating([
      projectName && projectName !== 'Novo Projeto'
        ? `Entrei no Estúdio SARA com o projeto ${projectName}. O que gostaria de construir ou ajustar?`
        : 'Estúdio SARA aberto. Diga-me o que vamos construir.',
      'Estamos no Estúdio SARA. Estou pronta para trabalhar no projeto.',
    ]);
  }
  return pickNonRepeating([
    'Voltei para o Assistente. Em que posso ajudar?',
    'Estamos no modo Assistente novamente. Estou atenta.',
  ]);
}

export function getBackgroundBuildAckSpeech(goal: string): string {
  const shortTopic = goal.trim().slice(0, 48);
  return pickNonRepeating([
    `Com certeza. Coloquei o Estúdio SARA a trabalhar nisso em segundo plano (${shortTopic}) enquanto continuamos a conversar aqui.`,
    `Registado. O Estúdio SARA já iniciou a construção em segundo plano e aviso assim que terminar.`,
  ]);
}

export function getBackgroundBuildDoneSpeech(projectName: string, _isOwner = false): string {
  return pickNonRepeating([
    `Concluí o trabalho. O projeto ${projectName} já está pronto no Estúdio SARA. Gostaria de ver?`,
    `Tarefa concluída em segundo plano: ${projectName} está pronto e verificado. Quer abrir para conferir?`,
  ]);
}

export function getHumanChoice(options: string[]): string {
  return pickNonRepeating(options);
}

export function getModeSwitchSpeech(mode: 'manual' | 'automatic'): string {
  if (mode === 'manual') {
    return pickNonRepeating([
      'Modo manual ativado. Vamos decidir cada passo em conjunto antes de alterar o código.',
      'Passei para o modo manual. Eu apresento o plano e só avanço após a sua confirmação.',
    ]);
  }
  return pickNonRepeating([
    'Modo automático ativado. Alinho a ideia consigo no início e depois construo e testo automaticamente.',
    'Ativei o modo automático. Indique o objetivo e eu executo etapa por etapa.',
  ]);
}

/**
 * Infere o domínio principal de uma frase (música, builder, eletricidade, casa, estudo, agenda, sistema)
 */
export function inferDomainFromText(text: string): VoiceDomainTopic {
  const lower = String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (
    /\b(musica|som|toca|amapiano|afro|marrabenta|kizomba|youtube|pausa|volume|playlist|faixa|canta|shuffle|baralha|loop)\b/i.test(
      lower
    )
  ) {
    return 'music';
  }
  if (
    /\b(volt|volts|ampere|amperes|watt|watts|kw|kva|ohm|ohms|resistencia|tensao|corrente|potencia|disjuntor|fusivel|contactor|rele|trifasico|monofasico|220|380|230|400|curto|aterramento|fase|neutro|quadro\s+eletrico|inversor|solar|multimetro|alicate|edm|kwh|cabo|seccao|eletric)/i.test(
      lower
    )
  ) {
    return 'electricity';
  }
  if (
    /\b(site|website|app|aplicativo|aplicacao|sistema|jogo|loja|portfolio|builder|codigo|editor|cor|layout|botao|html)\b/i.test(
      lower
    )
  ) {
    return 'builder';
  }
  if (
    /\b(luz|luzes|lujo|ventoinha|ventilador|ar\s+condicionado|porta|tranca|destranca|tomada|modo\s+(noite|estudo|festa|dormir|relax))\b/i.test(
      lower
    )
  ) {
    return 'home';
  }
  if (
    /\b(explica|cubo|esfera|cilindro|cone|piramide|prisma|calcula|equacao|matematica|fisica|teste|quiz|flashcards|mapa\s+mental|resumo|traduz)\b/i.test(
      lower
    )
  ) {
    return 'study';
  }
  if (/\b(agenda|alarme|lembra|lembrete|anota|marca|tarefa|reuniao|prazo)\b/i.test(lower)) {
    return 'agenda';
  }
  if (/\b(painel|menu|admin|volume|bateria|wifi|internet|sistema|microfone|clima|tempo)\b/i.test(lower)) {
    return 'system';
  }
  return 'general';
}

/**
 * Corrige erros fonéticos frequentes do Google SpeechRecognition e da API em pt-PT / Moçambique.
 */
export function normalizePhoneticVoiceTranscript(transcript: string): string {
  let out = String(transcript || '')
    // Passo 1 base: remove artefactos estranhos e espaços múltiplos
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[~^*_|\\<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!out) return out;

  // Passo 1b: limpa hesitações de preenchimento isoladas ("uhm", "ah", "eh", "hmm")
  out = out.replace(/^(?:uhm+|hum+|hmm+|ah+|eh+|oh+)\b[\s,]*/gi, '').trim();
  out = out.replace(/\b(?:uhm+|hmm+|aaa+)\b/gi, ' ').replace(/\s+/g, ' ').trim();

  // Passo 1c: remove palavras gaguejadas / repetidas consecutivamente (ex: "sara sara", "toca toca")
  out = out.replace(/\b([a-zà-ÿ0-9]{2,})\s+\1\b/gi, '$1');

  // Passo 2: Correção fonética do nome "Sara" (início da frase ou isolado)
  out = out.replace(
    /^(?:sera|será|cara|sarah|zara|sala|sar|saara|cera|lara|çara|seara|saia|saraa)(?=[\s,]+|$)/i,
    'Sara'
  );
  // Também no meio se vier depois de saudação ("oi sala" -> "oi Sara")
  out = out.replace(
    /\b(oi|ola|ei|hey|bora|toca|abre|fecha|calcula|explica|faz|liga|desliga)\s+(?:sera|será|cara|sarah|zara|sala|saara|cera|lara|çara|seara)\b/gi,
    '$1 Sara'
  );

  // Correções fonéticas e vocabulares de alta frequência (Google STT + API distorcida)
  const replacements: Array<[RegExp, string]> = [
    [/\b(pai\s+nel|painer|painel|panel|pano)\b(?=\s|$|[,!?.])/gi, 'painel'],
    [/\b(bilder|bulder|bilda|bilde|biuder|biulder|builder\s*pro)\b/gi, 'builder'],
    [/\b(assistent|acistente|assistenta|assistencia)\b/gi, 'assistente'],
    [/\b(jarves|javis|jarvis)\b/gi, 'jarvis'],
    [/\b(seiti|saiti|saite|sait|web\s*site|uebsite)\b/gi, 'site'],
    [/\b(aplicassao|aplicacao|aplicat[ií]v[oa]?|apli)\b/gi, 'aplicativo'],
    [/\b(lujo|lujos|lus|lúz)\b/gi, 'luz'],
    [/\b(calcu|calca|calq|calcul)\b(?=\s+\d|\s+(?:potencia|ohm|tensao|corrente|area|volume|$))/gi, 'calcula'],
    [/\b(inhamban|inhanbane|inhanban|imbanbane|imbane)\b/gi, 'Inhambane'],
    [/\b(matol)\b/gi, 'Matola'],
    [/\b(maput)\b/gi, 'Maputo'],
    [/\b(inhac)\b/gi, 'Inhaca'],
    [/\b(noit|noiti)\b/gi, 'noite'],
    [/\b(amapian|mapiano|a\s+ma\s+piano|ama\s+piano)\b/gi, 'Amapiano'],
    [/\b(marabenta|maraventa)\b/gi, 'Marrabenta'],
    [/\b(kizomb)\b/gi, 'Kizomba'],
    [/\b(ventoinh|bentoinha)\b/gi, 'ventoinha'],
    [/\b(tomad)\b/gi, 'tomada'],
    [/\b(disjutor|disjuntô|disjuntores)\b/gi, 'disjuntor'],
    [/\b(tencao|tenção)\b/gi, 'tensão'],
    [/\b(voltes|voltz|vólts)\b/gi, 'volts'],
    [/\b(amper|ampere|ampéres)\b/gi, 'amperes'],
    [/\b(priviu|perviu|pr[eé]vio|pre viu)\b/gi, 'preview'],
    [/\b(consola|consolo|conselho)\b/gi, 'console'],
    [/\b(heitor|aditor|edito|edictor)\b/gi, 'editor'],
    [/\b(feicheiros|fixeiros)\b/gi, 'ficheiros'],
    [/\b(proj[eé]to|progeto)\b/gi, 'projeto'],
    [/\b(matem[aá]ticas?)\b/gi, 'matemática'],
    [/\b(progre[sç]o|progre[cç]ao)\b/gi, 'progresso'],
    [/\b(por\s*cento|porcento)\b/gi, 'porcento'],
    [/\b(deploi|de\s+poi|dip[l]?oy)\b/gi, 'deploy'],
    [/\b(fire\s*base|faire\s*base|faribase)\b/gi, 'firebase'],
    [/\b(puxa|puxe|puche|pux)\b(?=\s+(para|pro|github|git|agora|$))/gi, 'push'],
    [/\b(faz|fazer|envia|manda)\s+(puxa|puxe|puche|pux)\b/gi, '$1 push'],
    [/\b(zipe|sipe|sip)\b(?=\s|$)/gi, 'zip'],
    [/\b(disfaz|des\s+faz)\b/gi, 'desfaz'],
    [/\b(manoel|manuais)\b/gi, 'manual'],
    [/\b(automato|autom[aá]ticos)\b/gi, 'automático'],
    [/\b(tabrete|tablate|t[aá]blete)\b/gi, 'tablet'],
    [/\b(tela\s+cheia|ecra\s+inteiro|ekra\s+inteiro)\b/gi, 'tela cheia'],
    [/\b(git\s*hub|guit\s*hub|jithub)\b/gi, 'github'],
    [/\b(chart\s*js|xart\s*js|shart)\b/gi, 'chart.js'],
    [/\b(abri|abr)\b(?=\s+(o|a|os|as|painel|builder|agenda|musica|editor))/gi, 'abre'],
    [/\b(feich|feixa|fech)\b(?=\s+(o|a|painel|editor|porta|musica))/gi, 'fecha'],
    [/\b(ascende|asende)\b/gi, 'acende'],
  ];

  for (const [pattern, target] of replacements) {
    out = out.replace(pattern, target);
  }

  return out.replace(/\s+/g, ' ').trim();
}

/**
 * MODO RECONSTRUÇÃO EM 5 PASSOS (Detetive de Voz):
 * 1. Limpa ruído/gaguez/pontuação estranha
 * 2. Extrai palavras-chave e corrige fonética Google/API
 * 3. Liga com o contexto (últimas 5 falas + estado da app/média/build)
 * 4. Reescreve silenciosamente num português limpo e direto
 * 5. Só sinaliza unintelligible se tiver 0% de sentido mesmo após o contexto
 */
export function reconstructDistortedVoiceInput(
  rawTranscript: string,
  context?: VoiceParseContext
): ReconstructedVoiceResult {
  const original = String(rawTranscript || '').trim();
  const cleaned = normalizePhoneticVoiceTranscript(original);
  const lower = cleaned
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.!?]+$/g, '')
    .trim();

  if (!lower) {
    return {
      original,
      cleaned,
      reconstructed: '',
      wasDistorted: original.length > 0,
      domainHint: context?.lastTopic || 'general',
      unintelligible: true,
      clarifierSpeech: 'Quiseste dizer...? Podes repetir o comando?',
    };
  }

  const domainHint = inferDomainFromText(cleaned);
  const effectiveDomain: VoiceDomainTopic =
    domainHint !== 'general' ? domainHint : context?.lastTopic || 'general';

  // Verifica se é ruído puro 0% entendível (apenas tosse/hesitação ou sequência sem vogais reais)
  const words = lower.split(/\s+/).filter(Boolean);
  const hasRealVowelWord =
    /\b(sh{2,}|xiu)\b/i.test(lower) ||
    words.some((w) => /[aeiouy0-9]/.test(w) && w.length >= 1);

  if (!hasRealVowelWord || NOISE_OR_COUGH_ONLY_REGEX.test(lower)) {
    return {
      original,
      cleaned,
      reconstructed: cleaned,
      wasDistorted: true,
      domainHint: effectiveDomain,
      unintelligible: true,
      clarifierSpeech: 'Queres falar de algum tema ou abrir alguma função?',
    };
  }

  let reconstructed = cleaned;

  // Passo 3 + 4: Reconstrução contextual silenciosa
  // Caso A: fragmento elétrico com números (ex: "sara calcula 220 10" / "220 10" / "sara ohm 12 4")
  const twoNums = cleaned.match(
    /\b(\d+(?:[.,]\d+)?)\s*(?:v|volts?|a|amp(?:eres?)?|w|watts?|ohms?)?(?:\s*(?:e|por|com|\/|x|,)\s*|\s+)(\d+(?:[.,]\d+)?)\s*(?:v|volts?|a|amp(?:eres?)?|w|watts?|ohms?)?\b/i
  );
  if (
    twoNums &&
    !/\b(segundos?|minutos?|horas?|adianta|volta|recua|atrasa)\b/i.test(lower) &&
    (/\b(calcula|conta|ohm|eletric\w*|volts?\b|voltagem|amper\w*|watts?\b|potencia|220|380|230|400)\b/i.test(
      lower
    ) ||
      effectiveDomain === 'electricity')
  ) {
    reconstructed = `Calcula potência e resistência elétrica para ${twoNums[1]} e ${twoNums[2]} passo a passo.`;
  } else if (/^(?:sara[,\s]+)?faz\s+site\s+(.+)$/i.test(lower) && !/\bum\b/i.test(lower)) {
    const rest = cleaned.replace(/^(?:sara[,\s]+)?faz\s+site\s+/i, '').trim();
    reconstructed = `Sara, faz um site de ${rest}`;
  } else if (/\btoca\s+musica\s+noite\s+inhambane\b/i.test(lower)) {
    reconstructed = 'Sara, toca música noite de Inhambane';
  } else if (
    effectiveDomain === 'builder' &&
    /^(?:sara[,\s]+)?(?:mete\s+mais\s+bonito|deixa\s+mais\s+bonito|muda\s+a\s+cor|mete\s+mais\s+detalhes|melhora\s+isso|melhora\s+isto|continua\s+isso)$/i.test(
      lower
    )
  ) {
    reconstructed = `No projeto atual do Estúdio SARA, ${cleaned.replace(/^sara[,\s]+/i, '')}`;
  } else if (
    (effectiveDomain === 'electricity' ||
      (context?.recentUserUtterances || []).some((u) => inferDomainFromText(u) === 'electricity')) &&
    /^(?:sara[,\s]+)?(?:e\s+se\s+for|com|agora\s+com|muda\s+para)\s+\d+/i.test(lower)
  ) {
    const prevElec = [...(context?.recentUserUtterances || [])]
      .reverse()
      .find((u) => inferDomainFromText(u) === 'electricity');
    reconstructed = prevElec
      ? `Continuando o cálculo anterior (${prevElec}): agora ${cleaned}`
      : cleaned;
  }

  return {
    original,
    cleaned,
    reconstructed,
    wasDistorted: reconstructed.toLowerCase() !== original.toLowerCase(),
    domainHint: effectiveDomain,
    unintelligible: false,
  };
}

/**
 * Deteta se o utilizador (mesmo estando dentro do Builder) está a pedir uma explicação geral / matemática / eletricidade / estudo para a Assistente.
 */
export function isAssistantExplanationIntent(text: string): boolean {
  const repaired = normalizePhoneticVoiceTranscript(text);
  const lower = repaired
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!lower) return false;

  if (extractImageGenRequest(text) || parseImageVoiceCommand(text)) {
    return false;
  }
  if (
    /\b(pdf|slide|slides|powerpoint|pptx|documento|word|docx|excel|xlsx|planilha|curriculo|curriculum|proposta\s+de\s+negocio|relatorio\s+completo|resumo\s+rapido)\b/i.test(
      lower
    ) &&
    /\b(cria|criar|crie|faz|fazer|gera|gerar|gere|prepara|elabora|monta|exporta)\b/i.test(lower)
  ) {
    return false;
  }

  // Se pede alteração explícita no código/site/projeto atual, fica no Builder
  if (
    /\b(no\s+(site|projeto|app|codigo|editor|preview)|adiciona|implementa|cria\s+uma?\s+(pagina|tela|botao|seccao|componente)|corrige\s+(o\s+)?erro)\b/i.test(
      lower
    )
  ) {
    return false;
  }

  return (
    /\b(me\s+explica|explica[-\s]?me|podes\s+explicar|explica\s+(isso|isto|sobre|a\s+materia|matematica|fisica|quimica|biologia|historia|eletricidade|como)|explica\s+de\s+outro\s+jeito)\b/i.test(
      lower
    ) ||
    /^(sara[,\s]+)?(o\s+que\s+e|como\s+funciona|qual\s+e\s+a\s+formula|resolve\s+esta?\s+(equacao|conta|calculo)|calcula\s+(o\s+volume|a\s+area|a\s+potencia|a\s+corrente|a\s+resistencia|a\s+queda|o\s+cabo|o\s+disjuntor)|faz\s+um\s+(teste|quiz|flashcards|resumo|mapa\s+mental))\b/i.test(
      lower
    )
  );
}

/**
 * Deteta se a frase pede criação ou modificação de app/sistema (para nunca ser confundida com comando simples da IDE).
 */
function hasExplicitAppFeatureEdit(lower: string): boolean {
  if (
    /\b(adiciona|acrescenta|implementa|corrige|conserta|estiliza|refatora|coloca|inclui|programa)\b/i.test(
      lower
    ) &&
    !/\b(corrige\s+(o\s+)?erro)\b/i.test(lower)
  ) {
    return true;
  }
  if (
    /\b(cria|criar|faz|fazer|gera|gerar|constroi|construir|desenvolve|desenvolver|monta|montar)\b.*\b(site|sistema|app|aplicativo|aplicacao|jogo|game|loja|ecommerce|dashboard|painel|portal|landing|portfolio|blog|pagina|formulario|grafico|tabela|chat|restaurante|clinica|escola)\b/i.test(
      lower
    )
  ) {
    return true;
  }
  return false;
}

/**
 * REGRA DE OURO DO ESTÚDIO SARA:
 * Só considera comando de ação do Builder se começar com palavra de comando explícita:
 * "SARA, CONSTRUIR ...", "SARA, CRIAR ...", "SARA, CORRIGIR ...", "SARA, FAZ ...".
 * Tudo o resto sem palavra de comando é tratado como CONVERSA normal (nunca altera código).
 */
export function parseBuilderCommandGate(text: string): {
  isExplicitBuilderCommand: boolean;
  kind: 'build' | 'fix' | 'none';
  goalText: string;
} {
  const clean = String(text || '').trim();
  if (!clean) {
    return { isExplicitBuilderCommand: false, kind: 'none', goalText: '' };
  }
  const norm = clean
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  const fixMatch = norm.match(
    /^(?:por\s+favor[,\s]+)?sara[,\s]+(?:corrigir|corrige|corrija|consertar|conserta|reparar|repara|ajustar|ajusta|editar|edita|melhorar|melhora|melhore|aprimorar|aprimora)\b([\s\S]*)$/i
  );
  if (fixMatch) {
    const tail = clean.replace(/^(?:por\s+favor[,\s]+)?sara[,\s]+(?:corrigir|corrige|corrija|consertar|conserta|reparar|repara|ajustar|ajusta|editar|edita|melhorar|melhora|melhore|aprimorar|aprimora)\b[\s,:\-]*/i, '').trim();
    return {
      isExplicitBuilderCommand: true,
      kind: 'fix',
      goalText: tail || clean,
    };
  }

  const buildMatch = norm.match(
    /^(?:por\s+favor[,\s]+)?sara[,\s]+(?:construir|constroi|construa|criar|cria|crie|faz|fazer|gera|gerar)\b([\s\S]*)$/i
  );
  if (buildMatch) {
    const lowerTail = (buildMatch[1] || '').trim().toLowerCase();
    // Comandos de plataforma não são construção de código
    if (/^(?:deploy|push|logout|login)\b/i.test(lowerTail)) {
      return { isExplicitBuilderCommand: false, kind: 'none', goalText: '' };
    }
    const goalText = clean
      .replace(/^(?:por\s+favor[,\s]+)?sara[,\s]+(?:construir|constroi|construa|criar|cria|crie|faz|fazer|gera|gerar)\b[\s,:\-]*/i, '')
      .trim();
    return {
      isExplicitBuilderCommand: true,
      kind: 'build',
      goalText: goalText || clean,
    };
  }

  return { isExplicitBuilderCommand: false, kind: 'none', goalText: '' };
}

/**
 * Deteta pedidos destrutivos ou ambíguos quando já existe código funcional no projeto.
 */
export function detectAmbiguousOrDangerousPrompt(
  prompt: string,
  hasExistingCode: boolean
): { requiresConfirmation: boolean; title: string; question: string } | null {
  const lower = prompt
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  if (!lower || prompt.length > 2500) return null;

  if (/\b(confirmo|autorizo|pode\s+apagar|sim\s+apaga|tenho\s+certeza)\b/i.test(lower)) {
    return null;
  }

  if (
    hasExistingCode &&
    /\b(apaga\s+tudo|apagar\s+tudo|recria\s+do\s+zero|comeca\s+do\s+zero|reseta\s+tudo|remove\s+toda\s+a\s+logica|apaga\s+o\s+codigo|elimina\s+tudo)\b/i.test(
      lower
    )
  ) {
    return {
      requiresConfirmation: true,
      title: 'Confirmar alteração destrutiva',
      question:
        'Já tens código funcional neste projeto. Queres mesmo apagar ou reiniciar a estrutura atual? Diz "Sim, confirmo" ou "Não".',
    };
  }

  return null;
}

function parseLocalizedNumber(raw: string): number {
  return Number(String(raw || '').replace(',', '.'));
}

export function parseVoiceCommand(
  transcript: string,
  context?: VoiceParseContext
): VoiceCommandAction {
  const recon = reconstructDistortedVoiceInput(transcript, context);
  const clean = recon.reconstructed || recon.cleaned || String(transcript || '').trim();
  const lower = clean
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.!?]+$/g, '')
    .trim();

  if (extractImageGenRequest(clean) || parseImageVoiceCommand(clean)) {
    return { type: 'prompt', text: clean };
  }

  if (recon.unintelligible) {
    return {
      type: 'unintelligible_clarify',
      reply: recon.clarifierSpeech || 'Quiseste dizer...? Podes repetir o comando?',
      raw: transcript,
    };
  }

  // Confirmação / cancelamento imediato quando há uma pergunta de segurança pendente
  if (context?.hasPendingConfirm) {
    const cleanWords = lower.replace(/[,.;:]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (
      /^(sara\s+)?(sim|ya|yeah|confirmo|confirmar|autorizo|ok|claro|avanca|manda\s+ver|manda\s+vir|dale|bora|toca\s+a\s+fazer|executa|faz\s+isso|pode\s+ser|e\s+isso|isso\s+mesmo|exato|pode\s+(fazer|ir|enviar|apagar|limpar))(\s+(sim|ya|confirmo|autorizo|sara))*$/i.test(
        cleanWords
      )
    ) {
      return { type: 'confirm_pending', raw: clean };
    }
    if (
      /^(sara\s+)?(nao|nada|deixa|deixa\s+pra\s+la|nao\s+e\s+isso|nao\s+era\s+isso|errado|cancela|cancelar|aborta|abortar|esquece|para|chega|basta|ja\s+chega|deixa\s+estar)(\s+(nao|cancela|cancelar|esquece|sara))*$/i.test(
        cleanWords
      )
    ) {
      return { type: 'cancel_pending', raw: clean };
    }
  }

  if (
    context?.workspaceMode !== 'jarvis' &&
    /^(?:sara[\s,.:!?]+)?(?:cancela|cancelar|aborta|abortar)(?:\s+(?:tudo|isso|construcao|projeto|a\s+etapa))?[\s.!?]*$/i.test(
      lower
    )
  ) {
    return { type: 'cancel_pending', raw: clean };
  }

  // Controlo imediato de Alarme a tocar ("desligar", "adiar 5 minutos") ou pedido explícito de alarme
  if (context?.hasRingingAlarm) {
    if (
      /^(?:sara[,\s]+)?(?:desliga(?:r)?|para(?:r)?|dispensa(?:r)?|silencia(?:r)?|ok\s+desliga|ta\s+bom|chega)(?:\s+(?:o\s+)?(?:alarme|despertador|som))?(?:[,\s]+sara)?$/i.test(
        lower
      )
    ) {
      return { type: 'dismiss_alarm', raw: clean };
    }
    const snoozeShort = lower.match(
      /^(?:sara[,\s]+)?(?:adia(?:r)?|mais|daqui\s+a|espera|soneca)(?:\s+(?:o\s+)?(?:alarme|despertador))?(?:\s+(?:por\s+)?(\d{1,2})\s*(?:min(?:uto)?s?|m))?(?:[,\s]+sara)?$/i
    );
    if (snoozeShort) {
      const mins = snoozeShort[1] ? Math.max(1, Math.min(60, Number(snoozeShort[1]))) : 5;
      return { type: 'snooze_alarm', minutes: mins, raw: clean };
    }
  }

  if (
    /\b(?:desliga(?:r)?|para(?:r)?|dispensa(?:r)?|cancela(?:r)?)\s+(?:o\s+)?(?:alarme|despertador)\b/i.test(
      lower
    )
  ) {
    return { type: 'dismiss_alarm', raw: clean };
  }
  const explicitSnooze = lower.match(
    /\b(?:adia(?:r)?)\s+(?:o\s+)?(?:alarme|despertador)(?:\s+(?:por\s+)?(\d{1,2})\s*(?:min(?:uto)?s?|m))?\b/i
  );
  if (explicitSnooze) {
    const mins = explicitSnooze[1] ? Math.max(1, Math.min(60, Number(explicitSnooze[1]))) : 5;
    return { type: 'snooze_alarm', minutes: mins, raw: clean };
  }

  const parsedAlarm = parseAlarmVoiceCommand(clean);
  if (parsedAlarm) {
    return parsedAlarm;
  }

  // Comandos de Admin e Logout (validados estritamente contra isOwner na camada de aplicação)
  if (
    /^(sara[,\s]+)?(abre|abrir|mostra|mostrar|entra|entrar\s+no)\s+(o\s+|no\s+)?(painel\s+)?admin$/i.test(
      lower
    ) ||
    lower === 'painel admin' ||
    lower === 'admin'
  ) {
    return { type: 'open_admin', raw: clean };
  }
  if (/^(sara[,\s]+)?(terminar\s+sessao|encerrar\s+sessao|faz\s+logout|logout|sair\s+da\s+conta)$/i.test(lower)) {
    return { type: 'logout_session', raw: clean };
  }

  // Modo Chamada / Ocupado (tem prioridade sobre silêncio simples quando menciona chamada/reunião/aula/ocupado)
  if (
    /\b(estou|to|tou|entrei|entrando|vou\s+entrar|fui\s+para|atendendo|atender)\s+(?:n?uma\s+|em\s+|na\s+|no\s+)?(chamada|ligacao|reuniao|aula|videochamada|call)\b/i.test(
      lower
    ) ||
    /\b(estou|to|tou|fico|vou\s+ficar)\s+(ao\s+telefone|ocupad[oa]|numa\s+consulta|em\s+atendimento)\b/i.test(
      lower
    ) ||
    /\b(estou|to|tou)\s+(a\s+falar|falando|conversando|em\s+conversa)\s+com\s+(alguem|uma\s+pessoa)\b/i.test(
      lower
    ) ||
    /\bmodo\s+(chamada|ocupado|reuniao|nao\s+atrapalhe|nao\s+perturbe)\b/i.test(lower) ||
    (/\bnao\s+(me\s+)?atrapalhes?\b/i.test(lower) &&
      /\b(chamada|ligacao|reuniao|aula|ocupad[oa]|alguem|telefone)\b/i.test(lower))
  ) {
    const reason: 'chamada' | 'reuniao' | 'aula' | 'ocupado' = /\breuniao\b/i.test(lower)
      ? 'reuniao'
      : /\baula\b/i.test(lower)
      ? 'aula'
      : /\bocupad[oa]|alguem\b/i.test(lower)
      ? 'ocupado'
      : 'chamada';
    return { type: 'enter_call_mode', reason, raw: clean };
  }

  // "Sara, para tudo" = Para a voz + Para música / vídeo / leitura (fica tudo em pausa)
  if (
    /^(?:sara[,\s]+)?(?:para|pare|stop|encerra|corta)\s+tudo(?:\s+agora)?$/i.test(lower) ||
    /\bpara\s+tudo\b/i.test(lower)
  ) {
    return { type: 'stop_all_and_pause', raw: clean };
  }

  // Interrupção imediata ("SARA para", "SARA cala", "SARA espera", "SARA ouve", "SARA para de falar")
  const quickInterrupt = parseInterruptionIntent(clean, saraEstaAFalar, currentUtteranceNormalized);
  if (quickInterrupt) {
    return quickInterrupt;
  }

  // Silêncio persistente explícito ("modo silêncio", "fica calada", "não fales mais")
  if (isSilenceCommandPhrase(lower, saraEstaAFalar, currentUtteranceNormalized)) {
    return { type: 'silence_sara', raw: clean };
  }

  // "Sara, pausa / pausa a construção / pausa o projeto / para aí" = Pausa o que está a fazer mas continua a ouvir
  if (
    /^(?:sara[,\s]+)?(?:pausa|pausar)(?:\s+(?:a\s+construcao|o\s+projeto|a\s+criacao|a\s+explicacao|a\s+fala|tudo|isso|agora))?$/i.test(lower) ||
    /^(?:sara[,\s]+)?(?:para\s+ai|espera\s+ai|pausa\s+ai)$/i.test(lower) ||
    /\b(?:pausa|pausar)\s+(?:a\s+construcao|o\s+projeto|a\s+criacao|a\s+explicacao|a\s+fala)\b/i.test(lower)
  ) {
    return { type: 'pause_current_activity', raw: clean };
  }

  // "Sara, continua / pode continuar / continua a construção / retoma o projeto"
  if (
    (context?.isStudioPaused ||
      hasPausedSaraSpeech() ||
      readingPaused ||
      /\b(?:construcao|projeto|criacao|explicacao)\b/i.test(lower) ||
      !context?.hasActiveMedia) &&
    (/^(?:sara[,\s]+)?(?:(?:pode|podes)\s+)?(?:continuar|continua|retoma|retomar|prossegue|segue)(?:\s+(?:a\s+construcao|o\s+projeto|a\s+criacao|a\s+explicacao|agora|de\s+onde\s+paraste|daqui))?$/i.test(
      lower
    ) ||
      /\b(?:continua|retoma|retomar)\s+(?:a\s+construcao|o\s+projeto|a\s+criacao|a\s+explicacao)\b/i.test(lower))
  ) {
    return { type: 'resume_project_build', raw: clean };
  }

  // Voltar a falar / Sair do Modo Silêncio ou Modo Chamada (só quando o utilizador chamar explicitamente)
  if (
    /^(?:(?:ok|oky|okay|pronto|ei|olha|entao)[,\s]+)*(?:sara[,\s]+)?(?:podes\s+falar(?:\s+agora)?|pode\s+falar(?:\s+agora)?|ja\s+podes\s+falar|ja\s+pode\s+falar|volta\s+a\s+falar|reativa\s+a\s+voz|ativa\s+a\s+voz|liga\s+a\s+voz|fala(?:\s+agora|\s+comigo)?|ja\s+estou\s+aqui|voltei|estou\s+de\s+volta|to\s+de\s+volta|tou\s+de\s+volta|ja\s+voltei|ja\s+acabei(?:\s+(?:a\s+|o\s+)?(?:chamada|ligacao|reuniao|aula))?|acabei(?:\s+(?:a\s+|o\s+)?(?:chamada|ligacao|reuniao|aula))|terminei(?:\s+(?:a\s+|o\s+)?(?:chamada|ligacao|reuniao|aula))?|ja\s+terminei(?:\s+(?:a\s+|o\s+)?(?:chamada|ligacao|reuniao|aula))?|desliguei(?:\s+a\s+chamada)?|sai\s+da\s+(?:chamada|reuniao|aula)|estou\s+livre|to\s+livre|tou\s+livre|ja\s+estou\s+livre|podes\s+voltar|pode\s+voltar)(?:[,\s]+sara)?$/i.test(
      lower
    ) ||
    ((context?.isSilenced || context?.isCallMode) &&
      (/^(?:(?:ok|oky|okay)[,\s]+)*(?:sara[,\s]+)?(?:volta|estou\s+aqui)(?:[,\s]+sara)?$/i.test(
        lower
      ) ||
        /\b(?:sara[,\s]+voltei|voltei[,\s]+sara|sara[,\s]+ja\s+acabei|sara[,\s]+podes\s+falar|sara[,\s]+estou\s+livre|sara[,\s]+volta|sara[,\s]+fala|fala[,\s]+sara)\b/i.test(
          lower
        ))) ||
    lower.includes('sara, fala') ||
    lower.includes('sara fala')
  ) {
    return { type: 'unsilence_sara', raw: clean };
  }

  // Ajuste de velocidade da voz e pedidos de clareza ("mais devagar", "repete", "explica de outro jeito")
  if (lower.includes('fala mais rapido') || lower.includes('mais rapido') || lower.includes('acelera a voz')) {
    return { type: 'voice_speed', direction: 'faster', raw: clean };
  }
  if (lower.includes('fala devagar') || lower.includes('fala mais devagar') || lower.includes('mais devagar')) {
    return { type: 'voice_speed', direction: 'slower', raw: clean };
  }
  if (lower.includes('velocidade normal')) {
    return { type: 'voice_speed', direction: 'normal', raw: clean };
  }

  // Níveis de voz
  if (lower.includes('le tudo') || lower.includes('ler tudo') || lower.includes('modo completo')) {
    return { type: 'voice_level', level: 'full', raw: clean };
  }
  if (lower.includes('explica mais') || lower === 'sara, explica' || lower === 'sara explica') {
    return { type: 'voice_level', level: 'medium', raw: clean };
  }
  if (lower.includes('modo curto') || lower.includes('so o resumo')) {
    return { type: 'voice_level', level: 'short', raw: clean };
  }

  // Microfone desligar / ligar (apenas pedidos explícitos de desligar microfone; "SARA para" nunca desliga o microfone)
  if (
    /^(?:sara[,\s]+)?(?:para\s+de\s+ouvir|para\s+de\s+escutar|para\s+microfone)$/i.test(lower) ||
    lower.includes('para de ouvir') ||
    lower.includes('para de escutar') ||
    lower.includes('desliga o microfone') ||
    lower.includes('desligar microfone') ||
    lower.includes('desligar o microfone') ||
    lower.includes('desativa o microfone')
  ) {
    return { type: 'stop_listening' };
  }
  if (
    /\bliga o microfone\b/.test(lower) ||
    /\bligar (o )?microfone\b/.test(lower) ||
    /\bativa o microfone\b/.test(lower) ||
    /\bativar (o )?microfone\b/.test(lower)
  ) {
    return { type: 'start_listening' };
  }

  // Mostrar o progresso visual do que está a ser construído no Builder
  if (
    /\b(mostra|mostrar|exibe|ver|abre)\s+(o\s+que\s+estas\s+a\s+fazer|o\s+trabalho|a\s+construcao|o\s+progresso)\s+(no\s+|do\s+)?builder\b/.test(
      lower
    ) ||
    /\bmostra\s+o\s+que\s+(estas|ta|tas)\s+a\s+fazer\s+no\s+builder\b/.test(lower)
  ) {
    return { type: 'show_builder_progress', raw: clean };
  }

  // Troca de Modo Principal: Assistente JARVIS <-> Builder
  if (
    /\b(abre|abrir|vai\s+para|muda\s+para|passa\s+para|entra\s+no|ativa|ativar|quero)\s+(o\s+)?(modo\s+)?(builder|construtor)\b/.test(
      lower
    ) ||
    /^(sara[,\s]+)?(modo\s+)?builder$/.test(lower)
  ) {
    return { type: 'open_builder_mode', raw: clean };
  }

  if (
    /\b(volta\s+para|volta\s+ao|abre|abrir|vai\s+para|muda\s+para|passa\s+para|ativa|ativar|quero)\s+(o\s+)?(modo\s+)?(assistente|jarvis|modo\s+normal)\b/.test(
      lower
    ) ||
    /\b(sai\s+do|sair\s+do|fecha\s+o)\s+builder\b/.test(lower) ||
    /^(sara[,\s]+)?(modo\s+)?(assistente|jarvis)$/.test(lower)
  ) {
    return { type: 'open_jarvis_mode', raw: clean };
  }

  if (
    /\b(desativa|desativar|sai\s+do|sair\s+do|fecha\s+o|desliga)\s+(o\s+)?(modo\s+)?foco\b/.test(
      lower
    )
  ) {
    return { type: 'focus_mode_off', raw: clean };
  }

  if (/\b(ativa|ativar|liga|ligar|entra\s+no|quero\s+o)\s+(o\s+)?(modo\s+)?foco\b|^modo\s+foco$/.test(lower)) {
    return { type: 'focus_mode_on', raw: clean };
  }

  // Controlo avançado de Música (baralhar, loop, curtir, identificar, próxima, anterior, mudo, volume)
  if (
    /\b(baralha|mistura|shuffle|modo\s+aleatorio|aleatorio)\b/.test(lower) &&
    (context?.hasActiveMedia || context?.lastTopic === 'music' || /\b(musica|som|playlist|faixa)\b/.test(lower))
  ) {
    return { type: 'shuffle_music', raw: clean };
  }

  if (
    (/\b(loop|em\s+loop|toca\s+outra\s+vez|repete\s+a\s+musica|repetir\s+musica)\b/.test(lower) ||
      ((context?.hasActiveMedia || context?.lastTopic === 'music') &&
        /^(sara[,\s]+)?(loop|repete|outra\s+vez|de\s+novo)$/i.test(lower)))
  ) {
    return { type: 'loop_music', raw: clean };
  }

  if (
    /\b(gostei\s+dessa|gostei\s+desta|curti|guarda\s+essa|guarda\s+esta|guarda\s+nos\s+favoritos|guarda\s+nas\s+favoritas|mete\s+nas\s+gostadas|favorita\s+essa|adiciona\s+aos\s+favoritos)\b/.test(
      lower
    )
  ) {
    return { type: 'like_music', raw: clean };
  }

  if (
    /\b(que\s+musica\s+e\s+essa|qual\s+e\s+essa\s+musica|quem\s+canta\s+isso|quem\s+canta|qual\s+e\s+o\s+nome\s+da\s+musica|que\s+som\s+e\s+esse)\b/.test(
      lower
    )
  ) {
    return { type: 'identify_music', raw: clean };
  }

  if (
    /\b(mete\s+no\s+mudo|tira\s+o\s+som|sem\s+som|silencia\s+o\s+som|silenciar|muta)\b|^mudo$/.test(lower)
  ) {
    return { type: 'mute_music', raw: clean };
  }

  // Adiantar / Voltar tempo na reprodução local (ex: "adianta", "adianta 1 minuto", "volta 10 segundos")
  const seekForwardMatch = lower.match(
    /^(?:sara[,\s]+)?(?:adianta|avanca|pula\s+para\s+frente)(?:\s+(\d+)\s*(min(?:uto)?s?|seg(?:undo)?s?|m|s))?$/i
  );
  if (seekForwardMatch) {
    const val = seekForwardMatch[1] ? Number(seekForwardMatch[1]) : 0;
    const unit = (seekForwardMatch[2] || '').toLowerCase();
    let seconds = context?.activeLocalKind === 'video' ? 60 : 10;
    if (val > 0) {
      seconds = unit.startsWith('m') ? val * 60 : val;
    }
    return { type: 'media_seek', seconds, raw: clean };
  }

  const seekBackwardMatch = lower.match(
    /^(?:sara[,\s]+)?(?:volta|recua|atrasa)\s+(\d+)\s*(min(?:uto)?s?|seg(?:undo)?s?|m|s)$/i
  );
  if (seekBackwardMatch) {
    const val = Number(seekBackwardMatch[1]) || 10;
    const unit = (seekBackwardMatch[2] || '').toLowerCase();
    const seconds = -(unit.startsWith('m') ? val * 60 : val);
    return { type: 'media_seek', seconds, raw: clean };
  }
  if (/^(?:sara[,\s]+)?(?:recua|atrasa|volta\s+um\s+pouco)$/i.test(lower)) {
    return { type: 'media_seek', seconds: -10, raw: clean };
  }

  // Tela cheia / Sair da tela cheia para leitor/galeria JARVIS
  if (
    context?.workspaceMode === 'jarvis' &&
    /^(?:sara[,\s]+)?(sai|sair|fecha|fechar|minimiza|reduz)\s+(?:da\s+|a\s+)?(tela\s+cheia|ecra\s+inteiro)$/i.test(
      lower
    )
  ) {
    return { type: 'media_fullscreen', enabled: false, raw: clean };
  }
  if (
    context?.workspaceMode === 'jarvis' &&
    /^(?:sara[,\s]+)?(?:abre\s+|poe\s+|mete\s+|entra\s+em\s+)?(tela\s+cheia|ecra\s+inteiro)$/i.test(
      lower
    )
  ) {
    return { type: 'media_fullscreen', enabled: true, raw: clean };
  }

  if (
    /\b(proxima|seguinte|passa\s+a\s+musica|pula\s+a\s+musica|proxima\s+musica|proximo\s+video|manda\s+outra|outra\s+musica)\b/.test(
      lower
    ) ||
    ((context?.hasActiveMedia || context?.activeLocalKind === 'image' || context?.lastTopic === 'music') &&
      /^(sara[,\s]+)?(passa|pula|saltar|salta|outra|proxima|proximo|seguinte|next|muda)$/i.test(lower))
  ) {
    return { type: 'next_music', raw: clean };
  }

  if (
    /\b(musica\s+anterior|video\s+anterior|foto\s+anterior|volta\s+a\s+musica|a\s+de\s+tras|anterior)\b/.test(
      lower
    ) ||
    ((context?.hasActiveMedia || context?.activeLocalKind === 'image' || context?.lastTopic === 'music') &&
      /^(sara[,\s]+)?(volta|a\s+de\s+tras|anterior|volta\s+atras)$/i.test(lower))
  ) {
    return { type: 'prev_music', raw: clean };
  }

  // Repetir última resposta ou pedido de clarificação ("não percebi", "não ouvi", "repete", "fala de novo")
  if (
    /^(?:(?:ei|olha|epa|desculpa)[,\s]+)*(?:sara[,\s]+)?(?:repete(?:\s+(?:la|isso|por\s+favor))?|podes\s+repetir|pode\s+repetir|diz\s+(?:outra\s+vez|de\s+novo)|o\s+que\s+disseste|o\s+que\s+e\s+que\s+disseste|fala\s+(?:de\s+novo|outra\s+vez)|nao\s+percebi(?:\s+bem)?|nao\s+ouvi(?:\s+bem)?|nao\s+entendi(?:\s+bem)?|como\s+assim|como|o\s+que|ha)(?:[,\s]+sara)?$/i.test(
      lower
    ) ||
    /\b(?:fala\s+de\s+novo|repete\s+la|repete\s+isso|nao\s+percebi|nao\s+ouvi|diz\s+outra\s+vez|podes\s+repetir)\b/i.test(
      lower
    )
  ) {
    return { type: 'repeat_sara', raw: clean };
  }
  if (/\bexplica\s+(de\s+outro\s+jeito|mais\s+simples|outra\s+vez)\b/.test(lower)) {
    return { type: 'prompt', text: 'Explica o ponto anterior de outro jeito mais simples e com um exemplo prático.' };
  }

  // [SISTEMA] Leitura em voz alta (pausar e retomar do ponto exato mesmo noutras abas/modos)
  if (
    /\b(pausa|pausar|para|parar)\s+(a\s+)?leitura\b/.test(lower) ||
    (context?.hasActiveReading &&
      !context?.isReadingPaused &&
      /^(sara[,\s]+)?(pausa|pausar|para|espera)$/i.test(lower))
  ) {
    return { type: 'pause_reading', raw: clean };
  }

  if (
    /\b(continua|retoma|retomar|segue)\s+(a\s+)?leitura\b/.test(lower) ||
    (context?.hasActiveReading &&
      context?.isReadingPaused &&
      /^(sara[,\s]+)?(continua|retoma|retomar|prossegue|segue)$/i.test(lower))
  ) {
    return { type: 'resume_reading', raw: clean };
  }

  if (/\b(para\s+de\s+ler|fecha\s+(a\s+)?leitura|encerra\s+(a\s+)?leitura)\b/.test(lower)) {
    return { type: 'stop_reading', raw: clean };
  }

  // [SISTEMA] Controlo de mídia YouTube & Palco (pausa/stop/tocar/volume)
  if (
    /^(sara[,\s]+)?(pausa|pausar|pause|para|stop)(\s+(a|o)\s+(musica|som|audio|video|player))?$/i.test(
      lower
    ) ||
    /\b(pausa|pausar|para|stop)\s+(a\s+musica|o\s+video|o\s+som|o\s+player|esta\s+musica)\b/.test(lower)
  ) {
    if (context?.hasActiveMedia || /\b(musica|video|som|player)\b/.test(lower)) {
      return { type: 'pause_music', raw: clean };
    }
  }

  if (
    /\b(fecha|fechar|para\s+e\s+fecha|tira|remove|encerra)\s+(a\s+musica|o\s+video|o\s+player|o\s+som)\b/.test(
      lower
    )
  ) {
    return { type: 'close_music', raw: clean };
  }

  if (
    /\b(aumenta|aumentar|sobe|subir|mais\s+alto|ergue|maningue\s+alto)\s+(o\s+)?(volume|som)\b|^volume\s*(\+|mais|alto)$/.test(
      lower
    ) ||
    /^(sara[,\s]+)?(aumenta|sobe|mais\s+alto)(\s+o\s+som|\s+isso)?$/i.test(lower)
  ) {
    return { type: 'volume_up', raw: clean };
  }

  if (
    /\b(diminui|diminuir|baixa|baixar|desce|descer|reduz|reduzir|mais\s+baixo)\s+(o\s+)?(volume|som)\b|^volume\s*(-|menos|baixo)$/.test(
      lower
    ) ||
    /^(sara[,\s]+)?(diminui|baixa|desce|mais\s+baixo)(\s+o\s+som|\s+isso)?$/i.test(lower)
  ) {
    return { type: 'volume_down', raw: clean };
  }

  if (
    context?.hasActiveMedia &&
    (/^(sara[,\s]+)?(continua|retoma|retomar|toca|play|despausa)(\s+(a\s+musica|o\s+video|o\s+som))?$/i.test(
      lower
    ) ||
      /\b(continua|retoma)\s+(a\s+musica|o\s+video|essa\s+musica)\b/.test(lower))
  ) {
    return { type: 'resume_music', raw: clean };
  }

  // =========================================================================
  // ACESSO TOTAL LOCAL + INTERNET (Diferenciação espontânea sem frase exata)
  // =========================================================================
  // 1. Alternância explícita de fonte ("volta para a internet" vs "volta para as minhas", ou resposta direta à ambiguidade)
  if (
    /^(?:sara[,\s]+)?(?:da\s+|na\s+|a\s+)?internet$/i.test(lower) ||
    /\b(volta|voltar|muda|mudar|passa|passar|vai|ir)\s+(para\s+)?(a\s+|o\s+)?internet\b|\btoca\s+(da|na)\s+internet\b|\bmodo\s+internet\b/i.test(
      lower
    )
  ) {
    return { type: 'switch_media_source', source: 'internet', raw: clean };
  }
  if (
    /^(?:sara[,\s]+)?(?:do\s+|no\s+|das\s+|dos\s+)?(?:local|meu|minha|meus|minhas)$/i.test(lower) ||
    /\b(volta|voltar|muda|mudar|passa|passar|vai|ir)\s+(para\s+)?((as\s+)?minhas|(os\s+)?meus|(o\s+)?local|armazenamento\s+local)\b|\btoca\s+das\s+minhas\b|\bmodo\s+local\b/i.test(
      lower
    )
  ) {
    return { type: 'switch_media_source', source: 'local', raw: clean };
  }

  // 2. Filtros rápidos por voz da biblioteca local
  if (
    /\b(mostra|ver|lista|abre)\s+todos\s+(os\s+)?(meus\s+)?(ficheiros|arquivos|locais)\b/i.test(
      lower
    )
  ) {
    return { type: 'filter_local_library', filter: 'all', raw: clean };
  }
  if (/\b(abre|mostra|ver|lista)\s+(os\s+|as\s+)?(meus\s+|minhas\s+)?recentes\b|^recentes$/i.test(lower)) {
    return { type: 'filter_local_library', filter: 'recents', raw: clean };
  }
  if (/\b(abre|mostra|ver|lista)\s+(os\s+|as\s+)?(meus\s+|minhas\s+)?favorit(os|as)\b|^favorit(os|as)$/i.test(lower)) {
    return { type: 'filter_local_library', filter: 'favorites', raw: clean };
  }
  if (/\b(mostra|ver|lista|abre)\s+(so\s+)?(os\s+|as\s+)?(meus\s+|minhas\s+)?pdfs?\b/i.test(lower)) {
    return { type: 'filter_local_library', filter: 'pdfs', raw: clean };
  }
  if (/\b(mostra|ver|lista|abre)\s+so\s+(os\s+)?(meus\s+)?videos\b/i.test(lower)) {
    return { type: 'filter_local_library', filter: 'videos', raw: clean };
  }
  const onlyMusicFilter = lower.match(
    /\b(?:mostra|lista|ver|filtra)\s+so\s+(?:as\s+)?(?:minhas\s+)?musicas?(?:\s+de\s+(.+))?$/i
  );
  if (onlyMusicFilter) {
    return {
      type: 'filter_local_library',
      filter: 'music',
      query: onlyMusicFilter[1]?.trim(),
      raw: clean,
    };
  }

  // 3. Documentos locais & Procura de ficheiros no dispositivo
  const searchLocalMatch = lower.match(
    /^(?:sara[,\s]+)?(?:procura|busca|encontra|acha)\s+(?:o\s+|a\s+)?(?:ficheiro|arquivo|documento|pasta|foto|video|musica)\s+(?:com\s+|chamado\s+|sobre\s+|de\s+)?(.+)$/i
  );
  if (searchLocalMatch) {
    return {
      type: 'open_local_document',
      docCategory: 'any',
      query: searchLocalMatch[1].trim(),
      raw: clean,
    };
  }

  const hasLocalOwnershipCue =
    /\b(meu|minha|meus|minhas|local|locais|do\s+meu\s+pc|no\s+meu\s+pc|do\s+pc|do\s+meu\s+telemovel|no\s+telemovel|do\s+celular|no\s+celular|do\s+dispositivo|offline|daqui|guardado|guardada|guardados|guardadas|da\s+minha\s+pasta)\b/i.test(
      lower
    );

  // Fotos / Imagens locais (ex: "mostra as minhas fotos", "mostra fotos de 2025", "mostra fotos da pasta viagens")
  const photosMatch = lower.match(
    /\b(?:mostra|abre|ver|exibe)\s+(?:as\s+|os\s+)?(?:minhas\s+)?(?:fotos|imagens)(?:\s+(?:de|da|do)\s+(.+))?$/i
  );
  if (photosMatch && (hasLocalOwnershipCue || photosMatch[1] || /\bfotos\b/i.test(lower))) {
    return {
      type: 'play_local_media',
      kind: 'image',
      folderOrDate: photosMatch[1]?.trim(),
      raw: clean,
    };
  }

  // Documentos locais explícitos ou com pista de propriedade ("abre o meu relatório", "abre o trabalho", "abre o último documento")
  if (
    /\b(abre|abrir|mostra|ver|le)\s+(o\s+|a\s+)?(ultimo\s+documento|trabalho)\b/i.test(lower) ||
    (hasLocalOwnershipCue &&
      /\b(documento|relatorio|apresentacao|tabela|planilha|pdf|word|excel|powerpoint|ficheiro|arquivo)\b/i.test(
        lower
      ))
  ) {
    let docCategory: 'pdf' | 'word' | 'ppt' | 'excel' | 'recent' | 'any' = 'any';
    if (/\bultimo\s+documento\b/.test(lower)) docCategory = 'recent';
    else if (/\bpdf\b/.test(lower)) docCategory = 'pdf';
    else if (/\b(word|docx?)\b/.test(lower)) docCategory = 'word';
    else if (/\b(apresentacao|slides|powerpoint|pptx?)\b/.test(lower)) docCategory = 'ppt';
    else if (/\b(tabela|planilha|excel|xlsx?|csv)\b/.test(lower)) docCategory = 'excel';

    let query = lower
      .replace(/^(?:sara[,\s]+)?(?:abre|abrir|mostra|ver|le)\s+(?:o\s+|a\s+|os\s+|as\s+)?/i, '')
      .replace(/\b(aquele|aquela|meu|minha|meus|minhas|do\s+meu\s+pc|do\s+pc|do\s+meu\s+telemovel|do\s+celular|local|offline|daqui|guardado|guardada|ultimo\s+documento)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (/\b(documento|ficheiro|arquivo|pdf|word|excel|powerpoint)\b/i.test(query) && query.split(' ').length <= 1) {
      query = '';
    }

    return {
      type: 'open_local_document',
      docCategory,
      query: query || undefined,
      raw: clean,
    };
  }

  // 4. Música / Áudio / Vídeo / Filme local (somente quando há pista local OU preferência ativa em modo local!)
  if (
    (hasLocalOwnershipCue || (context?.preferredMediaSource === 'local' && !/\binternet|youtube\b/i.test(lower))) &&
    /\b(toca|tocar|mete|poe|por|bota|solta|abre|abrir|reproduz|ouvir|mostra|ver)\b/i.test(lower) &&
    !hasExplicitAppFeatureEdit(lower) &&
    !/\b(painel|editor|builder|projeto|site|app|jogo|loja|agenda|tarefas|sistema|voz|admin|perfil|conta|configuracoes|modulo)\b/i.test(
      lower
    )
  ) {
    let kind: 'music' | 'video' | 'image' | 'audio' | 'any' = 'any';
    if (/\b(video|filme|clip|serie)\b/i.test(lower)) kind = 'video';
    else if (/\b(gravacao|gravacoes|audio|nota\s+de\s+voz)\b/i.test(lower)) kind = 'audio';
    else if (/\b(foto|fotos|imagem|imagens)\b/i.test(lower)) kind = 'image';
    else if (/\b(musica|musicas|som|sons|faixa|cancao|aquela\s+minha|uma\s+minha)\b/i.test(lower)) kind = 'music';

    const cleanedQuery = lower
      .replace(
        /^(?:sara[,\s]+)?(?:toca|tocar|mete|poe|por|bota|solta|abre|abrir|reproduz|ouvir|mostra|ver)\s+/i,
        ''
      )
      .replace(
        /\b(uma|um|a|o|as|os|aquela|aquele|minha|meu|minhas|meus|ai|agora|por\s+favor|do\s+meu\s+pc|no\s+meu\s+pc|do\s+pc|do\s+meu\s+telemovel|no\s+telemovel|do\s+celular|no\s+celular|do\s+dispositivo|offline|local|locais|daqui|guardado|guardada|da|do|de|musica|musicas|som|video|filme|audio|gravacao|ficheiro|arquivo)\b/gi,
        ''
      )
      .replace(/\s+/g, ' ')
      .trim();

    if (
      kind !== 'any' ||
      /\bficheiro|arquivo|pasta\b/i.test(lower) ||
      (hasLocalOwnershipCue && /\b(toca|tocar|mete|poe|por|bota|solta|reproduz|ouvir)\b/i.test(lower)) ||
      context?.preferredMediaSource === 'local'
    ) {
      return {
        type: 'play_local_media',
        kind:
          kind === 'any' && /\b(toca|tocar|mete|poe|por|bota|solta|ouvir)\b/i.test(lower)
            ? 'music'
            : kind,
        query: cleanedQuery || undefined,
        raw: clean,
      };
    }
  }

  // 5. Ambiguidade real quando não diz se é local nem internet nem um artista/género concreto
  if (
    !hasLocalOwnershipCue &&
    !context?.hasActiveMedia &&
    !context?.preferredMediaSource &&
    /^(?:sara[,\s]+)?(?:toca|mete|poe|abre)\s+(?:aquela|aquela\s+musica|aquele\s+video|esse\s+som)$/i.test(
      lower
    )
  ) {
    return {
      type: 'ask_media_source_ambiguity',
      kind: /\bvideo\b/i.test(lower) ? 'video' : 'music',
      raw: clean,
    };
  }

  // Casa / Luz / Aparelhos / Cenas (execução espontânea com feedback visual no palco)
  const sceneMatch = lower.match(/\bmodo\s+(noite|estudo|festa|dormir|relax)\b/i);
  if (sceneMatch && !/\bmodo\s+(manual|automatico|foco|builder|assistente|curto|completo|convidado)\b/i.test(lower)) {
    const sc = sceneMatch[1].toLowerCase();
    const sceneReplies: Record<string, string> = {
      noite: 'Boa, modo noite ligado — luzes suaves e som relaxado.',
      estudo: 'Modo estudo ativado! Tudo pronto para foco total.',
      festa: 'Bora! Modo festa ligado — som em alta e ambiente pronto.',
      dormir: 'Modo dormir ativo — luzes desligadas e silêncio tranquilo.',
      relax: 'Modo relax ligado. Podes descansar à vontade.',
    };
    return {
      type: 'smart_home_control',
      device: 'modo',
      state: 'scene',
      sceneName: sc,
      reply: sceneReplies[sc] || `Modo ${sc} ativado.`,
      raw: clean,
    };
  }

  const homeDeviceMatch = lower.match(
    /\b(liga|ligar|acende|acender|abre|abrir|destranca|destrancar|desliga|desligar|apaga|apagar|fecha|fechar|tranca|trancar)\s+(?:a|o|as|os)?\s*(luz|luzes|ventoinha|ventilador|ar\s+condicionado|ar|porta|tomada)(?:\s+(?:(?:da|do|de|na|no|em)\s+)?([a-z0-9\s]+))?/i
  );
  if (homeDeviceMatch && !/\b(painel|editor|builder|microfone|projeto|musica|player)\b/i.test(lower)) {
    const verb = homeDeviceMatch[1].toLowerCase();
    const rawDev = homeDeviceMatch[2].toLowerCase();
    const room = homeDeviceMatch[3]?.trim();
    const isOn = /^(liga|ligar|acende|acender|abre|abrir|destranca|destrancar)$/.test(verb);
    const dev: 'luz' | 'ventoinha' | 'ac' | 'porta' | 'tomada' = rawDev.startsWith('luz')
      ? 'luz'
      : rawDev.startsWith('vent')
      ? 'ventoinha'
      : rawDev.startsWith('ar')
      ? 'ac'
      : rawDev.startsWith('porta')
      ? 'porta'
      : 'tomada';
    const roomLabel = room ? ` da ${room}` : '';
    const reply =
      dev === 'porta'
        ? isOn
          ? `Feito, abri e destranquei a porta${roomLabel}.`
          : `Trancado! Fechei a porta${roomLabel}.`
        : dev === 'luz'
        ? isOn
          ? `Feito, luz${roomLabel} ligada.`
          : `Luz${roomLabel} desligada.`
        : dev === 'ventoinha'
        ? isOn
          ? `Boa, ventoinha${roomLabel} a rodar.`
          : `Ventoinha${roomLabel} desligada.`
        : dev === 'ac'
        ? isOn
          ? `Ar condicionado${roomLabel} ligado.`
          : `Ar condicionado${roomLabel} desligado.`
        : isOn
        ? `Tomada${roomLabel} ligada.`
        : `Tomada${roomLabel} desligada.`;
    return {
      type: 'smart_home_control',
      device: dev,
      state: isOn ? 'on' : 'off',
      room,
      reply,
      raw: clean,
    };
  }

  // Cálculo elétrico rápido / frases distorcidas ("sara calcu 220 10" -> calcula potência P = V*I e R = V/I passo a passo!)
  const elecShortcut = lower.match(
    /^(?:sara[,\s]+)?(?:calcula(?:\s+(?:a\s+)?(?:potencia|ohm|corrente|resistencia|energia))?|conta|quanto\s+da|lei\s+de\s+ohm)\s+(?:potencia\s+e\s+resistencia\s+eletrica\s+para\s+)?(\d+(?:[.,]\d+)?)\s*(v|volts?|a|amp(?:eres?)?|w|watts?|ohms?)?\s*(?:e|por|com|x|\*|\/)?\s*(\d+(?:[.,]\d+)?)\s*(v|volts?|a|amp(?:eres?)?|w|watts?|ohms?)?(?:\s+passo\s+a\s+passo)?$/i
  );
  if (elecShortcut && !hasExplicitAppFeatureEdit(lower)) {
    const n1 = parseLocalizedNumber(elecShortcut[1]);
    const u1 = (elecShortcut[2] || '').toLowerCase();
    const n2 = parseLocalizedNumber(elecShortcut[3]);
    const u2 = (elecShortcut[4] || '').toLowerCase();
    if (Number.isFinite(n1) && Number.isFinite(n2) && n1 > 0 && n2 > 0) {
      let voltage: number | undefined;
      let current: number | undefined;
      let resistance: number | undefined;
      let power: number | undefined;

      if (u1.startsWith('w') || u2.startsWith('w')) {
        power = u1.startsWith('w') ? n1 : n2;
        voltage = u1.startsWith('w') ? n2 : n1;
      } else if (u1.startsWith('o') || u2.startsWith('o')) {
        resistance = u1.startsWith('o') ? n1 : n2;
        voltage = u1.startsWith('o') ? n2 : n1;
      } else if (u1.startsWith('a') && u2.startsWith('v')) {
        current = n1;
        voltage = n2;
      } else {
        // Default: V and A (ex: 220V e 10A)
        voltage = n1;
        current = n2;
      }

      return {
        type: 'electric_calc',
        voltage,
        current,
        resistance,
        power,
        reconstructed: clean,
        raw: transcript,
      };
    }
  }

  // [SISTEMA:ABRIR_EDITOR / SISTEMA] Comandos universais da plataforma (mesmo estando no Modo Assistente!)
  if (
    !hasExplicitAppFeatureEdit(lower) &&
    !/\b(no\s+site|na\s+pagina|no\s+app|no\s+projeto)\b/.test(lower)
  ) {
    if (
      /\b(abre|abrir|vai\s+para|entra\s+no|mostra)\s+(o\s+)?(editor|codigo)\s+(em\s+)?(tela\s+cheia|ecra\s+inteiro|grande)\b/.test(
        lower
      )
    ) {
      return { type: 'open_editor_fullscreen' };
    }
    if (
      /^(sara[,\s]+)?(abre|abrir|abres|vai\s+para|entra\s+no|muda\s+para|passa\s+para|mostra|quero\s+abrir)\s+(o\s+)?(editor|codigo)(\s+do\s+sistema)?$/i.test(
        lower
      )
    ) {
      return { type: 'open_editor' };
    }
    if (/^(sara[,\s]+)?(abre|abrir|mostra|ver)\s+(os\s+)?projetos$/i.test(lower)) {
      return { type: 'open_projects' };
    }
    if (/^(sara[,\s]+)?(salva|salvar|guarda|guardar)\s+(o\s+)?projeto$/i.test(lower)) {
      return { type: 'save_project' };
    }
  }

  // Abrir ou fechar o Menu Deslizante [☰ PAINEL]
  if (
    /^(sara[,\s]+)?(abre|abrir|abres|mostra|mostrar|exibe|ver)\s+(o\s+)?(painel|menu)(\s+(lateral|de\s+modulos|jarvis))?$/i.test(
      lower
    ) ||
    lower === 'painel' ||
    lower === 'menu'
  ) {
    return { type: 'open_panel', raw: clean };
  }

  if (
    /^(sara[,\s]+)?(fecha|fechar|esconde|esconder|oculta|ocultar)\s+(o\s+)?(painel|menu)(\s+(lateral|de\s+modulos|jarvis))?$/i.test(
      lower
    )
  ) {
    return { type: 'close_panel', raw: clean };
  }

  // Módulos do Painel JARVIS acessíveis por voz em QUALQUER modo (Assistente ou Builder)
  if (!hasExplicitAppFeatureEdit(lower)) {
    if (
      /\b(?:abre|abrir|mostra|vai\s+para|muda\s+para|entra\s+em|ver)\s+(?:o\s+painel|a\s+aba|o\s+modulo|a\s+seccao)\s+(?:de\s+|da\s+)?musica(s)?\b|^(?:sara[,\s]+)?(?:abre|abrir|mostra)\s+(?:a\s+|o\s+|os\s+)?musica(s)?$|^musica$/.test(
        lower
      ) &&
      !/\byoutube\b/i.test(lower)
    ) {
      return { type: 'open_jarvis_module', moduleTab: 'musica', raw: clean };
    }
    if (/\b(abre|abrir|mostra|vai\s+para|muda\s+para|ver)\s+(a\s+|o\s+)?(agenda|alarmes?)\b|^agenda$/.test(lower)) {
      return { type: 'open_jarvis_module', moduleTab: 'agenda', raw: clean };
    }
    if (/\b(abre|abrir|mostra|vai\s+para|muda\s+para|ver)\s+(os\s+|o\s+)?(documentos?|docs?)\b|^documentos$|^docs$/.test(lower)) {
      return { type: 'open_jarvis_module', moduleTab: 'documentos', raw: clean };
    }
    if (/\b(abre|abrir|mostra|vai\s+para|muda\s+para|ver)\s+(as\s+|a\s+)?tarefas?\b|^tarefas$/.test(lower)) {
      return { type: 'open_jarvis_module', moduleTab: 'tarefas', raw: clean };
    }
    if (/\b(abre|abrir|mostra|vai\s+para|muda\s+para|ver)\s+(o\s+)?sistema\b|^sistema$/.test(lower)) {
      return { type: 'open_jarvis_module', moduleTab: 'sistema', raw: clean };
    }
    if (/\b(abre|abrir|mostra|vai\s+para|muda\s+para|ver)\s+(a\s+|o\s+)?voz\b/.test(lower)) {
      return { type: 'open_jarvis_module', moduleTab: 'voz', raw: clean };
    }

    // Mapa / Radar / Perfil / Meus Aparelhos / Achar Meu Celular / Segundo Plano
    if (
      /\b(para(?:r)?\s+(?:de\s+)?rastrear|para(?:r)?\s+(?:o\s+)?rastreamento|desliga(?:r)?\s+(?:o\s+)?rastreamento|para(?:r)?\s+(?:o\s+)?sonar)\b/i.test(
        lower
      )
    ) {
      return { type: 'radar_stop_tracking', raw: clean };
    }

    const radarViewMatch =
      lower.match(
        /\b(?:mostra(?:r)?|abre|abrir|ativa(?:r)?|muda(?:r)?\s+para|vai\s+para|coloca|mete|poe)\s+(?:a\s+|o\s+)?(?:vista\s+(?:de\s+)?|modo\s+(?:de\s+)?)?(satelite|terreno|ruas)\b/i
      ) ||
      lower.match(
        /^(?:sara[,\s]+)?(?:vista\s+(?:de\s+)?|modo\s+(?:de\s+)?)(satelite|terreno|ruas)(?:\s+no\s+(?:mapa|radar))?$/i
      );
    if (radarViewMatch) {
      const token = radarViewMatch[1].toLowerCase();
      const mode: 'roadmap' | 'hybrid' | 'terrain' =
        token === 'satelite' ? 'hybrid' : token === 'terreno' ? 'terrain' : 'roadmap';
      return { type: 'radar_view_mode', mode, raw: clean };
    }

    if (
      /\b(leva[-\s]?me\s+ate\s+la|mostra(?:r)?\s+(?:a\s+)?rota|traca(?:r)?\s+(?:a\s+)?rota|rota\s+ate\s+la|calcula(?:r)?\s+(?:a\s+)?rota|como\s+chegar\s+(?:la|ate\s+la))\b/i.test(
        lower
      )
    ) {
      return { type: 'radar_show_route', raw: clean };
    }

    if (
      /\b(achar\s+(o\s+)?meu\s+celular|encontrar\s+(o\s+)?meu\s+(celular|telemovel|telefone)|onde\s+(esta|ta)\s+(o\s+)?meu\s+(celular|telemovel|telefone)|rastrear\s+(o\s+)?(meu\s+)?(celular|telemovel|telefone))\b/i.test(
        lower
      )
    ) {
      return { type: 'open_find_phone', raw: clean };
    }

    if (
      /\b(qual\s+(?:e\s+)?(?:a\s+rua|o\s+bairro|o\s+endereco)(?:\s+onde\s+(?:ele|ela)\s+(?:esta|ta)|(?:\s+d[eo]\s+alvo|\s+del[ea]))?|em\s+que\s+rua\s+(?:ele|ela)\s+(?:esta|ta)|onde\s+(?:ele|ela)\s+(?:esta|ta)\s+agora)\b/i.test(
        lower
      )
    ) {
      return { type: 'radar_ask_target_street', raw: clean };
    }

    const trackTargetMatch = lower.match(
      /^(?:sara[,\s]+)?(?:rastreia|rastrea|rastrear|localiza|localizar|procura\s+no\s+radar|acha\s+no\s+radar)\s+(?:o\s+|a\s+)?(.+)$/i
    );
    if (trackTargetMatch && trackTargetMatch[1]?.trim()) {
      const targetQuery = clean
        .replace(
          /^(?:sara[,\s]+)?(?:rastreia|rastrea|rastrear|localiza|localizar|procura\s+no\s+radar|acha\s+no\s+radar)\s+(?:o\s+|a\s+)?/i,
          ''
        )
        .replace(/[.!?]+$/g, '')
        .trim();
      if (targetQuery) {
        return { type: 'radar_track_target', query: targetQuery, raw: clean };
      }
    }

    if (
      /^(sara[,\s]+)?(abre|abrir|abres|mostra|vai\s+para|entra\s+no|muda\s+para|ver)\s+(o\s+|a\s+)?(mapa|radar|aba\s+do\s+mapa)(\s+da\s+sara)?$/i.test(
        lower
      ) ||
      lower === 'mapa' ||
      lower === 'radar'
    ) {
      return { type: 'open_radar_map', raw: clean };
    }

    if (
      /\b(abre|abrir|mostra|ver|vai\s+para)\s+(o\s+|os\s+)?(meu\s+perfil|perfil|meus\s+aparelhos|meus\s+dispositivos)\b/i.test(
        lower
      )
    ) {
      return { type: 'open_profile_devices', raw: clean };
    }

    if (
      /\b(modo\s+fantasma|ativa(r)?\s+(o\s+)?modo\s+fantasma|fica(r)?\s+invisivel\s+no\s+mapa)\b/i.test(
        lower
      )
    ) {
      return { type: 'activate_ghost_mode', raw: clean };
    }

    if (
      /\b(para(r)?\s+de\s+partilhar|desliga(r)?\s+(a\s+)?localizacao|esconde(r)?\s+(a\s+)?minha\s+localizacao|aparecer\s+no\s+mapa\s+desligado|sai(r)?\s+do\s+mapa)\b/i.test(
        lower
      )
    ) {
      return { type: 'stop_location_sharing', raw: clean };
    }

    if (
      /\b(aparecer\s+no\s+mapa|liga(r)?\s+(a\s+)?localizacao\s+no\s+mapa|fica(r)?\s+visivel\s+no\s+mapa)\b/i.test(
        lower
      )
    ) {
      return { type: 'show_on_map_on', raw: clean };
    }

    if (
      /\b(para(r)?\s+(o\s+)?segundo\s+plano|desativa(r)?\s+(o\s+)?segundo\s+plano|desliga(r)?\s+(o\s+)?segundo\s+plano)\b/i.test(
        lower
      )
    ) {
      return { type: 'stop_background_mode', raw: clean };
    }

    if (
      /\b(ativa(r)?|liga(r)?|permiti(r)?)\s+(o\s+)?segundo\s+plano\b/i.test(lower)
    ) {
      return { type: 'enable_background_mode', raw: clean };
    }

    if (
      /\b(abre|abrir|mostra|ver)\s+(as\s+definicoes\s+do\s+|o\s+)?segundo\s+plano\b/i.test(lower)
    ) {
      return { type: 'open_background_settings', raw: clean };
    }
  }

  // Perguntar progresso durante construção em segundo plano / automático (funciona no Assistente e no Builder)
  if (
    lower.includes('como esta o projeto') ||
    lower.includes('como esta o progresso') ||
    lower.includes('progresso do website') ||
    lower.includes('progresso do site') ||
    lower.includes('progresso do builder') ||
    lower.includes('como esta o website') ||
    lower.includes('como vai o website') ||
    lower.includes('como vai o site') ||
    lower.includes('em que etapa') ||
    lower.includes('em que porcento') ||
    lower.includes('quantos porcento') ||
    lower.includes('como vai o projeto') ||
    lower.includes('qual o progresso') ||
    lower.includes('o que falta fazer') ||
    ((context?.lastTopic === 'builder' || context?.isMissionActive) &&
      /^(sara[,\s]+)?(como\s+ta|como\s+esta|ta\s+pronto|ja\s+acabou|como\s+vai)$/i.test(lower))
  ) {
    return { type: 'query_status', raw: clean };
  }

  // Chamamentos puros e saudações / gírias rápidas antes de enviar à IA
  const smallTalk = getInstantSmallTalkReply(lower, context?.callName, Boolean(context?.isOwner));
  if (smallTalk) {
    return {
      type: /^(ei|pssst|psst|olha|escuta|acorda|sou eu|chefe aqui)/i.test(lower)
        ? 'wake_ack'
        : 'background_smalltalk',
      reply: smallTalk,
      raw: clean,
    };
  }

  // No Modo Assistente JARVIS: fechar conteúdo no Preview ou continuar explicação
  if (context?.workspaceMode === 'jarvis') {
    if (
      context?.hasActiveStage &&
      /^(sara[,\s]+)?(fecha|fechar|fecha\s+isso|fecha\s+isto|esconde|esconde\s+isso|tira\s+isso|volta|voltar|volta\s+para\s+o\s+centro|sair)$/i.test(
        lower
      )
    ) {
      return { type: 'close_stage', raw: clean };
    }
    if (/^(sara[,\s]+)?(continua|continua\s+a\s+falar|prossegue|segue)$/i.test(lower)) {
      return { type: 'continue_sara', raw: clean };
    }
    if (lower.includes('configuracoes') || lower.includes('definicoes')) {
      return { type: 'open_settings' };
    }
    return { type: 'prompt', text: clean };
  }

  // Pausar / retomar missão automática e relatório
  if (
    lower.includes('pausa o automatico') ||
    lower.includes('pausar automatico') ||
    lower.includes('pausa a missao')
  ) {
    return { type: 'pause_mission' };
  }
  if (
    lower.includes('retoma o automatico') ||
    lower.includes('retomar automatico') ||
    lower.includes('retoma a missao')
  ) {
    return { type: 'resume_mission' };
  }
  if (lower.includes('abre o relatorio') || lower.includes('mostra o relatorio') || lower.includes('ver relatorio')) {
    return { type: 'open_report' };
  }

  // Frases compostas (ex: "apaga X e abre o editor") ou frases de edição de app
  const hasCompoundConnector = /\s+e\s+(abre|abrir|fecha|fechar|apaga|cria|mostra|muda|salva|guarda|duplica|limpa)\b/i.test(lower);
  const isAppEdit = hasExplicitAppFeatureEdit(lower);

  if (!hasCompoundConnector && !isAppEdit) {
    // Controlo total da plataforma (Editor, Ficheiros, Console, Preview, Apresentação, Projetos, CRUD)
    if (
      (lower.includes('preview') &&
        (lower.includes('tela cheia') ||
          lower.includes('ecra inteiro') ||
          lower.includes('maximiza') ||
          lower.includes('grande') ||
          lower.includes('fullscreen'))) ||
      lower.includes('maximiza o preview') ||
      lower.includes('maximizar preview') ||
      lower.includes('preview grande')
    ) {
      return { type: 'open_preview_fullscreen' };
    }

    if (
      ((lower.includes('editor') || lower.includes('codigo')) &&
        (lower.includes('tela cheia') ||
          lower.includes('ecra inteiro') ||
          lower.includes('maximiza') ||
          lower.includes('grande') ||
          lower.includes('fullscreen'))) ||
      lower.includes('maximiza o editor') ||
      lower.includes('maximizar editor') ||
      lower.includes('editor grande')
    ) {
      return { type: 'open_editor_fullscreen' };
    }

    if (
      lower.includes('fecha o editor') ||
      lower.includes('fechar editor') ||
      lower.includes('fecha o codigo') ||
      lower.includes('fecha o preview') ||
      lower.includes('fechar preview') ||
      lower.includes('minimiza o preview') ||
      lower.includes('fecha os projetos') ||
      lower.includes('sai dos projetos') ||
      lower.includes('fecha as configuracoes') ||
      lower.includes('fecha definicoes') ||
      lower.includes('fecha o deploy') ||
      lower.includes('fecha o modal') ||
      lower.includes('fecha a apresentacao') ||
      lower.includes('sai de tela cheia') ||
      lower.includes('sair de tela cheia') ||
      lower.includes('minimiza o editor') ||
      lower === 'sara volta' ||
      lower === 'sara, volta' ||
      lower === 'volta' ||
      ((context?.isEditorFullscreen ||
        context?.isPreviewFullscreen ||
        context?.activeTab === 'editor' ||
        context?.hasOpenOverlay) &&
        /^(sara[,\s]+)?(fecha|fechar|sair|sai|fecha isto|fecha isso|minimiza|volta)$/.test(lower))
    ) {
      return { type: 'close_editor_or_back' };
    }

    // Abrir / ir para o Editor ou Código (mesmo com "quero", "podes", "por favor", "lá")
    if (
      /\b(abre|abrir|abres|mostra|mostrar|mostra-me|mostra me|vai\s+para|vai\s+ao|entra\s+no|muda\s+para|passa\s+para|foca|ver|quero\s+ver|quero\s+abrir|podes?\s+abrir|pode\s+abrir)\s+(?:la\s+)?(?:o\s+|a\s+|no\s+)?(editor|codigo)\b/.test(
        lower
      ) ||
      /^(?:sara[,\s]+)?(?:o\s+)?(editor|codigo)(\s+por\s+favor)?$/.test(lower)
    ) {
      return { type: 'open_editor' };
    }

    if (
      lower.includes('modo apresentacao') ||
      lower.includes('abre a apresentacao') ||
      lower.includes('abrir apresentacao') ||
      lower.includes('mostra em apresentacao') ||
      lower === 'apresentacao'
    ) {
      return { type: 'toggle_presentation' };
    }

    // Apagar ficheiro específico
    if (context?.projectFiles?.length && /\b(apaga|apagar|elimina|eliminar|remove|remover)\s+((o|a)\s+)?(ficheiro|arquivo)\b/.test(lower)) {
      const fileToDel = context.projectFiles.find((fp) => {
        const base = fp.split('/').pop()?.toLowerCase() || fp.toLowerCase();
        const stem = base.replace(/\.[a-z0-9]+$/, '');
        return lower.includes(fp.toLowerCase()) || lower.includes(base) || (stem.length >= 3 && lower.includes(stem));
      });
      if (fileToDel) {
        return { type: 'delete_file', filePath: fileToDel };
      }
    }

    // Abrir ficheiro específico do projeto por voz (ex: "abre o ficheiro style.css", "foca motor.js")
    if (context?.projectFiles?.length && /\b(abre|abrir|foca|mostra|edita)\b/.test(lower)) {
      const fileMatch = context.projectFiles.find((fp) => {
        const base = fp.split('/').pop()?.toLowerCase() || fp.toLowerCase();
        const stem = base.replace(/\.[a-z0-9]+$/, '');
        return lower.includes(fp.toLowerCase()) || lower.includes(base) || (stem.length >= 3 && lower.includes(`ficheiro ${stem}`));
      });
      if (fileMatch) {
        return { type: 'focus_file', filePath: fileMatch };
      }
    }

    // CRUD de Projetos: Apagar / Abrir / Criar / Duplicar / Renomear projeto
    const delProjMatch = clean.match(
      /^(?:sara[,\s]+)?(?:apaga|apagar|elimina|eliminar|remove|remover|deita fora|tira)\s+(?:o\s+|a\s+|aquele\s+|este\s+)?projeto(?:\s+chamado)?(?:\s+["']?(.+?)["']?)?$/i
    );
    if (delProjMatch) {
      return {
        type: 'delete_project',
        name: delProjMatch[1]?.trim() || undefined,
      };
    }

    const openProjMatch = clean.match(
      /^(?:sara[,\s]+)?(?:abre|abrir|carrega|carregar|vai\s+para|muda\s+para|entra\s+no|seleciona)\s+(?:o\s+)?projeto\s+["']?(.+?)["']?$/i
    );
    if (openProjMatch && openProjMatch[1]) {
      return {
        type: 'open_named_project',
        name: openProjMatch[1].trim(),
      };
    }

    const renameProjMatch = clean.match(
      /^(?:sara[,\s]+)?(?:renomeia|renomear|muda\s+o\s+nome\s+(?:do\s+projeto\s+)?para)\s+(?:o\s+projeto\s+para\s+)?["']?(.+?)["']?$/i
    );
    if (renameProjMatch && renameProjMatch[1]) {
      return {
        type: 'rename_project',
        name: renameProjMatch[1].trim(),
      };
    }

    if (/\b(duplica|duplicar|clona|clonar|copia)\s+((o|este)\s+)?projeto\b/.test(lower)) {
      return { type: 'duplicate_project' };
    }

    const createProjMatch = clean.match(
      /^(?:sara[,\s]+)?(?:cria|criar|abre\s+um\s+novo|novo)\s+(?:um\s+)?projeto(?:\s+(?:chamado|com\s+o\s+nome|nome)\s+["']?(.+?)["']?|\s+["']?(.+?)["']?)?$/i
    );
    if (createProjMatch) {
      const rawName = (createProjMatch[1] || createProjMatch[2] || '').trim();
      const detectedType: ProjectType | undefined = /\bjogo\b/i.test(rawName)
        ? 'Jogo'
        : /\bapp\b/i.test(rawName)
        ? 'App'
        : undefined;
      return {
        type: 'create_project',
        name: rawName || undefined,
        projectType: detectedType,
      };
    }

    if (
      /\b(limpa|limpar)\s+(o\s+)?projeto\b|\blimpar\s+pastas\s+duplicadas\b|\blimpa\s+duplicados\b/.test(
        lower
      )
    ) {
      return { type: 'clean_project', raw: clean };
    }
    if (
      /\b(abre|abrir|abres|mostra|mostrar|vai\s+para|entra\s+n[ao]s?|muda\s+para|ver|quero\s+ver|quero\s+abrir|podes?\s+abrir)\s+(?:o[s]?\s+|a[s]?\s+)?(ficheiros|arquivos|pastas|pasta|arvore)\b/.test(
        lower
      )
    ) {
      return { type: 'open_files' };
    }
    if (
      /\b(abre|abrir|abres|mostra|mostrar|vai\s+para|entra\s+n[ao]|muda\s+para|ver|quero\s+ver|quero\s+abrir|podes?\s+abrir)\s+(?:o\s+|a\s+)?(console|terminal)\b/.test(
        lower
      )
    ) {
      return { type: 'open_console' };
    }
    if (
      /\b(abre|abrir|abres|mostra|mostra-me|mostra me|mostrar|exibe|exibir|vai\s+para|vai\s+ao|passa\s+para|muda\s+para|mete\s+no|poe\s+no|ver|quero\s+ver|quero\s+abrir|podes?\s+abrir)\s+(?:o\s+|a\s+|no\s+)?(preview|resultado|pre-visualizacao)\b/.test(
        lower
      ) ||
      /^(sara[,\s]+)?(o\s+)?preview(\s+por\s+favor)?$/.test(lower)
    ) {
      return { type: 'show_preview' };
    }
    if (
      lower.includes('preview em telemovel') ||
      lower.includes('modo telemovel') ||
      lower.includes('visao telemovel') ||
      lower.includes('versao telemovel') ||
      lower.includes('versao mobile') ||
      lower.includes('muda para telemovel') ||
      lower.includes('muda para mobile') ||
      lower.includes('poe no telemovel') ||
      lower.includes('no telemovel') ||
      lower.includes('no celular') ||
      lower.includes('visao celular') ||
      lower.includes('modo celular') ||
      lower.includes('versao celular') ||
      lower.includes('muda para celular') ||
      lower === 'telemovel' ||
      lower === 'celular'
    ) {
      return { type: 'preview_mobile' };
    }
    if (
      lower.includes('visao tablet') ||
      lower.includes('modo tablet') ||
      lower.includes('versao tablet') ||
      lower.includes('muda para tablet') ||
      lower.includes('poe no tablet') ||
      lower.includes('no tablet') ||
      lower.includes('preview em tablet') ||
      lower === 'tablet'
    ) {
      return { type: 'preview_tablet' };
    }
    if (
      lower.includes('preview em pc') ||
      lower.includes('modo pc') ||
      lower.includes('visao pc') ||
      lower.includes('versao pc') ||
      lower.includes('versao desktop') ||
      lower.includes('muda para pc') ||
      lower.includes('muda para desktop') ||
      lower.includes('volta para pc') ||
      lower.includes('no pc') ||
      lower.includes('no computador') ||
      lower.includes('visao computador') ||
      lower === 'pc' ||
      lower === 'desktop'
    ) {
      return { type: 'preview_desktop' };
    }
    if (
      /\b(faz|fazer)\s+(o\s+)?deploy\b/.test(lower) ||
      lower.includes('publica o site') ||
      lower.includes('publicar site') ||
      lower.includes('publica o projeto')
    ) {
      return { type: 'deploy_project', raw: clean };
    }
    if (
      lower.includes('abre o deploy') ||
      lower.includes('abrir deploy') ||
      lower.includes('quero abrir o deploy')
    ) {
      return { type: 'open_deploy' };
    }
    if (lower.includes('faz push') || lower.includes('fazer push') || lower.includes('push para o github') || lower.includes('envia para o github') || lower.includes('autorizo o push') || lower.includes('pode fazer push')) {
      const preAuthorized = /\b(autorizo|confirmo|pode\s+fazer|podes\s+fazer|sim)\b/i.test(lower);
      return { type: 'push_github', preAuthorized };
    }
    if (
      lower.includes('baixa o zip') ||
      lower.includes('baixar zip') ||
      lower.includes('baixar o zip') ||
      lower.includes('descarrega o zip') ||
      /\b(descarrega|descarregar|baixa|baixar)\s+(o\s+)?projeto\b/.test(lower)
    ) {
      return { type: 'download_zip' };
    }
    if (lower.includes('limpa o chat') || lower.includes('limpar chat') || lower.includes('limpar o chat')) {
      const preAuthorized = /\b(autorizo|confirmo|pode\s+limpar)\b/i.test(lower);
      return { type: 'clear_chat', preAuthorized };
    }
    if (
      lower.includes('abre os projetos') ||
      lower.includes('abrir projetos') ||
      lower.includes('abrir os projetos') ||
      lower.includes('quero ver os projetos') ||
      lower.includes('lista de projetos') ||
      lower.includes('mostra os projetos') ||
      lower.includes('ver projetos') ||
      lower.includes('meus projetos')
    ) {
      return { type: 'open_projects' };
    }
    if (
      lower.includes('abre as configuracoes') ||
      lower.includes('abrir configuracoes') ||
      lower.includes('abrir as configuracoes') ||
      lower.includes('abre configuracoes') ||
      lower.includes('abre definicoes') ||
      lower.includes('abre as definicoes') ||
      lower.includes('abrir definicoes') ||
      lower.includes('mostra configuracoes') ||
      lower.includes('vai para configuracoes')
    ) {
      return { type: 'open_settings' };
    }
    if (
      lower.includes('salva o projeto') ||
      lower.includes('salvar o projeto') ||
      lower.includes('guarda o projeto') ||
      lower.includes('guardar o projeto') ||
      lower.includes('salva no firebase') ||
      lower.includes('salvar no firebase') ||
      lower.includes('guarda no firebase') ||
      lower.includes('guardar no firebase') ||
      lower.includes('sincroniza o firebase') ||
      lower.includes('sincroniza com o firebase') ||
      lower.includes('sincronizar firebase') ||
      lower.includes('salva isto') ||
      lower.includes('guarda isto') ||
      lower.includes('grava o projeto')
    ) {
      return { type: 'save_project' };
    }
    if (lower.includes('corrige o erro') || lower.includes('corrigir o erro') || lower.includes('corrigir erro')) {
      return { type: 'fix_error' };
    }
  }
  if (
    lower.includes('desfaz') ||
    lower.includes('desfazer') ||
    lower.includes('versao anterior') ||
    lower.includes('volta atras')
  ) {
    return { type: 'undo_version' };
  }
  if (
    /\b(atualiza|atualizar|recarrega|recarregar|refresca|refrescar)\s+(o\s+)?preview\b/.test(lower)
  ) {
    return { type: 'refresh_preview' };
  }

  // Perguntar progresso durante automático
  if (
    lower.includes('como esta o projeto') ||
    lower.includes('em que etapa') ||
    lower.includes('como vai o projeto') ||
    lower.includes('qual o progresso') ||
    lower.includes('o que falta fazer')
  ) {
    return { type: 'query_status', raw: clean };
  }

  // Perguntar relatório / se terminou
  if (
    lower.includes('terminaste') ||
    lower.includes('ja terminaste') ||
    lower.includes('o que fizeste') ||
    lower.includes('relatorio')
  ) {
    return { type: 'query_report', raw: clean };
  }

  // Sair do Modo Automático ou Sair do Modo Manual
  if (
    /\b(sai|sair|desativa|desativar|desliga|desligar)\s+(do\s+|o\s+)?(modo\s+)?automatico\b/.test(
      lower
    )
  ) {
    return { type: 'exit_automatic', raw: clean };
  }
  if (
    /\b(sai|sair|desativa|desativar|desliga|desligar)\s+(do\s+|o\s+)?(modo\s+)?manual\b/.test(
      lower
    )
  ) {
    return { type: 'exit_manual', raw: clean };
  }

  // Ativar ou voltar para Modo Manual (sempre imediato)
  if (
    lower.includes('modo manual') ||
    lower.includes('ativa o manual') ||
    lower.includes('ativar manual') ||
    lower.includes('ativa manual') ||
    lower.includes('muda para manual') ||
    lower.includes('muda para o manual') ||
    lower.includes('passa para manual') ||
    lower.includes('passa para o manual') ||
    lower.includes('volta para o manual') ||
    lower.includes('voltar para o manual') ||
    lower.includes('fica em manual') ||
    lower.includes('quero manual') ||
    lower.includes('vamos fazer juntos') ||
    /^(sara[,\s]+)?manual$/.test(lower)
  ) {
    return { type: 'switch_manual', raw: clean };
  }

  // Ativar Modo Automático (sempre imediato)
  const autoTrigger =
    lower.includes('modo automatico') ||
    lower.includes('ativa o automatico') ||
    lower.includes('ativar automatico') ||
    lower.includes('ativa automatico') ||
    lower.includes('muda para automatico') ||
    lower.includes('muda para o automatico') ||
    lower.includes('passa para automatico') ||
    lower.includes('passa para o automatico') ||
    lower.includes('quero automatico') ||
    lower.includes('faz sozinha') ||
    lower.includes('fazer sozinha') ||
    lower.includes('modo autonomo') ||
    /^(sara[,\s]+)?automatico$/.test(lower);

  if (autoTrigger) {
    const contextCue: 'sleep' | 'leave' | undefined = lower.includes('dormir')
      ? 'sleep'
      : lower.includes('sair') || lower.includes('volto ja')
      ? 'leave'
      : undefined;

    const hasBuildRequest =
      /\b(cria|criar|faz|fazer|gera|gerar|constroi|construir|desenvolve|desenvolver)\b/i.test(lower);

    let extractedGoal = '';
    if (hasBuildRequest && !/^(sara[,\s]*)?faz sozinha$/i.test(lower)) {
      extractedGoal = clean
        .replace(/^(sara\s*,?\s*)/i, '')
        .replace(/\b(e\s+)?(ativa|ativar|liga|ligar|usa|muda\s+para|passa\s+para)\s+(o\s+)?(modo\s+)?autom[aá]tico.*$/i, '')
        .replace(/,?\s*(vou dormir|vou sair|faz sozinha).*$/i, '')
        .trim();
    }

    return {
      type: 'switch_automatic',
      goal: extractedGoal || undefined,
      contextCue,
      raw: clean,
    };
  }

  // Continuar projeto de onde parou
  if (
    /^(sara[,\s]*)?continua(\s+o\s+projeto|\s+de\s+onde\s+parou|\s+de\s+onde\s+paramos)?$/.test(lower) ||
    lower.includes('continua de onde par') ||
    lower.includes('continuar projeto')
  ) {
    return { type: 'continue_project', raw: clean };
  }

  return { type: 'prompt', text: clean };
}

export function parseAlarmVoiceCommand(rawText: string): VoiceCommandAction | null {
  const clean = String(rawText || '').trim();
  const lower = clean
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.!?]+$/g, '')
    .trim();

  if (!lower) return null;

  // Ignora pedidos de abrir a lista/módulo ou criar app de alarme
  if (
    /\b(abre|abrir|mostra|ver|vai\s+para)\s+(a\s+|os?\s+)?(agenda|alarmes?|despertador)\b/i.test(lower) ||
    /\b(site|app|aplicativo|sistema|codigo)\b/i.test(lower)
  ) {
    return null;
  }

  const hasAlarmKeyword =
    /\b(alarme|alarmes|despertador)\b/i.test(lower) ||
    /\b(acorda[-\s]?me|desperta[-\s]?me)\b/i.test(lower);
  if (!hasAlarmKeyword) return null;

  // Ignora perguntas sobre alarmes ("quais alarmes tenho")
  if (/\b(quais|quantos|tenho\s+algum|lista|mostra)\b/i.test(lower) && !/\b(coloca|cria|marca|poe|mete|define|ativa|agenda)\b/i.test(lower)) {
    return null;
  }

  // 1. Relativo: "daqui a 5 minutos" / "em 1 minuto" / "daqui a 30 segundos" / "em 2 horas"
  const relMatch = lower.match(
    /\b(?:daqui\s+a|em|para\s+daqui\s+a|dentro\s+de)\s+(\d+|um|uma|dois|duas|tres|quatro|cinco|dez|quinze|vinte|trinta)\s*(seg(?:undo)?s?|min(?:uto)?s?|horas?|h|m|s)\b/i
  );
  if (relMatch) {
    const wordMap: Record<string, number> = {
      um: 1,
      uma: 1,
      dois: 2,
      duas: 2,
      tres: 3,
      quatro: 4,
      cinco: 5,
      dez: 10,
      quinze: 15,
      vinte: 20,
      trinta: 30,
    };
    const num = /^\d+$/.test(relMatch[1]) ? Number(relMatch[1]) : wordMap[relMatch[1]] || 0;
    const unit = relMatch[2].toLowerCase();
    if (num > 0) {
      if (unit.startsWith('s')) {
        return {
          type: 'create_alarm',
          offsetSeconds: num,
          label: 'Alarme',
          raw: clean,
        };
      }
      const offsetMinutes = unit.startsWith('h') ? num * 60 : num;
      return {
        type: 'create_alarm',
        offsetMinutes,
        label: 'Alarme',
        raw: clean,
      };
    }
  }

  // 2. Meio-dia / meia-noite
  if (/\bmeio[-\s]?dia\b/i.test(lower)) {
    return { type: 'create_alarm', timeHHmm: '12:00', label: 'Alarme', raw: clean };
  }
  if (/\bmeia[-\s]?noite\b/i.test(lower)) {
    return { type: 'create_alarm', timeHHmm: '00:00', label: 'Alarme', raw: clean };
  }

  // 3. Hora exata: "7h", "07:30", "7h30", "7 horas e meia", "às 7 da noite", "para as 19 horas"
  const timeMatch = lower.match(
    /(?:para\s+(?:as\s+)?|[aà]s\s+|pelas\s+)?(\d{1,2})\s*(?::(\d{2})|h(?:\s*(\d{1,2}))?|horas?(?:\s+e\s+(meia|\d{1,2}))?)?(?:\s+da\s+(manha|tarde|noite))?/i
  );
  // Procura especificamente um padrão numérico de hora depois dos verbos ou preposições
  const strictTimeMatch =
    lower.match(/(?:para\s+(?:as\s+)?|[aà]s\s+|pelas\s+)(\d{1,2})(?:\s*[:h]\s*(\d{1,2})|\s+horas?(?:\s+e\s+(meia|\d{1,2}))?)?(?:\s+da\s+(manha|tarde|noite))?/i) ||
    lower.match(/\b(\d{1,2})\s*(?::|h)\s*(\d{2})?(?:\s+da\s+(manha|tarde|noite))?/i) ||
    lower.match(/\b(\d{1,2})\s+horas?(?:\s+e\s+(meia|\d{1,2}))?(?:\s+da\s+(manha|tarde|noite))?/i);

  const chosenMatch = strictTimeMatch || (/\b(?:para|as|pelas)\s+\d{1,2}\b/i.test(lower) ? timeMatch : null);
  if (chosenMatch) {
    let h = Number(chosenMatch[1]);
    const rawMin = chosenMatch[2] || '';
    let m = rawMin === 'meia' ? 30 : rawMin ? Number(rawMin) : 0;
    const period = (chosenMatch[3] || chosenMatch[4] || '').toLowerCase();

    if (period === 'tarde' && h >= 1 && h <= 11) h += 12;
    else if (period === 'noite' && h >= 1 && h <= 11) h += 12;
    else if (period === 'manha' && h === 12) h = 0;

    if (Number.isInteger(h) && h >= 0 && h <= 23 && Number.isInteger(m) && m >= 0 && m <= 59) {
      const timeHHmm = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      return {
        type: 'create_alarm',
        timeHHmm,
        label: 'Alarme',
        raw: clean,
      };
    }
    return { type: 'create_alarm', invalid: true, raw: clean };
  }

  return { type: 'create_alarm', invalid: true, raw: clean };
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

// Estado global de trava de eco e controlo de fala
export let saraEstaAFalar = false;
let saraSilenciada = false;
let saraModoChamada = false;
let currentUtteranceNormalized = '';
let lastSaraSpeechEndedAt = 0;
let activeRecognition: any = null;
let micShouldBeActive = false;
let resumeMicFn: (() => void) | null = null;
let pauseRecognitionForTtsFn: (() => void) | null = null;
let clearActiveVoiceBufferFn: (() => void) | null = null;
let restartAfterSpeechTimer: ReturnType<typeof setTimeout> | null = null;
let currentSpeechSeq = 0;
let activeSpeechResponseId = '';
let activeSpeechSource: SpeechSource | null = null;
let bargeInEpoch = 0;
let lastBargeInAt = 0;
let bargeInAckActive = false;
let bargeInAckNormalized = '';
let stopCooldownUntil = 0;
let vigiaModeVoiceOnly = false;
let vigiaWakeHandler: (() => void) | null = null;
let vigiaModeToggleNotifier: ((active: boolean) => void) | null = null;
let activeStreamingAbortFn: (() => void) | null = null;
let activeStreamingPauseFn: (() => string[]) | null = null;
let activeSpeakPauseFn: (() => boolean) | null = null;

interface PausedSpeechSnapshot {
  chunks: string[];
  cursor: number;
  enabled: boolean;
  responseId?: string;
  source?: SpeechSource;
  options?: SpeakOptions;
}

let pausedSpeechState: PausedSpeechSnapshot | null = null;

// Keep-alive silencioso via WebAudio + WakeLock opcional durante TTS para evitar suspensão no Android Chrome
let speechKeepAliveAudioCtx: AudioContext | null = null;
let speechKeepAliveOsc: OscillatorNode | null = null;
let speechWakeLockSentinel: { release?: () => Promise<void> } | null = null;

function startSpeechKeepAlive(): void {
  if (typeof window === 'undefined') return;
  try {
    if (!speechKeepAliveAudioCtx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 18;
        gain.gain.value = 0.0001;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        speechKeepAliveAudioCtx = ctx;
        speechKeepAliveOsc = osc;
      }
    } else if (speechKeepAliveAudioCtx.state === 'suspended') {
      void speechKeepAliveAudioCtx.resume().catch(() => {});
    }
  } catch {
    // ignore WebAudio restrictions
  }
  try {
    const wl = (navigator as any)?.wakeLock;
    if (wl && typeof wl.request === 'function' && !speechWakeLockSentinel) {
      void wl
        .request('screen')
        .then((sentinel: any) => {
          speechWakeLockSentinel = sentinel;
        })
        .catch(() => {});
    }
  } catch {
    // ignore WakeLock restrictions
  }
}

function stopSpeechKeepAlive(): void {
  if (speechKeepAliveOsc) {
    try {
      speechKeepAliveOsc.stop();
      speechKeepAliveOsc.disconnect();
    } catch {
      // ignore
    }
    speechKeepAliveOsc = null;
  }
  if (speechKeepAliveAudioCtx) {
    try {
      void speechKeepAliveAudioCtx.close();
    } catch {
      // ignore
    }
    speechKeepAliveAudioCtx = null;
  }
  if (speechWakeLockSentinel) {
    try {
      void speechWakeLockSentinel.release?.();
    } catch {
      // ignore
    }
    speechWakeLockSentinel = null;
  }
}

export function hasPausedSaraSpeech(): boolean {
  return Boolean(
    pausedSpeechState && pausedSpeechState.cursor < pausedSpeechState.chunks.length
  );
}

export function setVoiceVigiaMode(active: boolean, onWake?: () => void): void {
  if (onWake) vigiaWakeHandler = onWake;
  if (vigiaModeVoiceOnly === active) return;
  vigiaModeVoiceOnly = active;
  vigiaModeToggleNotifier?.(active);
}

export function isVoiceVigiaMode(): boolean {
  return vigiaModeVoiceOnly;
}

const POST_TTS_SILENCE_COOLDOWN_MS = 800;
const STOP_COOLDOWN_LOCK_MS = 3000;
const MIN_VOICE_CONFIDENCE = 0.6;

// Mesma frase exata para botão ESPAÇO e interrupção por voz ("SARA") — ZERO "hmm", zero frases inventadas
const BARGE_IN_STOP_VARIATIONS = [
  'Ok, estou a ouvir.',
  'Sim, diz.',
];
let lastStopAckIndex = -1;

export function getVariedStopAckSpeech(): string {
  let idx = Math.floor(Math.random() * BARGE_IN_STOP_VARIATIONS.length);
  if (BARGE_IN_STOP_VARIATIONS.length > 1 && idx === lastStopAckIndex) {
    idx = (idx + 1) % BARGE_IN_STOP_VARIATIONS.length;
  }
  lastStopAckIndex = idx;
  return BARGE_IN_STOP_VARIATIONS[idx];
}

export function activateStopCooldown(durationMs = STOP_COOLDOWN_LOCK_MS): void {
  stopCooldownUntil = Date.now() + durationMs;
}

export function isWithinStopCooldown(): boolean {
  return Date.now() < stopCooldownUntil;
}

// Detector de Voz Humana (VAD) com Web Audio API + echoCancellation + noiseSuppression + autoGainControl: false
let persistentMicStream: MediaStream | null = null;
let persistentMicStreamPromise: Promise<MediaStream> | null = null;
let vadAudioCtx: AudioContext | null = null;
let vadStream: MediaStream | null = null;
let vadAnalyser: AnalyserNode | null = null;
let vadPollTimer: ReturnType<typeof setInterval> | null = null;
let vadActive = false;
let vadDisabledByCaptureConflict = false;
let vadNoiseFloorRms = 0.008;
let vadCurrentRms = 0;
let vadRecentPeakRms = 0;
let vadLastHumanVoiceAt = 0;

function hasLiveAudioTrack(stream: MediaStream | null): stream is MediaStream {
  if (!stream) return false;
  try {
    return stream.getAudioTracks().some((t) => t.readyState === 'live');
  } catch {
    return false;
  }
}

export function isMobileSpeechClient(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = String(navigator.userAgent || '');
  if (/android|iphone|ipod|ipad|mobile|blackberry|opera mini|iemobile/i.test(ua)) return true;
  const isCoarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return isCoarse && (window.innerWidth || 1024) <= 900;
}

export function isSecureContextForMic(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.isSecureContext) return true;
  if (window.location?.protocol === 'https:') return true;
  const host = String(window.location?.hostname || '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export function releasePersistentMicStream(): void {
  if (!persistentMicStream) return;
  try {
    persistentMicStream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // ignore
      }
    });
  } catch {
    // ignore
  }
  persistentMicStream = null;
}

export type TtsUnlockState = 'locked' | 'attempting' | 'unlocked' | 'error';

export interface TtsDiagnosticEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  unlocked: boolean;
  voicesCount: number;
  selectedVoice: string;
  speaking: boolean;
  pending: boolean;
  paused: boolean;
}

export type TtsProvider = 'edge' | 'gemini';
export type EdgeTtsVoice = 'pt-BR-FranciscaNeural' | 'pt-PT-RaquelNeural';

export interface TtsStatusSnapshot {
  supported: boolean;
  unlocked: boolean;
  unlockState: TtsUnlockState;
  provider: TtsProvider;
  edgeVoice: EdgeTtsVoice;
  engine: 'edge' | 'gemini' | 'cache' | 'native';
  lastVoiceUsed: string;
  firstAudioMs: number | null;
  lastServerStatus: string;
  lastServerSizeKb: number | null;
  lastPlayStatus: string;
  callsLastTurn: number;
  maxCallsPerTurn: number;
  cacheHits: number;
  voicesCount: number;
  selectedVoice: string;
  speaking: boolean;
  pending: boolean;
  paused: boolean;
  silenced: boolean;
  callMode: boolean;
  lastError: string | null;
}

// Mantém referência global para o GC do Chrome Android não apagar utterances em andamento (fallback)
const globalActiveUtterances = new Set<SpeechSynthesisUtterance>();

function anchorUtterance(u: SpeechSynthesisUtterance): void {
  globalActiveUtterances.add(u);
  if (typeof window !== 'undefined') {
    (window as any).__saraActiveUtterance = u;
    (window as any).__saraUtterancePool = Array.from(globalActiveUtterances);
  }
}

function releaseUtterance(u: SpeechSynthesisUtterance): void {
  globalActiveUtterances.delete(u);
  if (typeof window !== 'undefined') {
    if ((window as any).__saraActiveUtterance === u) {
      const next = globalActiveUtterances.values().next().value || null;
      (window as any).__saraActiveUtterance = next;
    }
    (window as any).__saraUtterancePool = Array.from(globalActiveUtterances);
  }
}

// Gera um WAV silencioso válido (RIFF PCM 8kHz mono 16-bit, ~60ms) para desbloquear o <audio> no Chrome Android
let cachedSilentWavUri: string | null = null;
function getValidSilentWavDataUri(): string {
  if (cachedSilentWavUri) return cachedSilentWavUri;
  const sampleRate = 8000;
  const numSamples = 480; // 60ms
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  // amostras permanecem 0 (silêncio válido)
  const bytes = new Uint8Array(buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  cachedSilentWavUri = `data:audio/wav;base64,${btoa(bin)}`;
  return cachedSilentWavUri;
}

// Elemento <audio> único e reutilizável para toda a reprodução TTS no celular (desbloqueado no 1.º toque)
let sharedTtsAudioEl: HTMLAudioElement | null = null;
let sharedTtsCurrentBlobUrl: string | null = null;
let sharedTtsAudioBusy = false;
let sharedTtsTestAbort: (() => void) | null = null;

function ensureSharedTtsAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedTtsAudioEl) {
    const el = new Audio();
    el.preload = 'auto';
    (el as any).playsInline = true;
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');
    el.volume = 1;
    sharedTtsAudioEl = el;
    (window as any).__saraTtsAudioEl = el;
  }
  return sharedTtsAudioEl;
}

function revokeSharedBlobUrl(): void {
  if (sharedTtsCurrentBlobUrl) {
    try {
      URL.revokeObjectURL(sharedTtsCurrentBlobUrl);
    } catch {
      // ignore
    }
    sharedTtsCurrentBlobUrl = null;
  }
}

function stopSharedTtsAudioElement(): void {
  if (sharedTtsTestAbort) {
    const fn = sharedTtsTestAbort;
    sharedTtsTestAbort = null;
    try {
      fn();
    } catch {
      // ignore
    }
  }
  if (!sharedTtsAudioEl) return;
  try {
    sharedTtsAudioEl.onended = null;
    sharedTtsAudioEl.onerror = null;
    sharedTtsAudioEl.pause();
    sharedTtsAudioEl.currentTime = 0;
  } catch {
    // ignore
  }
  sharedTtsAudioBusy = false;
  revokeSharedBlobUrl();
}

let ttsApiKeyProvider: (() => string) | null = null;
export function setTtsApiKeyProvider(fn: (() => string) | null): void {
  ttsApiKeyProvider = fn;
}

const TTS_PROVIDER_STORAGE_KEY = 'sara_tts_provider_v1';
const EDGE_VOICE_STORAGE_KEY = 'sara_edge_tts_voice_v1';
const DEFAULT_EDGE_VOICE_ID: EdgeTtsVoice = 'pt-BR-FranciscaNeural';
const MAX_TTS_BLOCKS_PER_TURN = 24;
const TTS_FIRST_BLOCK_MAX_CHARS = 220;
const TTS_NEXT_BLOCK_MAX_CHARS = 340;
const TTS_CACHE_MAX_ENTRIES = 40;

const VOICE_TUNING_STORAGE_KEY = 'sara_voice_tuning_v1';

export interface VoiceTuningSettings {
  rate: number; // padrão 0.93 (calma e natural)
  pitch: number; // padrão auto: 1.0 (Dii/Sherpa) / 1.04 (Letícia/RHVoice)
  pitchManuallySet: boolean;
  /** Suavidade 0..1 (filtro anti-metálico + reverb discreta). Padrão 0.65 */
  smoothness: number;
  /** Volume da voz 0.3..1.0. Padrão 0.95 */
  volume: number;
  duckMusicOnSpeak: boolean;
  bargeInMusicAction: 'duck' | 'pause';
}

export function getAutoPitchForVoiceName(voiceName?: string | null): number {
  const name = String(voiceName || '');
  if (/let[ií]cia|rhvoice/i.test(name)) return 1.04;
  if (/\bdii\b|sherpa/i.test(name)) return 1.0;
  return 1.0;
}

export function getVoiceTuningSettings(): VoiceTuningSettings {
  const fallback: VoiceTuningSettings = {
    rate: SHERPA_TTS_FIXED_PROFILE.defaultRate,
    pitch: 1.0,
    pitchManuallySet: false,
    smoothness: SHERPA_TTS_FIXED_PROFILE.defaultSmoothness,
    volume: SHERPA_TTS_FIXED_PROFILE.defaultVolume,
    duckMusicOnSpeak: true,
    bargeInMusicAction: 'duck',
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(VOICE_TUNING_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<VoiceTuningSettings>;
    return {
      rate:
        typeof parsed.rate === 'number' && Number.isFinite(parsed.rate)
          ? Math.max(0.7, Math.min(1.3, parsed.rate))
          : SHERPA_TTS_FIXED_PROFILE.defaultRate,
      pitch:
        typeof parsed.pitch === 'number' && Number.isFinite(parsed.pitch)
          ? Math.max(0.75, Math.min(1.35, parsed.pitch))
          : 1.0,
      pitchManuallySet: Boolean(parsed.pitchManuallySet),
      smoothness:
        typeof parsed.smoothness === 'number' && Number.isFinite(parsed.smoothness)
          ? Math.max(0, Math.min(1, parsed.smoothness))
          : SHERPA_TTS_FIXED_PROFILE.defaultSmoothness,
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0.3, Math.min(1, parsed.volume))
          : SHERPA_TTS_FIXED_PROFILE.defaultVolume,
      duckMusicOnSpeak: parsed.duckMusicOnSpeak !== false,
      bargeInMusicAction: parsed.bargeInMusicAction === 'pause' ? 'pause' : 'duck',
    };
  } catch {
    return fallback;
  }
}

export function saveVoiceTuningSettings(patch: Partial<VoiceTuningSettings>): VoiceTuningSettings {
  const prev = getVoiceTuningSettings();
  const next: VoiceTuningSettings = {
    rate:
      typeof patch.rate === 'number' && Number.isFinite(patch.rate)
        ? Math.max(0.7, Math.min(1.3, Number(patch.rate.toFixed(2))))
        : prev.rate,
    pitch:
      typeof patch.pitch === 'number' && Number.isFinite(patch.pitch)
        ? Math.max(0.75, Math.min(1.35, Number(patch.pitch.toFixed(2))))
        : prev.pitch,
    pitchManuallySet:
      typeof patch.pitchManuallySet === 'boolean'
        ? patch.pitchManuallySet
        : typeof patch.pitch === 'number'
        ? true
        : prev.pitchManuallySet,
    smoothness:
      typeof patch.smoothness === 'number' && Number.isFinite(patch.smoothness)
        ? Math.max(0, Math.min(1, Number(patch.smoothness.toFixed(2))))
        : prev.smoothness,
    volume:
      typeof patch.volume === 'number' && Number.isFinite(patch.volume)
        ? Math.max(0.3, Math.min(1, Number(patch.volume.toFixed(2))))
        : prev.volume,
    duckMusicOnSpeak:
      typeof patch.duckMusicOnSpeak === 'boolean' ? patch.duckMusicOnSpeak : prev.duckMusicOnSpeak,
    bargeInMusicAction:
      patch.bargeInMusicAction === 'pause' || patch.bargeInMusicAction === 'duck'
        ? patch.bargeInMusicAction
        : prev.bargeInMusicAction,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(VOICE_TUNING_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export function resetVoiceTuningSettings(): VoiceTuningSettings {
  const sel = selectFreshNativeVoice();
  const autoPitch = getAutoPitchForVoiceName(sel.voice?.name);
  return saveVoiceTuningSettings({
    rate: SHERPA_TTS_FIXED_PROFILE.defaultRate,
    pitch: autoPitch,
    pitchManuallySet: false,
    smoothness: SHERPA_TTS_FIXED_PROFILE.defaultSmoothness,
    volume: SHERPA_TTS_FIXED_PROFILE.defaultVolume,
    duckMusicOnSpeak: true,
    bargeInMusicAction: 'duck',
  });
}

export function resolveEffectiveVoiceParams(voiceName?: string | null): {
  rate: number;
  pitch: number;
  smoothness: number;
  volume: number;
  noiseScale: number;
  noiseScaleW: number;
} {
  const tuning = getVoiceTuningSettings();
  const pitch = tuning.pitchManuallySet ? tuning.pitch : getAutoPitchForVoiceName(voiceName);
  // Valores estáveis e fixos (nunca aleatórios) ajustados levemente pela suavidade escolhida
  const noiseScale = Number((SHERPA_TTS_FIXED_PROFILE.noiseScale - tuning.smoothness * 0.08).toFixed(2));
  const noiseScaleW = Number((SHERPA_TTS_FIXED_PROFILE.noiseScaleW - tuning.smoothness * 0.07).toFixed(2));
  return {
    rate: tuning.rate,
    pitch,
    smoothness: tuning.smoothness,
    volume: tuning.volume,
    noiseScale: Math.max(0.32, Math.min(0.55, noiseScale)),
    noiseScaleW: Math.max(0.42, Math.min(0.65, noiseScaleW)),
  };
}

export function listDetectedPortugueseVoices(): Array<{ name: string; lang: string; tag: string }> {
  const sel = selectFreshNativeVoice();
  return sel.ptVoices.map((v) => {
    const tag = /let[ií]cia|rhvoice/i.test(v.name)
      ? 'RHVoice'
      : /\bdii\b|sherpa/i.test(v.name)
      ? 'SherpaTTS'
      : v.lang;
    return { name: v.name, lang: v.lang, tag };
  });
}

interface CachedTtsAudioEntry {
  base64: string;
  mimeType: string;
  sizeKb: number;
  model: string;
  provider: TtsProvider;
  voice: string;
}

const ttsAudioCache = new Map<string, CachedTtsAudioEntry>();
let ttsCallsThisTurn = 0;
let ttsCacheHits = 0;
let ttsFirstAudioMs: number | null = null;
let ttsLastVoiceUsed: string = DEFAULT_EDGE_VOICE_ID;

export function getTtsProviderPreference(): TtsProvider {
  if (typeof window === 'undefined') return 'edge';
  try {
    const saved = window.localStorage.getItem(TTS_PROVIDER_STORAGE_KEY);
    return saved === 'gemini' ? 'gemini' : 'edge';
  } catch {
    return 'edge';
  }
}

export function setTtsProviderPreference(provider: TtsProvider): void {
  const safe: TtsProvider = provider === 'gemini' ? 'gemini' : 'edge';
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(TTS_PROVIDER_STORAGE_KEY, safe);
    } catch {
      // ignore
    }
  }
  pushTtsDiagnostic(
    'info',
    safe === 'edge'
      ? 'Motor principal alterado para Edge TTS (sem quota).'
      : 'Gemini TTS opcional ativado manualmente (com failover automático para Edge TTS).'
  );
}

export function getEdgeTtsVoicePreference(): EdgeTtsVoice {
  if (typeof window === 'undefined') return DEFAULT_EDGE_VOICE_ID;
  try {
    const saved = window.localStorage.getItem(EDGE_VOICE_STORAGE_KEY);
    return saved === 'pt-PT-RaquelNeural' ? 'pt-PT-RaquelNeural' : DEFAULT_EDGE_VOICE_ID;
  } catch {
    return DEFAULT_EDGE_VOICE_ID;
  }
}

export function setEdgeTtsVoicePreference(voice: EdgeTtsVoice): void {
  const safe: EdgeTtsVoice =
    voice === 'pt-PT-RaquelNeural' ? 'pt-PT-RaquelNeural' : DEFAULT_EDGE_VOICE_ID;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(EDGE_VOICE_STORAGE_KEY, safe);
    } catch {
      // ignore
    }
  }
  ttsLastVoiceUsed = safe;
  pushTtsDiagnostic('info', `Voz Edge TTS alterada para ${safe}.`);
}

let mobileAudioUnlocked = false;
let mobileTtsUnlocked = false;
let mobileTtsUnlockState: TtsUnlockState = 'locked';
let ttsUnlockInFlight = false;
let ttsLastError: string | null = null;
let ttsLastEngine: 'edge' | 'gemini' | 'cache' | 'native' = 'edge';
let ttsLastServerStatus = '—';
let ttsLastServerSizeKb: number | null = null;
let ttsLastPlayStatus = '—';
const ttsDiagnosticLogs: TtsDiagnosticEntry[] = [];
const ttsDiagnosticListeners = new Set<() => void>();

function formatTtsTimeNow(): string {
  try {
    return new Date().toLocaleTimeString('pt-PT', { hour12: false });
  } catch {
    return '00:00:00';
  }
}

function notifyTtsDiagnosticListeners(): void {
  ttsDiagnosticListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore
    }
  });
}

function readRawTtsFlags(): {
  supported: boolean;
  voicesCount: number;
  selectedVoice: string;
  speaking: boolean;
  pending: boolean;
  paused: boolean;
} {
  if (typeof window === 'undefined') {
    return {
      supported: false,
      voicesCount: 0,
      selectedVoice: 'N/D',
      speaking: false,
      pending: false,
      paused: false,
    };
  }
  const hasSpeech = 'speechSynthesis' in window;
  let voicesCount = 0;
  let speaking = sharedTtsAudioBusy;
  let pending = false;
  let paused = false;
  if (hasSpeech) {
    try {
      voicesCount = window.speechSynthesis.getVoices()?.length || 0;
      speaking = speaking || Boolean(window.speechSynthesis.speaking);
      pending = Boolean(window.speechSynthesis.pending);
      paused = Boolean(window.speechSynthesis.paused);
    } catch {
      // ignore
    }
  }
  const fresh = hasSpeech ? selectFreshNativeVoice() : null;
  const selected = fresh?.voice
    ? `${fresh.voice.name} (${fresh.voice.lang})`
    : 'sem voz pt no sistema';
  return {
    supported: hasSpeech || typeof Audio !== 'undefined',
    voicesCount: fresh?.voices.length || voicesCount,
    selectedVoice: selected,
    speaking,
    pending,
    paused,
  };
}

function pushTtsDiagnostic(level: 'info' | 'warn' | 'error', message: string): void {
  const flags = readRawTtsFlags();
  if (level === 'error') {
    ttsLastError = message;
  }
  const entry: TtsDiagnosticEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: formatTtsTimeNow(),
    level,
    message,
    unlocked: mobileTtsUnlocked,
    voicesCount: flags.voicesCount,
    selectedVoice: flags.selectedVoice,
    speaking: flags.speaking,
    pending: flags.pending,
    paused: flags.paused,
  };
  ttsDiagnosticLogs.unshift(entry);
  if (ttsDiagnosticLogs.length > 60) {
    ttsDiagnosticLogs.length = 60;
  }
  if (typeof console !== 'undefined') {
    const line = `[SARA TTS] ${message} | unlocked=${entry.unlocked} | engine=${ttsLastEngine} | server=${ttsLastServerStatus} | play=${ttsLastPlayStatus}`;
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.info(line);
  }
  notifyTtsDiagnosticListeners();
}

function applySpeechContentGuard(
  rawText: string,
  source: SpeechSource,
  responseId: string,
  allowRestrictedTopics = false
): string {
  const res = validateAndFilterSpeechText(rawText, {
    source,
    allowRestrictedTopics,
  });
  for (const b of res.blockedFragments) {
    pushTtsDiagnostic(
      'warn',
      `[VOZ BLOQUEADO] origem=${source} | resp=${responseId || 'n/a'} | motivo=${b.reason} | trecho="${b.text}"`
    );
  }
  if (!res.allowedText && rawText.trim()) {
    pushTtsDiagnostic(
      'warn',
      `[VOZ BLOQUEADO TOTAL] origem=${source} | resp=${responseId || 'n/a'} | nada enviado para a voz`
    );
  }
  return res.allowedText;
}

export function isMobileTtsUnlocked(): boolean {
  return mobileTtsUnlocked;
}

export function getTtsStatusSnapshot(): TtsStatusSnapshot {
  const flags = readRawTtsFlags();
  return {
    supported: flags.supported,
    unlocked: mobileTtsUnlocked,
    unlockState: mobileTtsUnlockState,
    provider: getTtsProviderPreference(),
    edgeVoice: getEdgeTtsVoicePreference(),
    engine: ttsLastEngine,
    lastVoiceUsed: ttsLastVoiceUsed,
    firstAudioMs: ttsFirstAudioMs,
    lastServerStatus: ttsLastServerStatus,
    lastServerSizeKb: ttsLastServerSizeKb,
    lastPlayStatus: ttsLastPlayStatus,
    callsLastTurn: ttsCallsThisTurn,
    maxCallsPerTurn: MAX_TTS_BLOCKS_PER_TURN,
    cacheHits: ttsCacheHits,
    voicesCount: flags.voicesCount,
    selectedVoice: flags.selectedVoice,
    speaking: flags.speaking,
    pending: flags.pending,
    paused: flags.paused,
    silenced: saraSilenciada,
    callMode: saraModoChamada,
    lastError: ttsLastError,
  };
}

export function getTtsDiagnosticLogs(): TtsDiagnosticEntry[] {
  return ttsDiagnosticLogs.slice();
}

export function clearTtsDiagnosticLogs(): void {
  ttsDiagnosticLogs.length = 0;
  ttsLastError = null;
  notifyTtsDiagnosticListeners();
}

export function subscribeTtsDiagnostics(cb: () => void): () => void {
  ttsDiagnosticListeners.add(cb);
  return () => {
    ttsDiagnosticListeners.delete(cb);
  };
}

/**
 * Desbloqueia AudioContext e o elemento <audio> reutilizável com um WAV silencioso válido.
 * NÃO usa speechSynthesis com texto vazio (isso causava synthesis-failed em Androids).
 */
export function unlockMobileAudio(forceRetry = false): void {
  if (typeof window === 'undefined') return;

  // 1. Criar ou retomar AudioContext dentro do gesto do utilizador
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioCtx) {
      if (!speechKeepAliveAudioCtx) {
        speechKeepAliveAudioCtx = new AudioCtx();
      }
      if (speechKeepAliveAudioCtx.state === 'suspended') {
        void speechKeepAliveAudioCtx
          .resume()
          .then(() => {
            if (speechKeepAliveAudioCtx?.state === 'running') {
              mobileAudioUnlocked = true;
            }
          })
          .catch(() => {});
      }
      if (!mobileAudioUnlocked && speechKeepAliveAudioCtx.state === 'running') {
        mobileAudioUnlocked = true;
      }
    }
  } catch {
    // ignore WebAudio errors
  }

  // 2. Pré-carregar lista de vozes passivamente (para fallback, sem nunca falar primer vazio!)
  try {
    if ('speechSynthesis' in window) {
      pickBestFemalePortugueseVoice();
    }
  } catch {
    // ignore
  }

  // 3. Desbloquear o único elemento <audio> reutilizável com WAV silencioso válido
  try {
    const audioEl = ensureSharedTtsAudioElement();
    if (!audioEl) return;

    const shouldUnlockEl =
      !sharedTtsAudioBusy && (!mobileTtsUnlocked || forceRetry) && !ttsUnlockInFlight;
    if (!shouldUnlockEl) return;

    ttsUnlockInFlight = true;
    mobileTtsUnlockState = mobileTtsUnlocked ? 'unlocked' : 'attempting';
    audioEl.src = getValidSilentWavDataUri();
    audioEl.volume = 1;
    audioEl.muted = false;

    const playPromise = audioEl.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          ttsUnlockInFlight = false;
          // Se nenhuma reprodução real assumiu entretanto, pausa e repõe o tempo
          if (!sharedTtsAudioBusy) {
            try {
              audioEl.pause();
              audioEl.currentTime = 0;
            } catch {
              // ignore
            }
          }
          const wasUnlocked = mobileTtsUnlocked;
          mobileTtsUnlocked = true;
          mobileTtsUnlockState = 'unlocked';
          if (!wasUnlocked) {
            pushTtsDiagnostic('info', 'Áudio HTML desbloqueado no toque (WAV silencioso válido aceite).');
          } else {
            notifyTtsDiagnosticListeners();
          }
        })
        .catch((err: any) => {
          ttsUnlockInFlight = false;
          if (!mobileTtsUnlocked) {
            mobileTtsUnlockState = 'error';
          }
          const reason = `${err?.name || 'Erro'}: ${err?.message || String(err)}`;
          pushTtsDiagnostic('warn', `play() de desbloqueio rejeitado (${reason}).`);
        });
    } else {
      ttsUnlockInFlight = false;
      mobileTtsUnlocked = true;
      mobileTtsUnlockState = 'unlocked';
      notifyTtsDiagnosticListeners();
    }
  } catch (err: any) {
    ttsUnlockInFlight = false;
    if (!mobileTtsUnlocked) {
      mobileTtsUnlockState = 'error';
    }
    pushTtsDiagnostic('warn', `Exceção ao desbloquear elemento <audio>: ${err?.message || String(err)}`);
  }
}

interface ServerTtsResult {
  ok: boolean;
  blobUrl?: string;
  sizeKb?: number;
  mimeType?: string;
  model?: string;
  provider?: TtsProvider;
  voice?: string;
  elapsedMs?: number;
  httpStatus?: number;
  error?: string;
  fromCache?: boolean;
}

function buildTtsCacheKey(
  text: string,
  provider: TtsProvider,
  voice: string,
  lang = 'pt-PT'
): string {
  return `${provider}|${lang}|${voice}|${String(text || '').trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

function base64ToAudioBlobUrl(base64: string, mimeType: string): { url: string; sizeKb: number } {
  const clean = base64.replace(/^data:audio\/[^;]+;base64,/i, '').replace(/\s+/g, '');
  const binary = atob(clean);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/mpeg' });
  const url = URL.createObjectURL(blob);
  return { url, sizeKb: Number((blob.size / 1024).toFixed(1)) };
}

async function requestServerTtsAudio(
  text: string,
  signal?: AbortSignal,
  overrideVoice?: string,
  lang = 'pt-PT',
  meta?: { source?: SpeechSource; responseId?: string }
): Promise<ServerTtsResult> {
  const src: SpeechSource = meta?.source || activeSpeechSource || 'assistant_reply';
  const respId = meta?.responseId || activeSpeechResponseId || 'n/a';
  const trimmedText = applySpeechContentGuard(String(text || '').trim(), src, respId);
  if (!trimmedText) {
    return { ok: false, error: 'blocked-or-empty-text' };
  }
  pushTtsDiagnostic(
    'info',
    `[VOZ FALADA] motor=${getTtsProviderPreference()} | origem=${src} | resp=${respId} | texto="${trimmedText.slice(0, 260)}"`
  );

  const provider = getTtsProviderPreference();
  const edgeVoice = (overrideVoice && overrideVoice.startsWith('pt-')
    ? overrideVoice
    : getEdgeTtsVoicePreference()) as EdgeTtsVoice;
  const activeVoiceKey = provider === 'gemini' ? 'Kore' : edgeVoice;

  // 1. Cache em memória (0 chamadas ao servidor; "Testar voz" reutiliza cache instantaneamente)
  const cacheKey = buildTtsCacheKey(trimmedText, provider, activeVoiceKey, lang);
  const cached = ttsAudioCache.get(cacheKey);
  if (cached) {
    ttsCacheHits += 1;
    ttsAudioCache.delete(cacheKey);
    ttsAudioCache.set(cacheKey, cached);
    const { url } = base64ToAudioBlobUrl(cached.base64, cached.mimeType);
    ttsLastEngine = 'cache';
    ttsLastVoiceUsed = cached.voice || activeVoiceKey;
    ttsLastServerStatus = `CACHE HIT (${cached.model})`;
    ttsLastServerSizeKb = cached.sizeKb;
    pushTtsDiagnostic(
      'info',
      `TTS cache HIT (0ms rede) | ${cached.model} | ${cached.sizeKb} KB | hits=${ttsCacheHits}`
    );
    return {
      ok: true,
      blobUrl: url,
      sizeKb: cached.sizeKb,
      mimeType: cached.mimeType,
      model: cached.model,
      provider: cached.provider,
      voice: cached.voice,
      httpStatus: 200,
      fromCache: true,
    };
  }

  if (ttsCallsThisTurn >= MAX_TTS_BLOCKS_PER_TURN) {
    return { ok: false, error: 'block-cap-reached' };
  }

  ttsCallsThisTurn += 1;
  const reqT0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  // Só envia chave Gemini se o utilizador ativou manualmente Gemini TTS
  if (provider === 'gemini') {
    const customKey = ttsApiKeyProvider?.();
    if (customKey) {
      headers['x-gemini-api-key'] = customKey;
    }
  }

  try {
    const resp = await fetch('/api/jarvis', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'tts_speak',
        provider,
        text: trimmedText,
        voice: edgeVoice,
        edgeVoice,
        geminiVoice: 'Kore',
        lang,
      }),
      signal,
    });
    const raw = await resp.text();
    let data: any = {};
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      data = {};
    }
    const elapsedMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - reqT0
    );

    if (!resp.ok || !data?.ok || !data?.audioBase64) {
      const errMsg = String(
        data?.apiError || data?.error || raw.replace(/\s+/g, ' ').trim().slice(0, 260) || `HTTP ${resp.status}`
      );
      ttsLastServerSizeKb = null;
      ttsLastServerStatus = `ERRO ${provider.toUpperCase()} (${resp.status})`;
      pushTtsDiagnostic(
        'error',
        `TTS ${provider.toUpperCase()} ERRO | HTTP ${resp.status} | ${elapsedMs}ms | bloco ${ttsCallsThisTurn}/${MAX_TTS_BLOCKS_PER_TURN} | ${errMsg}`
      );
      return { ok: false, httpStatus: resp.status, error: errMsg, model: data?.modelTried, provider };
    }

    const base64Str = String(data.audioBase64);
    const mimeType = String(data.mimeType || 'audio/mpeg');
    const { url, sizeKb } = base64ToAudioBlobUrl(base64Str, mimeType);
    const actualProvider: TtsProvider = data.provider === 'gemini' ? 'gemini' : 'edge';
    const actualVoice = String(data.voice || activeVoiceKey);
    const modelName = String(data.model || (actualProvider === 'edge' ? `edge-tts:${actualVoice}` : 'gemini-tts'));
    const finalSizeKb = Number(data.sizeKb || sizeKb || 0);

    if (ttsAudioCache.size >= TTS_CACHE_MAX_ENTRIES) {
      const oldestKey = ttsAudioCache.keys().next().value;
      if (oldestKey) ttsAudioCache.delete(oldestKey);
    }
    ttsAudioCache.set(cacheKey, {
      base64: base64Str,
      mimeType,
      sizeKb: finalSizeKb,
      model: modelName,
      provider: actualProvider,
      voice: actualVoice,
    });

    ttsLastEngine = actualProvider;
    ttsLastVoiceUsed = actualVoice;
    ttsLastServerStatus = data.fallbackFrom
      ? `OK ${actualProvider.toUpperCase()} (fallback de ${data.fallbackFrom})`
      : `OK (${modelName})`;
    ttsLastServerSizeKb = finalSizeKb;
    pushTtsDiagnostic(
      'info',
      `TTS OK | motor=${actualProvider} | voz=${actualVoice} | ${finalSizeKb} KB | ${elapsedMs}ms | bloco ${ttsCallsThisTurn}/${MAX_TTS_BLOCKS_PER_TURN}${
        data.fallbackFrom ? ` | fallback de ${data.fallbackFrom}: ${String(data.geminiError || '').slice(0, 120)}` : ''
      }`
    );
    return {
      ok: true,
      blobUrl: url,
      sizeKb: finalSizeKb,
      mimeType,
      model: modelName,
      provider: actualProvider,
      voice: actualVoice,
      elapsedMs,
      httpStatus: resp.status,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, error: 'aborted' };
    }
    const msg = String(err?.message || err || 'Erro de rede');
    ttsLastServerStatus = 'ERRO rede';
    ttsLastServerSizeKb = null;
    pushTtsDiagnostic('error', `TTS ${provider.toUpperCase()} ERRO rede: ${msg}`);
    return { ok: false, error: msg, provider };
  }
}

function playBlobOnSharedAudioElement(
  blobUrl: string,
  sizeKb: number,
  textForTimeout: string,
  isStillActive: () => boolean,
  onPlaybackState?: (playing: boolean) => void
): Promise<{ played: boolean; reason: string }> {
  return new Promise((resolve) => {
    const audioEl = ensureSharedTtsAudioElement();
    if (!audioEl || !isStillActive()) {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        // ignore
      }
      resolve({ played: false, reason: audioEl ? 'cancelled' : 'no-audio-element' });
      return;
    }

    // Cancela qualquer blob anterior ainda preso no elemento único
    revokeSharedBlobUrl();
    sharedTtsCurrentBlobUrl = blobUrl;
    sharedTtsAudioBusy = true;

    let done = false;
    let playingNotified = false;
    let lastCheckedTime = 0;
    let safetyTimer: ReturnType<typeof setTimeout> | null = null;

    const notifyPlaying = (playing: boolean) => {
      if (playing) {
        if (!playingNotified && !done && isStillActive()) {
          playingNotified = true;
          onPlaybackState?.(true);
          realAudioStartListener?.(
            typeof performance !== 'undefined' ? performance.now() : Date.now()
          );
        }
      } else if (playingNotified) {
        playingNotified = false;
        onPlaybackState?.(false);
      }
    };

    const finish = (played: boolean, reason: string) => {
      if (done) return;
      done = true;
      notifyPlaying(false);
      if (safetyTimer) {
        clearTimeout(safetyTimer);
        safetyTimer = null;
      }
      if (sharedTtsAudioEl === audioEl) {
        audioEl.onended = null;
        audioEl.onerror = null;
        audioEl.onloadedmetadata = null;
        audioEl.onplaying = null;
        audioEl.onpause = null;
        audioEl.ontimeupdate = null;
      }
      sharedTtsAudioBusy = false;
      if (sharedTtsCurrentBlobUrl === blobUrl) {
        revokeSharedBlobUrl();
      } else {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // ignore
        }
      }
      notifyTtsDiagnosticListeners();
      resolve({ played, reason });
    };

    const baseTimeoutMs = Math.min(35000, Math.max(9000, textForTimeout.length * 145));
    safetyTimer = setTimeout(() => {
      pushTtsDiagnostic('warn', 'Áudio servidor: timeout de segurança (ended não disparou).');
      try {
        audioEl.pause();
      } catch {
        // ignore
      }
      finish(true, 'timeout');
    }, baseTimeoutMs);

    audioEl.onloadedmetadata = () => {
      if (done) return;
      if (Number.isFinite(audioEl.duration) && audioEl.duration > 0.2) {
        if (safetyTimer) clearTimeout(safetyTimer);
        const exactMs = Math.min(45000, Math.max(4000, Math.round(audioEl.duration * 1000) + 2500));
        safetyTimer = setTimeout(() => {
          pushTtsDiagnostic('warn', 'Áudio servidor: timeout pós-duração.');
          try {
            audioEl.pause();
          } catch {
            // ignore
          }
          finish(true, 'timeout');
        }, exactMs);
      }
    };

    let fadeOutTriggered = false;
    audioEl.onplaying = () => {
      if (done || !isStillActive()) return;
      if (!audioEl.paused) {
        triggerShortFadeIn(audioEl, 0.018);
        notifyPlaying(true);
      }
    };
    audioEl.ontimeupdate = () => {
      if (done || !isStillActive()) return;
      if (!audioEl.paused && audioEl.currentTime > 0.02 && audioEl.currentTime >= lastCheckedTime) {
        lastCheckedTime = audioEl.currentTime;
        notifyPlaying(true);
        // Fade-out suave 45ms antes do fim para evitar corte seco entre frases
        if (
          !fadeOutTriggered &&
          Number.isFinite(audioEl.duration) &&
          audioEl.duration > 0.2 &&
          audioEl.duration - audioEl.currentTime <= 0.065
        ) {
          fadeOutTriggered = true;
          triggerShortFadeOut(audioEl, 0.032);
        }
      }
    };
    audioEl.onpause = () => {
      if (!done) {
        notifyPlaying(false);
      }
    };
    audioEl.onended = () => {
      pushTtsDiagnostic('info', `Áudio servidor concluído (${sizeKb} KB).`);
      finish(true, 'ended');
    };
    audioEl.onerror = () => {
      const code = audioEl.error?.code;
      const errMsg = audioEl.error?.message || `code=${code ?? 'desconhecido'}`;
      ttsLastPlayStatus = `rejeitado (${errMsg})`;
      pushTtsDiagnostic('error', `Erro ao reproduzir áudio servidor: ${errMsg}`);
      finish(false, errMsg);
    };

    try {
      const tuning = getVoiceTuningSettings();
      const dspActive = applyAudioSmoothingChain(audioEl, {
        smoothness: tuning.smoothness,
        volume: tuning.volume,
      });
      audioEl.src = blobUrl;
      audioEl.muted = false;
      audioEl.currentTime = 0;
      audioEl.playbackRate = Math.max(0.75, Math.min(1.25, tuning.rate));
      try {
        (audioEl as any).preservesPitch = true;
        (audioEl as any).webkitPreservesPitch = true;
      } catch {
        // ignore
      }
      if (!dspActive) {
        audioEl.volume = tuning.volume;
      }
      const p = audioEl.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (done) return;
          mobileTtsUnlocked = true;
          mobileTtsUnlockState = 'unlocked';
          ttsLastPlayStatus = 'aceite';
          pushTtsDiagnostic(
            'info',
            `play() aceite (${sizeKb} KB) | vel=${tuning.rate.toFixed(2)} | suav=${Math.round(tuning.smoothness * 100)}% | vol=${Math.round(tuning.volume * 100)}% | dsp=${dspActive ? 'filtro+comp+reverb+fade' : 'direto'}`
          );
        }).catch((err: any) => {
          if (done) return;
          const reason = `${err?.name || 'Erro'}: ${err?.message || String(err)}`;
          ttsLastPlayStatus = `rejeitado (${err?.name || 'Erro'})`;
          pushTtsDiagnostic('error', `play() rejeitado: ${reason}`);
          finish(false, reason);
        });
      } else {
        mobileTtsUnlocked = true;
        mobileTtsUnlockState = 'unlocked';
        ttsLastPlayStatus = 'aceite';
        pushTtsDiagnostic('info', `play() aceite (${sizeKb} KB).`);
      }
    } catch (err: any) {
      const reason = `${err?.name || 'Erro'}: ${err?.message || String(err)}`;
      ttsLastPlayStatus = `rejeitado (${err?.name || 'Erro'})`;
      pushTtsDiagnostic('error', `Exceção em audio.play(): ${reason}`);
      finish(false, reason);
    }
  });
}

function normalizeVoiceLangTag(lang: string | undefined): string {
  return String(lang || '').trim().toLowerCase().replace(/_/g, '-');
}

function getAllSpeechVoicesSafe(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  try {
    return window.speechSynthesis.getVoices() || [];
  } catch {
    return [];
  }
}

function pickPreferredVoiceFromList(pool: SpeechSynthesisVoice[]): SpeechSynthesisVoice {
  // Seleção determinística da voz feminina mais suave em português (Sherpa Piper/VITS Dii -> RHVoice Letícia -> Google feminina)
  const sherpaDii = pool.find((v) => /\bdii\b/i.test(v.name));
  if (sherpaDii) return sherpaDii;

  const sherpaOther = pool.find(
    (v) => /sherpa|piper|vits/i.test(v.name) && !/male|duarte|antonio|antónio|daniel|pedro/i.test(v.name)
  );
  if (sherpaOther) return sherpaOther;

  const rhvoiceLeticia = pool.find((v) => /let[ií]cia/i.test(v.name));
  if (rhvoiceLeticia) return rhvoiceLeticia;

  const rhvoiceAny = pool.find((v) => /rhvoice/i.test(v.name));
  if (rhvoiceAny) return rhvoiceAny;

  const googleFemale = pool.find(
    (v) =>
      /google/i.test(v.name) &&
      !/male|duarte|antonio|antónio|daniel|pedro/i.test(v.name)
  );
  if (googleFemale) return googleFemale;

  const preferredFemale = pool.find((v) =>
    /francisca|raquel|maria|joana|luciana|vitoria|vitória|camila|ines|inês|fernanda|helena|female/i.test(
      v.name
    )
  );
  if (preferredFemale) return preferredFemale;

  const nonMale = pool.find(
    (v) => !/duarte|antonio|antónio|daniel|pedro|ricardo|tiago|male/i.test(v.name)
  );
  return nonMale || pool[0];
}

function selectFreshNativeVoice(providedVoices?: SpeechSynthesisVoice[]): {
  voices: SpeechSynthesisVoice[];
  ptVoices: SpeechSynthesisVoice[];
  voice: SpeechSynthesisVoice | null;
  tier: 'pt-BR' | 'pt-PT' | 'pt' | 'other' | 'none';
  hasPt: boolean;
} {
  // Relê sempre getVoices() fresco — zero cache de lista antiga
  const voices = providedVoices ?? getAllSpeechVoicesSafe();
  const ptVoices = voices.filter((v) => normalizeVoiceLangTag(v.lang).startsWith('pt'));

  const ptBrVoices = ptVoices.filter((v) => normalizeVoiceLangTag(v.lang).startsWith('pt-br'));
  if (ptBrVoices.length > 0) {
    return {
      voices,
      ptVoices,
      voice: pickPreferredVoiceFromList(ptBrVoices),
      tier: 'pt-BR',
      hasPt: true,
    };
  }

  const ptPtVoices = ptVoices.filter((v) => normalizeVoiceLangTag(v.lang).startsWith('pt-pt'));
  if (ptPtVoices.length > 0) {
    return {
      voices,
      ptVoices,
      voice: pickPreferredVoiceFromList(ptPtVoices),
      tier: 'pt-PT',
      hasPt: true,
    };
  }

  if (ptVoices.length > 0) {
    return {
      voices,
      ptVoices,
      voice: pickPreferredVoiceFromList(ptVoices),
      tier: 'pt',
      hasPt: true,
    };
  }

  // Sem voz pt: ordem explícita -> só depois outras vozes do sistema
  if (voices.length > 0) {
    return {
      voices,
      ptVoices: [],
      voice: voices[0],
      tier: 'other',
      hasPt: false,
    };
  }

  return {
    voices: [],
    ptVoices: [],
    voice: null,
    tier: 'none',
    hasPt: false,
  };
}

function formatPtVoicesForLog(voices: SpeechSynthesisVoice[]): string {
  const ptVoices = voices.filter((v) => normalizeVoiceLangTag(v.lang).startsWith('pt'));
  if (ptVoices.length > 0) {
    return ptVoices.map((v) => `${v.name} (${v.lang})`).join(', ');
  }
  if (voices.length === 0) {
    return 'sem voz pt no sistema (0 vozes no motor)';
  }
  const sample = voices
    .slice(0, 8)
    .map((v) => `${v.name} (${v.lang || 'sem-lang'})`)
    .join(', ');
  return `sem voz pt no sistema (outras=${voices.length}: ${sample}${voices.length > 8 ? ', ...' : ''})`;
}

function waitForSpeechVoices(timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve([]);
      return;
    }
    // Relê sempre fresco primeiro
    const existing = getAllSpeechVoicesSafe();
    if (existing.length > 0) {
      resolve(existing);
      return;
    }

    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      try {
        window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
      } catch {
        // ignore
      }
      resolve(getAllSpeechVoicesSafe());
    };
    const onVoices = () => finish();

    try {
      if (typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', onVoices);
      } else {
        const prev = window.speechSynthesis.onvoiceschanged;
        window.speechSynthesis.onvoiceschanged = (ev) => {
          try {
            if (typeof prev === 'function') prev.call(window.speechSynthesis, ev);
          } catch {
            // ignore
          }
          finish();
        };
      }
    } catch {
      finish();
      return;
    }

    timer = setTimeout(finish, timeoutMs);
  });
}

/**
 * Reserva/Teste nativo (speechSynthesis) sem cache de vozes.
 * Relê getVoices() a cada chamada, espera voiceschanged se vier vazio,
 * escolhe por ordem pt-BR -> pt-PT -> qualquer pt -> outras, sempre com lang = "pt-BR".
 * Se não houver voz pt, comunica claramente "sem voz pt no sistema" em vez de timeout silencioso.
 */
function speakRealSentenceNativeFallback(
  phrase: string,
  isStillActive: () => boolean,
  onPlaybackState?: (playing: boolean) => void,
  meta?: { source?: SpeechSource; responseId?: string }
): Promise<{ played: boolean; reason: string }> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !isStillActive()) {
      resolve({ played: false, reason: 'speechSynthesis-unavailable' });
      return;
    }

    ttsLastEngine = 'native';
    const src: SpeechSource = meta?.source || activeSpeechSource || 'assistant_reply';
    const respId = meta?.responseId || activeSpeechResponseId || 'n/a';
    const cleanText = applySpeechContentGuard(String(phrase || '').trim(), src, respId);
    if (!cleanText) {
      resolve({ played: false, reason: 'blocked-or-empty-text' });
      return;
    }
    pushTtsDiagnostic(
      'info',
      `[VOZ FALADA] motor=native | origem=${src} | resp=${respId} | texto="${cleanText.slice(0, 260)}"`
    );

    void (async () => {
      const voices = await waitForSpeechVoices(1500);
      if (!isStillActive()) {
        resolve({ played: false, reason: 'cancelled' });
        return;
      }

      const selection = selectFreshNativeVoice(voices);
      const ptListLog = formatPtVoicesForLog(selection.voices);
      const totalCount = selection.voices.length;
      const ptCount = selection.ptVoices.length;

      if (!selection.hasPt) {
        const fallbackNote = selection.voice
          ? ` | outra disponível: ${selection.voice.name} (${selection.voice.lang})`
          : '';
        ttsLastVoiceUsed = 'sem voz pt no sistema';
        ttsLastPlayStatus = 'sem voz pt no sistema';
        pushTtsDiagnostic(
          'warn',
          `sem voz pt no sistema | total=${totalCount} vozes | pt=${ptCount} | lista: ${ptListLog}${fallbackNote}`
        );
        resolve({ played: false, reason: 'sem voz pt no sistema' });
        return;
      }

      const selectedVoice = selection.voice!;
      const chosenLabel = `${selectedVoice.name} (${selectedVoice.lang})`;
      const effectiveParams = resolveEffectiveVoiceParams(selectedVoice.name);
      const engineKind = /sherpa|piper|vits|\bdii\b/i.test(selectedVoice.name)
        ? SHERPA_TTS_FIXED_PROFILE.model
        : /rhvoice|let[ií]cia/i.test(selectedVoice.name)
        ? 'rhvoice-pt'
        : 'system-tts-pt';
      ttsLastVoiceUsed = chosenLabel;
      pushTtsDiagnostic(
        'info',
        `Nativo válido | modelo=${engineKind} | speaker="${selectedVoice.name}" | lang=pt-BR | vel=${effectiveParams.rate.toFixed(2)} | tom=${effectiveParams.pitch.toFixed(2)} | vol=${Math.round(effectiveParams.volume * 100)}% | suav=${Math.round(effectiveParams.smoothness * 100)}% | noiseScale=${effectiveParams.noiseScale} | noiseScaleW=${effectiveParams.noiseScaleW} | total=${totalCount} vozes | pt=${ptCount}: ${ptListLog}`
      );

      let done = false;
      let startedNotified = false;
      let keepAlive: ReturnType<typeof setInterval> | null = null;
      let safetyTimer: ReturnType<typeof setTimeout> | null = null;

      // SEMPRE lang pt-BR (nunca pt-MZ nem idioma do sistema) com parâmetros suaves fixos dos sliders
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = 'pt-BR';
      utterance.voice = selectedVoice;
      utterance.volume = effectiveParams.volume;
      utterance.rate = effectiveParams.rate;
      utterance.pitch = effectiveParams.pitch;
      anchorUtterance(utterance);

      const finish = (played: boolean, reason: string) => {
        if (done) return;
        done = true;
        if (startedNotified) {
          startedNotified = false;
          onPlaybackState?.(false);
        }
        if (keepAlive) clearInterval(keepAlive);
        if (safetyTimer) clearTimeout(safetyTimer);
        releaseUtterance(utterance);
        notifyTtsDiagnosticListeners();
        resolve({ played, reason });
      };

      utterance.onstart = () => {
        ttsLastPlayStatus = 'aceite (nativo pt-BR)';
        pushTtsDiagnostic(
          'info',
          `Nativo pt-BR iniciou (onstart) | voz=${chosenLabel} | lang=pt-BR`
        );
        if (!done && isStillActive() && !startedNotified) {
          startedNotified = true;
          onPlaybackState?.(true);
          realAudioStartListener?.(
            typeof performance !== 'undefined' ? performance.now() : Date.now()
          );
        }
      };
      utterance.onpause = () => {
        if (startedNotified) {
          startedNotified = false;
          onPlaybackState?.(false);
        }
        try {
          if (window.speechSynthesis.paused) window.speechSynthesis.resume();
        } catch {
          // ignore
        }
      };
      utterance.onend = () => {
        pushTtsDiagnostic('info', `Nativo pt-BR concluído (onend) | voz=${chosenLabel}`);
        finish(true, 'ended');
      };
      utterance.onerror = (ev: any) => {
        const errKind = String(ev?.error || 'desconhecido');
        const allVoicesNow = getAllSpeechVoicesSafe();
        const voicesDiag = formatPtVoicesForLog(allVoicesNow);
        if (errKind !== 'canceled' && errKind !== 'interrupted') {
          ttsLastPlayStatus = `erro nativo (${errKind})`;
          pushTtsDiagnostic(
            'error',
            `Nativo pt-BR ERRO: ${errKind} | lang=pt-BR | escolhida=${chosenLabel} | vozes (${allVoicesNow.length}): ${voicesDiag}`
          );
        }
        finish(false, errKind);
      };

      const safetyMs = Math.min(20000, Math.max(5000, cleanText.length * 125));
      safetyTimer = setTimeout(() => {
        const allVoicesNow = getAllSpeechVoicesSafe();
        ttsLastPlayStatus = 'erro nativo (timeout)';
        pushTtsDiagnostic(
          'warn',
          `Nativo pt-BR timeout | lang=pt-BR | escolhida=${chosenLabel} | vozes (${allVoicesNow.length}): ${formatPtVoicesForLog(allVoicesNow)}`
        );
        finish(false, 'timeout');
      }, safetyMs);

      keepAlive = setInterval(() => {
        if (done || !isStillActive()) {
          if (keepAlive) clearInterval(keepAlive);
          return;
        }
        try {
          if (window.speechSynthesis.paused) window.speechSynthesis.resume();
        } catch {
          // ignore
        }
      }, 700);

      const wasBusy = Boolean(window.speechSynthesis.speaking || window.speechSynthesis.pending);
      const runSpeak = () => {
        if (done || !isStillActive()) {
          finish(false, 'cancelled');
          return;
        }
        try {
          window.speechSynthesis.speak(utterance);
          if (window.speechSynthesis.paused) window.speechSynthesis.resume();
        } catch (err: any) {
          const allVoicesNow = getAllSpeechVoicesSafe();
          const msg = String(err?.message || err || 'exception');
          ttsLastPlayStatus = `erro nativo (${msg})`;
          pushTtsDiagnostic(
            'error',
            `Exceção nativo pt-BR: ${msg} | vozes (${allVoicesNow.length}): ${formatPtVoicesForLog(allVoicesNow)}`
          );
          finish(false, msg);
        }
      };

      if (wasBusy) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
        setTimeout(runSpeak, 70);
      } else {
        runSpeak();
      }
    })();
  });
}

function splitFirstNaturalSpeechBlock(
  fullText: string,
  maxChars = TTS_FIRST_BLOCK_MAX_CHARS
): { primaryBlock: string; tailText: string } {
  const clean = String(fullText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return { primaryBlock: '', tailText: '' };
  if (clean.length <= maxChars) return { primaryBlock: clean, tailText: '' };

  const slice = clean.slice(0, maxChars);
  const sentenceMatch = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('! '),
    slice.lastIndexOf('? ')
  );
  if (sentenceMatch >= Math.floor(maxChars * 0.35)) {
    return {
      primaryBlock: clean.slice(0, sentenceMatch + 1).trim(),
      tailText: clean.slice(sentenceMatch + 1).trim(),
    };
  }
  const commaMatch = Math.max(slice.lastIndexOf('; '), slice.lastIndexOf(', '));
  if (commaMatch >= Math.floor(maxChars * 0.45)) {
    return {
      primaryBlock: clean.slice(0, commaMatch + 1).trim(),
      tailText: clean.slice(commaMatch + 1).trim(),
    };
  }
  const spaceMatch = slice.lastIndexOf(' ');
  const cut = spaceMatch > 40 ? spaceMatch : maxChars;
  return {
    primaryBlock: clean.slice(0, cut).trim(),
    tailText: clean.slice(cut).trim(),
  };
}

function splitSpeechIntoQueuedBlocks(fullText: string): string[] {
  const shortPhrases = splitIntoShortNaturalPhrases(fullText, 128);
  if (shortPhrases.length === 0) return [];
  const blocks: string[] = [];
  for (const phrase of shortPhrases) {
    if (blocks.length >= MAX_TTS_BLOCKS_PER_TURN) break;
    blocks.push(phrase);
  }
  return blocks;
}

function createServerAudioStreamingSession(
  opts: StreamingSpeechOptions
): StreamingSpeechSession {
  if (restartAfterSpeechTimer) {
    clearTimeout(restartAfterSpeechTimer);
    restartAfterSpeechTimer = null;
  }

  pausedSpeechState = null;
  const mySeq = ++currentSpeechSeq;
  const myResponseId = opts.responseId || createSpeechResponseId('stream');
  const mySource: SpeechSource = opts.source || 'assistant_stream';
  activeSpeechResponseId = myResponseId;
  activeSpeechSource = mySource;
  queuedSpeeches.length = 0;

  const sessionStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let firstAudioRecorded = false;
  ttsCallsThisTurn = 0;
  ttsFirstAudioMs = null;
  notifyTtsDiagnosticListeners();

  let aborted = false;
  let streamEnded = false;
  let finalized = false;
  let realSentenceCount = 0;
  let synthStarted = false;
  let lastSentenceNorm = '';
  let pumpRunning = false;
  let queuedBlockCount = 0;
  const bufferedTextParts: string[] = [];

  interface ServerQueueItem {
    text: string;
    mode: 'server' | 'native';
    fetchPromise?: Promise<ServerTtsResult>;
  }

  const queue: ServerQueueItem[] = [];
  const abortControllers = new Set<AbortController>();

  const abortThisSession = () => {
    if (aborted || finalized) return;
    aborted = true;
    abortControllers.forEach((c) => {
      try {
        c.abort();
      } catch {
        // ignore
      }
    });
    abortControllers.clear();
    queue.length = 0;
    bufferedTextParts.length = 0;
    stopSharedTtsAudioElement();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // ignore
      }
    }
    if (activeStreamingAbortFn === abortThisSession) {
      activeStreamingAbortFn = null;
    }
    activeStreamingPauseFn = null;
    setTtsPreparingState(false);
    speakingStateListener?.(false);
  };
  activeStreamingAbortFn = abortThisSession;

  activeStreamingPauseFn = () => {
    const remaining =
      queue.length > 0
        ? queue.map((q) => q.text).filter(Boolean)
        : bufferedTextParts.slice();
    abortThisSession();
    return remaining;
  };

  const lockSpeechMode = () => {
    if (synthStarted) return;
    synthStarted = true;
    pauseRecognitionForTtsFn?.();
    clearActiveVoiceBufferFn?.();
    saraEstaAFalar = true;
    bargeInAckActive = false;
    bargeInAckNormalized = '';
    startSpeechKeepAlive();
    // NÃO ativa speakingStateListener(true) antes do som real! Mostra apenas A PREPARAR VOZ.
    setTtsPreparingState(true);
  };

  const finalizeSession = () => {
    if (finalized) return;
    finalized = true;
    abortControllers.forEach((c) => {
      try {
        c.abort();
      } catch {
        // ignore
      }
    });
    abortControllers.clear();
    queue.length = 0;
    bufferedTextParts.length = 0;
    if (activeStreamingAbortFn === abortThisSession) {
      activeStreamingAbortFn = null;
    }
    activeStreamingPauseFn = null;
    clearActiveVoiceBufferFn?.();
    setTtsPreparingState(false);

    if (mySeq === currentSpeechSeq && !aborted) {
      speakingStateListener?.(false);
      lastSaraSpeechEndedAt = Date.now();
      saraEstaAFalar = false;
      currentUtteranceNormalized = '';

      const nextQueued = queuedSpeeches.shift();
      if (nextQueued && !saraSilenciada && !saraModoChamada) {
        speakAsSara(nextQueued.text, nextQueued.enabled, nextQueued.options);
        opts.onFinished?.();
        return;
      }

      stopSpeechKeepAlive();
      if (micShouldBeActive && resumeMicFn) {
        if (restartAfterSpeechTimer) clearTimeout(restartAfterSpeechTimer);
        restartAfterSpeechTimer = setTimeout(() => {
          restartAfterSpeechTimer = null;
          if (micShouldBeActive && !saraEstaAFalar) {
            resumeMicFn?.();
          }
        }, POST_TTS_SILENCE_COOLDOWN_MS);
      }
    }
    opts.onFinished?.();
  };

  const isStillActive = () =>
    !aborted && !finalized && mySeq === currentSpeechSeq && myResponseId === activeSpeechResponseId;

  const handleRealPlaybackState = (playing: boolean) => {
    if (!isStillActive()) {
      setTtsPreparingState(false);
      speakingStateListener?.(false);
      return;
    }
    if (playing) {
      if (!firstAudioRecorded) {
        firstAudioRecorded = true;
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        ttsFirstAudioMs = Math.max(0, Math.round(nowMs - sessionStartMs));
        pushTtsDiagnostic(
          'info',
          `1.º som real em ${ttsFirstAudioMs}ms | motor=${ttsLastEngine} | voz=${ttsLastVoiceUsed}`
        );
      }
      setTtsPreparingState(false);
      speakingStateListener?.(true);
    } else {
      speakingStateListener?.(false);
    }
  };

  const enqueueServerBlock = (blockText: string) => {
    const guarded = applySpeechContentGuard(
      String(blockText || '').replace(/\s+/g, ' ').trim(),
      mySource,
      myResponseId
    );
    if (!guarded || !isStillActive()) return;
    if (queuedBlockCount >= MAX_TTS_BLOCKS_PER_TURN) return;
    queuedBlockCount += 1;

    const controller = new AbortController();
    abortControllers.add(controller);
    const fetchPromise = requestServerTtsAudio(guarded, controller.signal, undefined, 'pt-PT', {
      source: mySource,
      responseId: myResponseId,
    }).finally(() => {
      abortControllers.delete(controller);
    });
    queue.push({ text: guarded, mode: 'server', fetchPromise });
    void runPump();
  };

  const runPump = async () => {
    if (pumpRunning) return;
    pumpRunning = true;
    try {
      while (isStillActive() && queue.length > 0) {
        const item = queue.shift()!;
        lockSpeechMode();
        currentUtteranceNormalized = normalizeForRepeatCheck(item.text);
        recordSpokenEcho(item.text);

        if (item.mode === 'native' || !item.fetchPromise) {
          setTtsPreparingState(true);
          const fbRes = await speakRealSentenceNativeFallback(
            item.text,
            isStillActive,
            handleRealPlaybackState,
            { source: mySource, responseId: myResponseId }
          );
          if (!fbRes.played && isStillActive()) {
            pushTtsDiagnostic('error', `Voz nativa (fallback) falhou: ${fbRes.reason}`);
          }
          continue;
        }

        setTtsPreparingState(true);
        const ttsRes = await item.fetchPromise;
        if (!isStillActive()) {
          if (ttsRes.blobUrl) {
            try {
              URL.revokeObjectURL(ttsRes.blobUrl);
            } catch {
              // ignore
            }
          }
          break;
        }

        let spokenOk = false;
        if (ttsRes.ok && ttsRes.blobUrl) {
          const playRes = await playBlobOnSharedAudioElement(
            ttsRes.blobUrl,
            ttsRes.sizeKb || 0,
            item.text,
            isStillActive,
            handleRealPlaybackState
          );
          spokenOk = playRes.played;
        }

        // Reserva imediata na mesma resposta (nunca silêncio!)
        if (!spokenOk && isStillActive()) {
          pushTtsDiagnostic(
            'warn',
            `Motor principal falhou neste bloco (${ttsRes.error || 'erro áudio'}); a usar voz nativa como reserva.`
          );
          setTtsPreparingState(true);
          const fbRes = await speakRealSentenceNativeFallback(
            item.text,
            isStillActive,
            handleRealPlaybackState,
            { source: mySource, responseId: myResponseId }
          );
          if (!fbRes.played && isStillActive()) {
            pushTtsDiagnostic('error', `Voz falhou (servidor + nativo): ${fbRes.reason}`);
          }
        }
      }
    } finally {
      pumpRunning = false;
      setTtsPreparingState(false);
      if (isStillActive() && streamEnded && queue.length === 0) {
        finalizeSession();
      }
    }
  };

  return {
    pushSentence: (rawSentence: string) => {
      if (!isStillActive()) return;
      const guarded = applySpeechContentGuard(rawSentence, mySource, myResponseId);
      if (!guarded) return;
      const clean = resumirParaVoz(guarded, 'full', {
        allowInfraMention: opts.allowInfraMention,
      });
      if (!clean) return;
      const norm = normalizeForRepeatCheck(clean);
      if (norm && norm === lastSentenceNorm) return;
      lastSentenceNorm = norm;
      realSentenceCount += 1;

      // Arranque rápido: o 1.º bloco dispara logo em streaming para começar a falar rápido!
      if (queuedBlockCount === 0) {
        const blocks = splitSpeechIntoQueuedBlocks(clean);
        if (blocks.length > 0) {
          enqueueServerBlock(blocks[0]);
          for (let i = 1; i < blocks.length; i++) {
            bufferedTextParts.push(blocks[i]);
          }
          return;
        }
      }

      bufferedTextParts.push(clean);
      // Enquanto o 1.º bloco toca, se já acumulámos >= 160 chars, pré-carrega o próximo bloco em paralelo!
      const joined = bufferedTextParts.join(' ').replace(/\s+/g, ' ').trim();
      if (joined.length >= 160 && queuedBlockCount < MAX_TTS_BLOCKS_PER_TURN) {
        bufferedTextParts.length = 0;
        for (const blk of splitSpeechIntoQueuedBlocks(joined)) {
          enqueueServerBlock(blk);
        }
      }
    },
    finish: (fallbackRemainingText?: string) => {
      if (!isStillActive()) return;
      if (realSentenceCount === 0 && fallbackRemainingText) {
        const extracted = extractReadySentences(fallbackRemainingText, 0, true);
        for (const s of extracted.sentences) {
          const guarded = applySpeechContentGuard(s, mySource, myResponseId);
          if (!guarded) continue;
          const clean = resumirParaVoz(guarded, 'full', {
            allowInfraMention: opts.allowInfraMention,
          });
          if (clean) {
            realSentenceCount += 1;
            bufferedTextParts.push(clean);
          }
        }
      }
      streamEnded = true;
      const remainingText = bufferedTextParts.join(' ').replace(/\s+/g, ' ').trim();
      bufferedTextParts.length = 0;
      if (remainingText) {
        for (const blk of splitSpeechIntoQueuedBlocks(remainingText)) {
          enqueueServerBlock(blk);
        }
      } else if (!pumpRunning && queue.length === 0) {
        finalizeSession();
      }
    },
    abort: () => {
      const wasActive = synthStarted;
      abortThisSession();
      if (mySeq === currentSpeechSeq && wasActive) {
        stopSaraSpeech();
      }
    },
    hasStartedRealSpeech: () => realSentenceCount > 0,
  };
}

/**
 * Botão "Testar voz": testa EXATAMENTE o caminho nativo speechSynthesis com lang pt-BR
 * (espera voiceschanged, escolhe pt-BR -> pt-PT -> qualquer pt, lista vozes pt no Log e erro completo se falhar).
 */
export function testSaraVoice(phrase = SARA_TEST_VOICE_PHRASE): void {
  if (typeof window === 'undefined') return;
  const cleanText = prepareSpeechTextNaturalPt(String(phrase || SARA_TEST_VOICE_PHRASE).trim());

  if (sharedTtsTestAbort) {
    stopSharedTtsAudioElement();
  }
  stopSharedTtsAudioElement();

  let cancelled = false;
  sharedTtsTestAbort = () => {
    cancelled = true;
    try {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  };

  const prevSource = activeSpeechSource;
  const prevResp = activeSpeechResponseId;
  activeSpeechSource = 'voice_test';
  activeSpeechResponseId = createSpeechResponseId('test');
  ttsLastEngine = 'native';
  ttsCallsThisTurn = 0;
  pushTtsDiagnostic(
    'info',
    `Teste voz nativa pt-BR iniciado: "${cleanText}"${saraSilenciada ? ' (aviso: Sara silenciada)' : ''}`
  );

  void (async () => {
    try {
      const fbRes = await speakRealSentenceNativeFallback(
        cleanText,
        () => !cancelled,
        (playing) => {
          if (!cancelled) speakingStateListener?.(playing);
        },
        { source: 'voice_test', responseId: activeSpeechResponseId }
      );
      if (activeSpeechSource === 'voice_test') {
        activeSpeechSource = prevSource;
        activeSpeechResponseId = prevResp;
      }
      if (!fbRes.played && !cancelled) {
        const allVoices = getAllSpeechVoicesSafe();
        pushTtsDiagnostic(
          'error',
          `Teste voz nativa pt-BR falhou: ${fbRes.reason} | vozes (${allVoices.length}): ${formatPtVoicesForLog(allVoices)}`
        );
      }
    } finally {
      if (!cancelled) {
        sharedTtsTestAbort = null;
      }
    }
  })();
}

export async function acquireVoiceMicPermissionStream(): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw Object.assign(new Error('Navegador sem suporte para getUserMedia.'), { name: 'NotSupportedError' });
  }
  if (hasLiveAudioTrack(persistentMicStream)) {
    return persistentMicStream;
  }
  if (persistentMicStreamPromise) {
    return persistentMicStreamPromise;
  }

  persistentMicStreamPromise = (async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: isMobileSpeechClient()
          ? true
          : {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: false,
            },
      });
      persistentMicStream = stream;
      return stream;
    } catch (constraintErr: any) {
      if (constraintErr?.name === 'OverconstrainedError') {
        const fallbackStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        persistentMicStream = fallbackStream;
        return fallbackStream;
      }
      throw constraintErr;
    } finally {
      persistentMicStreamPromise = null;
    }
  })();

  return persistentMicStreamPromise;
}

export async function requestAndReleaseMicPermission(): Promise<void> {
  if (!isSecureContextForMic()) {
    throw Object.assign(
      new Error('Microfone requer HTTPS no celular. Abre o endereço com https://.'),
      { name: 'SecurityError' }
    );
  }
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw Object.assign(new Error('Navegador sem suporte para getUserMedia.'), { name: 'NotSupportedError' });
  }
  // Pede permissão com getUserMedia({ audio: true }) no clique e para logo o stream
  // para libertar o hardware antes de iniciar o SpeechRecognition no Chrome Android.
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // ignore
      }
    });
  } catch {
    // ignore
  }
  releasePersistentMicStream();
}

export async function ensurePersistentMicStream(): Promise<MediaStream> {
  return acquireVoiceMicPermissionStream();
}

export async function startHumanVoiceVad(): Promise<boolean> {
  if (vadDisabledByCaptureConflict || vadActive) return vadActive;
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return false;
  }
  try {
    const stream = await acquireVoiceMicPermissionStream();
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) {
      return false;
    }
    const ctx: AudioContext = new AudioCtx();
    const source = ctx.createMediaStreamSource(stream);
    // Filtro passa-banda focado na voz humana (300Hz - 3400Hz), rejeitando ruído grave e agudo
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 1100;
    bandpass.Q.value = 0.7;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.35;

    source.connect(bandpass);
    bandpass.connect(analyser);

    vadStream = stream;
    vadAudioCtx = ctx;
    vadAnalyser = analyser;
    vadActive = true;
    vadNoiseFloorRms = 0.008;
    vadCurrentRms = 0;
    vadRecentPeakRms = 0;
    vadLastHumanVoiceAt = Date.now();

    const buf = new Float32Array(analyser.fftSize);
    vadPollTimer = setInterval(() => {
      if (!vadAnalyser || !vadActive) return;
      try {
        if (vadAudioCtx?.state === 'suspended') {
          void vadAudioCtx.resume().catch(() => {});
        }
        vadAnalyser.getFloatTimeDomainData(buf);
        let sumSq = 0;
        for (let i = 0; i < buf.length; i++) {
          sumSq += buf[i] * buf[i];
        }
        const rms = Math.sqrt(sumSq / buf.length);
        vadCurrentRms = rms;

        const speechThreshold = Math.max(0.013, vadNoiseFloorRms * 2.1);
        if (rms >= speechThreshold && !isSaraActivelySpeaking()) {
          vadLastHumanVoiceAt = Date.now();
          vadRecentPeakRms = Math.max(vadRecentPeakRms * 0.85, rms);
        } else {
          vadNoiseFloorRms = vadNoiseFloorRms * 0.96 + Math.min(rms, 0.025) * 0.04;
          vadRecentPeakRms = Math.max(0, vadRecentPeakRms * 0.92);
        }
      } catch {
        // ignore sampler errors
      }
    }, 50);

    return true;
  } catch {
    return false;
  }
}

export function stopHumanVoiceVad(): void {
  vadActive = false;
  if (vadPollTimer) {
    clearInterval(vadPollTimer);
    vadPollTimer = null;
  }
  // Mantém persistentMicStream aberto para nunca fechar/repedir getUserMedia a cada frase
  vadStream = null;
  if (vadAudioCtx) {
    try {
      void vadAudioCtx.close();
    } catch {
      // ignore
    }
    vadAudioCtx = null;
  }
  vadAnalyser = null;
}

export function hasRecentHumanVoiceActivity(_windowMs = 4500): boolean {
  // Não mutar nem bloquear SpeechRecognition por causa do VAD/eco; echoCancellation e noiseSuppression tratam o áudio
  return true;
}

const recentSpokenEchoLog: Array<{ norm: string; words: string[]; ts: number }> = [];

function normalizeSpeechWords(norm: string): string[] {
  return norm
    .split(' ')
    .map((w) => w.trim())
    .filter((w) => w.length >= 3);
}

export function recordSpokenEcho(text: string): void {
  const norm = normalizeForRepeatCheck(text);
  if (!norm || norm.length < 3) return;
  const now = Date.now();
  recentSpokenEchoLog.push({
    norm,
    words: normalizeSpeechWords(norm),
    ts: now,
  });
  while (recentSpokenEchoLog.length > 16 || (recentSpokenEchoLog[0] && now - recentSpokenEchoLog[0].ts > 22000)) {
    recentSpokenEchoLog.shift();
  }
}

export function clearSpokenEchoLog(): void {
  recentSpokenEchoLog.length = 0;
  lastSaraSpeechEndedAt = 0;
}

export function isSaraActivelySpeaking(): boolean {
  if (saraEstaAFalar) return true;
  if (lastSaraSpeechEndedAt > 0) {
    return false;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      return Boolean(window.speechSynthesis.speaking || window.speechSynthesis.pending);
    } catch {
      return false;
    }
  }
  return false;
}

export function isProbableSaraEcho(
  transcript: string,
  contaminatedWhileSpeaking = false,
  nowMs = Date.now()
): boolean {
  const norm = normalizeForRepeatCheck(transcript);
  if (!norm) return true;

  // Durante ou logo após resposta de paragem, rejeita eco dessa frase
  if (bargeInAckActive) {
    if (
      norm === bargeInAckNormalized ||
      (norm.length >= 4 && bargeInAckNormalized.includes(norm))
    ) {
      return true;
    }
    return false;
  }

  if (isSaraActivelySpeaking()) {
    return true;
  }

  const msSinceEnded = lastSaraSpeechEndedAt > 0 ? nowMs - lastSaraSpeechEndedAt : 999999;

  // Janela de 800ms de silêncio após a Sara terminar de falar
  if (contaminatedWhileSpeaking) {
    return true;
  }
  if (lastSaraSpeechEndedAt > 0 && msSinceEnded >= 0 && msSinceEnded < POST_TTS_SILENCE_COOLDOWN_MS) {
    return true;
  }

  const tWords = normalizeSpeechWords(norm);
  const currentNorm = currentUtteranceNormalized;
  if (currentNorm && norm.length >= 6 && (currentNorm.includes(norm) || (norm.length >= 12 && norm.includes(currentNorm)))) {
    return true;
  }

  const maxAge = msSinceEnded < 1500 ? 18000 : 12000;
  for (let i = recentSpokenEchoLog.length - 1; i >= 0; i--) {
    const entry = recentSpokenEchoLog[i];
    if (nowMs - entry.ts > maxAge) continue;

    if (norm.length >= 8 && (entry.norm.includes(norm) || (entry.norm.length >= 10 && norm.includes(entry.norm)))) {
      return true;
    }

    if (tWords.length > 0 && entry.words.length > 0) {
      let overlap = 0;
      const entrySet = new Set(entry.words);
      for (const w of tWords) {
        if (entrySet.has(w)) overlap += 1;
      }
      const ratio = overlap / tWords.length;
      if (msSinceEnded < 800 && ratio >= 0.45 && overlap >= 2) {
        return true;
      }
      if (ratio >= 0.65 && overlap >= 2) {
        return true;
      }
      if (tWords.length === 1 && msSinceEnded < 800 && entrySet.has(tWords[0])) {
        return true;
      }
    }
  }

  return false;
}

function normalizeAsciiPhrase(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}


function parseInterruptionIntent(
  _rawInput: string,
  _isSpeaking = false,
  _utteranceNorm = ''
): VoiceCommandAction | null {
  // v5.2: Interrupção de voz por "SARA" 100% removida.
  // A única interrupção ativa para calar a SARA é o botão ESPAÇO (Spacebar).
  // Nenhuma fala do utilizador (ex: "SARA, explica bobina") é interrompida ou descartada.
  return null;
}

function isSilenceCommandPhrase(
  lowerInput: string,
  isSpeaking = false,
  utteranceNorm = ''
): boolean {
  const lower = normalizeAsciiPhrase(lowerInput);
  if (!lower) return false;
  if (/\bpara(?:r)?\s+(?:de\s+)?(?:rastrear|partilhar|o\s+segundo\s+plano|o\s+rastreamento|o\s+sonar)\b/i.test(lower)) {
    return false;
  }

  // Só coloca em silêncio persistente quando o utilizador pede explicitamente para ficar calada / modo silêncio
  const persistentSilenceMatch = lower.match(
    /\b(fica\s+calad[ao]|fica\s+quiet[ao]|nao\s+fales(?:\s+mais)?|nao\s+me\s+atrapalhes|nao\s+atrapalhes?|nao\s+respondas?|nao\s+responde|modo\s+silencio|silencia\s+a\s+voz|sara\s+silencio)\b/i
  );
  if (persistentSilenceMatch) {
    const matchedNorm = normalizeForRepeatCheck(persistentSilenceMatch[0]);
    if (isSpeaking && utteranceNorm && matchedNorm && utteranceNorm.includes(matchedNorm)) {
      return false;
    }
    return true;
  }

  const strongTailMatch = lower.match(
    /(?:^|\s)(?:sara\s+)?(calada|silencio|silencia)(?:\s+(?:sara|por\s+favor|agora|ja))?$/i
  );
  if (strongTailMatch) {
    const token = normalizeForRepeatCheck(strongTailMatch[1]);
    if (isSpeaking && utteranceNorm && token && utteranceNorm.includes(token)) {
      return false;
    }
    return true;
  }

  return false;
}

const VOICE_BUS_CHANNEL = 'sara_voice_bus_v1';

export function broadcastVoiceBusEvent(payload: Record<string, unknown>): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(VOICE_BUS_CHANNEL);
    ch.postMessage({ ...payload, ts: Date.now() });
    ch.close();
  } catch {
    // ignore BroadcastChannel restrictions
  }
}

export function subscribeVoiceBus(handler: (payload: any) => void): () => void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  try {
    const ch = new BroadcastChannel(VOICE_BUS_CHANNEL);
    ch.onmessage = (evt) => handler(evt.data);
    return () => {
      try {
        ch.close();
      } catch {
        // ignore
      }
    };
  } catch {
    return () => {};
  }
}

const recentSpokenNormalized: string[] = [];

export function isSaraSilenced(): boolean {
  return saraSilenciada;
}

export function isSaraCallMode(): boolean {
  return saraModoChamada;
}

export function setSaraSilenced(silenced: boolean): void {
  saraSilenciada = silenced;
  if (silenced) {
    stopSaraSpeech();
  }
}

export function setSaraCallMode(active: boolean): void {
  saraModoChamada = active;
  if (active) {
    saraSilenciada = true;
    stopSaraSpeech();
  }
}

export function detectBargeInCommand(
  transcript: string,
  context?: VoiceParseContext
): VoiceCommandAction | null {
  const raw = String(transcript || '').trim();
  if (!raw) return null;
  const speakingNow = isSaraActivelySpeaking();

  // Nunca aceita comandos de voz vindos enquanto o TTS está ativo (microfone está surdo à própria voz)
  if (speakingNow) {
    return null;
  }

  // Verifica primeiro comandos de modo chamada, silêncio persistente ou retomada
  const cmd = parseVoiceCommand(raw, {
    ...context,
    isSilenced: saraSilenciada || context?.isSilenced,
    isCallMode: saraModoChamada || context?.isCallMode,
  });

  if (
    cmd.type === 'enter_call_mode' ||
    cmd.type === 'silence_sara' ||
    cmd.type === 'unsilence_sara' ||
    cmd.type === 'stop_listening'
  ) {
    return cmd;
  }

  // Trava de 3s após parar: ignora qualquer "para" / pause automático nessa janela
  if (isWithinStopCooldown()) {
    return null;
  }

  if (cmd.type === 'stop_all_and_pause' || cmd.type === 'pause_current_activity') {
    return cmd;
  }

  const interruptCmd = parseInterruptionIntent(raw, speakingNow, currentUtteranceNormalized);
  if (interruptCmd) {
    return interruptCmd;
  }

  return null;
}

export function extractWakeInterruptCommand(
  _rawTranscript: string,
  _utteranceNorm = ''
): { detected: boolean; trailingCommand?: string } {
  // v5.2: Interrupção por palavra "SARA" desativada 100% — apenas ESPAÇO cala a SARA.
  return { detected: false };
}

export function interruptSaraForBargeIn(): void {
  activateStopCooldown(STOP_COOLDOWN_LOCK_MS);
  pauseRecognitionForTtsFn?.();
  // Cancela síntese de voz e sessão streaming imediatamente (< 50ms)
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  activeStreamingAbortFn?.();
  activeStreamingAbortFn = null;
  activeStreamingPauseFn = null;
  activeSpeakPauseFn = null;
  pausedSpeechState = null;
  stopSpeechKeepAlive();
  clearActiveVoiceBufferFn?.();
  bargeInEpoch += 1;
  lastBargeInAt = Date.now();
  currentSpeechSeq += 1;
  readingSeq += 1;
  if (readingActive) {
    readingActive = false;
    readingPaused = false;
    readingCursor = 0;
    readingChunks = [];
    readingTitle = '';
    emitReadingStatus();
  }
  queuedSpeeches.length = 0;
  lastSaraSpeechEndedAt = Date.now();
  saraEstaAFalar = false;
  bargeInAckActive = false;
  bargeInAckNormalized = '';
  currentUtteranceNormalized = '';
  speakingStateListener?.(false);
  if (restartAfterSpeechTimer) {
    clearTimeout(restartAfterSpeechTimer);
    restartAfterSpeechTimer = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    setTimeout(() => {
      try {
        if (!saraEstaAFalar) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // ignore
      }
    }, 35);
  }
}

function normalizeForRepeatCheck(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Higieniza texto (sem código, URLs, tokens, markdown, emojis) e resume de acordo com o nível de voz.
 * Regra absoluta: VOZ = RESUMO CURTO. CHAT = DETALHE COMPLETO.
 * Substitui Eletro-Jr por Eletro-Júnior apenas no áudio.
 */
export function convertMathForSpeechPt(raw: string): string {
  let s = String(raw || '');
  if (!s) return '';

  // Expressões LaTeX comuns
  s = s.replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1 sobre $2');
  s = s.replace(/\\sqrt\s*\{([^{}]+)\}/g, 'raiz quadrada de $1');
  s = s.replace(/\\times|\\cdot/g, ' vezes ');
  s = s.replace(/\\div/g, ' dividido por ');
  s = s.replace(/\\approx/g, ' aproximadamente igual a ');
  s = s.replace(/\\neq|\\ne/g, ' diferente de ');
  s = s.replace(/\\leq|\\le/g, ' menor ou igual a ');
  s = s.replace(/\\geq|\\ge/g, ' maior ou igual a ');
  s = s.replace(/\\pm/g, ' mais ou menos ');
  s = s.replace(/\\Delta/g, 'delta ');
  s = s.replace(/\\pi/g, 'pi ');
  s = s.replace(/\\Omega/g, 'ohms');
  s = s.replace(/\\omega/g, 'ómega ');
  s = s.replace(/\\theta/g, 'teta ');
  s = s.replace(/\\lambda/g, 'lambda ');
  s = s.replace(/\\alpha/g, 'alfa ');
  s = s.replace(/\\beta/g, 'beta ');
  s = s.replace(/\\mu/g, 'micro ');
  s = s.replace(/\\rho/g, 'rô ');
  s = s.replace(/\\phi|\\Phi/g, 'fi ');

  // Pausa natural leve antes de equações curtas no meio da frase (sem partir "R x I")
  s = s.replace(
    /([a-zà-ÿ])\s+([A-ZΔΠΦΩ]\s*=\s*[A-Za-z0-9\s×·*÷/+\-−²³√()]+)(?=[.,;!?]|$|\s+(?:onde|em que|ou seja|para|com|porque|e\b))/g,
    (_, prev, eq) => `${prev}, ${eq.trim()}`
  );

  // Raízes e potências
  s = s.replace(/√\s*\(([^)]+)\)/g, 'raiz quadrada de $1');
  s = s.replace(/√\s*([A-Za-z0-9]+)/g, 'raiz quadrada de $1');
  s = s.replace(/([A-Za-z0-9\u00C0-\u00FF)])\s*²/g, '$1 ao quadrado');
  s = s.replace(/([A-Za-z0-9\u00C0-\u00FF)])\s*³/g, '$1 ao cubo');
  s = s.replace(/([A-Za-z0-9\u00C0-\u00FF)])\s*\^\s*2\b/g, '$1 ao quadrado');
  s = s.replace(/([A-Za-z0-9\u00C0-\u00FF)])\s*\^\s*3\b/g, '$1 ao cubo');
  s = s.replace(
    /([A-Za-z0-9\u00C0-\u00FF)])\s*\^\s*(\{[^}]+\}|[A-Za-z0-9]+)/g,
    (_, base, exp) => `${base} elevado a ${String(exp).replace(/[{}]/g, '')}`
  );

  // Símbolos gregos e comparações
  s = s.replace(/≈/g, ' aproximadamente igual a ');
  s = s.replace(/≠/g, ' diferente de ');
  s = s.replace(/≤|<=/g, ' menor ou igual a ');
  s = s.replace(/≥|>=/g, ' maior ou igual a ');
  s = s.replace(/±/g, ' mais ou menos ');
  s = s.replace(/Δ/g, 'delta ');
  s = s.replace(/π/g, 'pi ');
  s = s.replace(/ω/g, 'ómega ');
  s = s.replace(/λ/g, 'lambda ');
  s = s.replace(/θ/g, 'teta ');
  s = s.replace(/α/g, 'alfa ');
  s = s.replace(/β/g, 'beta ');
  s = s.replace(/ρ/g, 'rô ');
  s = s.replace(/φ|Φ/g, 'fi ');

  // Unidades elétricas e físicas (letras únicas só depois de números para não alterar "A lei de Ohm" ou "V é a tensão")
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*kΩ\b/gi, '$1 quiloohms');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*MΩ\b/g, '$1 megaohms');
  s = s.replace(/kΩ/gi, 'quiloohms');
  s = s.replace(/MΩ/g, 'megaohms');
  s = s.replace(/Ω/g, ' ohms');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*kWh\b/gi, '$1 quilowatts-hora');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*mA\b/g, '$1 miliamperes');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*kV\b/g, '$1 quilovolts');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*mV\b/g, '$1 milivolts');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*kW\b/g, '$1 quilowatts');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*MW\b/g, '$1 megawatts');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*μF\b|\b(\d+(?:[.,]\d+)?)\s*uF\b/g, '$1$2 microfarads');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*kHz\b/gi, '$1 quilo-hertz');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*MHz\b/gi, '$1 mega-hertz');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*Hz\b/gi, '$1 hertz');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*V(?![A-Za-zÀ-ÿ])/g, '$1 volts');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*A(?![A-Za-zÀ-ÿ])/g, '$1 amperes');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*W(?![A-Za-zÀ-ÿ])/g, '$1 watts');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*J(?![A-Za-zÀ-ÿ])/g, '$1 joules');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*N(?![A-Za-zÀ-ÿ])/g, '$1 newtons');
  s = s.replace(/μ/g, 'micro ');

  // Frações matemáticas (a/b, V/R, 220/44)
  s = s.replace(/\b([A-Za-z0-9]+)\s*\/\s*([A-Za-z0-9]+)\b/g, (full, a, b) => {
    const low = `${a}/${b}`.toLowerCase();
    if (low === 'km/h') return `${a} quilómetros por hora`;
    if (low === 'm/s') return 'metros por segundo';
    if (low === 's/n' || low === 'e/ou') return full;
    const isMath =
      (/^\d+$/.test(a) && /^\d+$/.test(b)) ||
      (/^[A-Z][0-9]?$/.test(a) && /^[A-Z0-9][0-9]?$/.test(b)) ||
      (/^[a-z]$/.test(a) && /^[a-z0-9]$/.test(b)) ||
      (/^\d+$/.test(a) && /^[A-Z][0-9]?$/.test(b));
    return isMath ? `${a} sobre ${b}` : full;
  });

  // Operadores
  s = s.replace(/×|·/g, ' vezes ');
  s = s.replace(/÷/g, ' dividido por ');
  s = s.replace(/([A-Za-z0-9)])\s*\*\s*([A-Za-z0-9(])/g, '$1 vezes $2');
  s = s.replace(/\b([A-Z0-9])\s+[xX]\s+([A-Z0-9])\b/g, '$1 vezes $2');
  s = s.replace(/\b([a-z])\s+x\s+([a-z])\b/g, '$1 vezes $2');
  s = s.replace(/=/g, ' igual a ');
  s = s.replace(/\+/g, ' mais ');
  s = s.replace(/−/g, ' menos ');

  return s;
}

export function resumirParaVoz(
  texto: string,
  level: VoiceLevel = 'short',
  options?: { allowInfraMention?: boolean }
): string {
  if (!texto) return '';

  // Remove blocos de código, HTML/tags, URLs, tokens/chaves de API primeiro
  let cleaned = texto
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/\b(AIza[0-9A-Za-z\-_]{10,}|ghp_[0-9A-Za-z_]{10,}|github_pat_[0-9A-Za-z_]{10,})\b/g, ' ');

  // Converte fórmulas e símbolos para português falado ANTES de remover markdown!
  cleaned = convertMathForSpeechPt(cleaned);

  cleaned = cleaned
    .replace(/[$*_~]/g, '')
    .replace(/[#>|[\]{}()\\•▪▸►◆◇✓✔✗✘★☆➤➔→←↑↓]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/gu, '');

  if (!options?.allowInfraMention) {
    cleaned = cleaned.replace(/\b(Firebase|sara_projetos|localStorage|pastas|estrutura de pastas)\b/gi, '');
  }

  // Deteta listas longas (> 3 itens) e resume sem ler item por item
  const lines = texto
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const listLines = lines.filter((l) => /^([-*•]|\d+[.)])\s+/.test(l));

  if (level !== 'full' && listLines.length > 3) {
    const firstNonList = lines.find((l) => !/^([-*•]|\d+[.)])\s+/.test(l)) || '';
    let introClean = convertMathForSpeechPt(
      firstNonList
        .replace(/```[\s\S]*?```/g, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/`[^`]*`/g, ' ')
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/\b(AIza[0-9A-Za-z\-_]{10,}|ghp_[0-9A-Za-z_]{10,}|github_pat_[0-9A-Za-z_]{10,})\b/g, ' ')
    )
      .replace(/[$*_#>~|[\]{}()]/g, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}]/gu, '');

    if (!options?.allowInfraMention) {
      introClean = introClean.replace(/\b(Firebase|sara_projetos|localStorage|pastas|estrutura de pastas)\b/gi, '');
    }
    introClean = introClean.replace(/\s+/g, ' ').replace(/\s+([!?,.;:])/g, '$1').trim();

    const summary =
      introClean && introClean.length < 95 && !/[{};]/.test(introClean)
        ? `${introClean}${/[.!?]$/.test(introClean) ? '' : '.'} Deixei ${listLines.length} itens detalhados no painel.`
        : `Deixei ${listLines.length} itens detalhados no painel.`;

    return summary
      .replace(/Eletro-Jr\b/gi, 'Eletro-Júnior')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const normalizedText = prepareSpeechTextNaturalPt(
    sanitizeOutgoingFormalText(
      cleaned
        .replace(/(?:^|\s)(?:h\s*m\s*m+|hm+|hum+|ahn+|ehh+|uhm+|uhh+)(?=[,!?\s.]|$)/gi, ' ')
        .replace(/Eletro-Jr\b/gi, 'Eletro-Júnior')
        .replace(/\s+/g, ' ')
        .replace(/\s+([!?,.;:])/g, '$1')
        .replace(/^[,;\s]+/, '')
        .trim()
    )
  );

  if (!normalizedText) return '';

  if (level === 'full') {
    return normalizedText.slice(0, 12000);
  }

  const sentences = normalizedText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);

  // Mesmo em modo médio/longo, a voz permanece um resumo natural sem ler painéis inteiros
  if (level === 'medium') {
    const med = sentences.slice(0, 3).join(' ').slice(0, 420);
    return sentences.length > 3
      ? `${med} Deixei o detalhe completo aqui no painel.`
      : med;
  }

  // Modo Curto (padrão): 1 a 2 frases diretas até ~240 chars (dá espaço para fórmula curta + resultado!)
  let firstSentence = sentences[0] || normalizedText;
  if (firstSentence.length < 85 && sentences[1] && firstSentence.length + 1 + sentences[1].length <= 240) {
    firstSentence = `${firstSentence} ${sentences[1]}`;
  }
  if (firstSentence.length <= 240) {
    return firstSentence;
  }
  return firstSentence.slice(0, 232).replace(/\s+\S*$/, '') + '.';
}

export function sanitizeTextForSpeech(text: string): string {
  return resumirParaVoz(text, 'medium');
}

/**
 * VAD + Microfone contínuo em pt-PT (v5.2):
 * - Pausa curta (0.3s-0.7s) = respiração, continua a ouvir
 * - silenceThreshold = 800ms (0.8s) para frases completas com sentido completo
 * - Extensão automática (1600ms -> 2.4s total) se frase ainda estiver incompleta (ex: "eu quero que tu me...")
 */
export const VOICE_SILENCE_THRESHOLD_MS = 1400;

export function isVoiceSentenceIncomplete(rawText: string): boolean {
  return isIncompletePortugueseUtterance(rawText);
}

interface VoiceHypothesisCandidate {
  transcript: string;
  confidence: number;
}

const NOISE_OR_COUGH_ONLY_REGEX =
  /^(?:hm+|hum+|hmm+|uhm+|ah+|eh+|oh+|uh+|mhm+|aha+|aham+|cof+|coff+|tosse|tsk+|pss+|sh+|ei+|ai+|ui+|humhum|tipo|pois|ne|bom|entao|pronto)$/i;

const SARA_VOCAB_REGEX =
  /\b(sara|builder|construtor|assistente|jarvis|painel|menu|admin|cubo|esfera|musica|musicas|som|agenda|alarme|alarmes|lembrete|tarefa|tarefas|documento|documentos|sistema|explica|amapiano|afro|marrabenta|kizomba|inhambane|maputo|matola|luz|ventoinha|porta|tomada|calcula|ohm|volts?|amperes?|watts?|disjuntor|site|website|aplicativo|app|jogo|loja|editor|codigo|console|preview|ficheiros|arquivos|projetos?|deploy|github|firebase|zip|manual|automatico|fixe|maningue|bora|cala|para|espera|ouve|escuta|chega|voltei|chamada|pausa|continua|retoma|repete|imagem|foto|fotos|mapa|radar|rastreia|satelite|terreno|ruas|rota)\b/i;

function describeCleanHypothesis(
  cmd: VoiceCommandAction,
  cleanedText: string
): string | null {
  switch (cmd.type) {
    case 'open_editor':
    case 'open_editor_fullscreen':
      return 'abrir o editor';
    case 'show_preview':
    case 'open_preview_fullscreen':
      return 'mostrar o preview';
    case 'open_files':
      return 'abrir os ficheiros';
    case 'open_console':
      return 'abrir o console';
    case 'open_projects':
      return 'abrir os projetos';
    case 'open_settings':
      return 'abrir as configurações';
    case 'open_panel':
      return 'abrir o painel';
    case 'close_panel':
      return 'fechar o painel';
    case 'open_builder_mode':
      return 'mudar para o Estúdio SARA';
    case 'open_jarvis_mode':
      return 'mudar para o Assistente';
    case 'open_jarvis_module':
      if (cmd.moduleTab === 'musica') return 'abrir a música';
      if (cmd.moduleTab === 'agenda') return 'abrir a agenda';
      if (cmd.moduleTab === 'tarefas') return 'abrir as tarefas';
      if (cmd.moduleTab === 'documentos') return 'abrir os documentos';
      if (cmd.moduleTab === 'sistema') return 'abrir o sistema';
      return 'abrir o módulo de voz';
    case 'open_radar_map':
      return 'abrir o mapa';
    case 'save_project':
      return 'guardar o projeto';
    case 'open_deploy':
      return 'abrir o deploy';
    case 'switch_manual':
      return 'mudar para modo manual';
    case 'switch_automatic':
      return 'mudar para modo automático';
    case 'pause_music':
      return 'pausar a música';
    case 'resume_music':
      return 'continuar a música';
    case 'next_music':
      return 'passar para a próxima música';
    case 'prev_music':
      return 'voltar à música anterior';
    case 'volume_up':
      return 'aumentar o volume';
    case 'volume_down':
      return 'diminuir o volume';
    case 'stop_listening':
      return 'desligar o microfone';
    case 'smart_home_control':
      return `controlar ${cmd.device}`;
    case 'electric_calc':
      return 'fazer um cálculo elétrico';
    case 'play_local_media':
      return 'reproduzir mídia local';
    case 'open_local_document':
      return 'abrir um documento';
    case 'create_project':
      return 'criar um novo projeto';
    case 'query_status':
      return 'ver o progresso do projeto';
    case 'repeat_sara':
      return 'repetir o que disse';
    default:
      break;
  }

  if (extractImageGenRequest(cleanedText)) {
    return 'gerar uma imagem';
  }
  const imgVoice = parseImageVoiceCommand(cleanedText);
  if (imgVoice) {
    if (imgVoice.type === 'regenerate') return 'gerar outra imagem';
    if (imgVoice.type === 'download') return 'baixar a imagem';
    if (imgVoice.type === 'use_profile_photo') return 'usar como foto de perfil';
    if (imgVoice.type === 'show_last_image') return 'mostrar a imagem';
    return 'mudar o estilo da imagem';
  }

  const dom = inferDomainFromText(cleanedText);
  if (dom === 'music') return 'tocar ou controlar música';
  if (dom === 'builder') return 'trabalhar no site ou projeto';
  if (dom === 'electricity') return 'fazer um cálculo elétrico';
  if (dom === 'home') return 'controlar a casa';
  if (dom === 'study') return 'explicar ou estudar um tema';
  if (dom === 'agenda') return 'ver ou marcar na agenda';
  if (dom === 'system') return 'aceder ao sistema';
  return null;
}

function isLooseOrNoiseUtterance(
  cleanedText: string,
  cmd: VoiceCommandAction,
  confidence: number,
  domain: VoiceDomainTopic,
  context?: VoiceParseContext
): boolean {
  const norm = normalizeAsciiPhrase(cleanedText);
  if (!norm) return true;

  // Tosse / ruído / hesitação isolada
  if (NOISE_OR_COUGH_ONLY_REGEX.test(norm)) return true;

  // Confiança abaixo de 0.60 deve ser ignorada
  if (confidence > 0 && confidence < MIN_VOICE_CONFIDENCE) {
    return true;
  }

  const words = norm.split(/\s+/).filter(Boolean);
  const isImageAction = Boolean(extractImageGenRequest(cleanedText) || parseImageVoiceCommand(cleanedText));
  const isConcreteCommand = cmd.type !== 'prompt' && cmd.type !== 'unintelligible_clarify';

  // Frases naturais de 2+ palavras (sem precisar começar por "SARA") são sempre aceites
  if (words.length >= 2) {
    return false;
  }

  // Palavras curtas úteis de 1 palavra (comandos, saudações, confirmações, sinónimos de parar/repetir)
  if (context?.hasPendingConfirm && (cmd.type === 'confirm_pending' || cmd.type === 'cancel_pending')) {
    return false;
  }
  if (words[0] === 'sara' || isConcreteCommand || isImageAction || domain !== 'general') {
    return false;
  }
  if (/^(ola|oi|obrigado|obrigada|valeu|tchau|fixe|top|bora|ya|sim|nao|cala|para|chega|calma|espera|repete|continua|como|onde|quem|porque|ajuda|fome|agua)$/i.test(words[0])) {
    return false;
  }

  return true;
}

interface HypothesisSelectionOutcome {
  decision: 'execute' | 'clarify' | 'ignore';
  transcript?: string;
  clarifierSpeech?: string;
}

function selectBestVoiceHypothesis(
  candidates: VoiceHypothesisCandidate[],
  context?: VoiceParseContext
): HypothesisSelectionOutcome {
  if (!candidates.length) return { decision: 'ignore' };

  const evaluated = candidates.map((cand, rankIdx) => {
    const raw = cand.transcript.trim();
    const recon = reconstructDistortedVoiceInput(raw, context);
    const cleaned = recon.reconstructed || recon.cleaned || raw;
    const cmd = parseVoiceCommand(cleaned, context);
    const domain = inferDomainFromText(cleaned);
    const isImageCmd = Boolean(extractImageGenRequest(cleaned) || parseImageVoiceCommand(cleaned));
    const isConcreteAction = cmd.type !== 'prompt' && cmd.type !== 'unintelligible_clarify';
    const rawConf = typeof cand.confidence === 'number' && cand.confidence > 0 ? cand.confidence : 0;
    const priorConf = rawConf > 0 ? rawConf : Math.max(0.45, 0.8 - rankIdx * 0.08);
    const vocabMatches = cleaned.match(new RegExp(SARA_VOCAB_REGEX.source, 'gi'))?.length || 0;
    const normWords = normalizeAsciiPhrase(cleaned).split(/\s+/).filter(Boolean);

    let score = priorConf;
    if (isConcreteAction || isImageCmd) score += 0.48;
    if (domain !== 'general') score += 0.28;
    score += Math.min(0.32, vocabMatches * 0.14);
    if (normWords.length >= 2) score += 0.12;
    if (recon.unintelligible) score -= 0.55;
    if (isLooseOrNoiseUtterance(cleaned, cmd, rawConf, domain, context)) score -= 0.75;

    return {
      raw,
      cleaned,
      recon,
      cmd,
      domain,
      isImageCmd,
      isConcreteAction,
      rawConf,
      score,
      looseOrNoise: isLooseOrNoiseUtterance(cleaned, cmd, rawConf, domain, context),
      label: describeCleanHypothesis(cmd, cleaned),
    };
  });

  evaluated.sort((a, b) => b.score - a.score);
  const best = evaluated[0];
  if (!best) return { decision: 'ignore' };

  // Se todas as hipóteses forem ruído puro, confiança < 0.60 ou tosse, ignora em silêncio
  if (evaluated.every((e) => e.looseOrNoise || e.recon.unintelligible)) {
    const bestWords = normalizeAsciiPhrase(best.cleaned).split(/\s+/).filter(Boolean);
    if (
      bestWords.length < 2 ||
      (best.rawConf > 0 && best.rawConf < MIN_VOICE_CONFIDENCE) ||
      NOISE_OR_COUGH_ONLY_REGEX.test(normalizeAsciiPhrase(best.cleaned))
    ) {
      return { decision: 'ignore' };
    }
    const labels = Array.from(
      new Set(evaluated.map((e) => e.label).filter((lbl): lbl is string => Boolean(lbl)))
    ).slice(0, 2);
    if (labels.length >= 2) {
      return {
        decision: 'clarify',
        clarifierSpeech: `Queres dizer ${labels[0]} ou ${labels[1]}?`,
      };
    }
    return {
      decision: 'execute',
      transcript: best.cleaned,
    };
  }

  // Se houver empate próximo entre 2 comandos diferentes, pergunta naturalmente "Queres dizer X ou Y?"
  const second = evaluated[1];
  const hasCloseCommandConflict =
    Boolean(second) &&
    second.isConcreteAction &&
    best.isConcreteAction &&
    second.cmd.type !== best.cmd.type &&
    best.score - second.score < 0.1 &&
    best.rawConf > 0 &&
    best.rawConf < 0.85;

  if (hasCloseCommandConflict) {
    const labels = Array.from(
      new Set(evaluated.map((e) => e.label).filter((lbl): lbl is string => Boolean(lbl)))
    ).slice(0, 2);
    if (labels.length >= 2) {
      return {
        decision: 'clarify',
        clarifierSpeech: `Queres dizer ${labels[0]} ou ${labels[1]}?`,
      };
    }
  }

  return {
    decision: 'execute',
    transcript: best.cleaned,
  };
}

export function startContinuousVoiceRecognition(options: {
  shouldKeepListening: () => boolean;
  getParseContext?: () => VoiceParseContext;
  onResult: (transcript: string) => void;
  onInterim?: (text: string) => void;
  onProcessingStart?: () => void;
  onProcessingCancel?: () => void;
  onBargeInStop?: (trailingCommand?: string, reason?: 'wake_word' | 'command') => void;
  onClarify?: (clarifierSpeech: string) => void;
  onError: (err: string, fatal?: boolean) => void;
  onEnd: () => void;
}): () => void {
  if (!isSecureContextForMic()) {
    options.onError(
      'Microfone requer HTTPS no celular. Abre o site com https:// (podes continuar por texto).',
      true
    );
    options.onEnd();
    return () => {};
  }

  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SR) {
    options.onError(
      'Reconhecimento de voz não suportado neste navegador. Podes escrever por texto.',
      true
    );
    options.onEnd();
    return () => {};
  }

  const isMobileMode = isMobileSpeechClient();
  micShouldBeActive = true;
  // No celular (Chrome Android), nunca segurar getUserMedia/VAD aberto em paralelo com SpeechRecognition
  if (!isMobileMode) {
    void startHumanVoiceVad();
  } else {
    stopHumanVoiceVad();
    releasePersistentMicStream();
  }
  let manuallyStopped = false;
  let isTtsRecognitionOff = isSaraActivelySpeaking();
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let silenceFlushTimer: ReturnType<typeof setTimeout> | null = null;
  let silenceCountdownTicker: ReturnType<typeof setInterval> | null = null;
  let silenceDeadlineAt = 0;
  let silenceTotalMs = VOICE_SILENCE_THRESHOLD_MS;
  let lastSilenceReason = 'silencio_normal';
  let lastInterimPreview = '';
  let utteranceStartedAtMs = 0;
  let speechStartLogged = false;
  let longSegmentCount = 0;

  let bufferedSegments: Array<VoiceHypothesisCandidate[]> = [];

  const stopSilenceCountdown = () => {
    if (silenceCountdownTicker) {
      clearInterval(silenceCountdownTicker);
      silenceCountdownTicker = null;
    }
    silenceDeadlineAt = 0;
    clearSilenceCountdown();
  };

  const clearSentenceBuffer = () => {
    if (silenceFlushTimer) {
      clearTimeout(silenceFlushTimer);
      silenceFlushTimer = null;
    }
    stopSilenceCountdown();
    bufferedSegments = [];
    lastInterimPreview = '';
    utteranceStartedAtMs = 0;
    speechStartLogged = false;
    longSegmentCount = 0;
  };
  clearActiveVoiceBufferFn = clearSentenceBuffer;

  const getCurrentPreviewText = (extraInterim = '') => {
    const finalized = bufferedSegments
      .map((seg) => seg[0]?.transcript || '')
      .filter(Boolean)
      .join(' ')
      .trim();
    const tail = (extraInterim || lastInterimPreview || '').trim();
    return [finalized, tail].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  };

  const buildCombinedHypotheses = (
    segments: Array<VoiceHypothesisCandidate[]>
  ): VoiceHypothesisCandidate[] => {
    if (segments.length === 0) return [];
    if (segments.length === 1) return segments[0].slice(0, 5);

    const hypotheses: VoiceHypothesisCandidate[] = [];
    for (let altIdx = 0; altIdx < 5; altIdx++) {
      const parts: string[] = [];
      let confSum = 0;
      let confCount = 0;
      for (const seg of segments) {
        const chosen = seg[altIdx] || seg[0];
        if (chosen?.transcript) {
          parts.push(chosen.transcript.trim());
          if (chosen.confidence > 0) {
            confSum += chosen.confidence;
            confCount += 1;
          }
        }
      }
      const joined = parts.join(' ').replace(/\s+/g, ' ').trim();
      if (joined && !hypotheses.some((h) => h.transcript.toLowerCase() === joined.toLowerCase())) {
        hypotheses.push({
          transcript: joined,
          confidence: confCount > 0 ? confSum / confCount : 0,
        });
      }
    }
    return hypotheses.slice(0, 5);
  };

  const flushBufferedSentence = (flushReason?: string) => {
    if (silenceFlushTimer) {
      clearTimeout(silenceFlushTimer);
      silenceFlushTimer = null;
    }
    const usedMs = silenceTotalMs;
    const reason = flushReason || lastSilenceReason;
    stopSilenceCountdown();

    if (manuallyStopped || isTtsRecognitionOff || !options.shouldKeepListening() || isSaraActivelySpeaking()) {
      clearSentenceBuffer();
      return;
    }
    if (lastSaraSpeechEndedAt > 0 && Date.now() - lastSaraSpeechEndedAt < POST_TTS_SILENCE_COOLDOWN_MS) {
      clearSentenceBuffer();
      return;
    }
    // Se o utilizador carregou "Enviar já" enquanto ainda só havia resultado parcial, aproveita-o!
    if (bufferedSegments.length === 0 && lastInterimPreview.trim()) {
      bufferedSegments.push([{ transcript: lastInterimPreview.trim(), confidence: 0.75 }]);
    }
    const segments = bufferedSegments;
    const segCount = longSegmentCount;
    bufferedSegments = [];
    lastInterimPreview = '';
    utteranceStartedAtMs = 0;
    speechStartLogged = false;
    longSegmentCount = 0;
    options.onInterim?.('');
    if (segments.length === 0) return;

    // Feedback visual imediato ("A processar...") assim que deteta fim da frase
    options.onProcessingStart?.();

    const hypotheses = buildCombinedHypotheses(segments);
    const parseCtx = options.getParseContext ? options.getParseContext() : undefined;
    const outcome = selectBestVoiceHypothesis(hypotheses, parseCtx);

    if (outcome.decision === 'ignore') {
      recordListeningLog({
        kind: 'noise_ignored',
        reason: 'baixa_confianca_ou_ruido',
        detail: hypotheses[0]?.transcript || '',
      });
      options.onProcessingCancel?.();
      return;
    }
    if (outcome.decision === 'clarify' && outcome.clarifierSpeech) {
      recordListeningLog({
        kind: 'flush',
        silenceMs: usedMs,
        reason: `${reason}+clarificar`,
        text: hypotheses[0]?.transcript || '',
      });
      options.onProcessingCancel?.();
      if (options.onClarify) {
        options.onClarify(outcome.clarifierSpeech);
      } else {
        options.onResult(outcome.clarifierSpeech);
      }
      return;
    }
    if (outcome.decision === 'execute' && outcome.transcript) {
      recordListeningLog({
        kind: 'flush',
        silenceMs: usedMs,
        reason: segCount > 0 ? `${reason}+costura(${segCount})` : reason,
        text: outcome.transcript,
      });
      options.onResult(outcome.transcript);
    } else {
      options.onProcessingCancel?.();
    }
  };

  const scheduleFlushWithVad = (interimTail = '') => {
    const previewText = getCurrentPreviewText(interimTail);
    if (!previewText) return;
    if (silenceFlushTimer) {
      clearTimeout(silenceFlushTimer);
      silenceFlushTimer = null;
    }
    stopSilenceCountdown();

    const adaptive = computeAdaptiveSilenceMs(previewText);
    silenceTotalMs = adaptive.silenceMs;
    lastSilenceReason = adaptive.reason;
    silenceDeadlineAt = Date.now() + adaptive.silenceMs;

    recordListeningLog({
      kind: 'pause',
      silenceMs: adaptive.silenceMs,
      reason: adaptive.reason,
      detail: `A aguardar ${(adaptive.silenceMs / 1000).toFixed(1)}s (${adaptive.reason})`,
    });

    emitSilenceCountdown({
      active: true,
      remainingMs: adaptive.silenceMs,
      totalMs: adaptive.silenceMs,
      reason: adaptive.reason,
      previewText,
      isLongSegment: longSegmentCount > 0,
      segmentCount: longSegmentCount,
    });

    silenceCountdownTicker = setInterval(() => {
      const rem = Math.max(0, silenceDeadlineAt - Date.now());
      emitSilenceCountdown({
        active: rem > 0,
        remainingMs: rem,
        totalMs: silenceTotalMs,
        reason: lastSilenceReason,
        previewText: getCurrentPreviewText(),
        isLongSegment: longSegmentCount > 0,
        segmentCount: longSegmentCount,
      });
      if (rem <= 0 && silenceCountdownTicker) {
        clearInterval(silenceCountdownTicker);
        silenceCountdownTicker = null;
      }
    }, 85);

    silenceFlushTimer = setTimeout(() => {
      flushBufferedSentence(adaptive.reason);
    }, adaptive.silenceMs);
  };

  const cancelCurrentUtterance = () => {
    clearSentenceBuffer();
    options.onInterim?.('');
    options.onProcessingCancel?.();
    recordListeningLog({
      kind: 'cancel',
      detail: 'Transcrição atual apagada pelo utilizador',
    });
  };

  const flushNowManual = () => {
    if (bufferedSegments.length === 0 && !lastInterimPreview.trim()) return;
    flushBufferedSentence('toque_enviar_ja');
  };

  registerListeningControls({
    flushNow: flushNowManual,
    cancel: cancelCurrentUtterance,
  });

  const scheduleRestart = (delayMs = 220, reason = 'auto_restart') => {
    if (manuallyStopped || !options.shouldKeepListening()) return;
    if (isTtsRecognitionOff || isSaraActivelySpeaking()) return;
    if (restartTimer) clearTimeout(restartTimer);
    recordListeningLog({
      kind: 'restart',
      reason,
      detail:
        bufferedSegments.length > 0
          ? `Reinício em ${delayMs}ms (texto preservado: ${bufferedSegments.length} seg.)`
          : `Reinício automático em ${delayMs}ms`,
    });
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (!manuallyStopped && !isTtsRecognitionOff && !isSaraActivelySpeaking() && options.shouldKeepListening()) {
        startSession();
      }
    }, delayMs);
  };

  const startSession = () => {
    if (manuallyStopped || !options.shouldKeepListening()) {
      micShouldBeActive = false;
      options.onEnd();
      return;
    }
    if (isTtsRecognitionOff || isSaraActivelySpeaking()) {
      return;
    }

    // Evita instâncias paralelas presas na mesma sessão
    if (activeRecognition) {
      return;
    }

    const recognition = new SR();
    activeRecognition = recognition;
    recognition.lang = 'pt-PT';
    // No celular (Chrome Android), continuous=true trava o reconhecimento; usa false (1 frase por toque).
    recognition.continuous = !isMobileMode;
    recognition.interimResults = true;
    recognition.maxAlternatives = isMobileMode ? 3 : 5;

    const processedFinalIndices = new Set<number>();
    let sessionBargeEpoch = bargeInEpoch;

    recognition.onstart = () => {
      if (activeRecognition !== recognition) {
        try {
          recognition.abort?.();
        } catch {
          // ignore
        }
        return;
      }
      broadcastVoiceBusEvent({ type: 'mic_status', listening: true });
    };

    recognition.onresult = (event: any) => {
      // Enquanto a SARA fala (ou microfone em pausa anti-eco), ignora eco sem nunca interromper por voz.
      // A única forma de calar a SARA é o botão ESPAÇO.
      if (isTtsRecognitionOff || isSaraActivelySpeaking()) {
        clearSentenceBuffer();
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i]?.isFinal) processedFinalIndices.add(i);
        }
        return;
      }

      if (sessionBargeEpoch !== bargeInEpoch) {
        sessionBargeEpoch = bargeInEpoch;
        clearSentenceBuffer();
        for (let k = 0; k < event.results.length; k++) {
          if (event.results[k]?.isFinal) processedFinalIndices.add(k);
        }
        return;
      }

      const withinPostSpeechSilence =
        lastSaraSpeechEndedAt > 0 &&
        Date.now() - lastSaraSpeechEndedAt < POST_TTS_SILENCE_COOLDOWN_MS;

      if (withinPostSpeechSilence) {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i]?.isFinal) processedFinalIndices.add(i);
        }
        clearSentenceBuffer();
        return;
      }

      // MODO VIGIA: escuta LOCAL no PC apenas pela palavra "SARA" (< 1s ao acordar). Ignora tudo o resto sem sair do PC.
      if (vigiaModeVoiceOnly) {
        let wakeDetected = false;
        let finalWakeCommand = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const alt0 = String(res?.[0]?.transcript || '').trim();
          if (!alt0) continue;
          const normalized = normalizePhoneticVoiceTranscript(alt0)
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
          if (/\bsara\b/i.test(normalized)) {
            wakeDetected = true;
            if (res?.isFinal) {
              processedFinalIndices.add(i);
              finalWakeCommand = normalizePhoneticVoiceTranscript(alt0);
            }
          } else if (res?.isFinal) {
            processedFinalIndices.add(i);
          }
        }
        if (wakeDetected) {
          vigiaModeVoiceOnly = false;
          vigiaWakeHandler?.();
          if (finalWakeCommand) {
            options.onResult(finalWakeCommand);
          }
        }
        return;
      }

      let addedNewSegment = false;
      let hasActiveInterimSpeech = false;
      let latestInterimText = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (!res?.isFinal) {
          const interimAlt = String(res?.[0]?.transcript || '').trim();
          if (interimAlt) {
            hasActiveInterimSpeech = true;
            latestInterimText = interimAlt;
          }
          continue;
        }
        if (processedFinalIndices.has(i)) continue;
        processedFinalIndices.add(i);

        // Extrai até 5 hipóteses com confiança mínima 0.60
        const alts: VoiceHypothesisCandidate[] = [];
        const altCount = Math.min(5, res.length || 0);
        for (let altIdx = 0; altIdx < altCount; altIdx++) {
          const cand = (res?.[altIdx]?.transcript || '').trim();
          if (!cand) continue;
          const conf = typeof res?.[altIdx]?.confidence === 'number' ? res[altIdx].confidence : 0;
          if (conf > 0 && conf < MIN_VOICE_CONFIDENCE) continue;
          alts.push({ transcript: cand, confidence: conf });
        }
        if (alts.length === 0) continue;

        if (isProbableSaraEcho(alts[0].transcript, false)) {
          continue;
        }

        bufferedSegments.push(alts);
        addedNewSegment = true;
      }

      if (latestInterimText) {
        if (!speechStartLogged) {
          speechStartLogged = true;
          utteranceStartedAtMs = Date.now();
          recordListeningLog({
            kind: 'speech_start',
            detail: 'Início da fala (SpeechRecognition contínuo)',
          });
        }
        lastInterimPreview = latestInterimText;
        options.onInterim?.(getCurrentPreviewText(latestInterimText));
      } else if (addedNewSegment) {
        if (!speechStartLogged) {
          speechStartLogged = true;
          utteranceStartedAtMs = Date.now();
          recordListeningLog({
            kind: 'speech_start',
            detail: 'Segmento de fala confirmado',
          });
        }
        lastInterimPreview = '';
        options.onInterim?.(getCurrentPreviewText());
      }

      // Costura de fala longa (>30s): regista segmento mas nunca corta nem envia antes de pausar
      if (
        utteranceStartedAtMs > 0 &&
        Date.now() - utteranceStartedAtMs >= 30000 &&
        bufferedSegments.length > 0
      ) {
        longSegmentCount += 1;
        utteranceStartedAtMs = Date.now();
        recordListeningLog({
          kind: 'segment',
          reason: 'fala_longa_30s',
          detail: `Segmento #${longSegmentCount} costurado — a continuar escuta`,
        });
      }

      // No celular (continuous=false fallback direto), envia o resultado final e desbloqueia TTS
      if (isMobileMode && addedNewSegment && bufferedSegments.length > 0) {
        options.onInterim?.('');
        unlockMobileAudio();
        const shouldSendNow = !manuallyStopped && !isTtsRecognitionOff && !isSaraActivelySpeaking();
        manuallyStopped = true;
        micShouldBeActive = false;
        if (shouldSendNow) {
          flushBufferedSentence('mobile_final');
        }
        try {
          recognition.stop?.();
        } catch {
          // ignore
        }
        return;
      }

      // Se o utilizador retomou a falar durante a espera de silêncio, cancela o envio e continua a mesma frase!
      if ((hasActiveInterimSpeech || addedNewSegment) && silenceFlushTimer) {
        clearTimeout(silenceFlushTimer);
        silenceFlushTimer = null;
        stopSilenceCountdown();
        recordListeningLog({
          kind: 'resume',
          detail: 'Fala retomada — envio cancelado, continua mesma frase',
        });
      }

      if (addedNewSegment && bufferedSegments.length > 0 && !hasActiveInterimSpeech) {
        scheduleFlushWithVad();
      } else if (!hasActiveInterimSpeech && bufferedSegments.length > 0 && !silenceFlushTimer) {
        scheduleFlushWithVad();
      }
    };

    recognition.onerror = (event: any) => {
      const errCode = String(event?.error || 'unknown');
      // NUNCA apagar o texto já transcrito em no-speech ou aborted — apenas reiniciar!
      if (errCode === 'no-speech' || errCode === 'aborted') {
        if (activeRecognition === recognition) {
          activeRecognition = null;
        }
        if (!manuallyStopped && !isTtsRecognitionOff && !isSaraActivelySpeaking() && options.shouldKeepListening()) {
          scheduleRestart(180, errCode);
        }
        return;
      }

      if (errCode === 'audio-capture' && vadActive) {
        vadDisabledByCaptureConflict = true;
        stopHumanVoiceVad();
      }

      const friendlyMap: Record<string, string> = {
        'not-allowed': 'Microfone negado (not-allowed). Permite nas definições do navegador ou escreve por texto.',
        'service-not-allowed': 'Serviço de voz bloqueado (service-not-allowed). Verifica permissões ou escreve por texto.',
        'audio-capture': 'Falha no microfone (audio-capture). Fecha outras apps que usem áudio e tenta de novo.',
        network: 'Erro de rede no reconhecimento (network). Verifica a internet e tenta de novo.',
      };
      const friendlyMsg = friendlyMap[errCode] || `Erro de voz (${errCode}). Podes continuar por texto.`;
      recordListeningLog({
        kind: 'error',
        reason: errCode,
        detail: friendlyMsg,
      });

      if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
        clearSentenceBuffer();
        options.onInterim?.('');
        manuallyStopped = true;
        micShouldBeActive = false;
        stopHumanVoiceVad();
        if (activeRecognition === recognition) {
          activeRecognition = null;
        }
        broadcastVoiceBusEvent({ type: 'mic_status', listening: false });
        options.onError(friendlyMsg, true);
        options.onEnd();
        return;
      }

      if (isMobileMode && (errCode === 'audio-capture' || errCode === 'network')) {
        clearSentenceBuffer();
        options.onInterim?.('');
        manuallyStopped = true;
        micShouldBeActive = false;
        if (activeRecognition === recognition) {
          activeRecognition = null;
        }
        broadcastVoiceBusEvent({ type: 'mic_status', listening: false });
        options.onError(friendlyMsg, true);
        options.onEnd();
        return;
      }

      options.onError(friendlyMsg, false);

      if (activeRecognition === recognition) {
        activeRecognition = null;
      }
      if (!manuallyStopped && !isTtsRecognitionOff && !isSaraActivelySpeaking() && options.shouldKeepListening()) {
        scheduleRestart(260, errCode);
      }
    };

    recognition.onend = () => {
      // Se havia texto parcial pendente antes de o browser encerrar sozinho, promove para o buffer (não perde!)
      if (lastInterimPreview.trim() && !isTtsRecognitionOff && !isSaraActivelySpeaking()) {
        bufferedSegments.push([{ transcript: lastInterimPreview.trim(), confidence: 0.72 }]);
        lastInterimPreview = '';
      }

      if (isMobileMode) {
        options.onInterim?.('');
        const hadBuffered =
          bufferedSegments.length > 0 &&
          !isTtsRecognitionOff &&
          !isSaraActivelySpeaking();
        if (hadBuffered) {
          unlockMobileAudio();
          flushBufferedSentence('mobile_onend');
        }
        manuallyStopped = true;
        micShouldBeActive = false;
        clearSentenceBuffer();
        if (activeRecognition === recognition) {
          activeRecognition = null;
        }
        broadcastVoiceBusEvent({ type: 'mic_status', listening: false });
        options.onEnd();
        return;
      }
      if (
        bufferedSegments.length > 0 &&
        !manuallyStopped &&
        !isTtsRecognitionOff &&
        !isSaraActivelySpeaking() &&
        options.shouldKeepListening()
      ) {
        options.onInterim?.(getCurrentPreviewText());
        if (!silenceFlushTimer) {
          scheduleFlushWithVad();
        }
      } else if (isTtsRecognitionOff || isSaraActivelySpeaking()) {
        options.onInterim?.('');
        clearSentenceBuffer();
      } else {
        options.onInterim?.('');
      }
      if (activeRecognition === recognition) {
        activeRecognition = null;
      }
      if (!manuallyStopped && options.shouldKeepListening()) {
        if (!isTtsRecognitionOff && !isSaraActivelySpeaking()) {
          scheduleRestart(180, 'onend_auto');
        }
      } else {
        clearSentenceBuffer();
        micShouldBeActive = false;
        broadcastVoiceBusEvent({ type: 'mic_status', listening: false });
        options.onEnd();
      }
    };

    try {
      recognition.start();
    } catch (err: any) {
      if (activeRecognition === recognition) {
        activeRecognition = null;
      }
      if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') {
        manuallyStopped = true;
        micShouldBeActive = false;
        options.onError(`Erro: ${err?.name || 'Error'} - ${err?.message || 'Microfone não permitido'}`, true);
        options.onEnd();
        return;
      }
      if (!manuallyStopped && !isTtsRecognitionOff && !isSaraActivelySpeaking() && options.shouldKeepListening()) {
        scheduleRestart(350);
      }
    }
  };

  pauseRecognitionForTtsFn = () => {
    // Durante TTS, pausa o reconhecimento para evitar eco (ESPAÇO é a única interrupção)
    isTtsRecognitionOff = true;
    clearSentenceBuffer();
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
    const rec = activeRecognition;
    activeRecognition = null;
    if (rec) {
      try {
        rec.onstart = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.abort?.();
        rec.stop?.();
      } catch {
        // ignore
      }
    }
  };

  resumeMicFn = () => {
    if (manuallyStopped || !options.shouldKeepListening()) return;
    if (isSaraActivelySpeaking()) return;
    isTtsRecognitionOff = false;
    clearSentenceBuffer();
    micShouldBeActive = true;
    broadcastVoiceBusEvent({ type: 'mic_status', listening: true });
    if (!activeRecognition) {
      startSession();
    }
  };

  // Watchdog contínuo: reativa o microfone imediatamente após TTS + cooldown de eco
  const watchdogId = setInterval(() => {
    if (manuallyStopped || !micShouldBeActive || !options.shouldKeepListening()) return;
    if (
      isTtsRecognitionOff &&
      !isSaraActivelySpeaking() &&
      !restartAfterSpeechTimer &&
      (lastSaraSpeechEndedAt === 0 || Date.now() - lastSaraSpeechEndedAt >= POST_TTS_SILENCE_COOLDOWN_MS)
    ) {
      isTtsRecognitionOff = false;
      clearSentenceBuffer();
    }
    if (!isTtsRecognitionOff && !isSaraActivelySpeaking() && !activeRecognition && !restartTimer) {
      startSession();
    }
  }, 250);

  const handleTabWake = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      !manuallyStopped &&
      !isTtsRecognitionOff &&
      !isSaraActivelySpeaking() &&
      micShouldBeActive &&
      options.shouldKeepListening() &&
      !activeRecognition
    ) {
      scheduleRestart(50);
    }
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', handleTabWake);
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('focus', handleTabWake);
  }

  vigiaModeToggleNotifier = () => {
    if (manuallyStopped || !micShouldBeActive || !options.shouldKeepListening()) return;
    clearSentenceBuffer();
    const rec = activeRecognition;
    activeRecognition = null;
    if (rec) {
      try {
        rec.onstart = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.abort?.();
        rec.stop?.();
      } catch {
        // ignore
      }
    }
    if (!isTtsRecognitionOff && !isSaraActivelySpeaking()) {
      scheduleRestart(60);
    }
  };

  if (!isTtsRecognitionOff) {
    startSession();
  }

  return () => {
    manuallyStopped = true;
    micShouldBeActive = false;
    isTtsRecognitionOff = true;
    pauseRecognitionForTtsFn = null;
    resumeMicFn = null;
    clearActiveVoiceBufferFn = null;
    vigiaModeToggleNotifier = null;
    registerListeningControls(null);
    clearSentenceBuffer();
    stopHumanVoiceVad();
    clearInterval(watchdogId);
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', handleTabWake);
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('focus', handleTabWake);
    }
    if (restartTimer) clearTimeout(restartTimer);
    if (restartAfterSpeechTimer) {
      clearTimeout(restartAfterSpeechTimer);
      restartAfterSpeechTimer = null;
    }
    try {
      activeRecognition?.abort?.();
      activeRecognition?.stop?.();
    } catch {
      // ignore
    }
    activeRecognition = null;
    broadcastVoiceBusEvent({ type: 'mic_status', listening: false });
  };
}

let voicesListenerRegistered = false;

function pickBestFemalePortugueseVoice(
  providedVoices?: SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  // Nunca devolve cache antigo: relê sempre getVoices()
  return selectFreshNativeVoice(providedVoices).voice;
}

function ensureVoicesLoadedListener(): void {
  if (voicesListenerRegistered || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return;
  }
  voicesListenerRegistered = true;
  try {
    const onVoices = () => {
      const sel = selectFreshNativeVoice();
      pushTtsDiagnostic(
        'info',
        `voiceschanged | total=${sel.voices.length} | pt=${sel.ptVoices.length}: ${formatPtVoicesForLog(sel.voices)} | escolhida [${sel.tier}]: ${
          sel.voice ? `${sel.voice.name} (${sel.voice.lang})` : 'sem voz pt no sistema'
        }`
      );
    };
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', onVoices);
    } else {
      window.speechSynthesis.onvoiceschanged = onVoices;
    }
  } catch {
    // ignore
  }
}

ensureVoicesLoadedListener();

let speakingStateListener: ((speaking: boolean) => void) | null = null;
let voicePreparingListener: ((preparing: boolean) => void) | null = null;
let realAudioStartListener: ((atPerfMs: number) => void) | null = null;
let ttsPreparingFlag = false;

function setTtsPreparingState(preparing: boolean): void {
  if (ttsPreparingFlag === preparing) return;
  ttsPreparingFlag = preparing;
  voicePreparingListener?.(preparing);
}

export function setSpeakingStateListener(cb: ((speaking: boolean) => void) | null): void {
  speakingStateListener = cb;
}

export function setVoicePreparingListener(cb: ((preparing: boolean) => void) | null): void {
  voicePreparingListener = cb;
}

export function setRealAudioStartListener(cb: ((atPerfMs: number) => void) | null): void {
  realAudioStartListener = cb;
}

const queuedSpeeches: Array<{
  text: string;
  enabled: boolean;
  responseId: string;
  source: SpeechSource;
  options?: SpeakOptions;
}> = [];

export function stopSaraSpeech(preservePaused = false): void {
  pauseRecognitionForTtsFn?.();
  currentSpeechSeq += 1;
  activeSpeechResponseId = '';
  activeSpeechSource = null;
  queuedSpeeches.length = 0;
  activeStreamingAbortFn?.();
  activeStreamingAbortFn = null;
  activeStreamingPauseFn = null;
  activeSpeakPauseFn = null;
  if (!preservePaused) {
    pausedSpeechState = null;
  }
  stopSpeechKeepAlive();
  clearActiveVoiceBufferFn?.();
  if (saraEstaAFalar || currentUtteranceNormalized) {
    lastSaraSpeechEndedAt = Date.now();
  }
  saraEstaAFalar = false;
  bargeInAckActive = false;
  bargeInAckNormalized = '';
  currentUtteranceNormalized = '';
  setTtsPreparingState(false);
  speakingStateListener?.(false);
  if (restartAfterSpeechTimer) {
    clearTimeout(restartAfterSpeechTimer);
    restartAfterSpeechTimer = null;
  }
  stopSharedTtsAudioElement();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  if (micShouldBeActive && resumeMicFn) {
    restartAfterSpeechTimer = setTimeout(() => {
      restartAfterSpeechTimer = null;
      if (micShouldBeActive && !isSaraActivelySpeaking()) {
        resumeMicFn?.();
      }
    }, POST_TTS_SILENCE_COOLDOWN_MS);
  }
}

export function pauseSaraSpeech(): boolean {
  let captured = false;

  if (readingActive && !readingPaused) {
    pauseVoiceReading();
    captured = true;
  }

  if (activeStreamingPauseFn) {
    const remaining = activeStreamingPauseFn();
    activeStreamingPauseFn = null;
    if (remaining.length > 0) {
      pausedSpeechState = {
        chunks: remaining,
        cursor: 0,
        enabled: true,
        responseId: activeSpeechResponseId || createSpeechResponseId('paused'),
        source: activeSpeechSource || 'assistant_reply',
        options: {
          level: 'full',
          forceSpeak: true,
          isQuestionReply: true,
          responseId: activeSpeechResponseId || undefined,
          source: activeSpeechSource || 'assistant_reply',
        },
      };
      captured = true;
    }
  } else if (activeSpeakPauseFn && activeSpeakPauseFn()) {
    captured = true;
  }

  stopSaraSpeech(true);
  return captured;
}

export function resumePausedSaraSpeech(): boolean {
  if (readingActive && readingPaused) {
    return resumeVoiceReading();
  }
  const snap = pausedSpeechState;
  if (!snap || snap.cursor >= snap.chunks.length) {
    pausedSpeechState = null;
    return false;
  }
  const remainingText = snap.chunks.slice(snap.cursor).join(' ').trim();
  pausedSpeechState = null;
  if (!remainingText) return false;
  speakAsSara(remainingText, snap.enabled, {
    ...(snap.options || {}),
    responseId: snap.responseId || createSpeechResponseId('resume'),
    source: snap.source || 'assistant_reply',
    level: 'full',
    forceSpeak: true,
    bypassSilence: true,
  });
  return true;
}

/**
 * Interrupção imediata (Barge-In): cala a Sara no instante (< 200ms),
 * ativa a trava de 3s, limpa todo o áudio antigo e religa o microfone após 800ms.
 */
export function interruptSaraAndListen(): void {
  interruptSaraForBargeIn();
  if (micShouldBeActive && resumeMicFn) {
    restartAfterSpeechTimer = setTimeout(() => {
      restartAfterSpeechTimer = null;
      if (micShouldBeActive && !isSaraActivelySpeaking()) {
        resumeMicFn?.();
      }
    }, POST_TTS_SILENCE_COOLDOWN_MS);
  }
}

export interface SpeakOptions {
  level?: VoiceLevel;
  forceSpeak?: boolean;
  bypassSilence?: boolean;
  isQuestionReply?: boolean;
  allowInfraMention?: boolean;
  queueIfSpeaking?: boolean;
  isBargeInAck?: boolean;
  preservePausedSpeech?: boolean;
  source?: SpeechSource;
  responseId?: string;
  onFinished?: () => void;
}

/**
 * Fala apenas o resumo essencial (ou detalhe se forceSpeak / level='full').
 * Pausa o microfone durante toda a fala e só religa 400ms depois de terminar.
 */
const VOICE_SPEED_KEY = 'sara_biulder_voice_speed_v1';

function loadSavedSpeechRate(): number {
  try {
    const raw = localStorage.getItem(VOICE_SPEED_KEY);
    if (raw) {
      const val = Number(raw);
      if (Number.isFinite(val) && val >= 0.75 && val <= 1.5) return val;
    }
  } catch {
    // ignore
  }
  return 1.1;
}

let customBaseRate = typeof window !== 'undefined' ? loadSavedSpeechRate() : 1.1;

export function adjustVoiceSpeed(direction: 'faster' | 'slower' | 'normal'): number {
  if (direction === 'normal') {
    customBaseRate = 1.1;
  } else if (direction === 'faster') {
    customBaseRate = Math.min(1.45, Number((customBaseRate + 0.15).toFixed(2)));
  } else {
    customBaseRate = Math.max(0.8, Number((customBaseRate - 0.15).toFixed(2)));
  }
  try {
    localStorage.setItem(VOICE_SPEED_KEY, String(customBaseRate));
  } catch {
    // ignore
  }
  return customBaseRate;
}

/**
 * Fala com sincronização exata de lábios via speechSynthesis.onstart / onend.
 * Partes curtas (<= 145 caracteres) impedem cortes de ~15s no Chrome/Android.
 */
function splitTextForFluentSpeech(text: string, maxLen = 145): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const rawSentences = clean.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let buffer = '';

  const flushBuf = () => {
    if (buffer.trim()) {
      chunks.push(buffer.trim());
      buffer = '';
    }
  };

  for (const s of rawSentences) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    if (trimmed.length > maxLen) {
      flushBuf();
      const parts = trimmed.split(/(?<=[,;:])\s+/);
      for (const p of parts) {
        if (p.length > maxLen) {
          flushBuf();
          const words = p.split(/\s+/);
          for (const w of words) {
            if ((buffer + ' ' + w).trim().length > maxLen && buffer) {
              flushBuf();
            }
            buffer = buffer ? `${buffer} ${w}` : w;
          }
          flushBuf();
          continue;
        }
        if ((buffer + ' ' + p).trim().length > maxLen && buffer) {
          flushBuf();
        }
        buffer = buffer ? `${buffer} ${p}` : p;
      }
      flushBuf();
      continue;
    }
    if ((buffer + ' ' + trimmed).trim().length > maxLen && buffer) {
      flushBuf();
    }
    buffer = buffer ? `${buffer} ${trimmed}` : trimmed;
  }
  flushBuf();
  return chunks.length > 0 ? chunks : [clean];
}

export function speakAsSara(
  text: string,
  enabled: boolean,
  onFinishedOrOptions?: (() => void) | SpeakOptions
): void {
  const opts: SpeakOptions =
    typeof onFinishedOrOptions === 'function'
      ? { onFinished: onFinishedOrOptions }
      : onFinishedOrOptions || {};

  // Regra de Ouro do Silêncio: quando silenciada ou em Modo Chamada, não emite NENHUMA fala nem som (só desbloqueia com bypassSilence explícito do utilizador)
  if (!enabled || ((saraSilenciada || saraModoChamada) && !opts.bypassSilence)) {
    pushTtsDiagnostic(
      'warn',
      `Fala ignorada: enabled=${enabled}, silenciada=${saraSilenciada}, modoChamada=${saraModoChamada}`
    );
    opts.onFinished?.();
    return;
  }

  if (typeof window === 'undefined') {
    opts.onFinished?.();
    return;
  }

  const mySource: SpeechSource =
    opts.source || (opts.isQuestionReply ? 'assistant_reply' : 'command_ack');
  const myResponseId = opts.responseId || createSpeechResponseId(mySource === 'assistant_reply' ? 'reply' : 'spk');

  // NUNCA interromper uma resposta ativa da Sara com avisos de sistema ou notificações
  if (shouldBlockBackgroundSpeech(mySource, activeSpeechSource, saraEstaAFalar)) {
    pushTtsDiagnostic(
      'warn',
      `[VOZ BLOQUEADO] aviso ignorado para não interromper resposta ativa (ativa=${activeSpeechSource}/${activeSpeechResponseId}) | origem=${mySource} | trecho="${String(text || '').slice(0, 120)}"`
    );
    opts.onFinished?.();
    return;
  }

  // Fila limpa: só enfileira se pertencer à MESMA resposta (nunca mistura duas respostas diferentes!)
  if (opts.queueIfSpeaking && saraEstaAFalar) {
    if (activeSpeechResponseId && opts.responseId && opts.responseId === activeSpeechResponseId) {
      queuedSpeeches.push({
        text,
        enabled,
        responseId: myResponseId,
        source: mySource,
        options: { ...opts, queueIfSpeaking: false, responseId: myResponseId, source: mySource },
      });
    } else {
      pushTtsDiagnostic(
        'warn',
        `[VOZ BLOQUEADO] tentativa de misturar resposta diferente na fila ativa (ativa=${activeSpeechResponseId}, nova=${myResponseId})`
      );
      opts.onFinished?.();
    }
    return;
  }

  try {
    const guardedRaw = applySpeechContentGuard(text, mySource, myResponseId);
    const resolvedLevel: VoiceLevel = opts.level || (opts.isQuestionReply ? 'full' : 'short');
    const spoken = guardedRaw
      ? resumirParaVoz(guardedRaw, resolvedLevel, {
          allowInfraMention: opts.allowInfraMention,
        })
      : mySource === 'error_notice'
      ? SAFE_SPOKEN_ERROR_FALLBACK
      : '';
    if (!spoken) {
      opts.onFinished?.();
      return;
    }

    // Permite responder sempre naturalmente sem substituir por frases robóticas repetidas
    const normKey = normalizeForRepeatCheck(spoken);
    if (!opts.forceSpeak && !opts.isQuestionReply && normKey && recentSpokenNormalized.includes(normKey)) {
      if (recentSpokenNormalized[recentSpokenNormalized.length - 1] === normKey) {
        opts.onFinished?.();
        return;
      }
    }
    if (normKey) {
      recentSpokenNormalized.push(normKey);
      if (recentSpokenNormalized.length > 8) recentSpokenNormalized.shift();
    }

    if (restartAfterSpeechTimer) {
      clearTimeout(restartAfterSpeechTimer);
      restartAfterSpeechTimer = null;
    }

    if (!opts.queueIfSpeaking) {
      queuedSpeeches.length = 0;
    }
    if (!opts.preservePausedSpeech) {
      pausedSpeechState = null;
    }

    const speechChunks = splitTextForFluentSpeech(spoken, 145);
    if (speechChunks.length === 0) {
      opts.onFinished?.();
      return;
    }

    // Usa Edge TTS no servidor (sem quota 429, voz neural feminina PT) como motor principal em mobile E desktop,
    // com fila de blocos pré-carregados e fallback nativo imediato na mesma resposta se o servidor falhar.
    if (typeof Audio !== 'undefined') {
      pauseRecognitionForTtsFn?.();
      clearActiveVoiceBufferFn?.();
      activeStreamingAbortFn?.();
      activeStreamingAbortFn = null;
      activeStreamingPauseFn = null;

      const serverSession = createServerAudioStreamingSession({
        allowInfraMention: opts.allowInfraMention,
        isQuestionReply: opts.isQuestionReply,
        source: mySource,
        responseId: myResponseId,
        onFinished: opts.onFinished,
      });
      serverSession.pushSentence(spoken);
      serverSession.finish();
      return;
    }

    if (!('speechSynthesis' in window)) {
      pushTtsDiagnostic('error', 'speechSynthesis indisponível para falar.');
      opts.onFinished?.();
      return;
    }

    // Desliga completamente o reconhecimento de voz durante o TTS e limpa áudio antigo
    pauseRecognitionForTtsFn?.();
    clearActiveVoiceBufferFn?.();
    activeStreamingAbortFn?.();
    activeStreamingAbortFn = null;
    activeStreamingPauseFn = null;

    const mySpeechSeq = ++currentSpeechSeq;
    activeSpeechResponseId = myResponseId;
    activeSpeechSource = mySource;
    const isAckSpeech = Boolean(opts.isBargeInAck);
    saraEstaAFalar = true;
    bargeInAckActive = isAckSpeech;
    bargeInAckNormalized = isAckSpeech ? normalizeForRepeatCheck(spoken) : '';
    currentUtteranceNormalized = normalizeForRepeatCheck(spoken);
    recordSpokenEcho(spoken);
    speakingStateListener?.(false);
    startSpeechKeepAlive();

    const wasSynthBusy = Boolean(window.speechSynthesis.speaking || window.speechSynthesis.pending);
    if (wasSynthBusy) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }

    const period = getTimePeriod();
    const voice = pickBestFemalePortugueseVoice();
    const isMobile = isMobileSpeechClient();
    let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
    let activeChunkTimer: ReturnType<typeof setTimeout> | null = null;
    let startDelayTimer: ReturnType<typeof setTimeout> | null = null;
    let finishedAll = false;
    let currentChunkIdx = 0;
    let recoveredSpeechFaultOnce = false;

    activeSpeakPauseFn = () => {
      if (finishedAll || mySpeechSeq !== currentSpeechSeq) return false;
      const tailChunks = speechChunks.slice(currentChunkIdx);
      if (tailChunks.length === 0) return false;
      pausedSpeechState = {
        chunks: tailChunks,
        cursor: 0,
        enabled,
        responseId: myResponseId,
        source: mySource,
        options: { ...opts, level: 'full', forceSpeak: true, responseId: myResponseId, source: mySource },
      };
      return true;
    };

    const finalizeAllSpeech = () => {
      if (finishedAll) return;
      finishedAll = true;
      activeSpeakPauseFn = null;
      if (startDelayTimer) clearTimeout(startDelayTimer);
      if (activeChunkTimer) clearTimeout(activeChunkTimer);
      if (keepAliveTimer) clearInterval(keepAliveTimer);
      clearActiveVoiceBufferFn?.();
      opts.onFinished?.();

      if (mySpeechSeq !== currentSpeechSeq) return;

      speakingStateListener?.(false);
      bargeInAckActive = false;
      bargeInAckNormalized = '';
      lastSaraSpeechEndedAt = Date.now();

      const nextQueued = queuedSpeeches.shift();
      if (nextQueued && !saraSilenciada && !saraModoChamada) {
        saraEstaAFalar = false;
        speakAsSara(nextQueued.text, nextQueued.enabled, nextQueued.options);
        return;
      }

      stopSpeechKeepAlive();
      saraEstaAFalar = false;
      currentUtteranceNormalized = '';
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
            window.speechSynthesis.cancel();
          }
        } catch {
          // ignore
        }
      }

      if (micShouldBeActive && resumeMicFn) {
        if (restartAfterSpeechTimer) clearTimeout(restartAfterSpeechTimer);
        restartAfterSpeechTimer = setTimeout(() => {
          restartAfterSpeechTimer = null;
          if (micShouldBeActive) {
            resumeMicFn?.();
          }
        }, POST_TTS_SILENCE_COOLDOWN_MS);
      }
    };

    keepAliveTimer = setInterval(() => {
      if (mySpeechSeq !== currentSpeechSeq || finishedAll) {
        if (keepAliveTimer) clearInterval(keepAliveTimer);
        return;
      }
      try {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
      } catch {
        // ignore
      }
    }, 700);

    // Encadeia frases curtas sequencialmente sem nunca cortar no limite de ~15s do Chrome
    const speakChunkAt = (chunkIdx: number) => {
      if (mySpeechSeq !== currentSpeechSeq || finishedAll) return;
      if (chunkIdx >= speechChunks.length) {
        finalizeAllSpeech();
        return;
      }
      currentChunkIdx = chunkIdx;

      const chunkText = speechChunks[chunkIdx];
      const hasExcitement = chunkText.includes('!');
      const hasQuestion = chunkText.includes('?');
      const utterance = new SpeechSynthesisUtterance(chunkText);
      const eff = resolveEffectiveVoiceParams(voice?.name);
      utterance.lang = 'pt-BR';
      utterance.rate = eff.rate;
      utterance.pitch = eff.pitch;
      utterance.volume = eff.volume;

      if (voice) {
        utterance.voice = voice;
      }

      anchorUtterance(utterance);

      let chunkDone = false;
      const onChunkFinished = (reason = 'end') => {
        if (chunkDone) return;
        chunkDone = true;
        releaseUtterance(utterance);
        if (activeChunkTimer) {
          clearTimeout(activeChunkTimer);
          activeChunkTimer = null;
        }
        if (reason === 'timeout') {
          pushTtsDiagnostic('warn', `Timeout de segurança no trecho ${chunkIdx + 1}/${speechChunks.length}.`);
        }
        if (mySpeechSeq !== currentSpeechSeq || finishedAll) {
          finalizeAllSpeech();
          return;
        }
        if (chunkIdx + 1 < speechChunks.length) {
          setTimeout(() => speakChunkAt(chunkIdx + 1), 30);
        } else {
          finalizeAllSpeech();
        }
      };

      utterance.onstart = () => {
        if (mySpeechSeq !== currentSpeechSeq || finishedAll) return;
        mobileTtsUnlocked = true;
        mobileTtsUnlockState = 'unlocked';
        speakingStateListener?.(true);
        notifyTtsDiagnosticListeners();
      };
      utterance.onpause = () => {
        if (mySpeechSeq !== currentSpeechSeq || finishedAll) return;
        // No Chrome Android, se o motor pausar sozinho durante frase longa, retoma sem devolver o microfone!
        try {
          if (saraEstaAFalar && window.speechSynthesis.paused) {
            setTimeout(() => {
              if (mySpeechSeq === currentSpeechSeq && !finishedAll && saraEstaAFalar && window.speechSynthesis.paused) {
                try {
                  window.speechSynthesis.resume();
                } catch {
                  // ignore
                }
              }
            }, 120);
          }
        } catch {
          // ignore
        }
      };
      utterance.onresume = () => {
        if (mySpeechSeq !== currentSpeechSeq || finishedAll) return;
        speakingStateListener?.(true);
      };
      utterance.onend = () => onChunkFinished('end');
      utterance.onerror = (ev: any) => {
        if (chunkDone) return;
        const errKind = String(ev?.error || 'desconhecido');
        const wasDeliberateStop =
          mySpeechSeq !== currentSpeechSeq ||
          finishedAll ||
          !saraEstaAFalar ||
          errKind === 'canceled' ||
          errKind === 'interrupted';
        if (!wasDeliberateStop) {
          pushTtsDiagnostic('error', `Erro TTS ao falar: ${errKind}`);
        }
        if (!wasDeliberateStop && !recoveredSpeechFaultOnce && chunkText.length > 6) {
          recoveredSpeechFaultOnce = true;
          chunkDone = true;
          releaseUtterance(utterance);
          if (activeChunkTimer) {
            clearTimeout(activeChunkTimer);
            activeChunkTimer = null;
          }
          try {
            window.speechSynthesis.cancel();
          } catch {
            // ignore
          }
          // Retoma exatamente no mesmo trecho da mesma resposta (sem frases extras)
          setTimeout(() => speakChunkAt(chunkIdx), 120);
          return;
        }
        onChunkFinished('error');
      };

      const chunkSafetyMs = Math.min(20000, Math.max(4200, chunkText.length * 115));
      activeChunkTimer = setTimeout(() => onChunkFinished('timeout'), chunkSafetyMs);

      try {
        pushTtsDiagnostic(
          'info',
          `[VOZ FALADA] motor=native | origem=${mySource} | resp=${myResponseId} | texto="${chunkText.slice(0, 260)}"`
        );
        window.speechSynthesis.speak(utterance);
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
      } catch (err: any) {
        pushTtsDiagnostic('error', `Exceção em speechSynthesis.speak: ${err?.message || String(err)}`);
        onChunkFinished('error');
      }
    };

    if (wasSynthBusy) {
      startDelayTimer = setTimeout(() => {
        startDelayTimer = null;
        speakChunkAt(0);
      }, 70);
    } else {
      speakChunkAt(0);
    }
  } catch (err: any) {
    pushTtsDiagnostic('error', `Erro inesperado em speakAsSara: ${err?.message || String(err)}`);
    stopSpeechKeepAlive();
    lastSaraSpeechEndedAt = Date.now();
    saraEstaAFalar = false;
    speakingStateListener?.(false);
    opts.onFinished?.();
    if (micShouldBeActive && resumeMicFn) {
      if (restartAfterSpeechTimer) clearTimeout(restartAfterSpeechTimer);
      restartAfterSpeechTimer = setTimeout(() => {
        restartAfterSpeechTimer = null;
        if (!saraEstaAFalar && micShouldBeActive) resumeMicFn?.();
      }, POST_TTS_SILENCE_COOLDOWN_MS);
    }
  }
}

export function speakAsSaraAndWait(
  text: string,
  enabled: boolean,
  options?: Omit<SpeakOptions, 'onFinished'>
): Promise<void> {
  return new Promise((resolve) => {
    speakAsSara(text, enabled, {
      ...(options || {}),
      onFinished: resolve,
    });
  });
}

const STREAM_ABBREVIATIONS = new Set([
  'sr',
  'sra',
  'dr',
  'dra',
  'prof',
  'eng',
  'ex',
  'obs',
  'etc',
  'art',
  'fig',
  'cap',
  'vol',
  'pag',
  'pág',
  'tel',
  'approx',
  'aprox',
]);

/**
 * Extrai apenas frases completas terminadas em . ! ? (nunca palavra a palavra)
 * para manter entonação fluida e natural durante streaming da IA.
 */
export function extractReadySentences(
  fullText: string,
  startIndex = 0,
  flushRemainder = false
): { sentences: string[]; nextIndex: number } {
  const source = String(fullText || '');
  if (!source || startIndex >= source.length) {
    return { sentences: [], nextIndex: startIndex };
  }

  const sentences: string[] = [];
  let cursor = startIndex;

  for (let i = startIndex; i < source.length; i++) {
    const ch = source[i];
    const nextCh = source[i + 1] ?? '';
    const prevCh = source[i - 1] ?? '';

    if (ch === '\n') {
      const lineSeg = source.slice(cursor, i).trim();
      const isFirstLine = sentences.length === 0 && cursor === startIndex;
      if (
        lineSeg &&
        /[a-zA-ZÀ-ÿ0-9]/.test(lineSeg) &&
        ((isFirstLine && lineSeg.length >= 8) || lineSeg.length >= 18)
      ) {
        sentences.push(/[.!?]$/.test(lineSeg) ? lineSeg : `${lineSeg}.`);
        cursor = i + 1;
      }
      continue;
    }

    const isEndPunc = ch === '.' || ch === '!' || ch === '?';
    if (!isEndPunc) {
      // Divide em vírgula/ponto-e-vírgula se passar de ~135 caracteres sem ponto final (evita limite de 15s no Android Chrome)
      if ((ch === ';' || ch === ',') && i - cursor > 135 && /\s/.test(nextCh)) {
        const longSeg = source.slice(cursor, i + 1).trim();
        if (longSeg.length >= 16) {
          sentences.push(longSeg);
          cursor = i + 1;
        }
      }
      continue;
    }

    // Evita quebrar decimais (ex: 3.5, v4.0) ou reticências incompletas ("..")
    if (ch === '.' && (/\d/.test(prevCh) && /\d/.test(nextCh))) {
      continue;
    }
    if (ch === '.' && nextCh === '.') {
      continue;
    }

    const followedByBoundary = !nextCh || /[\s\n\r"'”’)\]]/.test(nextCh);
    if (!followedByBoundary) continue;

    // Para '.', só espera se parecer número/abreviatura curta no fim do buffer; se já há uma frase real, fala logo
    if (!nextCh && !flushRemainder && ch === '.') {
      const candidateSoFar = source.slice(cursor, i + 1).trim();
      if (/\d$/.test(prevCh) || candidateSoFar.length < 10) {
        continue;
      }
    }

    // Evita quebrar abreviaturas comuns (Sr., Dr., Ex., etc.)
    if (ch === '.') {
      const beforeDot = source.slice(cursor, i);
      const wordMatch = beforeDot.match(/([a-zA-ZÀ-ÿ0-9]+)$/);
      const lastWord = wordMatch?.[1]?.toLowerCase() || '';
      if (lastWord && (STREAM_ABBREVIATIONS.has(lastWord) || (lastWord.length === 1 && /[a-z]/i.test(lastWord)))) {
        continue;
      }
    }

    const candidate = source.slice(cursor, i + 1).trim();
    if (candidate.length >= 4 && /[a-zA-ZÀ-ÿ0-9]/.test(candidate)) {
      sentences.push(candidate);
      cursor = i + 1;
    }
  }

  if (flushRemainder && cursor < source.length) {
    const tail = source.slice(cursor).trim();
    if (tail && /[a-zA-ZÀ-ÿ0-9]/.test(tail)) {
      sentences.push(/[.!?]$/.test(tail) ? tail : `${tail}.`);
      cursor = source.length;
    }
  }

  return { sentences, nextIndex: cursor };
}

export interface StreamingSpeechOptions {
  allowInfraMention?: boolean;
  isQuestionReply?: boolean;
  enableThinkingFiller?: boolean;
  firstSoundDelayMs?: number;
  gapFillerDelayMs?: number;
  source?: SpeechSource;
  responseId?: string;
  onFinished?: () => void;
}

export interface StreamingSpeechSession {
  pushSentence: (sentence: string) => void;
  finish: (fallbackRemainingText?: string) => void;
  abort: () => void;
  hasStartedRealSpeech: () => boolean;
}

/**
 * Sessão de fala contínua por fila de frases (Frase 1 a falar, Frase 2 preparada na fila JS, Frase 3 a gerar).
 * Entrega 1 frase curta (<=145 chars) de cada vez ao Web Speech para nunca cortar no Android Chrome.
 * REGRA v5.1: PROIBIDO dizer "hmm", "h m m", "ahn", "ehh" ou inventar qualquer som de espera.
 */
export function createStreamingSpeechSession(
  enabled: boolean,
  options?: StreamingSpeechOptions
): StreamingSpeechSession {
  const opts = options || {};

  if (
    !enabled ||
    saraSilenciada ||
    saraModoChamada ||
    typeof window === 'undefined'
  ) {
    if (typeof window !== 'undefined') {
      pushTtsDiagnostic(
        'warn',
        `Streaming de voz ignorado: enabled=${enabled}, silenciada=${saraSilenciada}, modoChamada=${saraModoChamada}`
      );
    }
    return {
      pushSentence: () => {},
      finish: () => {
        opts.onFinished?.();
      },
      abort: () => {},
      hasStartedRealSpeech: () => false,
    };
  }

  // Motor principal (mobile + desktop): Edge TTS no servidor via <audio> reutilizável (sem quota 429),
  // com reserva nativa automática na mesma resposta se o servidor falhar.
  if (typeof Audio !== 'undefined') {
    return createServerAudioStreamingSession(opts);
  }

  if (!('speechSynthesis' in window)) {
    pushTtsDiagnostic('error', 'speechSynthesis indisponível para falar.');
    return {
      pushSentence: () => {},
      finish: () => {
        opts.onFinished?.();
      },
      abort: () => {},
      hasStartedRealSpeech: () => false,
    };
  }

  if (restartAfterSpeechTimer) {
    clearTimeout(restartAfterSpeechTimer);
    restartAfterSpeechTimer = null;
  }

  pausedSpeechState = null;
  const mySeq = ++currentSpeechSeq;
  const myResponseId = opts.responseId || createSpeechResponseId('stream');
  const mySource: SpeechSource = opts.source || 'assistant_stream';
  activeSpeechResponseId = myResponseId;
  activeSpeechSource = mySource;
  queuedSpeeches.length = 0;

  let aborted = false;
  let streamEnded = false;
  let finalized = false;
  let realSentenceCount = 0;
  let synthStarted = false;
  let activeInSynth = 0;
  let lastSentenceNorm = '';
  let recoveredStreamFaultOnce = false;
  let activeItem: { text: string; utterance: SpeechSynthesisUtterance } | null = null;

  const preparedQueue: Array<{ text: string; utterance: SpeechSynthesisUtterance }> = [];
  let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  const activeTimers = new Set<ReturnType<typeof setTimeout>>();

  const abortThisSession = () => {
    if (aborted || finalized) return;
    aborted = true;
    if (activeItem?.utterance) {
      releaseUtterance(activeItem.utterance);
    }
    activeItem = null;
    if (keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }
    activeTimers.forEach((t) => clearTimeout(t));
    activeTimers.clear();
    preparedQueue.length = 0;
    if (activeStreamingAbortFn === abortThisSession) {
      activeStreamingAbortFn = null;
    }
    activeStreamingPauseFn = null;
  };
  activeStreamingAbortFn = abortThisSession;

  activeStreamingPauseFn = () => {
    const remaining: string[] = [];
    if (activeItem?.text) remaining.push(activeItem.text);
    for (const q of preparedQueue) {
      if (q.text) remaining.push(q.text);
    }
    abortThisSession();
    return remaining;
  };

  let cancelDeferredUntil = 0;

  const ensureSpeechModeLocked = () => {
    if (!synthStarted) {
      synthStarted = true;
      pauseRecognitionForTtsFn?.();
      clearActiveVoiceBufferFn?.();
      saraEstaAFalar = true;
      bargeInAckActive = false;
      bargeInAckNormalized = '';
      startSpeechKeepAlive();
      speakingStateListener?.(true);
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
          cancelDeferredUntil = Date.now() + 70;
        }
      } catch {
        // ignore
      }
      keepAliveTimer = setInterval(() => {
        if (mySeq !== currentSpeechSeq || aborted || finalized) {
          if (keepAliveTimer) {
            clearInterval(keepAliveTimer);
            keepAliveTimer = null;
          }
          return;
        }
        try {
          if (window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
          }
        } catch {
          // ignore
        }
      }, 700);
    }
  };

  const finalizeSession = () => {
    if (finalized) return;
    finalized = true;
    activeItem = null;
    if (keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }
    if (activeStreamingAbortFn === abortThisSession) {
      activeStreamingAbortFn = null;
    }
    activeStreamingPauseFn = null;
    activeTimers.forEach((t) => clearTimeout(t));
    activeTimers.clear();
    preparedQueue.length = 0;
    clearActiveVoiceBufferFn?.();

    if (mySeq === currentSpeechSeq && !aborted) {
      speakingStateListener?.(false);
      lastSaraSpeechEndedAt = Date.now();
      saraEstaAFalar = false;
      currentUtteranceNormalized = '';

      const nextQueued = queuedSpeeches.shift();
      if (nextQueued && !saraSilenciada && !saraModoChamada) {
        speakAsSara(nextQueued.text, nextQueued.enabled, nextQueued.options);
        opts.onFinished?.();
        return;
      }

      stopSpeechKeepAlive();
      if (synthStarted) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
        if (micShouldBeActive && resumeMicFn) {
          if (restartAfterSpeechTimer) clearTimeout(restartAfterSpeechTimer);
          restartAfterSpeechTimer = setTimeout(() => {
            restartAfterSpeechTimer = null;
            if (micShouldBeActive && !saraEstaAFalar) {
              resumeMicFn?.();
            }
          }, POST_TTS_SILENCE_COOLDOWN_MS);
        }
      }
    }
    opts.onFinished?.();
  };

  const buildUtterance = (cleanText: string): SpeechSynthesisUtterance => {
    const period = getTimePeriod();
    const voice = pickBestFemalePortugueseVoice();
    const isMobile = isMobileSpeechClient();
    const hasExcitement = cleanText.includes('!');
    const hasQuestion = cleanText.includes('?');
    const utterance = new SpeechSynthesisUtterance(cleanText);
    const eff = resolveEffectiveVoiceParams(voice?.name);
    utterance.lang = 'pt-BR';
    utterance.rate = eff.rate;
    utterance.pitch = eff.pitch;
    utterance.volume = eff.volume;
    if (voice) {
      utterance.voice = voice;
    }
    return utterance;
  };

  const pumpQueue = () => {
    if (aborted || finalized || mySeq !== currentSpeechSeq) return;

    // 1 frase curta de cada vez no Web Speech nativo + próximas frases já prontas na fila JS (zero perda de onend no Android Chrome)
    while (activeInSynth < 1 && preparedQueue.length > 0) {
      const item = preparedQueue.shift()!;
      ensureSpeechModeLocked();
      activeInSynth = 1;
      activeItem = item;
      anchorUtterance(item.utterance);
      let itemDone = false;

      const safetyMs = Math.min(20000, Math.max(4200, item.text.length * 115));
      let safetyTimer: ReturnType<typeof setTimeout>;

      const finishItem = (reason = 'end') => {
        if (itemDone) return;
        itemDone = true;
        releaseUtterance(item.utterance);
        clearTimeout(safetyTimer);
        activeTimers.delete(safetyTimer);
        activeInSynth = 0;
        if (activeItem === item) activeItem = null;

        if (reason === 'timeout') {
          pushTtsDiagnostic('warn', 'Timeout de segurança no streaming de voz (retornando a ouvir).');
        }

        if (aborted || finalized || mySeq !== currentSpeechSeq) return;

        if (preparedQueue.length > 0) {
          pumpQueue();
        } else if (streamEnded) {
          finalizeSession();
        }
      };

      safetyTimer = setTimeout(() => finishItem('timeout'), safetyMs);
      activeTimers.add(safetyTimer);

      item.utterance.onstart = () => {
        if (aborted || finalized || mySeq !== currentSpeechSeq) return;
        mobileTtsUnlocked = true;
        mobileTtsUnlockState = 'unlocked';
        saraEstaAFalar = true;
        currentUtteranceNormalized = normalizeForRepeatCheck(item.text);
        recordSpokenEcho(item.text);
        speakingStateListener?.(true);
        notifyTtsDiagnosticListeners();
      };
      item.utterance.onpause = () => {
        if (aborted || finalized || mySeq !== currentSpeechSeq) return;
        try {
          if (saraEstaAFalar && window.speechSynthesis.paused) {
            setTimeout(() => {
              if (!aborted && !finalized && mySeq === currentSpeechSeq && saraEstaAFalar && window.speechSynthesis.paused) {
                try {
                  window.speechSynthesis.resume();
                } catch {
                  // ignore
                }
              }
            }, 120);
          }
        } catch {
          // ignore
        }
      };
      item.utterance.onend = () => finishItem('end');
      item.utterance.onerror = (ev: any) => {
        if (itemDone) return;
        const errKind = String(ev?.error || 'desconhecido');
        const deliberate =
          aborted ||
          finalized ||
          mySeq !== currentSpeechSeq ||
          !saraEstaAFalar ||
          errKind === 'canceled' ||
          errKind === 'interrupted';

        if (!deliberate) {
          pushTtsDiagnostic('error', `Erro TTS (stream): ${errKind}`);
        }

        if (!deliberate && !recoveredStreamFaultOnce && item.text.length > 6) {
          recoveredStreamFaultOnce = true;
          itemDone = true;
          releaseUtterance(item.utterance);
          clearTimeout(safetyTimer);
          activeTimers.delete(safetyTimer);
          activeInSynth = 0;
          activeItem = null;
          try {
            window.speechSynthesis.cancel();
          } catch {
            // ignore
          }
          // Retoma exatamente no mesmo trecho da mesma resposta (sem frases extras)
          preparedQueue.unshift({ text: item.text, utterance: buildUtterance(item.text) });
          const recTimer = setTimeout(() => {
            activeTimers.delete(recTimer);
            pumpQueue();
          }, 110);
          activeTimers.add(recTimer);
          return;
        }
        finishItem('error');
      };

      const dispatchSpeak = () => {
        if (itemDone || aborted || finalized || mySeq !== currentSpeechSeq || myResponseId !== activeSpeechResponseId) return;
        try {
          pushTtsDiagnostic(
            'info',
            `[VOZ FALADA] motor=native | origem=${mySource} | resp=${myResponseId} | texto="${item.text.slice(0, 260)}"`
          );
          window.speechSynthesis.speak(item.utterance);
          if (window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
          }
        } catch (err: any) {
          pushTtsDiagnostic('error', `Exceção TTS (stream): ${err?.message || String(err)}`);
          finishItem('error');
        }
      };

      const waitMs = Math.max(0, cancelDeferredUntil - Date.now());
      if (waitMs > 0) {
        const deferTimer = setTimeout(() => {
          activeTimers.delete(deferTimer);
          dispatchSpeak();
        }, waitMs);
        activeTimers.add(deferTimer);
      } else {
        dispatchSpeak();
      }
    }
  };

  const enqueuePrepared = (cleanText: string) => {
    if (aborted || finalized || mySeq !== currentSpeechSeq || !cleanText) return;
    const shortChunks = splitTextForFluentSpeech(cleanText, 145);
    for (const sub of shortChunks) {
      const utterance = buildUtterance(sub);
      preparedQueue.push({ text: sub, utterance });
    }
    pumpQueue();
  };

  return {
    pushSentence: (rawSentence: string) => {
      if (aborted || finalized || mySeq !== currentSpeechSeq || myResponseId !== activeSpeechResponseId) return;
      const guarded = applySpeechContentGuard(rawSentence, mySource, myResponseId);
      if (!guarded) return;
      const clean = resumirParaVoz(guarded, 'full', {
        allowInfraMention: opts.allowInfraMention,
      });
      if (!clean) return;
      const norm = normalizeForRepeatCheck(clean);
      if (norm && norm === lastSentenceNorm) return;
      lastSentenceNorm = norm;

      realSentenceCount += 1;
      enqueuePrepared(clean);
    },

    finish: (fallbackRemainingText?: string) => {
      if (aborted || finalized || mySeq !== currentSpeechSeq || myResponseId !== activeSpeechResponseId) return;
      if (realSentenceCount === 0 && fallbackRemainingText) {
        const extracted = extractReadySentences(fallbackRemainingText, 0, true);
        for (const s of extracted.sentences) {
          const guarded = applySpeechContentGuard(s, mySource, myResponseId);
          if (!guarded) continue;
          const clean = resumirParaVoz(guarded, 'full', {
            allowInfraMention: opts.allowInfraMention,
          });
          if (clean) {
            realSentenceCount += 1;
            enqueuePrepared(clean);
          }
        }
      }
      streamEnded = true;
      if (activeInSynth === 0 && preparedQueue.length === 0) {
        finalizeSession();
      }
    },

    abort: () => {
      const wasActive = synthStarted;
      abortThisSession();
      if (mySeq === currentSpeechSeq && wasActive) {
        stopSaraSpeech();
      }
    },

    hasStartedRealSpeech: () => realSentenceCount > 0,
  };
}

export function getSpokenBuildRecap(
  projectName?: string,
  filesCount = 0,
  voiceSummary?: string,
  strategicImprovements?: string[]
): string {
  if (voiceSummary && voiceSummary.trim().length > 10) {
    return voiceSummary.trim();
  }
  const base = projectName
    ? `Construí ${filesCount} ficheiros modulares no ${projectName}.`
    : `Atualizei ${filesCount} módulos do sistema no preview.`;
  if (strategicImprovements && strategicImprovements.length >= 2) {
    return `${base} Como próximos passos sugiro ${strategicImprovements[0]} ou ${strategicImprovements[1]}.`;
  }
  if (strategicImprovements && strategicImprovements.length === 1) {
    return `${base} Próxima melhoria recomendada: ${strategicImprovements[0]}.`;
  }
  return `${base} Podes testar tudo ao vivo ou pedir o próximo ajuste por voz.`;
}

// ================================
// LEITOR CONTÍNUO DE TEXTOS/PDFs/NOTÍCIAS COM PAUSA & RETOMADA EXATA
// ================================
export interface VoiceReadingStatus {
  active: boolean;
  paused: boolean;
  title: string;
  currentIndex: number;
  totalChunks: number;
  currentSentence: string;
}

let readingChunks: string[] = [];
let readingCursor = 0;
let readingTitle = '';
let readingActive = false;
let readingPaused = false;
let readingSeq = 0;
const readingListeners = new Set<(status: VoiceReadingStatus) => void>();

export function getVoiceReadingStatus(): VoiceReadingStatus {
  return {
    active: readingActive,
    paused: readingPaused,
    title: readingTitle,
    currentIndex: readingCursor,
    totalChunks: readingChunks.length,
    currentSentence: readingChunks[readingCursor] || '',
  };
}

function emitReadingStatus(): void {
  const snap = getVoiceReadingStatus();
  readingListeners.forEach((cb) => {
    try {
      cb(snap);
    } catch {
      // ignore
    }
  });
}

export function subscribeVoiceReadingStatus(cb: (status: VoiceReadingStatus) => void): () => void {
  readingListeners.add(cb);
  cb(getVoiceReadingStatus());
  return () => {
    readingListeners.delete(cb);
  };
}

function splitTextForVoiceReading(raw: string): string[] {
  const cleaned = String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[*_`#|>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];

  const rawSentences = cleaned.split(/(?<=[.!?])\s+|\n+/);
  const chunks: string[] = [];
  for (const s of rawSentences) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    if (trimmed.length <= 145) {
      chunks.push(trimmed);
    } else {
      const subParts = trimmed.split(/(?<=[,;:])\s+/);
      let buf = '';
      for (const part of subParts) {
        if ((buf + ' ' + part).trim().length > 140 && buf) {
          chunks.push(buf.trim());
          buf = part;
        } else {
          buf = (buf ? buf + ' ' : '') + part;
        }
      }
      if (buf.trim()) chunks.push(buf.trim());
    }
  }
  return chunks;
}

function speakNextReadingChunk(mySeq: number): void {
  if (!readingActive || readingPaused || mySeq !== readingSeq || saraSilenciada || saraModoChamada) return;
  clearActiveVoiceBufferFn?.();
  if (readingCursor >= readingChunks.length) {
    readingActive = false;
    readingPaused = false;
    readingCursor = 0;
    readingChunks = [];
    lastSaraSpeechEndedAt = Date.now();
    stopSpeechKeepAlive();
    saraEstaAFalar = false;
    currentUtteranceNormalized = '';
    speakingStateListener?.(false);
    emitReadingStatus();
    if (micShouldBeActive && resumeMicFn) {
      setTimeout(() => {
        if (micShouldBeActive) resumeMicFn?.();
      }, POST_TTS_SILENCE_COOLDOWN_MS);
    }
    return;
  }

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

  const chunk = readingChunks[readingCursor];
  emitReadingStatus();

  // Desliga reconhecimento de voz e limpa buffer durante a leitura
  pauseRecognitionForTtsFn?.();
  startSpeechKeepAlive();
  saraEstaAFalar = true;
  currentUtteranceNormalized = normalizeForRepeatCheck(chunk);
  recordSpokenEcho(chunk);
  const utter = new SpeechSynthesisUtterance(chunk);
  utter.lang = 'pt-BR';
  utter.rate = customBaseRate;
  utter.pitch = 1.03;
  const voice = pickBestFemalePortugueseVoice();
  if (voice) {
    utter.voice = voice;
  }

  let settled = false;
  const finishChunk = () => {
    if (settled) return;
    settled = true;
    clearTimeout(guardTimer);
    if (mySeq !== readingSeq || !readingActive || readingPaused) return;
    readingCursor += 1;
    speakNextReadingChunk(mySeq);
  };

  utter.onstart = () => {
    if (mySeq === readingSeq && !readingPaused) speakingStateListener?.(true);
  };
  utter.onend = finishChunk;
  utter.onerror = finishChunk;

  const guardTimer = setTimeout(finishChunk, Math.min(22000, Math.max(4200, chunk.length * 115)));
  try {
    pushTtsDiagnostic(
      'info',
      `[VOZ FALADA] motor=native | origem=voice_reading | resp=${activeSpeechResponseId || 'read'} | texto="${chunk.slice(0, 260)}"`
    );
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
  } catch {
    finishChunk();
  }
}

export function startVoiceReading(title: string, text: string): boolean {
  if (saraSilenciada || saraModoChamada) return false;
  const readRespId = createSpeechResponseId('read');
  const guardedText = applySpeechContentGuard(text, 'voice_reading', readRespId);
  if (!guardedText) return false;
  const chunks = splitTextForVoiceReading(guardedText);
  if (chunks.length === 0) return false;
  readingSeq += 1;
  currentSpeechSeq += 1;
  activeSpeechResponseId = readRespId;
  activeSpeechSource = 'voice_reading';
  queuedSpeeches.length = 0;
  readingChunks = chunks;
  readingCursor = 0;
  readingTitle = (title || 'Leitura em Voz Alta').trim();
  readingActive = true;
  readingPaused = false;
  emitReadingStatus();
  speakNextReadingChunk(readingSeq);
  return true;
}

export function pauseVoiceReading(): boolean {
  if (!readingActive || readingPaused) return false;
  readingSeq += 1;
  readingPaused = true;
  stopSpeechKeepAlive();
  clearActiveVoiceBufferFn?.();
  lastSaraSpeechEndedAt = Date.now();
  saraEstaAFalar = false;
  currentUtteranceNormalized = '';
  speakingStateListener?.(false);
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  emitReadingStatus();
  if (micShouldBeActive && resumeMicFn) {
    setTimeout(() => {
      if (!saraEstaAFalar && micShouldBeActive) resumeMicFn?.();
    }, POST_TTS_SILENCE_COOLDOWN_MS);
  }
  return true;
}

export function resumeVoiceReading(): boolean {
  if (!readingActive || !readingPaused || readingChunks.length === 0) return false;
  readingSeq += 1;
  readingPaused = false;
  emitReadingStatus();
  speakNextReadingChunk(readingSeq);
  return true;
}

export function stopVoiceReading(): void {
  if (!readingActive && readingChunks.length === 0) return;
  readingSeq += 1;
  readingActive = false;
  readingPaused = false;
  readingCursor = 0;
  readingChunks = [];
  readingTitle = '';
  stopSpeechKeepAlive();
  clearActiveVoiceBufferFn?.();
  lastSaraSpeechEndedAt = Date.now();
  saraEstaAFalar = false;
  currentUtteranceNormalized = '';
  speakingStateListener?.(false);
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  emitReadingStatus();
  if (micShouldBeActive && resumeMicFn) {
    setTimeout(() => {
      if (!saraEstaAFalar && micShouldBeActive) resumeMicFn?.();
    }, POST_TTS_SILENCE_COOLDOWN_MS);
  }
}

export function speakPronunciation(text: string, lang: 'pt-PT' | 'en-US' | 'fr-FR' = 'en-US'): void {
  if (saraSilenciada || saraModoChamada) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
  try {
    pauseRecognitionForTtsFn?.();
    clearActiveVoiceBufferFn?.();
    window.speechSynthesis.cancel();
    const trimmed = text.trim();
    const mySeq = ++currentSpeechSeq;
    saraEstaAFalar = true;
    currentUtteranceNormalized = normalizeForRepeatCheck(trimmed);
    recordSpokenEcho(trimmed);
    const utter = new SpeechSynthesisUtterance(trimmed);
    utter.lang = lang;
    utter.rate = 0.94;
    const voices = window.speechSynthesis.getVoices();
    const prefix = lang.slice(0, 2).toLowerCase();
    const match = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (match) utter.voice = match;
    const done = () => {
      if (mySeq !== currentSpeechSeq) return;
      clearActiveVoiceBufferFn?.();
      lastSaraSpeechEndedAt = Date.now();
      saraEstaAFalar = false;
      currentUtteranceNormalized = '';
      speakingStateListener?.(false);
      if (micShouldBeActive && resumeMicFn) {
        if (restartAfterSpeechTimer) clearTimeout(restartAfterSpeechTimer);
        restartAfterSpeechTimer = setTimeout(() => {
          restartAfterSpeechTimer = null;
          if (!saraEstaAFalar && micShouldBeActive) resumeMicFn?.();
        }, POST_TTS_SILENCE_COOLDOWN_MS);
      }
    };
    utter.onstart = () => {
      if (mySeq === currentSpeechSeq) speakingStateListener?.(true);
    };
    utter.onend = done;
    utter.onerror = done;
    window.speechSynthesis.speak(utter);
  } catch {
    clearActiveVoiceBufferFn?.();
    lastSaraSpeechEndedAt = Date.now();
    saraEstaAFalar = false;
    if (micShouldBeActive && resumeMicFn) {
      setTimeout(() => {
        if (!saraEstaAFalar && micShouldBeActive) resumeMicFn?.();
      }, POST_TTS_SILENCE_COOLDOWN_MS);
    }
  }
}

export function playCompletionChime(): void {
  if (saraSilenciada || saraModoChamada) return;
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const startAt = ctx.currentTime + i * 0.11;
      gain.gain.setValueAtTime(0.001, startAt);
      gain.gain.exponentialRampToValueAtTime(0.08, startAt + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + 0.38);
    });
  } catch {
    // ignore audio block
  }
}
