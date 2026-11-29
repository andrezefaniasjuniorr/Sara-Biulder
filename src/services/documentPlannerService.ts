import type {
  AdaptiveDocumentBlueprint,
  DocumentBlock,
  DocumentFormat,
  DocumentPalette,
  DocumentSlideSpec,
  DocumentThemeCategory,
  ExcelSheetSpec,
  SlideLayoutVariant,
} from '../types/builder';
import type { ParsedDocumentRequest } from '../utils/documentIntent';
import type { ExtractedSiteContext } from '../utils/siteContentExtractor';
import { getSavedGeminiKey } from './saraAiService';

const DOC_HISTORY_KEY = 'sara_doc_structure_history_v1';

function getPreviousSignatures(): string[] {
  try {
    const raw = localStorage.getItem(DOC_HISTORY_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string').slice(-6) : [];
  } catch {
    return [];
  }
}

function recordSignature(sig: string): void {
  if (!sig) return;
  try {
    const prev = getPreviousSignatures();
    const next = [...prev.filter((s) => s !== sig), sig].slice(-6);
    localStorage.setItem(DOC_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function sanitizeHex(hex: unknown, fallback: string): string {
  const s = String(hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(s)) return `#${s.toUpperCase()}`;
  return fallback;
}

export function getThemePalettePreset(category: DocumentThemeCategory): DocumentPalette {
  switch (category) {
    case 'resume':
      return {
        primary: '#1E293B',
        secondary: '#0F172A',
        accent: '#0284C7',
        background: '#FFFFFF',
        surface: '#F8FAFC',
        text: '#0F172A',
        mutedText: '#475569',
      };
    case 'company_report':
      return {
        primary: '#1D4ED8',
        secondary: '#0F172A',
        accent: '#0EA5E9',
        background: '#FFFFFF',
        surface: '#EFF6FF',
        text: '#0F172A',
        mutedText: '#475569',
      };
    case 'school_presentation':
      return {
        primary: '#0D9488',
        secondary: '#312E81',
        accent: '#F59E0B',
        background: '#FFFDF7',
        surface: '#F0FDFA',
        text: '#1E1B4B',
        mutedText: '#4B5563',
      };
    case 'business_proposal':
      return {
        primary: '#065F46',
        secondary: '#111827',
        accent: '#D97706',
        background: '#FFFFFF',
        surface: '#ECFDF5',
        text: '#111827',
        mutedText: '#4B5563',
      };
    case 'marketing_pitch':
      return {
        primary: '#7C3AED',
        secondary: '#1E1B4B',
        accent: '#EC4899',
        background: '#FFFFFF',
        surface: '#F5F3FF',
        text: '#111827',
        mutedText: '#4B5563',
      };
    case 'financial_ledger':
      return {
        primary: '#0F766E',
        secondary: '#0F172A',
        accent: '#10B981',
        background: '#FFFFFF',
        surface: '#F0FDF4',
        text: '#0F172A',
        mutedText: '#475569',
      };
    case 'quick_summary':
      return {
        primary: '#2563EB',
        secondary: '#1E293B',
        accent: '#38BDF8',
        background: '#FFFFFF',
        surface: '#F8FAFC',
        text: '#0F172A',
        mutedText: '#475569',
      };
    case 'site_capture':
      return {
        primary: '#0284C7',
        secondary: '#0F172A',
        accent: '#6366F1',
        background: '#FFFFFF',
        surface: '#F0F9FF',
        text: '#0F172A',
        mutedText: '#475569',
      };
    default:
      return {
        primary: '#2563EB',
        secondary: '#1E293B',
        accent: '#8B5CF6',
        background: '#FFFFFF',
        surface: '#F8FAFC',
        text: '#0F172A',
        mutedText: '#475569',
      };
  }
}

const SLIDE_LAYOUT_CYCLE: SlideLayoutVariant[] = [
  'split_visual',
  'kpi_metrics',
  'two_column',
  'chart_focus',
  'timeline_steps',
  'comparison_table',
  'agenda_grid',
  'quote_highlight',
  'pricing_cards',
];

function ensureSlideCountAndVariation(
  rawSlides: DocumentSlideSpec[],
  targetCount: number | undefined,
  title: string,
  subtitle: string,
  themeCategory: DocumentThemeCategory,
  complexity: 'simple' | 'moderate' | 'complex'
): DocumentSlideSpec[] {
  const defaultCount =
    complexity === 'simple' ? 3 : complexity === 'complex' ? 10 : 6;
  const desired = targetCount && targetCount > 0 ? targetCount : rawSlides.length > 0 ? rawSlides.length : defaultCount;

  const cleaned: DocumentSlideSpec[] = (rawSlides || [])
    .filter((s) => s && (s.title || s.bodyText || (s.bullets && s.bullets.length > 0)))
    .map((s, idx) => ({
      ...s,
      slideNumber: idx + 1,
      layout: s.layout || (idx === 0 ? 'hero_cover' : SLIDE_LAYOUT_CYCLE[idx % SLIDE_LAYOUT_CYCLE.length]),
      title: String(s.title || `Secção ${idx + 1}`).trim(),
    }));

  // Garantir que slides consecutivos não repetem exatamente o mesmo layout
  for (let i = 1; i < cleaned.length; i++) {
    if (cleaned[i].layout === cleaned[i - 1].layout && i < cleaned.length - 1) {
      cleaned[i].layout = SLIDE_LAYOUT_CYCLE[(i + 2) % SLIDE_LAYOUT_CYCLE.length];
    }
  }

  if (cleaned.length > desired) {
    const trimmed = cleaned.slice(0, desired);
    trimmed[trimmed.length - 1] = {
      ...trimmed[trimmed.length - 1],
      slideNumber: desired,
      layout: desired > 1 ? 'closing_cta' : trimmed[trimmed.length - 1].layout,
    };
    return trimmed;
  }

  while (cleaned.length < desired) {
    const idx = cleaned.length;
    const isFirst = idx === 0;
    const isLast = idx === desired - 1 && desired > 1;
    const layout: SlideLayoutVariant = isFirst
      ? 'hero_cover'
      : isLast
      ? 'closing_cta'
      : SLIDE_LAYOUT_CYCLE[(idx + (themeCategory === 'school_presentation' ? 1 : 0)) % SLIDE_LAYOUT_CYCLE.length];

    cleaned.push({
      slideNumber: idx + 1,
      layout,
      title: isFirst
        ? title
        : isLast
        ? 'Conclusão e Próximos Passos'
        : `Bloco ${idx}: Aprofundamento de ${title}`,
      subtitle: isFirst ? subtitle : `Análise detalhada · Parte ${idx} de ${desired - 1}`,
      accentTag: isFirst ? 'Apresentação' : isLast ? 'Fecho' : `Tema ${idx}`,
      bullets: isFirst
        ? undefined
        : [
            `Ponto estratégico ${idx}.1 focado nos objetivos de ${title}.`,
            `Aplicação prática com impacto mensurável.`,
            `Indicadores de acompanhamento e boas práticas.`,
          ],
      bodyText: isFirst
        ? subtitle
        : isLast
        ? `Síntese final e plano imediato de implementação para ${title}.`
        : undefined,
    });
  }

  return cleaned.map((s, idx) => ({ ...s, slideNumber: idx + 1 }));
}

function buildAdaptiveFallbackBlueprint(params: {
  request: ParsedDocumentRequest;
  siteContext?: ExtractedSiteContext | null;
  userName: string;
}): AdaptiveDocumentBlueprint {
  const { request, siteContext, userName } = params;
  const format: DocumentFormat = request.format;
  const themeCategory: DocumentThemeCategory = request.themeHint || (request.fromCurrentSite ? 'site_capture' : 'custom');
  const complexity =
    request.complexityHint ||
    (request.requestedCount && request.requestedCount <= 2
      ? 'simple'
      : request.requestedCount && request.requestedCount >= 8
      ? 'complex'
      : 'moderate');

  const palette = getThemePalettePreset(themeCategory);
  const nowDate = new Date().toLocaleDateString('pt-PT', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const cleanTitle = siteContext?.title
    ? `${siteContext.title}`
    : request.topic
        .replace(/^(?:por\s+favor[,\s]+)?(?:sara[,\s]+)?(?:cria|faz|gera|elabora|prepara)\s+(?:um|uma)\s+(?:pdf|slide|slides|apresentacao|powerpoint|documento|word|excel|planilha)\s*(?:de\s+\d+\s+\w+\s*)?(?:sobre\s+|de\s+|para\s+)?/i, '')
        .trim() || 'Documento Estúdio SARA';

  const title = cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1);
  const siteLines = (siteContext?.summaryText || '')
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 6 && !l.startsWith('SECÇÕES') && !l.startsWith('TEXTOS'))
    .slice(0, 14);

  const blocks: DocumentBlock[] = [];
  let slides: DocumentSlideSpec[] = [];
  let sheets: ExcelSheetSpec[] = [];

  if (format === 'excel') {
    if (themeCategory === 'financial_ledger' || /venda|fatura|orcamento|despesa|financeir/i.test(request.topic)) {
      sheets = [
        {
          name: 'Registo Principal',
          subtitle: `Folha estruturada para: ${title}`,
          columns: ['Código', 'Descrição / Categoria', 'Data', 'Quantidade', 'Valor Unitário', 'Total', 'Estado'],
          rows: [
            ['REG-001', 'Operação Inicial', nowDate, 4, 2500, 10000, 'Confirmado'],
            ['REG-002', 'Serviço Técnico Especializado', nowDate, 2, 4800, 9600, 'Confirmado'],
            ['REG-003', 'Fornecimento de Materiais', nowDate, 10, 850, 8500, 'Em Análise'],
            ['REG-004', 'Manutenção e Suporte', nowDate, 3, 1900, 5700, 'Concluído'],
          ],
          highlightTotals: true,
          summaryNote: 'Totais calculados automaticamente nas colunas numéricas.',
        },
      ];
    } else {
      sheets = [
        {
          name: 'Dados Estruturados',
          subtitle: title,
          columns: ['Referência', 'Elemento / Tarefa', 'Responsável', 'Prioridade', 'Progresso (%)', 'Observações'],
          rows: (siteLines.length > 0 ? siteLines.slice(0, 6) : ['Planeamento Inicial', 'Execução Técnica', 'Validação de Qualidade', 'Entrega Final']).map(
            (item, i) => [
              `ID-${String(i + 1).padStart(3, '0')}`,
              item.slice(0, 80),
              userName,
              i % 2 === 0 ? 'Alta' : 'Média',
              Math.min(100, 40 + i * 15),
              'Gerado com base no conteúdo pedido',
            ]
          ),
          highlightTotals: false,
          summaryNote: `Estrutura organizada automaticamente para ${title}.`,
        },
      ];
    }
  } else if (format === 'slides') {
    const baseSlides: DocumentSlideSpec[] = [
      {
        slideNumber: 1,
        layout: 'hero_cover',
        title,
        subtitle: siteContext ? `Apresentação extraída do ecrã atual` : `Estrutura pensada para ${title}`,
        accentTag: themeCategory === 'school_presentation' ? 'Trabalho Escolar' : 'Apresentação',
        speakerNotes: `Abertura da apresentação sobre ${title}.`,
      },
      {
        slideNumber: 2,
        layout: themeCategory === 'marketing_pitch' ? 'kpi_metrics' : 'split_visual',
        title: 'Visão Geral e Pontos-Chave',
        bullets: siteLines.length > 0 ? siteLines.slice(0, 5) : [
          `Objetivo central de ${title}`,
          'Estrutura adaptada ao público-alvo',
          'Foco em clareza visual e resultados práticos',
        ],
        kpis: [
          { label: 'Foco Principal', value: '100%', note: 'Alinhado ao pedido' },
          { label: 'Formato', value: 'Visual', note: 'Adaptado ao tema' },
        ],
      },
      {
        slideNumber: 3,
        layout: 'closing_cta',
        title: 'Síntese e Próximos Passos',
        bodyText: `Resumo executivo e recomendações práticas para avançar com ${title}.`,
        callout: 'Criado diretamente no Estúdio SARA.',
      },
    ];
    slides = ensureSlideCountAndVariation(
      baseSlides,
      request.requestedCount,
      title,
      `Apresentação sobre ${title}`,
      themeCategory,
      complexity
    );
  } else {
    // PDF ou Word adaptativo ao tema
    if (themeCategory === 'resume') {
      blocks.push(
        { type: 'heading', title: userName || 'Currículo Profissional', text: 'Resumo Profissional' },
        { type: 'paragraph', text: `Profissional orientado para resultados em ${title}, com foco em execução rigorosa, organização e resolução prática de problemas.` },
        { type: 'two_column', title: 'Competências e Formação', leftColumn: { title: 'Competências Principais', items: ['Gestão de Projetos', 'Comunicação Clara', 'Análise de Dados'] }, rightColumn: { title: 'Formação & Certificações', items: ['Formação Superior / Técnica na Área', 'Atualização Contínua em Ferramentas Digitais'] } },
        { type: 'timeline', title: 'Experiência Profissional', timelineSteps: [{ step: 'Atual', title: 'Função Principal', detail: 'Coordenação de entregas e melhoria contínua de processos.' }, { step: 'Anterior', title: 'Experiência Base', detail: 'Suporte operacional, atendimento ao cliente e relatórios técnicos.' }] }
      );
    } else if (themeCategory === 'business_proposal') {
      blocks.push(
        { type: 'heading', title: '1. Enquadramento da Proposta', text: `Solução desenhada à medida para responder aos objetivos de ${title}.` },
        { type: 'bullets', title: 'Vantagens Principais', items: ['Implementação rápida e transparente', 'Suporte dedicado em todas as etapas', 'Retorno claro sobre o investimento'] },
        { type: 'pricing_cards', title: 'Opções de Investimento', pricingTiers: [{ name: 'Essencial', price: '25.000 MZN', features: ['Estrutura base completa', 'Entrega inicial documentada'] }, { name: 'Profissional', price: '45.000 MZN', highlight: true, features: ['Solução completa', 'Relatórios & Suporte prioritário'] }] },
        { type: 'contract_signature', title: 'Aceitação e Termos', contractParties: { provider: 'Estúdio / Equipa Fornecedora', client: userName, termsSummary: 'Validade comercial de 30 dias após a emissão desta proposta.', validity: '30 dias' } }
      );
    } else if (complexity === 'simple' || themeCategory === 'quick_summary') {
      blocks.push(
        { type: 'heading', title, text: siteLines[0] || `Síntese objetiva sobre ${title}.` },
        { type: 'bullets', title: 'Pontos Principais', items: siteLines.length > 0 ? siteLines.slice(0, 5) : [`Ideia central de ${title}`, 'Aspetos essenciais sem conteúdo supérfluo', 'Ação imediata recomendada'] }
      );
    } else {
      blocks.push(
        { type: 'heading', title: '1. Introdução e Contexto', text: siteLines[0] || `Análise estruturada sobre ${title}, cobrindo os pilares essenciais, métricas e recomendações.` },
        { type: 'kpi_row', title: 'Indicadores de Referência', kpis: [{ label: 'Abrangência', value: '100%', note: 'Completa' }, { label: 'Nível', value: complexity === 'complex' ? 'Detalhado' : 'Equilibrado', note: 'Adaptativo' }, { label: 'Estado', value: 'Pronto', note: 'Validado' }] },
        { type: 'chart', title: `Evolução e Distribuição — ${title}`, chart: { type: 'bar', title: `Indicadores de ${title}`, labels: ['Fase 1', 'Fase 2', 'Fase 3', 'Fase 4'], series: [{ name: 'Impacto (%)', values: [35, 58, 76, 94] }], unit: '%' } },
        { type: 'table', title: 'Quadro Resumo Estruturado', table: { title: 'Matriz de Acompanhamento', columns: ['Dimensão', 'Descrição', 'Prioridade'], rows: (siteLines.length > 0 ? siteLines.slice(0, 4) : ['Estratégia', 'Operações', 'Qualidade']).map((txt, idx) => [`Pilar ${idx + 1}`, txt.slice(0, 90), idx === 0 ? 'Crítica' : 'Alta']) } },
        { type: 'callout', title: 'Conclusão', text: `A estrutura de ${title} foi organizada com base direta no conteúdo pedido, evitando secções fixas repetitivas.` }
      );
    }
  }

  const includeCover =
    format !== 'excel' &&
    themeCategory !== 'resume' &&
    themeCategory !== 'quick_summary' &&
    complexity !== 'simple';
  const includeToc = format !== 'excel' && format !== 'slides' && complexity === 'complex';

  return {
    id: `doc_${Date.now()}`,
    format,
    title,
    subtitle: siteContext ? `Baseado no conteúdo atual de "${siteContext.title}"` : `Estrutura adaptada ao tema (${themeCategory})`,
    authorOrOrg: userName,
    dateLabel: nowDate,
    themeCategory,
    complexity,
    thinkingSummary: `Analisei o pedido como ${themeCategory} de complexidade ${complexity}${
      request.requestedCount ? ` com exatamente ${request.requestedCount} ${format === 'slides' ? 'slides' : 'páginas'}` : ''
    }.`,
    structureSignature: `fallback-${format}-${themeCategory}-${complexity}-${Date.now() % 1000}`,
    requestedCount: request.requestedCount,
    estimatedPages:
      request.requestedCount ||
      (complexity === 'simple' ? 1 : complexity === 'complex' ? 8 : 3),
    includeCover,
    includeToc,
    palette,
    blocks,
    slides,
    sheets,
    sourceSiteName: siteContext?.title,
    createdAt: new Date().toISOString(),
  };
}

export async function planAdaptiveDocument(params: {
  request: ParsedDocumentRequest;
  siteContext?: ExtractedSiteContext | null;
  userName: string;
}): Promise<{
  blueprint: AdaptiveDocumentBlueprint;
  usedAi: boolean;
}> {
  const { request, siteContext, userName } = params;
  const previousSignatures = getPreviousSignatures();

  try {
    const customKey = getSavedGeminiKey();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (customKey) headers['x-gemini-api-key'] = customKey;

    const response = await fetch('/api/builder-v2', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        stage: 'plan_document',
        format: request.format,
        prompt: request.topic,
        siteContextText: siteContext?.summaryText || '',
        siteColorsHint: siteContext?.colorsHint || '',
        previousSignatures,
        requestedCount: request.requestedCount || null,
        complexityHint: request.complexityHint,
        themeHint: request.themeHint,
        userName,
      }),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = (await response.json()) as { blueprint?: any };
    const raw = data?.blueprint;
    if (!raw || typeof raw !== 'object') {
      throw new Error('Blueprint vazio');
    }

    const validCategory: DocumentThemeCategory =
      raw.themeCategory ||
      request.themeHint ||
      (request.fromCurrentSite ? 'site_capture' : 'custom');
    const preset = getThemePalettePreset(validCategory);
    const palette: DocumentPalette = {
      primary: sanitizeHex(raw.palette?.primary, preset.primary),
      secondary: sanitizeHex(raw.palette?.secondary, preset.secondary),
      accent: sanitizeHex(raw.palette?.accent, preset.accent),
      background: sanitizeHex(raw.palette?.background, '#FFFFFF'),
      surface: sanitizeHex(raw.palette?.surface, preset.surface),
      text: sanitizeHex(raw.palette?.text, preset.text),
      mutedText: sanitizeHex(raw.palette?.mutedText, preset.mutedText),
    };

    const complexity: 'simple' | 'moderate' | 'complex' =
      raw.complexity === 'simple' || raw.complexity === 'complex' || raw.complexity === 'moderate'
        ? raw.complexity
        : request.complexityHint || 'moderate';

    const title = String(raw.title || siteContext?.title || 'Documento Estúdio SARA').trim();
    const subtitle = String(raw.subtitle || '').trim();
    const nowDate = new Date().toLocaleDateString('pt-PT', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    let blocks: DocumentBlock[] = Array.isArray(raw.blocks) ? raw.blocks : [];
    let slides: DocumentSlideSpec[] = Array.isArray(raw.slides) ? raw.slides : [];
    let sheets: ExcelSheetSpec[] = Array.isArray(raw.sheets) ? raw.sheets : [];

    if (request.format === 'slides') {
      slides = ensureSlideCountAndVariation(
        slides,
        request.requestedCount,
        title,
        subtitle || title,
        validCategory,
        complexity
      );
    }

    if ((request.format === 'pdf' || request.format === 'word') && blocks.length === 0) {
      if (slides.length > 0) {
        blocks = slides.map((s) => ({
          type: s.chart ? 'chart' : s.table ? 'table' : s.bullets ? 'bullets' : 'paragraph',
          title: s.title,
          text: s.bodyText || s.subtitle,
          items: s.bullets,
          table: s.table,
          chart: s.chart,
        }));
      } else {
        const fb = buildAdaptiveFallbackBlueprint({ request, siteContext, userName });
        blocks = fb.blocks;
      }
    }

    if (request.format === 'excel' && sheets.length === 0) {
      const fb = buildAdaptiveFallbackBlueprint({ request, siteContext, userName });
      sheets = fb.sheets;
    }

    const signature = String(
      raw.structureSignature || `${request.format}-${validCategory}-${complexity}-${Date.now() % 1000}`
    );
    recordSignature(signature);

    const blueprint: AdaptiveDocumentBlueprint = {
      id: `doc_${Date.now()}`,
      format: request.format,
      title,
      subtitle,
      authorOrOrg: String(raw.authorOrOrg || userName).trim(),
      dateLabel: nowDate,
      themeCategory: validCategory,
      complexity,
      thinkingSummary: String(
        raw.thinkingSummary ||
          `Estruturei este ${request.format.toUpperCase()} de acordo com o conteúdo (${complexity}) e tema visual próprio.`
      ).trim(),
      structureSignature: signature,
      requestedCount: request.requestedCount,
      estimatedPages:
        request.requestedCount ||
        (Number(raw.estimatedPages) > 0
          ? Number(raw.estimatedPages)
          : complexity === 'simple'
          ? 1
          : complexity === 'complex'
          ? 8
          : 3),
      includeCover:
        typeof raw.includeCover === 'boolean'
          ? raw.includeCover
          : complexity !== 'simple' && validCategory !== 'resume' && validCategory !== 'quick_summary',
      includeToc:
        typeof raw.includeToc === 'boolean'
          ? raw.includeToc
          : complexity === 'complex' && request.format !== 'slides' && request.format !== 'excel',
      palette,
      blocks,
      slides,
      sheets,
      sourceSiteName: siteContext?.title,
      createdAt: new Date().toISOString(),
    };

    return { blueprint, usedAi: true };
  } catch {
    const fallback = buildAdaptiveFallbackBlueprint({ request, siteContext, userName });
    recordSignature(fallback.structureSignature);
    return { blueprint: fallback, usedAi: false };
  }
}
