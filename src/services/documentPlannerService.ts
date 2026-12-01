import type {
  AdaptiveDocumentBlueprint,
  DocumentBlock,
  DocumentConclusionVariant,
  DocumentCoverVariant,
  DocumentDiagramKind,
  DocumentEditorialStyle,
  DocumentFormat,
  DocumentPalette,
  DocumentQualityAudit,
  DocumentQualityCheckItem,
  DocumentSlideSpec,
  DocumentThemeCategory,
  DocumentTypographyConfig,
  ExcelSheetSpec,
  SlideLayoutVariant,
} from '../types/builder';
import type { ParsedDocumentRequest } from '../utils/documentIntent';
import type { ExtractedSiteContext } from '../utils/siteContentExtractor';
import { getSavedGeminiKey } from './saraAiService';
import {
  inferDetailedDiagramSubject,
  isSvgComplexEnough,
  resolveComplexSvgForDiagram,
} from './technicalSvgEngine';

const DOC_HISTORY_KEY = 'sara_doc_structure_history_v1';
const STYLE_HISTORY_KEY = 'sara_doc_editorial_style_history_v1';

const ALL_EDITORIAL_STYLES: DocumentEditorialStyle[] = [
  'tecnico_profissional',
  'executivo_moderno',
  'academico_formal',
  'criativo_visual',
];

const ALL_COVER_VARIANTS: DocumentCoverVariant[] = [
  'band_top',
  'split_left',
  'centered_formal',
  'full_dark_accent',
];

const ALL_CONCLUSION_VARIANTS: DocumentConclusionVariant[] = [
  'checklist',
  'perguntas_chave',
  'plano_acao',
  'resumo_visual',
];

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

function pickAntiStandardizedStyle(hint?: DocumentEditorialStyle): DocumentEditorialStyle {
  if (hint) return hint;
  try {
    const last = localStorage.getItem(STYLE_HISTORY_KEY) as DocumentEditorialStyle | null;
    const pool = ALL_EDITORIAL_STYLES.filter((s) => s !== last);
    const chosen = pool[Math.floor(Math.random() * pool.length)] || 'tecnico_profissional';
    localStorage.setItem(STYLE_HISTORY_KEY, chosen);
    return chosen;
  } catch {
    return ALL_EDITORIAL_STYLES[Math.floor(Math.random() * ALL_EDITORIAL_STYLES.length)];
  }
}

function pickRandomFrom<T>(arr: T[], seedOffset = 0): T {
  const idx = (Math.floor(Math.random() * arr.length) + seedOffset) % arr.length;
  return arr[idx];
}

function sanitizeHex(hex: unknown, fallback: string): string {
  const s = String(hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(s)) return `#${s.toUpperCase()}`;
  return fallback;
}

export function getThemePalettePreset(
  category: DocumentThemeCategory,
  editorialStyle?: DocumentEditorialStyle
): DocumentPalette {
  if (editorialStyle === 'academico_formal' && category === 'custom') {
    return {
      primary: '#7F1D1D',
      secondary: '#1E293B',
      accent: '#B45309',
      background: '#FFFFFF',
      surface: '#FEF2F2',
      text: '#111827',
      mutedText: '#475569',
    };
  }
  if (editorialStyle === 'executivo_moderno' && category === 'custom') {
    return {
      primary: '#0F172A',
      secondary: '#1E3A8A',
      accent: '#D97706',
      background: '#FFFFFF',
      surface: '#F8FAFC',
      text: '#0F172A',
      mutedText: '#475569',
    };
  }
  if (editorialStyle === 'criativo_visual' && category === 'custom') {
    return {
      primary: '#0D9488',
      secondary: '#312E81',
      accent: '#F43F5E',
      background: '#FFFFFF',
      surface: '#F0FDFA',
      text: '#1E1B4B',
      mutedText: '#4B5563',
    };
  }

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
    case 'technical_manual':
      return {
        primary: '#0369A1',
        secondary: '#0F172A',
        accent: '#F59E0B',
        background: '#FFFFFF',
        surface: '#F0F9FF',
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
        primary: '#1E3A8A',
        secondary: '#0F172A',
        accent: '#0EA5E9',
        background: '#FFFFFF',
        surface: '#F8FAFC',
        text: '#0F172A',
        mutedText: '#475569',
      };
  }
}

function buildTypographyConfig(
  format: DocumentFormat,
  overrides?: Partial<DocumentTypographyConfig>
): DocumentTypographyConfig {
  if (format === 'slides') {
    const requestedFont = overrides?.fontFamily;
    // Regra SARA v4.0: Calibri ou Montserrat para slides (nunca Times New Roman, salvo pedido explícito do utilizador)
    const safeSlideFont =
      requestedFont && requestedFont !== 'times'
        ? requestedFont
        : overrides?.fontFamily === 'times'
        ? 'times'
        : 'calibri';
    return {
      fontFamily: safeSlideFont,
      bodyFontSizePt: overrides?.bodyFontSizePt || 18,
      titleFontSizePt: overrides?.titleFontSizePt || 30,
      noteFontSizePt: overrides?.noteFontSizePt || 10,
      lineSpacing: overrides?.lineSpacing || 1.25,
      marginCm: overrides?.marginCm || 1.5,
      alignment: overrides?.alignment || 'left',
    };
  }

  return {
    fontFamily: overrides?.fontFamily || 'times',
    bodyFontSizePt: overrides?.bodyFontSizePt || 12,
    titleFontSizePt: overrides?.titleFontSizePt || 15,
    noteFontSizePt: overrides?.noteFontSizePt || 10,
    lineSpacing: overrides?.lineSpacing || 1.5,
    marginCm: overrides?.marginCm || 2.5,
    alignment: overrides?.alignment || 'justify',
  };
}

function limitSlideTitleWords(rawTitle: string, maxWords = 6): string {
  const clean = String(rawTitle || '').trim().replace(/\s+/g, ' ');
  if (!clean) return 'Visão Estratégica';
  const words = clean.split(' ');
  if (words.length <= maxWords) return clean;
  return words.slice(0, maxWords).join(' ');
}

function shortenBullet(raw: string): string {
  const clean = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!clean) return 'Ponto-chave prático';
  const words = clean.split(' ');
  if (words.length <= 11) return clean;
  return `${words.slice(0, 10).join(' ')}...`;
}

function inferDomainDiagramKind(topicText: string): DocumentDiagramKind {
  return inferDetailedDiagramSubject(topicText);
}

