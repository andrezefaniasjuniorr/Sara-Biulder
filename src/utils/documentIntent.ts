import type {
  DocumentEditorialStyle,
  DocumentFormat,
  DocumentThemeCategory,
  DocumentTypographyConfig,
} from '../types/builder';

export interface ParsedDocumentRequest {
  isDocumentRequest: boolean;
  format: DocumentFormat;
  requestedCount?: number;
  fromCurrentSite: boolean;
  complexityHint: 'simple' | 'moderate' | 'complex' | '';
  themeHint: DocumentThemeCategory | '';
  editorialStyleHint?: DocumentEditorialStyle;
  explicitIncludeSlideIndex?: boolean;
  typographyOverrides?: Partial<DocumentTypographyConfig>;
  colorOverrideHex?: string;
  topic: string;
}

export type StorageVoiceIntent =
  | { type: 'list_documents'; filterType?: DocumentFormat | 'image' | 'upload' | 'all' }
  | { type: 'open_document'; recent?: boolean; dateFilter?: 'today' | 'yesterday'; format?: DocumentFormat; query?: string }
  | { type: 'save_current_document' }
  | { type: 'delete_last_document' }
  | { type: 'check_dependencies' };

function normalizeText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

const NAMED_COLOR_HEX: Record<string, string> = {
  azul: '#1D4ED8',
  verde: '#047857',
  vermelho: '#B91C1C',
  vermelha: '#B91C1C',
  bordo: '#881337',
  roxo: '#6D28D9',
  roxa: '#6D28D9',
  laranja: '#C2410C',
  amarelo: '#B45309',
  dourado: '#B45309',
  preto: '#111827',
  preta: '#111827',
  cinza: '#334155',
  cinzento: '#334155',
  turquesa: '#0D9488',
  indigo: '#4338CA',
  rosa: '#BE185D',
};

export function parseStorageVoiceIntent(rawPrompt: string): StorageVoiceIntent | null {
  const clean = String(rawPrompt || '').trim();
  if (!clean) return null;
  const norm = normalizeText(clean);

  // Ignorar se for pedido de criação de documento novo
  if (
    /\b(gera|gerar|gere|cria|criar|crie|faz|fazer|elabora|prepara)\s+(?:um|uma|o|a)?\s*(pdf|slide|slides|apresentacao|powerpoint|word|documento|excel|planilha)\b/i.test(
      norm
    )
  ) {
    return null;
  }

  // Verificar dependências
  if (
    /\b(verifica|verificar|checa|testa|instala)\s+(?:as\s+)?(dependencias|bibliotecas|motores)\b/i.test(
      norm
    )
  ) {
    return { type: 'check_dependencies' };
  }

  // Guardar documento atual
  if (
    /^(?:sara[,\s]+)?(?:guarda|salva|guardar|salvar)\s+(?:isto|isso|este\s+documento|este\s+pdf|estes\s+slides|esta\s+apresentacao|esta\s+imagem|no\s+storage)\b/i.test(
      norm
    )
  ) {
    return { type: 'save_current_document' };
  }

  // Apagar o último documento
  if (
    /^(?:sara[,\s]+)?(?:apaga|apagar|remove|remover|elimina|eliminar|exclui)\s+(?:o\s+)?ultimo(?:\s+(?:documento|pdf|slide|slides|ficheiro|arquivo))?\b/i.test(
      norm
    )
  ) {
    return { type: 'delete_last_document' };
  }

  // Listar documentos guardados
  if (
    /\b(mostra|mostrar|lista|listar|ver|exibe|abre)\s+(?:os\s+|todos\s+os\s+)?(?:meus\s+)?(documentos|ficheiros\s+guardados|pdfs\s+guardados|arquivos\s+do\s+storage)\b/i.test(
      norm
    ) ||
    /^(?:sara[,\s]+)?meus\s+documentos$/i.test(norm)
  ) {
    return { type: 'list_documents', filterType: 'all' };
  }

  // Abrir slides / último documento / documento de ontem / hoje
  if (
    /\b(abre|abrir|mostra|mostrar|carrega)\s+(?:o\s+|os\s+|a\s+|as\s+)?(ultimo\s+documento|documento\s+de\s+ontem|documento\s+de\s+hoje|ultimos\s+slides|slides|apresentacao\s+guardada|ultimo\s+pdf)\b/i.test(
      norm
    )
  ) {
    const isYesterday = /\bontem\b/i.test(norm);
    const isToday = /\bhoje\b/i.test(norm);
    const format: DocumentFormat | undefined = /\b(slide|slides|apresentacao|powerpoint)\b/i.test(norm)
      ? 'slides'
      : /\bpdf\b/i.test(norm)
      ? 'pdf'
      : /\b(word|docx)\b/i.test(norm)
      ? 'word'
      : /\b(excel|planilha|xlsx)\b/i.test(norm)
      ? 'excel'
      : undefined;

    return {
      type: 'open_document',
      recent: !isYesterday,
      dateFilter: isYesterday ? 'yesterday' : isToday ? 'today' : undefined,
      format,
    };
  }

  return null;
}

