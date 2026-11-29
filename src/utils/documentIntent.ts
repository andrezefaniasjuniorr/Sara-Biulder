import type { DocumentFormat, DocumentThemeCategory } from '../types/builder';

export interface ParsedDocumentRequest {
  isDocumentRequest: boolean;
  format: DocumentFormat;
  requestedCount?: number;
  fromCurrentSite: boolean;
  complexityHint: 'simple' | 'moderate' | 'complex' | '';
  themeHint: DocumentThemeCategory | '';
  topic: string;
}

function normalizeText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function parseDocumentRequest(rawPrompt: string): ParsedDocumentRequest | null {
  const clean = String(rawPrompt || '').trim();
  if (!clean) return null;

  const norm = normalizeText(clean);

  // Não confundir criação de código Web/App/Sistema que apenas menciona PDF/Excel como feature secundária
  const explicitWebSystemBuild =
    /\b(cria|criar|crie|faz|fazer|constroi|construir|desenvolve|desenvolver|monta|montar)\s+(?:um|uma|o|a)?\s*(site|website|web\s*app|sistema|app|aplicativo|aplicacao|jogo|game|loja|ecommerce|e-commerce|dashboard|painel|portal|landing\s*page|plataforma)\b/i.test(
      norm
    );

  const explicitDocCommand =
    /\b(cria|criar|crie|faz|fazer|gera|gerar|gere|prepara|preparar|monta|montar|elabora|elaborar|exporta|exportar)\s+(?:um|uma|o|a|os|as)?\s*(pdf|slide|slides|apresentacao|powerpoint|pptx|documento|word|docx|excel|planilha|folha\s+de\s+calculo|xlsx|relatorio\s+completo|resumo\s+rapido|curriculo|curriculum|cv|proposta\s+de\s+negocio|proposta\s+comercial)\b/i.test(
      norm
    ) ||
    /^(?:por\s+favor[,\s]+)?(?:sara[,\s]+)?(?:quero|preciso\s+de|faz|cria|gera)\s+(?:um|uma)\s+(?:pdf|slide|slides|apresentacao|powerpoint|documento|word|excel|planilha|curriculo|relatorio|resumo|proposta)\b/i.test(
      norm
    ) ||
    /\b(pdf|slide|slides|apresentacao|powerpoint|word|docx|excel|planilha)\s+(?:deste\s+site|desta\s+pagina|do\s+site|da\s+tela|do\s+ecra|do\s+preview|deste\s+projeto)\b/i.test(
      norm
    );

  if (!explicitDocCommand) {
    return null;
  }

  // Se o pedido for claramente "cria um site/app/sistema ..." e não pediu explicitamente para gerar um ficheiro do site atual
  const fromCurrentSite =
    /\b(deste\s+site|desta\s+pagina|do\s+site\s+atual|da\s+tela|do\s+ecra|do\s+preview|deste\s+projeto|que\s+esta\s+na\s+tela|que\s+esta\s+no\s+preview)\b/i.test(
      norm
    );

  if (explicitWebSystemBuild && !fromCurrentSite) {
    const startsWithDocVerb =
      /^(?:sara[,\s]+)?(?:cria|criar|faz|fazer|gera|gerar|elabora|prepara)\s+(?:um|uma)\s+(pdf|slide|slides|apresentacao|powerpoint|documento|word|excel|planilha|curriculo|relatorio|resumo)\b/i.test(
        norm
      );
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
  } else if (/\b(documento|word|docx)\b/i.test(norm) && !/\bpdf\b/i.test(norm)) {
    format = 'word';
  } else if (/\bpdf\b/i.test(norm)) {
    format = 'pdf';
  } else if (/\b(curriculo|curriculum|cv|relatorio\s+completo|resumo\s+rapido|proposta)\b/i.test(norm)) {
    format = 'pdf';
  }

  // Extrair contagem pedida pelo utilizador (ex: "de 2 páginas", "12 slides", "10 folhas")
  let requestedCount: number | undefined;
  const countMatch = norm.match(
    /\b(?:de\s+|com\s+)?(\d{1,2})\s*(paginas|pagina|pag|pags|slides|slide|diapositivos|diapositivo|folhas|folha)\b/i
  );
  if (countMatch?.[1]) {
    const parsedNum = Number(countMatch[1]);
    if (Number.isFinite(parsedNum) && parsedNum >= 1 && parsedNum <= 40) {
      requestedCount = Math.trunc(parsedNum);
    }
  }

  // Detetar complexidade pedida
  let complexityHint: 'simple' | 'moderate' | 'complex' | '' = '';
  if (
    /\b(resumo\s+rapido|simples|curto|curta|breve|objetivo|direto|1\s+pagina)\b/i.test(norm) ||
    (requestedCount !== undefined && requestedCount <= 3)
  ) {
    complexityHint = 'simple';
  } else if (
    /\b(completo|completa|detalhado|detalhada|profundo|aprofundado|extenso|longo|longa|capitul|indice)\b/i.test(
      norm
    ) ||
    (requestedCount !== undefined && requestedCount >= 8)
  ) {
    complexityHint = 'complex';
  } else if (requestedCount !== undefined) {
    complexityHint = 'moderate';
  }

  // Detetar tema visual para adaptação automática de design
  let themeHint: DocumentThemeCategory | '' = '';
  if (/\b(curriculo|curriculum|cv)\b/i.test(norm)) {
    themeHint = 'resume';
  } else if (/\b(escola|escolar|trabalho\s+de\s+escola|aula|aluno|estudante|universidade|faculdade)\b/i.test(norm)) {
    themeHint = 'school_presentation';
  } else if (/\b(proposta\s+de\s+negocio|proposta\s+comercial|orcamento|contrato)\b/i.test(norm)) {
    themeHint = 'business_proposal';
  } else if (/\b(marketing|campanha|vendas|pitch|produto|lancamento)\b/i.test(norm)) {
    themeHint = 'marketing_pitch';
  } else if (/\b(relatorio|empresa|corporativo|empresarial|balanco|trimestral|anual|faturacao)\b/i.test(norm)) {
    themeHint = 'company_report';
  } else if (/\b(resumo\s+rapido)\b/i.test(norm)) {
    themeHint = 'quick_summary';
  } else if (fromCurrentSite) {
    themeHint = 'site_capture';
  } else if (format === 'excel') {
    themeHint = 'financial_ledger';
  }

  return {
    isDocumentRequest: true,
    format,
    requestedCount,
    fromCurrentSite,
    complexityHint,
    themeHint,
    topic: clean,
  };
}