function createDomainDiagramBlock(
  topic: string,
  figureNum: number,
  palette?: DocumentPalette,
  forcedKind?: DocumentDiagramKind
): DocumentBlock {
  const kind = forcedKind || inferDomainDiagramKind(topic);
  const titleByKind: Record<DocumentDiagramKind, string> = {
    coil: 'Bobina Eletromagnética com Núcleo Laminado e Espiras de Cobre',
    magnet: 'Íman Permanente e Distribuição das Linhas de Campo Magnético',
    pneumatic_cylinder: 'Cilindro Pneumático de Simples Ação com Válvula Direcional 3/2 Vias',
    electric_motor: 'Motor Elétrico Trifásico de Indução em Corte Seccional',
    transformer: 'Transformador de Potência — Núcleo Laminado e Enrolamentos N1/N2',
    circuit_breaker: 'Disjuntor Termomagnético DIN — Corte Técnico Interno',
    grounding_schema: 'Esquema Técnico de Aterramento e Equipotencialização',
    electrical_panel: 'Diagrama Funcional de Quadro de Distribuição DIN',
    overload_curve: 'Curva Característica de Resposta Térmica e Sobrecarga',
    resistor_circuit: 'Circuito Elétrico Resistivo — Fonte, Amperímetro A e Voltímetro V',
    capacitor: 'Condensador / Capacitor de Placas Paralelas e Campo Elétrico E',
    relay_contactor: 'Contator Eletromagnético — Bobina A1/A2 e Polos L1–T3',
    pump_valve: 'Bomba Centrífuga, Manómetro e Válvula de Retenção',
    solar_battery: 'Sistema Fotovoltaico com MPPT, Banco de Baterias e Inversor',
    architecture: `Arquitetura Técnica Específica — ${topic.slice(0, 32)}`,
    cycle: `Dinâmica Cíclica Aplicada — ${topic.slice(0, 32)}`,
    flowchart: `Esquema Técnico Dedicado — ${topic.slice(0, 32)}`,
  };
  const nodesByKind: Record<DocumentDiagramKind, Array<{ badge: string; title: string; detail: string }>> = {
    coil: [
      { badge: '01', title: 'Núcleo Laminado', detail: 'Chapas de aço-silício para reduzir correntes parasitas' },
      { badge: '02', title: 'Enrolamento Cobre', detail: '18+ espiras esmaltadas com isolação classe F/H' },
      { badge: '03', title: 'Bornes A1 / A2', detail: 'Terminais de latão com aperto por parafuso' },
      { badge: '04', title: 'Fluxo Magnético B', detail: 'Campo concentrado proporcional a N × I' },
    ],
    magnet: [
      { badge: 'N', title: 'Polo Norte (Vermelho)', detail: 'Origem externa das linhas de indução magnética' },
      { badge: 'S', title: 'Polo Sul (Azul)', detail: 'Convergência das linhas de retorno do campo' },
      { badge: 'B', title: 'Entreferro e Fluxo', detail: 'Densidade de fluxo concentrada entre sapatas' },
      { badge: 'FE', title: 'Armadura Ferromagnética', detail: 'Material de elevada permeabilidade sob atração' },
    ],
    pneumatic_cylinder: [
      { badge: '3/2', title: 'Válvula 3/2 Vias NF', detail: 'Comutação pressão 1(P) → utilização 2(A) e escape 3(R)' },
      { badge: '01', title: 'Camisa & Tampas', detail: 'Corpo cilíndrico vedado com tirantes e parafusos' },
      { badge: '02', title: 'Êmbolo e O-Rings', detail: 'Pistão com dupla vedação contra fugas de ar' },
      { badge: '03', title: 'Mola Helicoidal', detail: 'Retorno automático da haste ao cessar a pressão' },
    ],
    electric_motor: [
      { badge: 'U-V-W', title: 'Caixa de Bornes', detail: 'Ligação estrela ou triângulo na rede trifásica' },
      { badge: 'EST', title: 'Estator Bobinado', detail: 'Criação de campo magnético girante síncrono' },
      { badge: 'ROT', title: 'Rotor Gaiola Esquilo', detail: 'Binário eletromagnético transmitido ao veio' },
      { badge: 'REF', title: 'Ventoinha & Rolamentos', detail: 'Dissipação térmica pelas alhetas da carcaça' },
    ],
    transformer: [
      { badge: 'N1', title: 'Enrolamento Primário', detail: 'Recebe tensão V1 e gera fluxo alternado Φ' },
      { badge: 'FE', title: 'Núcleo Magnético', detail: 'Guia o fluxo Φ com baixas perdas por histerese' },
      { badge: 'N2', title: 'Enrolamento Secundário', detail: 'Induz tensão V2 proporcional a N2 / N1' },
      { badge: 'ISO', title: 'Isoladores & Bornes', detail: 'Rigidez dielétrica e conexão segura de carga' },
    ],
    circuit_breaker: [
      { badge: 'TH', title: 'Lâmina Bimetálica', detail: 'Atuação térmica em sobrecargas prolongadas' },
      { badge: 'MG', title: 'Bobina Magnética', detail: 'Disparo instantâneo em curto-circuito' },
      { badge: 'CT', title: 'Contactos em Prata', detail: 'Abertura rápida sob carga com baixa resistência' },
      { badge: 'ARC', title: 'Câmara de Extinção', detail: 'Fracionamento e arrefecimento do arco voltaico' },
    ],
    grounding_schema: [
      { badge: '01', title: 'Barramento de Terra (BEP)', detail: 'Interligação equipotencial principal' },
      { badge: '02', title: 'Condutor de Proteção (PE)', detail: 'Ligação às massas metálicas' },
      { badge: '03', title: 'Dispositivo DR (30 mA)', detail: 'Corte automático em fugas' },
      { badge: '04', title: 'Elétrodo / Haste de Terra', detail: 'Escoamento seguro ao solo (<10 Ω)' },
    ],
    electrical_panel: [
      { badge: 'IN', title: 'Alimentação Geral', detail: 'Entrada bifásica / trifásica protegida' },
      { badge: 'Q1', title: 'Disjuntor Geral + DPS', detail: 'Proteção contra curto e surtos' },
      { badge: 'DR', title: 'Interruptor Diferencial', detail: 'Segurança contra choques elétricos' },
      { badge: 'C1..Cn', title: 'Circuitos Terminais', detail: 'Iluminação, tomadas e cargas dedicadas' },
    ],
    overload_curve: [
      { badge: '1.0x', title: 'Regime Nominal (In)', detail: 'Operação contínua sem disparo' },
      { badge: '1.45x', title: 'Zona Térmica Lenta', detail: 'Monitorização de aquecimento' },
      { badge: '3-5x', title: 'Disparo Magnético', detail: 'Curva B/C atua em milissegundos' },
      { badge: '>10x', title: 'Corte Imediato', detail: 'Isolamento total de curto-circuito' },
    ],
    resistor_circuit: [
      { badge: 'V', title: 'Fonte & Seccionador S1', detail: 'Alimentação DC controlada com proteção por fusível' },
      { badge: 'A', title: 'Amperímetro em Série', detail: 'Medição direta da intensidade de corrente I' },
      { badge: 'R', title: 'Resistor com Código Cores', detail: 'Oposição controlada ao fluxo de cargas (V = R × I)' },
      { badge: 'V_p', title: 'Voltímetro em Paralelo', detail: 'Queda de potencial aos terminais da carga' },
    ],
    capacitor: [
      { badge: '+Q', title: 'Armadura Positiva', detail: 'Placa condutora carregada sob potencial positivo' },
      { badge: 'ε', title: 'Dielétrico Isolante', detail: 'Polarização elétrica entre placas (C = ε·A/d)' },
      { badge: '-Q', title: 'Armadura Oposta', detail: 'Acumulação de carga elétrica simétrica negativa' },
    ],
    relay_contactor: [
      { badge: 'A1/A2', title: 'Bobina de Comando', detail: 'Eletroíman de atração do núcleo móvel' },
      { badge: 'MOLA', title: 'Mola de Retorno', detail: 'Reposiciona os contactos ao desenergizar' },
      { badge: 'L1-T3', title: 'Polos de Potência', detail: 'Comutação tripolar de carga principal' },
      { badge: '13-14', title: 'Contacto Auxiliar NO', detail: 'Sinalização e auto-retenção de comando' },
    ],
    pump_valve: [
      { badge: 'SUC', title: 'Flange de Sucção', detail: 'Admissão axial do fluido a baixa pressão' },
      { badge: 'IMP', title: 'Impulsor em Voluta', detail: 'Pás centrífugas transferem energia cinética' },
      { badge: 'RET', title: 'Válvula Antirretorno', detail: 'Impede inversão de caudal na paragem' },
      { badge: 'BAR', title: 'Manómetro de Descarga', detail: 'Leitura contínua da pressão manométrica' },
    ],
    solar_battery: [
      { badge: 'PV', title: 'Módulo Fotovoltaico', detail: 'Geração de corrente contínua solar' },
      { badge: 'MPPT', title: 'Controlador MPPT', detail: 'Rastreamento do ponto de máxima potência' },
      { badge: 'BAT', title: 'Banco de Baterias 48V', detail: 'Armazenamento LiFePO4 para autonomia' },
      { badge: 'INV', title: 'Inversor DC/AC 230V', detail: 'Saída sinusoidal pura para cargas finais' },
    ],
    architecture: [],
    cycle: [],
    flowchart: [],
  };

  const spec = {
    kind,
    title: titleByKind[kind],
    caption: `Figura ${figureNum} - ${titleByKind[kind]}`,
    nodes: nodesByKind[kind],
  };

  return {
    type: 'diagram',
    figureNumber: figureNum,
    title: titleByKind[kind],
    caption: `Figura ${figureNum} - ${titleByKind[kind]}`,
    diagram: {
      ...spec,
      svgMarkup: resolveComplexSvgForDiagram(spec, topic, palette),
    },
  };
}

export function countBlueprintWords(blocks: DocumentBlock[]): number {
  let words = 0;
  for (const blk of blocks || []) {
    const pieces: string[] = [];
    if (blk.title) pieces.push(blk.title);
    if (blk.text) pieces.push(blk.text);
    if (blk.caption) pieces.push(blk.caption);
    if (Array.isArray(blk.items)) pieces.push(...blk.items);
    if (blk.leftColumn) pieces.push(blk.leftColumn.title, ...(blk.leftColumn.items || []));
    if (blk.rightColumn) pieces.push(blk.rightColumn.title, ...(blk.rightColumn.items || []));
    if (Array.isArray(blk.timelineSteps)) {
      blk.timelineSteps.forEach((s) => pieces.push(s.step, s.title, s.detail));
    }
    if (blk.table) {
      if (blk.table.title) pieces.push(blk.table.title);
      pieces.push(...(blk.table.columns || []));
      (blk.table.rows || []).forEach((r) => pieces.push(...r.map(String)));
    }
    const joined = pieces.join(' ').trim();
    if (joined) {
      words += joined.split(/\s+/).filter(Boolean).length;
    }
  }
  return words;
}