const PT_NUMBER_WORDS: Record<string, number> = {
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  catorze: 14,
  quatorze: 14,
  quinze: 15,
  dezasseis: 16,
  dezesseis: 16,
  dezassete: 17,
  dezessete: 17,
  dezoito: 18,
  dezanove: 19,
  dezenove: 19,
  vinte: 20,
  trinta: 30,
};

export function parseDocumentRequest(rawPrompt: string): ParsedDocumentRequest | null {
  const clean = String(rawPrompt || '').trim();
  if (!clean) return null;

  const norm = normalizeText(clean);

  // Não confundir criação de código Web/App/Sistema que apenas menciona PDF/Excel como feature secundária
  const explicitWebSystemBuild =
    /\b(cria|criar|crie|faz|fazer|constroi|construir|desenvolve|desenvolver|monta|montar)\s+(?:um|uma|o|a)?\s*(site|website|web\s*app|sistema|app|aplicativo|aplicacao|jogo|game|loja|ecommerce|e-commerce|dashboard|painel|portal|landing\s*page|plataforma)\b/i.test(
      norm
    );

  const docNounPattern =
    '(?:pdf|slide|slides|apresentacao|powerpoint|pptx|documento|word|docx|excel|planilha|folha\\s+de\\s+calculo|xlsx|relatorio\\s+completo|relatorio|resumo\\s+rapido|curriculo|curriculum|cv|proposta\\s+de\\s+negocio|proposta\\s+comercial|trabalho\\s+escolar|trabalho\\s+academico|trabalho|monografia|manual\\s+tecnico|manual|apostila)';

  const explicitDocCommand =
    new RegExp(
      `\\b(cria(?:-me)?|criar|crie|faz(?:-me)?|fazer|gera(?:-me)?|gerar|gere|prepara(?:-me)?|preparar|monta(?:-me)?|montar|elabora(?:-me)?|elaborar|escreve(?:-me)?|escrever|redige|produz|exporta|exportar)\\s+(?:um|uma|o|a|os|as)?\\s*(?:novo|nova|bom|boa|grande|completo|completa|profissional\\s+)?${docNounPattern}\\b`,
      'i'
    ).test(norm) ||
    new RegExp(
      `^(?:por\\s+favor[,\\s]+)?(?:sara[,\\s]+)?(?:quero|preciso\\s+de|faz|cria|gera|escreve)\\s+(?:um|uma)\\s+(?:novo|nova|bom|boa|grande|completo|completa\\s+)?${docNounPattern}\\b`,
      'i'
    ).test(norm) ||
    /\b(pdf|slide|slides|apresentacao|powerpoint|word|docx|excel|planilha)\s+(?:deste\s+site|desta\s+pagina|do\s+site|da\s+tela|do\s+ecra|do\s+preview|deste\s+projeto)\b/i.test(
      norm
    ) ||
    /\b(?:documento|trabalho|relatorio|manual)\s+em\s+pdf\b/i.test(norm);

  if (!explicitDocCommand) {
    return null;
  }

  const fromCurrentSite =
    /\b(deste\s+site|desta\s+pagina|do\s+site\s+atual|da\s+tela|do\s+ecra|do\s+preview|deste\s+projeto|que\s+esta\s+na\s+tela|que\s+esta\s+no\s+preview)\b/i.test(
      norm
    );

  if (explicitWebSystemBuild && !fromCurrentSite) {
    const startsWithDocVerb =
      new RegExp(
        `^(?:sara[,\\s]+)?(?:cria(?:-me)?|criar|faz(?:-me)?|fazer|gera(?:-me)?|gerar|elabora|prepara|escreve)\\s+(?:um|uma)\\s+${docNounPattern}\\b`,
        'i'
      ).test(norm);
    if (!startsWithDocVerb) {
      return null;
    }
  }

  // Detetar formato principal
  let format: DocumentFormat = 'pdf';
  if (/\b(excel|xlsx|planilha|folha\s+de\s+calculo)\b/i.test(norm)) {
    format = 'excel';
  } else if (/\b(slide|slides|powerpoint|pptx|apresentacao)\b/i.test(norm)) {
    format = 'slides';
  } else if (/\b(word|docx)\b/i.test(norm) && !/\bpdf\b/i.test(norm)) {
    format = 'word';
  } else if (/\bpdf\b/i.test(norm)) {
    format = 'pdf';
  } else if (/\b(documento|curriculo|curriculum|cv|relatorio|resumo\s+rapido|proposta|trabalho|monografia|manual|apostila)\b/i.test(norm)) {
    format = 'pdf';
  }

  // Extrair contagem pedida pelo utilizador (dígitos OU numerais por extenso falados por voz)
  let requestedCount: number | undefined;
  const countMatch = norm.match(
    /\b(?:de\s+|com\s+)?(\d{1,2})\s*(paginas|pagina|pag|pags|slides|slide|diapositivos|diapositivo|folhas|folha)\b/i
  );
  if (countMatch?.[1]) {
    const parsedNum = Number(countMatch[1]);
    if (Number.isFinite(parsedNum) && parsedNum >= 1 && parsedNum <= 40) {
      requestedCount = Math.trunc(parsedNum);
    }
  } else {
    const wordKeys = Object.keys(PT_NUMBER_WORDS).join('|');
    const wordMatch = norm.match(
      new RegExp(
        `\\b(?:de\\s+|com\\s+)?(${wordKeys})\\s*(paginas|pagina|pag|pags|slides|slide|diapositivos|diapositivo|folhas|folha)\\b`,
        'i'
      )
    );
    if (wordMatch?.[1]) {
      const mapped = PT_NUMBER_WORDS[wordMatch[1].toLowerCase()];
      if (mapped && mapped >= 1 && mapped <= 40) {
        requestedCount = mapped;
      }
    }
  }

  // Detetar complexidade pedida (SARA v4.0 favorece PDFs completos e ricos salvo pedido explícito de resumo curto)
  let complexityHint: 'simple' | 'moderate' | 'complex' | '' = '';
  if (
    /\b(resumo\s+rapido|simples|curto|curta|breve|objetivo|1\s+pagina)\b/i.test(norm) ||
    (requestedCount !== undefined && requestedCount <= 2)
  ) {
    complexityHint = 'simple';
  } else if (
    /\b(completo|completa|detalhado|detalhada|profundo|aprofundado|extenso|longo|longa|capitul|indice|profissional)\b/i.test(
      norm
    ) ||
    (requestedCount !== undefined && requestedCount >= 6) ||
    format === 'pdf'
  ) {
    complexityHint = 'complex';
  } else if (requestedCount !== undefined) {
    complexityHint = 'moderate';
  }

  // Detetar tema visual
  let themeHint: DocumentThemeCategory | '' = '';
  if (/\b(curriculo|curriculum|cv)\b/i.test(norm)) {
    themeHint = 'resume';
  } else if (/\b(escola|escolar|trabalho\s+de\s+escola|aula|aluno|estudante|universidade|faculdade)\b/i.test(norm)) {
    themeHint = 'school_presentation';
  } else if (/\b(proposta\s+de\s+negocio|proposta\s+comercial|orcamento|contrato)\b/i.test(norm)) {
    themeHint = 'business_proposal';
  } else if (/\b(marketing|campanha|vendas|pitch|produto|lancamento)\b/i.test(norm)) {
    themeHint = 'marketing_pitch';
  } else if (/\b(eletric|aterramento|quadro\s+de\s+distribuicao|disjuntor|tensao|corrente|tecnic|norma|engenharia|redes|servidor|sistema)\b/i.test(norm)) {
    themeHint = 'technical_manual';
  } else if (/\b(relatorio|empresa|corporativo|empresarial|balanco|trimestral|anual|faturacao)\b/i.test(norm)) {
    themeHint = 'company_report';
  } else if (/\b(resumo\s+rapido)\b/i.test(norm)) {
    themeHint = 'quick_summary';
  } else if (fromCurrentSite) {
    themeHint = 'site_capture';
  } else if (format === 'excel') {
    themeHint = 'financial_ledger';
  }

  // Estilo editorial explícito pedido pelo utilizador (anti-padronização)
  let editorialStyleHint: DocumentEditorialStyle | undefined;
  if (/\bestilo\s+tecnico\b/i.test(norm) || themeHint === 'technical_manual') {
    editorialStyleHint = 'tecnico_profissional';
  } else if (/\bestilo\s+executivo\b/i.test(norm)) {
    editorialStyleHint = 'executivo_moderno';
  } else if (/\bestilo\s+(academico|formal|cientifico)\b/i.test(norm)) {
    editorialStyleHint = 'academico_formal';
  } else if (/\bestilo\s+(criativo|visual|escolar)\b/i.test(norm) || themeHint === 'school_presentation') {
    editorialStyleHint = 'criativo_visual';
  }

  const explicitIncludeSlideIndex = /\b(com\s+indice|com\s+sumario|incluir\s+indice|inclui\s+indice)\b/i.test(norm);

  // Overrides de tipografia/formatação pedidos explicitamente pelo utilizador (100% obediência)
  const typographyOverrides: Partial<DocumentTypographyConfig> = {};
  if (/\b(fonte|letra)\s+(arial|helvetica|sans)\b/i.test(norm)) {
    typographyOverrides.fontFamily = 'helvetica';
  } else if (/\b(fonte|letra)\s+montserrat\b/i.test(norm)) {
    typographyOverrides.fontFamily = 'montserrat';
  } else if (/\b(fonte|letra)\s+calibri\b/i.test(norm)) {
    typographyOverrides.fontFamily = 'calibri';
  } else if (/\b(fonte|letra)\s+(courier|mono|monospace)\b/i.test(norm)) {
    typographyOverrides.fontFamily = 'courier';
  } else if (/\b(fonte|letra)\s+times(\s+new\s+roman)?\b/i.test(norm)) {
    typographyOverrides.fontFamily = 'times';
  }

  const sizeMatch = norm.match(/\b(?:tamanho|fonte\s+tamanho|letra)\s*(?:de\s+)?(\d{1,2})\b/i);
  if (sizeMatch?.[1]) {
    const pt = Number(sizeMatch[1]);
    if (pt >= 8 && pt <= 24) {
      typographyOverrides.bodyFontSizePt = pt;
      typographyOverrides.titleFontSizePt = Math.min(24, pt + 3);
    }
  }

  const marginMatch = norm.match(/\bmargem(?:s)?\s*(?:de\s+)?(\d(?:[.,]\d)?)\s*(?:cm)?\b/i);
  if (marginMatch?.[1]) {
    const cmVal = Number(marginMatch[1].replace(',', '.'));
    if (cmVal >= 0.8 && cmVal <= 4.5) {
      typographyOverrides.marginCm = cmVal;
    }
  }

  const spacingMatch = norm.match(/\bespacamento\s*(?:de\s+)?(simples|duplo|\d(?:[.,]\d)?)\b/i);
  if (spacingMatch?.[1]) {
    if (spacingMatch[1] === 'simples') typographyOverrides.lineSpacing = 1.15;
    else if (spacingMatch[1] === 'duplo') typographyOverrides.lineSpacing = 2.0;
    else {
      const sp = Number(spacingMatch[1].replace(',', '.'));
      if (sp >= 1.0 && sp <= 2.5) typographyOverrides.lineSpacing = sp;
    }
  }

  if (/\b(alinhado\s+a\s+esquerda|alinhamento\s+a\s+esquerda)\b/i.test(norm)) {
    typographyOverrides.alignment = 'left';
  } else if (/\b(centralizado|alinhado\s+ao\s+centro)\b/i.test(norm)) {
    typographyOverrides.alignment = 'center';
  } else if (/\bjustificado\b/i.test(norm)) {
    typographyOverrides.alignment = 'justify';
  }

  let colorOverrideHex: string | undefined;
  const hexMatch = clean.match(/#[0-9a-fA-F]{6}\b/);
  if (hexMatch?.[0]) {
    colorOverrideHex = hexMatch[0].toUpperCase();
  } else {
    const colorWordMatch = norm.match(/\bcor\s+(azul|verde|vermelh[oa]|bordo|rox[oa]|laranja|amarelo|dourado|pret[oa]|cinza|cinzento|turquesa|indigo|rosa)\b/i);
    if (colorWordMatch?.[1]) {
      colorOverrideHex = NAMED_COLOR_HEX[colorWordMatch[1].toLowerCase()];
    }
  }

  return {
    isDocumentRequest: true,
    format,
    requestedCount,
    fromCurrentSite,
    complexityHint,
    themeHint,
    editorialStyleHint,
    explicitIncludeSlideIndex,
    typographyOverrides: Object.keys(typographyOverrides).length > 0 ? typographyOverrides : undefined,
    colorOverrideHex,
    topic: clean,
  };
}