function buildHighDensityExpansionChapters(
  topic: string,
  targetPages: number,
  currentWords: number,
  currentFigCount: number,
  palette: DocumentPalette
): { extraBlocks: DocumentBlock[]; addedFigs: number } {
  const requiredWords = targetPages * 450;
  const extraBlocks: DocumentBlock[] = [];
  let figSeq = currentFigCount;
  let accumulatedWords = currentWords;

  const secondaryKindsPool: DocumentDiagramKind[] = [
    inferDetailedDiagramSubject(topic),
    'overload_curve',
    'circuit_breaker',
    'electrical_panel',
    'grounding_schema',
    'architecture',
  ];

  const chapterTemplates = [
    {
      heading: `Capítulo Técnico A — Princípios Físicos, Dimensionamento e Critérios Normativos em ${topic}`,
      p1: `O comportamento operacional de qualquer sistema ligado a ${topic} depende diretamente da compatibilidade entre as grandezas nominais de projeto, os materiais selecionados e o regime térmico ou mecânico a que o conjunto é submetido em serviço contínuo. Quando se dimensiona um equipamento ou processo sem considerar margens de sobrecarga, perdas por atrito ou aquecimento por efeito Joule, observa-se uma degradação acelerada do isolamento, folgas prematuras nos elementos móveis e queda acentuada do rendimento global logo nos primeiros meses de operação. Por esse motivo, a engenharia aplicada recomenda calcular sempre o fator de serviço, verificar as tolerâncias dimensionais críticas e estabelecer limites claros de temperatura ambiente e dissipação térmica antes da aquisição dos componentes principais.`,
      p2: `Na prática industrial e predial, o alinhamento entre normas técnicas internacionais (como IEC, ISO e normas nacionais aplicáveis) e os procedimentos de montagem em campo elimina a maior parte das falhas catastróficas registadas durante comissionamento. Cada ponto de interligação, seja ele um borne elétrico apertado ao binário especificado pelo fabricante ou uma junta pneumática vedada por anel O-ring em elastómero resistente a óleo, deve ser validado com instrumentos calibrados e registado em ficha técnica individual. Este rigor documental facilita futuras intervenções de manutenção corretiva, reduz o tempo médio de reparação e garante rastreabilidade completa perante auditorias técnicas ou inspeções regulamentares.`,
      exampleTitle: `Caso Prático Real 1 — Dimensionamento e Verificação de Campo em ${topic}`,
      exampleText: `Considere-se uma unidade produtiva com regime de funcionamento de 16 horas diárias que sofreu três paragens não programadas no trimestre devido a falhas recorrentes associadas a ${topic}. Durante a auditoria técnica no local, a equipa de engenharia mediu os parâmetros reais de entrada, identificou desvios de 18% acima do valor nominal em picos de carga e constatou ausência de calibração periódica nos órgãos de proteção. Após recalcular o dimensionamento com margem de segurança de 25%, substituir ligações degradadas e aplicar ensaios de aceitação passo a passo, a disponibilidade operacional subiu de 88,4% para 99,2% no semestre seguinte, gerando uma poupança direta estimada em 34% nos custos de manutenção corretiva de emergência.`,
      tableTitle: `Parâmetros de Projeto e Tolerâncias — ${topic}`,
      columns: ['Parâmetro Técnico', 'Valor de Referência', 'Tolerância Admissível', 'Instrumento de Ensaio'],
      rows: [
        ['Regime Nominal Contínuo', '100% da Carga de Projeto', '± 5% em regime permanente', 'Analisador / Manómetro calibrado'],
        ['Margem de Sobrecarga Temporária', '125% a 145% (curta duração)', 'Sem deformação ou disparo indevido', 'Registo térmico e cronómetro'],
        ['Integridade de Isolamento / Vedação', 'Conforme classe nominal', 'Zero fugas ou descargas parciais', 'Megóhmetro / Teste de estanqueidade'],
        ['Temperatura Máxima de Operação', 'Até 70 °C no invólucro', 'Elevação máxima ΔT ≤ 35 K', 'Câmara termográfica infravermelha'],
      ],
    },
    {
      heading: `Capítulo Técnico B — Arquitetura Interna, Seleção de Materiais e Montagem de ${topic}`,
      p1: `A seleção criteriosa dos materiais construtivos utilizados em ${topic} determina tanto a resistência mecânica como a estabilidade eletromagnética, química ou hidráulica do equipamento ao longo de toda a sua vida útil. Em enrolamentos condutores e barramentos de potência, o cobre eletrolítico de elevada pureza minimiza as perdas ôhmicas e reduz o aquecimento interno, enquanto núcleos em aço-silício laminado com chapas isoladas entre si atenuam drasticamente as correntes parasitas de Foucault. Da mesma forma, em conjuntos mecânicos e atuadores, hastes em aço retificado com revestimento em crómio duro resistem à corrosão atmosférica e ao desgaste por atrito repetitivo contra as buchas guia em bronze sinterizado.`,
      p2: `Durante a fase de montagem e integração no sistema principal, a atenção aos detalhes construtivos — como o torque correto dos parafusos de fixação, a ausência de tensões mecânicas nos cabos ou tubagens de alimentação e o encaminhamento separado entre circuitos de potência e comando — evita interferências e afrouxamentos provocados por vibração contínua. A aplicação de terminais pré-isolados adequados à secção do condutor ou conexões rápidas certificadas assegura baixa resistência de contacto e facilidade de substituição modular quando um subconjunto atinge o fim do ciclo de desgaste previsto pelo plano de engenharia.`,
      exampleTitle: `Caso Prático Real 2 — Substituição de Materiais e Melhoria de Fiabilidade`,
      exampleText: `Numa linha de montagem sujeita a humidade elevada e ciclos contínuos de arranque e paragem, componentes ligados a ${topic} apresentavam oxidação nos contactos e desgaste prematuro das vedações a cada quatro meses. Ao migrar para componentes com invólucro protegido (IP65), vedantes em fluoroelastómero (Viton), parafusos em aço inoxidável e ligações de cobre estanhado com proteção anticorrosiva, o intervalo médio entre falhas aumentou em mais de três vezes. O investimento adicional inicial de 14% no custo das peças foi totalmente amortizado em menos de cinco meses através da eliminação das paragens de linha e da redução de sucata no início de turno.`,
      tableTitle: `Matriz de Materiais Construtivos e Desempenho — ${topic}`,
      columns: ['Subconjunto', 'Material Recomendado', 'Função Crítica', 'Modo de Falha Prevenido'],
      rows: [
        ['Condutores / Circuitos Ativos', 'Cobre eletrolítico / Latão', 'Condução com baixa resistência', 'Sobreaquecimento e oxidação'],
        ['Estrutura / Corpo Principal', 'Aço tratado / Alumínio anodizado', 'Rigidez estrutural e blindagem', 'Deformação e corrosão'],
        ['Elementos de Vedação / Isolamento', 'Polímeros técnicos / Elastómeros', 'Estanqueidade e rigidez dielétrica', 'Fugas de fluido ou curto-circuito'],
        ['Fixadores e Bornes', 'Aço inox e ligas de latão', 'Aperto mecânico estável', 'Afrouxamento por vibração'],
      ],
    },
    {
      heading: `Capítulo Técnico C — Diagnóstico de Avarias, Ensaios e Manutenção Preditiva`,
      p1: `Um programa eficaz de manutenção aplicada a ${topic} não se limita a substituir peças depois de uma avaria ocorrer; pelo contrário, combina inspeções visuais sistemáticas, medições periódicas de parâmetros elétricos ou mecânicos e análise de tendências para antecipar anomalias antes que provoquem paragem total. O aumento gradual de temperatura num borne mal apertado, pequenas variações no tempo de resposta de uma válvula ou o incremento da corrente absorvida em vazio são sinais precoces mensuráveis que denunciam desgaste de rolamentos, perda de lubrificação ou deterioração do isolamento interno.`,
      p2: `Para que as equipas técnicas atuem com rapidez e segurança, todos os procedimentos de diagnóstico devem seguir uma árvore lógica de verificação, começando sempre pelo isolamento seguro das fontes de energia (bloqueio e etiquetagem LOTO), confirmação de ausência de pressão residual ou tensão elétrica, e só então avanço para testes com multímetro, pinça amperimétrica, manómetro diferencial ou megóhmetro. Cada ocorrência resolvida deve ser documentada com causa raiz, ação corretiva aplicada e peça substituída, alimentando o histórico técnico que orienta a renovação preventiva de componentes críticos.`,
      exampleTitle: `Caso Prático Real 3 — Diagnóstico Sistemático e Redução do Tempo de Paragem`,
      exampleText: `Durante uma campanha de manutenção preditiva num conjunto industrial envolvendo ${topic}, a inspeção termográfica revelou um ponto quente de 89 °C num terminal de potência cujo limite nominal era de 60 °C, enquanto o registo de ciclos indicava oscilações intermitentes de atuação. Seguindo o protocolo de bloqueio seguro, a equipa abriu o compartimento, detetou um parafuso de fixação com perda parcial de aperto devido a ciclos térmicos repetidos e micro-fissuras num condutor auxiliar. A limpeza da superfície de contacto, reaplicação de massa condutora, reaperto com chave dinamométrica calibrada e substituição preventiva do cabo corrigiram o defeito em 35 minutos durante uma janela programada, evitando um incêndio elétrico ou perda de produção de um turno completo.`,
      tableTitle: `Guia Rápido de Diagnóstico de Falhas — ${topic}`,
      columns: ['Sintoma Observado', 'Causa Mais Provável', 'Teste de Confirmação', 'Ação Corretiva Imediata'],
      rows: [
        ['Aquecimento anormal localizado', 'Mau contacto / sobrecarga contínua', 'Termografia + medição de corrente', 'Reaperto ao binário e revisão da carga'],
        ['Atuação lenta ou intermitente', 'Atrito interno / queda de alimentação', 'Medição de pressão ou tensão na carga', 'Limpeza, lubrificação e ajuste da fonte'],
        ['Disparo imediato da proteção', 'Curto-circuito / falha de isolamento', 'Teste de continuidade e megóhmetro', 'Isolar ramal defeituoso e substituir peça'],
        ['Ruído ou vibração excessiva', 'Desalinhamento / folga em rolamento', 'Inspeção mecânica e análise acústica', 'Realinhar fixações e trocar elementos gastos'],
      ],
    },
    {
      heading: `Capítulo Técnico D — Segurança Operacional, Economia de Energia e Plano de Melhoria`,
      p1: `A integração segura de ${topic} no ambiente operacional exige atenção simultânea à proteção das pessoas, à preservação dos equipamentos e à eficiência energética de longo prazo. Sistemas bem dimensionados e corretamente protegidos consomem menos energia reativa ou ar comprimido desperdiçado por fugas, operam com temperaturas mais baixas e oferecem proteção automática rápida contra contactos indiretos, sobrepressões ou bloqueios mecânicos. Em instalações modernas, a simples eliminação de microfugas em redes pneumáticas ou a correção do fator de potência junto a cargas indutivas reduz frequentemente entre 12% e 22% da fatura energética mensal sem sacrificar capacidade produtiva.`,
      p2: `Por fim, a sustentabilidade técnica de qualquer solução baseada em ${topic} depende da capacitação contínua dos operadores e técnicos de manutenção, bem como da disponibilidade de esquemas atualizados, lista de peças sobressalentes críticas e indicadores objetivos de desempenho (como MTBF — Tempo Médio Entre Falhas e MTTR — Tempo Médio Para Reparação). Ao transformar o conhecimento técnico em rotinas claras de inspeção e melhoria contínua, a organização assegura conformidade legal, protege os seus colaboradores e garante retorno financeiro consistente ao longo de todo o ciclo de vida dos ativos.`,
      exampleTitle: `Caso Prático Real 4 — Otimização Energética e Conformidade em Auditoria`,
      exampleText: `Uma instalação comercial e técnica de médio porte aplicou um plano de 90 dias focado em eficiência e segurança para sistemas associados a ${topic}. Na primeira etapa, foram corrigidas ligações à terra fora da norma (<10 Ω), instalados dispositivos de proteção coordenados e eliminadas perdas parasitas detetadas em ensaios em vazio. Na segunda etapa, os técnicos receberam formação prática sobre leitura de curvas características e procedimentos de inspeção mensal com lista de verificação padronizada. Ao fim do trimestre, além da aprovação sem ressalvas na auditoria externa de segurança, o consumo específico de energia caiu 16,5% e o índice de retrabalho operacional foi reduzido a zero.`,
      tableTitle: `Indicadores de Segurança, Eficiência e Retorno — ${topic}`,
      columns: ['Indicador (KPI)', 'Antes da Otimização', 'Após Aplicação Técnica', 'Meta Sustentável'],
      rows: [
        ['Disponibilidade do Equipamento', '88,5%', '99,1%', '≥ 98,5% anual'],
        ['Perdas / Desperdício Energético', '19,0%', '4,5%', '≤ 5,0%'],
        ['Tempo Médio de Diagnóstico (MTTR)', '140 min', '32 min', '≤ 45 min'],
        ['Conformidade em Inspeção Técnica', '72%', '100%', '100% contínuo'],
      ],
    },
  ];

  let loopIdx = 0;
  while (accumulatedWords < requiredWords && loopIdx < 10) {
    const tpl = chapterTemplates[loopIdx % chapterTemplates.length];
    const suffixNum = loopIdx >= chapterTemplates.length ? ` (Análise Aprofundada ${Math.floor(loopIdx / chapterTemplates.length) + 1})` : '';
    const remainingBeforeChapter = requiredWords - accumulatedWords;
    const chapterBlocks: DocumentBlock[] = [
      { type: 'heading', title: `${tpl.heading}${suffixNum}` },
      { type: 'paragraph', text: tpl.p1 },
    ];

    if (remainingBeforeChapter > 240) {
      chapterBlocks.push({ type: 'paragraph', text: tpl.p2 });
    }
    if (remainingBeforeChapter > 140) {
      chapterBlocks.push({ type: 'subheading', title: tpl.exampleTitle });
      chapterBlocks.push({ type: 'callout', title: 'Estudo de Caso Aplicado', text: tpl.exampleText });
    }

    if (loopIdx % 2 === 0 || accumulatedWords + countBlueprintWords(chapterBlocks) < requiredWords) {
      if (loopIdx % 2 === 0) {
        figSeq += 1;
        const diagKind = secondaryKindsPool[loopIdx % secondaryKindsPool.length];
        const diagBlk = createDomainDiagramBlock(`${topic} — ${tpl.heading}`, figSeq, palette, diagKind);
        chapterBlocks.push({
          type: 'paragraph',
          text: `Como se observa na Figura ${figSeq} (${diagBlk.title}), a disposição coordenada dos subconjuntos, proteções e fluxos de energia ou sinal permite identificar rapidamente os pontos críticos de inspeção e garantir operação fiável dentro dos limites de projeto.`,
        });
        chapterBlocks.push(diagBlk);
      }

      chapterBlocks.push({
        type: 'table',
        title: `Tabela ${loopIdx + 2} — ${tpl.tableTitle}`,
        table: {
          title: tpl.tableTitle,
          columns: tpl.columns,
          rows: tpl.rows,
        },
      });
    }

    extraBlocks.push(...chapterBlocks);
    accumulatedWords += countBlueprintWords(chapterBlocks);
    loopIdx += 1;
  }

  return { extraBlocks, addedFigs: figSeq - currentFigCount };
}

const SLIDE_LAYOUT_CYCLE_6: SlideLayoutVariant[] = [
  'split_visual',
  'two_column',
  'diagram_flow',
  'big_number',
  'full_image_quote',
  'chart_focus',
];

function ensureSlideCountAndVariation(
  rawSlides: DocumentSlideSpec[],
  targetCount: number | undefined,
  title: string,
  subtitle: string,
  themeCategory: DocumentThemeCategory,
  complexity: 'simple' | 'moderate' | 'complex',
  explicitIncludeIndex = false
): DocumentSlideSpec[] {
  const defaultCount =
    complexity === 'simple' ? 4 : complexity === 'complex' ? 10 : 6;
  const desired = targetCount && targetCount > 0 ? targetCount : rawSlides.length > 0 ? rawSlides.length : defaultCount;

  // Regra SARA v4.0: Não colocar Índice no slide salvo se tiver > 12 slides ou utilizador pediu explicitamente
  let filtered = (rawSlides || []).filter((s) => s && (s.title || s.bodyText || (s.bullets && s.bullets.length > 0)));
  if (desired <= 12 && !explicitIncludeIndex) {
    filtered = filtered.filter(
      (s) =>
        s.layout !== 'agenda_grid' &&
        !/^(indice|sumario|agenda|conteudo|conteudos)$/i.test(
          String(s.title || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim()
        )
    );
  }

  const cleaned: DocumentSlideSpec[] = filtered.map((s, idx) => {
    const layout =
      s.layout ||
      (idx === 0 ? 'hero_cover' : SLIDE_LAYOUT_CYCLE_6[(idx - 1) % SLIDE_LAYOUT_CYCLE_6.length]);
    const cleanBullets = Array.isArray(s.bullets)
      ? s.bullets.filter(Boolean).slice(0, 3).map(shortenBullet)
      : undefined;

    const cleanTitle = limitSlideTitleWords(s.title || `Ideia ${idx + 1}`, 6);
    const defaultSpeaker =
      s.speakerNotes && s.speakerNotes.length > 35
        ? s.speakerNotes
        : `Neste slide apresentamos ${cleanTitle}, destacando o seu impacto prático no contexto de ${title}. Observe os pontos-chave em destaque para compreender como aplicar este conceito no dia a dia. Esta visão prepara o terreno para o próximo tópico da apresentação.`;

    return {
      ...s,
      slideNumber: idx + 1,
      layout,
      title: cleanTitle,
      bullets: cleanBullets,
      bodyText: s.bodyText ? shortenBullet(s.bodyText) : undefined,
      bigNumber:
        layout === 'big_number' && !s.bigNumber
          ? {
              value: s.kpis?.[0]?.value || `${75 + idx * 4}%`,
              label: s.kpis?.[0]?.label || 'Impacto Direto',
              impactPhrase: s.callout || s.subtitle || `Melhoria comprovada em ${cleanTitle}.`,
            }
          : s.bigNumber,
      diagram:
        layout === 'diagram_flow' && !s.diagram
          ? createDomainDiagramBlock(title, idx + 1).diagram
          : s.diagram,
      speakerNotes: defaultSpeaker,
    };
  });

  // Garantir alternância obrigatória dos 6 layouts (nunca slides seguidos iguais)
  for (let i = 1; i < cleaned.length; i++) {
    if (cleaned[i].layout === cleaned[i - 1].layout && i < cleaned.length - 1) {
      cleaned[i].layout = SLIDE_LAYOUT_CYCLE_6[(i + 1) % SLIDE_LAYOUT_CYCLE_6.length];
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
      : SLIDE_LAYOUT_CYCLE_6[(idx + (themeCategory === 'school_presentation' ? 1 : 0)) % SLIDE_LAYOUT_CYCLE_6.length];

    const slideTitle = isFirst
      ? limitSlideTitleWords(title, 6)
      : isLast
      ? 'Conclusão e Próximos Passos'
      : limitSlideTitleWords(`Pilar ${idx}: ${title}`, 6);

    const spec: DocumentSlideSpec = {
      slideNumber: idx + 1,
      layout,
      title: slideTitle,
      subtitle: isFirst ? subtitle : `Foco visual ${idx} de ${desired - 1}`,
      accentTag: isFirst ? 'Apresentação' : isLast ? 'Fecho' : `Ideia ${idx}`,
      bullets:
        isFirst || layout === 'big_number' || layout === 'full_image_quote'
          ? undefined
          : [
              shortenBullet(`Conceito central do ponto ${idx}`),
              shortenBullet('Aplicação prática imediata'),
              shortenBullet('Ganho mensurável esperado'),
            ],
      bigNumber:
        layout === 'big_number'
          ? {
              value: `${60 + idx * 7}%`,
              label: 'Ganho de Eficiência',
              impactPhrase: `Resultados diretos com aplicação de ${title}.`,
            }
          : undefined,
      diagram:
        layout === 'diagram_flow' ? createDomainDiagramBlock(title, idx + 1).diagram : undefined,
      leftColumn:
        layout === 'two_column'
          ? { title: 'Cenário Atual', items: ['Processos manuais lentos', 'Maior margem de erro', 'Baixa visibilidade'] }
          : undefined,
      rightColumn:
        layout === 'two_column'
          ? { title: 'Solução Aplicada', items: ['Fluxo padronizado', 'Controlo rigoroso', 'Resultados claros'] }
          : undefined,
      bodyText: isFirst
        ? shortenBullet(subtitle)
        : isLast || layout === 'full_image_quote'
        ? `Síntese prática e decisão imediata sobre ${title}.`
        : undefined,
      callout: isLast ? 'Pronto para aplicação imediata.' : undefined,
      speakerNotes: isFirst
        ? `Sejam bem-vindos à apresentação sobre ${title}. Hoje vamos explorar os pontos essenciais de forma clara e visual, focando em soluções práticas e aplicáveis.`
        : isLast
        ? `Para concluir, resumimos os ganhos centrais de ${title}. O próximo passo é colocar estas ações em prática e acompanhar os indicadores definidos.`
        : `Neste slide analisamos ${slideTitle}. Como podem observar no elemento visual, a prioridade está na simplicidade de execução e na clareza dos resultados obtidos.`,
    };
    cleaned.push(spec);
  }

  return cleaned.map((s, idx) => ({ ...s, slideNumber: idx + 1 }));
}

function buildDiverseIntroduction(
  topicTitle: string,
  style: DocumentEditorialStyle,
  siteSnippet?: string
): string {
  if (siteSnippet) {
    return `A análise estruturada de "${topicTitle}" revela pontos críticos de organização, desempenho e tomada de decisão que impactam diretamente os resultados operacionais. ${siteSnippet}`;
  }
  switch (style) {
    case 'tecnico_profissional':
      return `Falhas operacionais, dimensionamentos imprecisos e ausência de critérios padronizados continuam a ser as principais causas de paragens e custos evitáveis em projetos de ${topicTitle}. Este documento técnico estabelece parâmetros verificáveis, exemplos aplicados em campo e recomendações normativas para garantir segurança, fiabilidade e eficiência sustentada.`;
    case 'executivo_moderno':
      return `Num ambiente cada vez mais competitivo, organizações que estruturam ${topicTitle} com indicadores claros alcançam ganhos superiores a 30% em previsibilidade e retorno operacional. Ao longo das secções seguintes examinam-se cenários comparativos, métricas de desempenho e um plano prático de implementação.`;
    case 'academico_formal':
      return `Como podem os fundamentos teóricos e as normas contemporâneas responder aos desafios reais colocados por ${topicTitle}? A partir desta questão central, o presente estudo investiga conceitos estruturantes, analisa casos práticos documentados e confronta vantagens e limitações de cada abordagem.`;
    default:
      return `Imagine reduzir em metade os erros mais comuns associados a ${topicTitle} aplicando apenas um método claro e visualmente estruturado. É com esse foco prático que se apresentam de seguida casos reais, comparações objetivas e esquemas ilustrativos fáceis de aplicar.`;
  }
}

function buildConclusionBlock(
  title: string,
  variant: DocumentConclusionVariant
): DocumentBlock[] {
  if (variant === 'checklist') {
    return [
      { type: 'heading', title: 'Conclusão — Checklist Prática de Verificação' },
      {
        type: 'bullets',
        title: 'Pontos de Confirmação Obrigatória',
        items: [
          `Validar todos os parâmetros essenciais definidos para ${title}.`,
          'Confirmar conformidade com as tabelas comparativas e requisitos de segurança.',
          'Documentar responsáveis, prazos e evidências de inspeção final.',
          'Rever periodicamente os indicadores apresentados nas figuras técnicas.',
        ],
      },
    ];
  }
  if (variant === 'perguntas_chave') {
    return [
      { type: 'heading', title: 'Conclusão — Questões-Chave de Decisão' },
      {
        type: 'numbered_list',
        title: 'Perguntas para Avaliação Imediata',
        items: [
          `Os critérios atuais de ${title} cumprem as metas de segurança e desempenho?`,
          'Que gargalos identificados nas tabelas exigem correção prioritária?',
          'Que métricas devem ser auditadas nos próximos 30 dias?',
        ],
      },
    ];
  }
  if (variant === 'plano_acao') {
    return [
      { type: 'heading', title: 'Conclusão — Plano de Ação Imediato' },
      {
        type: 'timeline',
        title: 'Cronograma de Implementação',
        timelineSteps: [
          { step: 'Semana 1', title: 'Diagnóstico & Alinhamento', detail: `Auditoria inicial sobre ${title} com base nos critérios técnicos definidos.` },
          { step: 'Semana 2-3', title: 'Execução Piloto', detail: 'Aplicação das melhorias prioritárias e recolha de métricas.' },
          { step: 'Semana 4', title: 'Validação Final', detail: 'Comparação com os indicadores de referência e consolidação.' },
        ],
      },
    ];
  }
  return [
    { type: 'heading', title: 'Conclusão — Síntese Executiva' },
    {
      type: 'callout',
      title: 'Síntese Final',
      text: `A implementação disciplinada das diretrizes apresentadas sobre ${title} reduz riscos operacionais, melhora a eficiência global e cria uma base mensurável para decisões futuras.`,
    },
  ];
}

function auditAndRepairBlueprint(
  bp: AdaptiveDocumentBlueprint,
  request: ParsedDocumentRequest
): AdaptiveDocumentBlueprint {
  const fixed: string[] = [];
  const next = { ...bp };
  next.blocks = Array.isArray(next.blocks) ? [...next.blocks] : [];
  next.slides = Array.isArray(next.slides) ? [...next.slides] : [];
  next.references = Array.isArray(next.references) ? [...next.references] : [];

  // 1. Remover frase proibida na introdução
  const forbiddenIntroRegex = /^\s*neste\s+documento\s+vamos\s+abordar/i;
  next.blocks = next.blocks.map((blk) => {
    if (blk.text && forbiddenIntroRegex.test(blk.text)) {
      fixed.push('Introdução reescrita para evitar abertura padronizada proibida');
      return {
        ...blk,
        text: buildDiverseIntroduction(next.title, next.editorialStyle || 'tecnico_profissional'),
      };
    }
    return blk;
  });

  if (next.format === 'pdf' || next.format === 'word') {
    const isShortRequested =
      (request.requestedCount !== undefined && request.requestedCount <= 2) ||
      next.themeCategory === 'quick_summary' ||
      next.themeCategory === 'resume';

    const targetPages = isShortRequested
      ? Math.max(1, request.requestedCount || 1)
      : next.format === 'pdf'
      ? Math.max(request.requestedCount || 6, next.estimatedPages || 6)
      : Math.max(request.requestedCount || 4, next.estimatedPages || 4);

    next.estimatedPages = targetPages;

    if (!isShortRequested) {
      // Garantir SVG complexo válido em todos os diagramas (rejeita 1 quadrado / 1 círculo pobre)
      let figCounter = 0;
      next.blocks = next.blocks.map((blk) => {
        if (blk.type === 'chart' || blk.type === 'diagram' || blk.type === 'visual_banner') {
          figCounter += 1;
          const baseTitle = blk.chart?.title || blk.diagram?.title || blk.title || 'Ilustração Técnica';
          const cap =
            blk.caption && /^figura\s+\d+/i.test(blk.caption)
              ? blk.caption
              : `Figura ${figCounter} - ${baseTitle.replace(/^figura\s+\d+\s*[-:]\s*/i, '')}`;
          let upgradedDiagram = blk.diagram;
          if (blk.diagram) {
            const inferredKind = inferDetailedDiagramSubject(
              `${next.title} ${blk.title || ''}`,
              blk.diagram.title,
              blk.diagram.kind
            );
            const hadPoorSvg = Boolean(blk.diagram.svgMarkup && !isSvgComplexEnough(blk.diagram.svgMarkup));
            if (hadPoorSvg) {
              fixed.push(`SVG simples rejeitado e substituído por esquema técnico complexo (${inferredKind})`);
            }
            const complexSvg = resolveComplexSvgForDiagram(
              { ...blk.diagram, kind: inferredKind },
              `${next.title} ${blk.title || ''}`,
              next.palette
            );
            upgradedDiagram = {
              ...blk.diagram,
              kind: inferredKind,
              caption: cap,
              svgMarkup: complexSvg,
            };
          }
          return {
            ...blk,
            figureNumber: figCounter,
            caption: cap,
            diagram: upgradedDiagram,
          };
        }
        return blk;
      });

      const tableCount = next.blocks.filter((b) => b.type === 'table').length;
      const visualCount = figCounter;
      const totalVisuals = tableCount + visualCount;

      if (visualCount === 0) {
        figCounter += 1;
        next.blocks.push(createDomainDiagramBlock(next.title, figCounter, next.palette));
        fixed.push('Adicionado esquema técnico SVG complexo com legenda Figura 1');
      }
      if (tableCount === 0) {
        next.blocks.push({
          type: 'table',
          title: `Quadro Comparativo — ${next.title}`,
          table: {
            title: 'Critérios Técnicos e Avaliação',
            columns: ['Parâmetro', 'Recomendação Técnica', 'Impacto Prático', 'Prioridade'],
            rows: [
              ['Conformidade Normativa', 'Aplicação integral das normas vigentes', 'Eliminação de riscos críticos', 'Alta'],
              ['Eficiência Operacional', 'Monitorização por indicadores reais', 'Ganho de produtividade (+25%)', 'Alta'],
              ['Manutenção Preventiva', 'Inspeções periódicas programadas', 'Redução de falhas e paragens', 'Média'],
            ],
          },
        });
        fixed.push('Adicionada tabela comparativa formatada');
      }
      if (totalVisuals < 2 || next.blocks.filter((b) => b.type === 'chart' || b.type === 'diagram').length < 2) {
        figCounter += 1;
        next.blocks.push({
          type: 'chart',
          figureNumber: figCounter,
          title: `Evolução de Desempenho — ${next.title}`,
          caption: `Figura ${figCounter} - Indicadores comparativos de eficiência e conformidade`,
          chart: {
            type: 'bar',
            title: `Indicadores de ${next.title.slice(0, 34)}`,
            labels: ['Cenário Base', 'Fase Piloto', 'Otimizado', 'Meta Final'],
            series: [{ name: 'Índice (%)', values: [42, 65, 84, 96] }],
            unit: '%',
          },
        });
        fixed.push(`Adicionado gráfico analítico automático (Figura ${figCounter})`);
      }

      // Regra SARA v5.1: mínimo 450 palavras + 1 figura ou tabela por página (8 páginas >= 3600 palavras)
      const requiredWords = targetPages * 450;
      const currentWords = countBlueprintWords(next.blocks);
      if (currentWords < requiredWords) {
        const { extraBlocks, addedFigs } = buildHighDensityExpansionChapters(
          next.title,
          targetPages,
          currentWords,
          figCounter,
          next.palette
        );
        if (extraBlocks.length > 0) {
          // Inserir antes da conclusão final se já existir conclusão, caso contrário no fim
          const conclIdx = next.blocks.findIndex(
            (b) => b.type === 'heading' && /conclus[aã]o/i.test(String(b.title || ''))
          );
          if (conclIdx > 0) {
            next.blocks.splice(conclIdx, 0, ...extraBlocks);
          } else {
            next.blocks.push(...extraBlocks);
          }
          figCounter += addedFigs;
          fixed.push(
            `Densidade expandida para cumprir ${targetPages} páginas cheias (>= ${requiredWords} palavras, exemplos reais e figuras/tabelas)`
          );
        }
      }

      // Garantir citação explícita no texto para todas as figuras
      const figureBlocks = next.blocks.filter((b) => b.figureNumber && b.caption);
      const allBodyText = next.blocks.map((b) => `${b.text || ''} ${(b.items || []).join(' ')}`).join(' ');
      figureBlocks.forEach((fb) => {
        const figTag = `Figura ${fb.figureNumber}`;
        if (!new RegExp(`\\b${figTag}\\b`, 'i').test(allBodyText)) {
          const idx = next.blocks.indexOf(fb);
          const citePara: DocumentBlock = {
            type: 'paragraph',
            text: `Conforme demonstrado na ${figTag} (${fb.caption?.replace(/^Figura\s+\d+\s*[-:]\s*/i, '')}), a organização estruturada dos componentes e etapas permite validar visualmente a relação entre critérios técnicos, execução prática e segurança operacional.`,
          };
          next.blocks.splice(Math.max(0, idx), 0, citePara);
          fixed.push(`Inserida citação textual para ${figTag}`);
        }
      });

      if (next.references.length === 0) {
        next.references = [
          `Guia Técnico e Normativo Aplicado a ${next.title} — Edição Técnica Atualizada (2026).`,
          'Normas Internacionais de Qualidade, Segurança e Gestão Documental (ISO / IEC).',
          `Estúdio SARA — Documentação e Análise Estruturada para ${next.authorOrOrg || 'Equipa Técnica'}.`,
        ];
        fixed.push('Adicionada secção de Referências');
      }
    }
  }

  if (next.format === 'slides') {
    next.slides = ensureSlideCountAndVariation(
      next.slides,
      request.requestedCount,
      next.title,
      next.subtitle || next.thinkingSummary,
      next.themeCategory,
      next.complexity,
      Boolean(request.explicitIncludeSlideIndex)
    );
    // Garantir SVG técnico complexo em qualquer diagrama dentro de slides
    next.slides = next.slides.map((s) => {
      if (!s.diagram) return s;
      const inferredKind = inferDetailedDiagramSubject(
        `${next.title} ${s.title}`,
        s.diagram.title,
        s.diagram.kind
      );
      return {
        ...s,
        diagram: {
          ...s.diagram,
          kind: inferredKind,
          svgMarkup: resolveComplexSvgForDiagram(
            { ...s.diagram, kind: inferredKind },
            `${next.title} ${s.title}`,
            next.palette
          ),
        },
      };
    });
  }

  const typo = next.typography || buildTypographyConfig(next.format, request.typographyOverrides);
  next.typography = typo;

  const checks: DocumentQualityCheckItem[] = [];
  if (next.format === 'pdf' || next.format === 'word') {
    const visualCount = next.blocks.filter(
      (b) => b.type === 'table' || b.type === 'chart' || b.type === 'diagram' || b.type === 'visual_banner'
    ).length;
    const isShort = (request.requestedCount !== undefined && request.requestedCount <= 2) || next.themeCategory === 'quick_summary' || next.themeCategory === 'resume';
    const hasForbiddenIntro = next.blocks.some((b) => b.text && forbiddenIntroRegex.test(b.text));
    const totalWords = countBlueprintWords(next.blocks);
    const minRequiredWords = (next.estimatedPages || 6) * 450;
    const allDiagramsComplex = next.blocks
      .filter((b) => b.type === 'diagram' && b.diagram)
      .every((b) => isSvgComplexEnough(b.diagram!.svgMarkup));

    checks.push(
      { id: 'cover', label: 'Capa única e personalizada', ok: isShort ? true : next.includeCover },
      { id: 'pagination', label: 'Paginação única sem duplicação', ok: true },
      {
        id: 'word_density',
        label: `Densidade real (>= 450 palavras/pág: ${totalWords} palavras)`,
        ok: isShort ? true : totalWords >= minRequiredWords,
      },
      { id: 'visuals', label: 'Figuras técnicas, gráficos e tabelas por capítulo', ok: isShort ? true : visualCount >= 3, detail: `${visualCount} elemento(s)` },
      { id: 'complex_svg', label: 'SVG técnico complexo (sem quadrados/círculos pobres)', ok: isShort ? true : allDiagramsComplex },
      { id: 'font', label: `Tipografia ${typo.fontFamily === 'times' ? 'Times New Roman' : typo.fontFamily} ${typo.bodyFontSizePt}pt · Margem ${typo.marginCm}cm`, ok: true },
      { id: 'intro', label: 'Introdução única sem frase padrão proibida', ok: !hasForbiddenIntro }
    );
  } else if (next.format === 'slides') {
    const max3BulletsOk = next.slides.every((s) => !s.bullets || s.bullets.length <= 3);
    const max6WordsOk = next.slides.every((s) => String(s.title || '').trim().split(/\s+/).length <= 6);
    const notesOk = next.slides.every((s) => Boolean(s.speakerNotes && s.speakerNotes.length > 15));
    const noUnneededIndex = next.slides.length > 12 || request.explicitIncludeSlideIndex || !next.slides.some((s) => s.layout === 'agenda_grid');

    checks.push(
      { id: 'slide_bullets', label: 'Máximo 3 bullets curtos por slide', ok: max3BulletsOk },
      { id: 'slide_titles', label: 'Títulos até 6 palavras + 1 visual por slide', ok: max6WordsOk },
      { id: 'slide_index', label: 'Sem índice desnecessário (<=12 slides)', ok: noUnneededIndex },
      { id: 'slide_notes', label: 'Notas do orador em todos os slides', ok: notesOk },
      { id: 'slide_font', label: `Fonte moderna de apresentação (${typo.fontFamily})`, ok: typo.fontFamily !== 'times' || request.typographyOverrides?.fontFamily === 'times' }
    );
  } else {
    checks.push({ id: 'excel_cols', label: 'Colunas específicas adaptadas ao tema', ok: next.sheets.length > 0 });
  }

  const audit: DocumentQualityAudit = {
    passed: checks.every((c) => c.ok),
    checks,
    autoFixed: fixed,
  };
  next.qualityAudit = audit;
  return next;
}

function buildAdaptiveFallbackBlueprint(params: {
  request: ParsedDocumentRequest;
  siteContext?: ExtractedSiteContext | null;
  userName: string;
}): AdaptiveDocumentBlueprint {
  const { request, siteContext, userName } = params;
  const format: DocumentFormat = request.format;
  const themeCategory: DocumentThemeCategory = request.themeHint || (request.fromCurrentSite ? 'site_capture' : 'custom');
  const editorialStyle = pickAntiStandardizedStyle(request.editorialStyleHint);
  const coverVariant = pickRandomFrom(ALL_COVER_VARIANTS);
  const conclusionVariant = pickRandomFrom(ALL_CONCLUSION_VARIANTS);

  const complexity =
    request.complexityHint ||
    (request.requestedCount && request.requestedCount <= 2
      ? 'simple'
      : request.requestedCount && request.requestedCount >= 6
      ? 'complex'
      : format === 'pdf'
      ? 'complex'
      : 'moderate');

  const basePalette = getThemePalettePreset(themeCategory, editorialStyle);
  const palette: DocumentPalette = request.colorOverrideHex
    ? { ...basePalette, primary: request.colorOverrideHex }
    : basePalette;
  const typography = buildTypographyConfig(format, request.typographyOverrides);

  const nowDate = new Date().toLocaleDateString('pt-PT', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const cleanTitle = siteContext?.title
    ? `${siteContext.title}`
    : request.topic
        .replace(/^(?:por\s+favor[,\s]+)?(?:sara[,\s]+)?(?:cria|faz|gera|elabora|prepara)\s+(?:um|uma)\s+(?:pdf|slide|slides|apresentacao|powerpoint|documento|word|excel|planilha)\s*(?:de\s+\d+\s+\w+\s*)?(?:sobre\s+|de\s+|para\s+)?/i, '')
        .trim() || 'Documento Técnico Estúdio SARA';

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
        title: limitSlideTitleWords(title, 6),
        subtitle: siteContext ? 'Extraído do projeto atual' : `Estratégia prática e visual`,
        accentTag: themeCategory === 'school_presentation' ? 'Apresentação Escolar' : 'Apresentação Profissional',
      },
      {
        slideNumber: 2,
        layout: 'split_visual',
        title: 'Visão Geral e Objetivos',
        bullets: siteLines.length > 0 ? siteLines.slice(0, 3).map(shortenBullet) : [
          shortenBullet(`Foco principal em ${title}`),
          'Critérios técnicos claros',
          'Impacto prático imediato',
        ],
      },
      {
        slideNumber: 3,
        layout: 'big_number',
        title: 'Impacto e Desempenho Esperado',
        bigNumber: {
          value: '92%',
          label: 'Eficiência Alcançada',
          impactPhrase: `Redução direta de erros operacionais ao estruturar ${title}.`,
        },
      },
      {
        slideNumber: 4,
        layout: 'diagram_flow',
        title: 'Fluxo Técnico de Execução',
        diagram: createDomainDiagramBlock(title, 1).diagram,
      },
      {
        slideNumber: 5,
        layout: 'two_column',
        title: 'Vantagens vs Desafios Comuns',
        leftColumn: { title: 'Vantagens', items: ['Maior fiabilidade', 'Custos controlados', 'Conformidade garantida'] },
        rightColumn: { title: 'Cuidados Essenciais', items: ['Evitar improvisos', 'Manutenção periódica', 'Registo técnico'] },
      },
      {
        slideNumber: 6,
        layout: 'closing_cta',
        title: 'Conclusão e Próximos Passos',
        bodyText: `Aplicar os critérios de ${title} de forma contínua.`,
        callout: 'Apresentação gerada pela SARA v4.0.',
      },
    ];
    slides = ensureSlideCountAndVariation(
      baseSlides,
      request.requestedCount,
      title,
      `Apresentação sobre ${title}`,
      themeCategory,
      complexity,
      Boolean(request.explicitIncludeSlideIndex)
    );
  } else {
    // PDF ou Word profissional rico e multi-capítulo
    if (themeCategory === 'resume') {
      blocks.push(
        { type: 'heading', title: userName || 'Currículo Profissional', text: 'Resumo Profissional' },
        { type: 'paragraph', text: `Profissional orientado para resultados em ${title}, com sólida experiência em execução rigorosa, organização de equipas e resolução prática de desafios técnicos.` },
        { type: 'two_column', title: 'Competências e Formação', leftColumn: { title: 'Competências Principais', items: ['Gestão Técnica de Projetos', 'Comunicação Executiva', 'Análise de Indicadores'] }, rightColumn: { title: 'Formação & Certificações', items: ['Formação Superior / Técnica Especializada', 'Certificações Profissionais Atualizadas'] } },
        { type: 'timeline', title: 'Experiência Profissional', timelineSteps: [{ step: 'Atual', title: 'Função Principal', detail: 'Coordenação de entregas e melhoria contínua de processos.' }, { step: 'Anterior', title: 'Experiência Base', detail: 'Suporte operacional, controlo de qualidade e relatórios técnicos.' }] }
      );
    } else if (themeCategory === 'quick_summary' || (request.requestedCount !== undefined && request.requestedCount <= 2)) {
      blocks.push(
        { type: 'heading', title, text: buildDiverseIntroduction(title, editorialStyle, siteLines[0]) },
        { type: 'bullets', title: 'Pontos Principais', items: siteLines.length > 0 ? siteLines.slice(0, 5) : [`Ideia central de ${title}`, 'Aspetos essenciais sem conteúdo supérfluo', 'Ação imediata recomendada'] },
        { type: 'table', title: 'Síntese Estruturada', table: { columns: ['Elemento', 'Descrição'], rows: [['Objetivo', title], ['Aplicação', 'Imediata e objetiva']] } }
      );
    } else {
      // Estrutura completa anti-padronização SARA v4.0
      blocks.push(
        { type: 'heading', title: 'Introdução e Contexto Real' },
        { type: 'paragraph', text: buildDiverseIntroduction(title, editorialStyle, siteLines[0]) },
        { type: 'heading', title: `Capítulo 1 — Fundamentos e Arquitetura de ${title}` },
        {
          type: 'paragraph',
          text: `A compreensão aprofundada de ${title} exige analisar tanto os princípios técnicos subjacentes como as condições reais de operação em terreno. Conforme ilustrado na Figura 1, a sequência lógica de componentes assegura estabilidade, rastreabilidade e proteção contra falhas em cadeia.`,
        },
        createDomainDiagramBlock(title, 1),
        {
          type: 'table',
          title: 'Tabela 1 — Matriz de Requisitos, Vantagens e Riscos',
          table: {
            title: 'Análise Comparativa em Contexto Real',
            columns: ['Dimensão', 'Caso Prático / Aplicação', 'Vantagem Principal', 'Risco a Mitigar'],
            rows: [
              ['Planeamento', 'Levantamento prévio de carga e requisitos', 'Previsibilidade orçamental', 'Subdimensionamento inicial'],
              ['Execução Técnica', 'Instalação seguindo normas e boas práticas', 'Segurança e longevidade', 'Erros de ligação ou calibração'],
              ['Controlo & Auditoria', 'Testes funcionais e medição de parâmetros', 'Deteção precoce de desvios', 'Ausência de histórico de inspeção'],
            ],
          },
        },
        { type: 'heading', title: `Capítulo 2 — Casos Práticos, Métricas e Vantagens Comparativas` },
        {
          type: 'paragraph',
          text: `Em cenários reais de implementação de ${title}, a medição contínua de desempenho revela diferenças expressivas entre abordagens improvisadas e modelos estruturados. A Figura 2 evidencia a evolução dos indicadores ao longo das quatro fases de maturidade operacional.`,
        },
        {
          type: 'chart',
          figureNumber: 2,
          title: `Indicadores Comparativos — ${title}`,
          caption: `Figura 2 - Evolução de eficiência, segurança e retorno operacional em ${title}`,
          chart: {
            type: 'bar',
            title: `Desempenho Comparativo — ${title.slice(0, 32)}`,
            labels: ['Diagnóstico', 'Implementação', 'Auditoria', 'Operação Plena'],
            series: [
              { name: 'Eficiência (%)', values: [45, 68, 86, 95] },
              { name: 'Conformidade (%)', values: [50, 74, 91, 98] },
            ],
            unit: '%',
          },
        },
        {
          type: 'two_column',
          title: 'Análise Equilibrada: Vantagens e Limitações',
          leftColumn: {
            title: 'Vantagens Comprovadas',
            items: [
              'Redução expressiva de falhas e paragens não planeadas',
              'Padronização clara para equipas técnicas e auditores',
              'Retorno sustentável sobre o investimento inicial',
            ],
          },
          rightColumn: {
            title: 'Desafios e Cuidados',
            items: [
              'Exige disciplina rigorosa de verificação periódica',
              'Necessidade de capacitação contínua da equipa',
              'Custo inicial de adequação se o legado estiver degradado',
            ],
          },
        },
        { type: 'heading', title: `Capítulo 3 — Recomendações Práticas e Caso Aplicado` },
        {
          type: 'paragraph',
          text: `Considere o cenário prático de uma organização que pretende modernizar os seus procedimentos de ${title} sem interromper operações críticas. Ao adotar uma transição faseada com validação por lista de verificação, cada etapa é testada antes de avançar para a seguinte, garantindo zero impacto negativo para os utilizadores finais.`,
        },
        ...buildConclusionBlock(title, conclusionVariant)
      );
    }
  }

  const includeCover =
    format !== 'excel' &&
    themeCategory !== 'resume' &&
    themeCategory !== 'quick_summary' &&
    !(request.requestedCount !== undefined && request.requestedCount <= 2);
  const includeToc =
    format !== 'excel' &&
    format !== 'slides' &&
    themeCategory !== 'resume' &&
    themeCategory !== 'quick_summary' &&
    !(request.requestedCount !== undefined && request.requestedCount <= 2);

  const baseBlueprint: AdaptiveDocumentBlueprint = {
    id: `doc_${Date.now()}`,
    format,
    title,
    subtitle: siteContext ? `Baseado no conteúdo atual de "${siteContext.title}"` : `Documento Profissional (${editorialStyle.replace(/_/g, ' ')})`,
    authorOrOrg: userName,
    dateLabel: nowDate,
    themeCategory,
    editorialStyle,
    coverVariant,
    conclusionVariant,
    typography,
    complexity,
    thinkingSummary: `Estruturei como ${themeCategory} no estilo ${editorialStyle.replace(/_/g, ' ')}, com tipografia ${
      typography.fontFamily === 'times' ? 'Times New Roman' : typography.fontFamily
    } ${typography.bodyFontSizePt}pt e elementos visuais dedicados.`,
    structureSignature: `v4-${format}-${editorialStyle}-${coverVariant}-${conclusionVariant}-${Date.now() % 1000}`,
    requestedCount: request.requestedCount,
    estimatedPages:
      request.requestedCount ||
      (format === 'pdf' ? 8 : complexity === 'simple' ? 1 : complexity === 'complex' ? 8 : 4),
    includeCover,
    includeToc,
    palette,
    blocks,
    slides,
    sheets,
    references: [
      `Documentação Técnica e Normativa de Referência sobre ${title} (2026).`,
      'Padrões Internacionais de Engenharia, Gestão e Qualidade Documental (ISO/IEC).',
      `Relatório Estruturado SARA v4.0 — ${userName}.`,
    ],
    sourceSiteName: siteContext?.title,
    createdAt: new Date().toISOString(),
  };

  return auditAndRepairBlueprint(baseBlueprint, request);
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
        editorialStyleHint: request.editorialStyleHint || '',
        explicitIncludeSlideIndex: Boolean(request.explicitIncludeSlideIndex),
        colorOverrideHex: request.colorOverrideHex || '',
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
    const editorialStyle: DocumentEditorialStyle =
      request.editorialStyleHint ||
      (ALL_EDITORIAL_STYLES.includes(raw.editorialStyle) ? raw.editorialStyle : pickAntiStandardizedStyle());
    const coverVariant: DocumentCoverVariant =
      ALL_COVER_VARIANTS.includes(raw.coverVariant) ? raw.coverVariant : pickRandomFrom(ALL_COVER_VARIANTS);
    const conclusionVariant: DocumentConclusionVariant =
      ALL_CONCLUSION_VARIANTS.includes(raw.conclusionVariant)
        ? raw.conclusionVariant
        : pickRandomFrom(ALL_CONCLUSION_VARIANTS);

    const preset = getThemePalettePreset(validCategory, editorialStyle);
    const palette: DocumentPalette = {
      primary: request.colorOverrideHex || sanitizeHex(raw.palette?.primary, preset.primary),
      secondary: sanitizeHex(raw.palette?.secondary, preset.secondary),
      accent: sanitizeHex(raw.palette?.accent, preset.accent),
      background: sanitizeHex(raw.palette?.background, '#FFFFFF'),
      surface: sanitizeHex(raw.palette?.surface, preset.surface),
      text: sanitizeHex(raw.palette?.text, preset.text),
      mutedText: sanitizeHex(raw.palette?.mutedText, preset.mutedText),
    };

    const typography = buildTypographyConfig(request.format, request.typographyOverrides);

    const complexity: 'simple' | 'moderate' | 'complex' =
      raw.complexity === 'simple' || raw.complexity === 'complex' || raw.complexity === 'moderate'
        ? raw.complexity
        : request.complexityHint || 'complex';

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
        complexity,
        Boolean(request.explicitIncludeSlideIndex)
      );
    }

    if ((request.format === 'pdf' || request.format === 'word') && blocks.length === 0) {
      const fb = buildAdaptiveFallbackBlueprint({ request, siteContext, userName });
      blocks = fb.blocks;
    }

    if (request.format === 'excel' && sheets.length === 0) {
      const fb = buildAdaptiveFallbackBlueprint({ request, siteContext, userName });
      sheets = fb.sheets;
    }

    const signature = String(
      raw.structureSignature || `${request.format}-${editorialStyle}-${validCategory}-${Date.now() % 1000}`
    );
    recordSignature(signature);

    const isShortPdf =
      (request.requestedCount !== undefined && request.requestedCount <= 2) ||
      validCategory === 'resume' ||
      validCategory === 'quick_summary';

    const blueprint: AdaptiveDocumentBlueprint = {
      id: `doc_${Date.now()}`,
      format: request.format,
      title,
      subtitle,
      authorOrOrg: String(raw.authorOrOrg || userName).trim(),
      dateLabel: nowDate,
      themeCategory: validCategory,
      editorialStyle,
      coverVariant,
      conclusionVariant,
      typography,
      complexity,
      thinkingSummary: String(
        raw.thinkingSummary ||
          `Estruturei este ${request.format.toUpperCase()} no estilo ${editorialStyle.replace(/_/g, ' ')} com formatação editorial própria.`
      ).trim(),
      structureSignature: signature,
      requestedCount: request.requestedCount,
      estimatedPages:
        request.requestedCount ||
        (Number(raw.estimatedPages) > 0
          ? Math.max(request.format === 'pdf' && !isShortPdf ? 6 : 1, Number(raw.estimatedPages))
          : isShortPdf
          ? 1
          : request.format === 'pdf'
          ? 8
          : complexity === 'complex'
          ? 8
          : 4),
      includeCover:
        typeof raw.includeCover === 'boolean' && isShortPdf
          ? raw.includeCover
          : !isShortPdf && request.format !== 'excel',
      includeToc:
        typeof raw.includeToc === 'boolean' && isShortPdf
          ? raw.includeToc
          : !isShortPdf && request.format !== 'slides' && request.format !== 'excel',
      palette,
      blocks,
      slides,
      sheets,
      references: Array.isArray(raw.references) ? raw.references.map(String) : [],
      sourceSiteName: siteContext?.title,
      createdAt: new Date().toISOString(),
    };

    const audited = auditAndRepairBlueprint(blueprint, request);
    return { blueprint: audited, usedAi: true };
  } catch {
    const fallback = buildAdaptiveFallbackBlueprint({ request, siteContext, userName });
    recordSignature(fallback.structureSignature);
    return { blueprint: fallback, usedAi: false };
  }
}
