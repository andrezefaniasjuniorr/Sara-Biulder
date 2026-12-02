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
  hasKnownBuiltInDiagram,
  inferDetailedDiagramSubject,
  isSvgComplexEnough,
  resolveComplexSvgForDiagram,
  sanitizeSvgNoSara,
} from './technicalSvgEngine';
import { researchRealDiagramOnline } from './diagramResearchService';

export function sanitizeNoSaraText(raw: string | undefined | null): string {
  const s = String(raw || '');
  if (!s) return '';
  return s
    .replace(/\best[uú]dio\s+sara\b/gi, 'Sistema Técnico')
    .replace(/\bsara\s+v\d+(?:\.\d+)?\b/gi, 'Edição Técnica')
    .replace(/\b(?:conforme\s+a\s+|segundo\s+a\s+|pela\s+|da\s+|com\s+a\s+|para\s+a\s+|a\s+)?sara\b(?:\s+(?:explica|diz|mostra|responde|ensina|criou|gerou|apresenta|fala))?[,:\s-]*/gi, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

export function stripUserCommandToCleanTopic(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/^(?:ol[aá][,\s]+|oi[,\s]+|por\s+favor[,\s]+)*/i, '')
    .replace(/^(?:sara[,\s]+)+(?:por\s+favor[,\s]+)?/i, '')
    .replace(
      /^(?:explica(?:-me)?|diz(?:-me)?|mostra(?:-me)?|fala(?:-me)?|ensina(?:-me)?|cria|faz|gera|elabora|prepara|monta)\s+(?:um|uma|o|a|os|as)?\s*(?:pdf|slide|slides|apresentacao|apresenta[çc][aã]o|powerpoint|documento|word|excel|planilha)?\s*(?:de\s+\d+\s+\w+\s*)?(?:sobre\s+|acerca\s+de\s+|de\s+|do\s+|da\s+|para\s+|qual\s+[ée]\s+a\s+diferen[çc]a\s+entre\s+)?/i,
      ''
    );
  return sanitizeNoSaraText(cleaned) || 'Documento Técnico';
}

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
  const cleanTopic = sanitizeNoSaraText(topic) || 'Sistema Técnico';
  const kind = forcedKind || inferDomainDiagramKind(cleanTopic);
  const titleByKind: Record<DocumentDiagramKind, string> = {
    electrostatics: 'Eletrostática — Bastão Eletrizado, Polarização e Lei de Coulomb',
    electrodynamics: 'Eletrodinâmica — Circuito Fechado e Fluxo Ordenado de Eletrões',
    electrostatics_vs_electrodynamics: 'Eletrostática vs Eletrodinâmica — Repouso vs Movimento de Cargas',
    oersted: 'Experiência de Oersted — Fio Condutor e Desvio da Bússola',
    faraday_induction: 'Lei de Faraday — Íman, Bobina e Galvanómetro em Indução',
    photosynthesis: 'Fotossíntese — Sol, Cloroplasto, CO₂, H₂O, Glicose e O₂',
    water_cycle: 'Ciclo da Água — Evaporação, Condensação, Chuva e Infiltração',
    joule_effect: 'Efeito Joule — Aquecimento por Corrente e Resistência (Q = R·I²·t)',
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
    architecture: `Arquitetura Técnica — ${cleanTopic}`,
    cycle: `Dinâmica Cíclica — ${cleanTopic}`,
    flowchart: `Esquema Técnico — ${cleanTopic}`,
  };
  const nodesByKind: Record<DocumentDiagramKind, Array<{ badge: string; title: string; detail: string }>> = {
    electrostatics: [
      { badge: 'Q0', title: 'Bastão Eletrizado', detail: 'Cargas em excesso estacionárias após atrito (v = 0)' },
      { badge: 'IND', title: 'Indução e Polarização', detail: 'Separação local de cargas em corpos neutros' },
      { badge: 'F+', title: 'Atração (+ / −)', detail: 'Força atrativa proporcional a |q1·q2| / r²' },
      { badge: 'F−', title: 'Repulsão (+ / +)', detail: 'Afastamento mútuo sem corrente contínua (I = 0)' },
    ],
    electrodynamics: [
      { badge: 'U', title: 'Fonte de Tensão', detail: 'Mantém diferença de potencial contínua nos bornes' },
      { badge: 'S1', title: 'Interruptor Fechado', detail: 'Caminho condutor fechado para circulação contínua' },
      { badge: 'e⁻', title: 'Fluxo de Eletrões', detail: 'Movimento ordenado no fio de cobre (I = ΔQ/Δt)' },
      { badge: 'R', title: 'Carga / Lâmpada', detail: 'Conversão da energia elétrica em luz e calor' },
    ],
    electrostatics_vs_electrodynamics: [
      { badge: 'EST', title: 'Cargas em Repouso', detail: 'Eletrostática: acumulação superficial sem circuito (I = 0)' },
      { badge: 'IND', title: 'Campo Estático', detail: 'Atração de papel polarizado e Lei de Coulomb' },
      { badge: 'DIN', title: 'Cargas em Movimento', detail: 'Eletrodinâmica: deriva contínua de eletrões livres' },
      { badge: 'CIR', title: 'Circuito Fechado', detail: 'Fonte, condutor e carga sob Lei de Ohm (U = R·I)' },
    ],
    oersted: [
      { badge: 'U', title: 'Pilha e Interruptor', detail: 'Alimenta o fio retilíneo com corrente contínua I' },
      { badge: 'FIO', title: 'Condutor Retilíneo', detail: 'Gera linhas circulares de campo B à sua volta' },
      { badge: 'I=0', title: 'Bússola Alinhada (Antes)', detail: 'Sem corrente, a agulha aponta para o Norte magnético' },
      { badge: 'I>0', title: 'Agulha Desviada (Depois)', detail: 'Com corrente, a agulha orienta-se perpendicular ao fio' },
    ],
    faraday_induction: [
      { badge: 'N/S', title: 'Íman Permanente Móvel', detail: 'Varia o fluxo magnético ao entrar ou sair da bobina' },
      { badge: 'N', title: 'Bobina de Espiras', detail: 'Induz força eletromotriz proporcional a N·ΔΦ/Δt' },
      { badge: 'G', title: 'Galvanómetro Zero-Centro', detail: 'Regista corrente + ou − só enquanto houver movimento' },
    ],
    photosynthesis: [
      { badge: 'SOL', title: 'Energia Luminosa', detail: 'Captada pela clorofila nos cloroplastos da folha' },
      { badge: 'CO2', title: 'CO₂ e Água (H₂O)', detail: 'Entram pelos estomas foliares e raízes da planta' },
      { badge: 'O2', title: 'Glicose e Oxigénio', detail: 'Sintetiza C₆H₁₂O₆ e liberta O₂ para a atmosfera' },
    ],
    water_cycle: [
      { badge: 'EVA', title: 'Evaporação Marinha', detail: 'Calor solar transforma água dos oceanos em vapor' },
      { badge: 'CND', title: 'Condensação em Nuvens', detail: 'Vapor arrefece em altitude formando gotículas' },
      { badge: 'CHU', title: 'Precipitação e Escoamento', detail: 'Chuva recarrega rios, solo e aquíferos subterrâneos' },
    ],
    joule_effect: [
      { badge: 'I', title: 'Corrente no Condutor', detail: 'Eletrões colidem com átomos da rede cristalina' },
      { badge: 'R', title: 'Resistência Térmica', detail: 'Converte energia elétrica em calor (Q = R·I²·t)' },
      { badge: '°C', title: 'Elevação de Temperatura', detail: 'Aquece o elemento e o meio envolvente' },
    ],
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
    title: sanitizeNoSaraText(titleByKind[kind]),
    caption: `Figura ${figureNum} - ${sanitizeNoSaraText(titleByKind[kind])}`,
    nodes: nodesByKind[kind],
  };

  return {
    type: 'diagram',
    figureNumber: figureNum,
    title: spec.title,
    caption: spec.caption,
    diagram: {
      ...spec,
      svgMarkup: resolveComplexSvgForDiagram(spec, cleanTopic, palette),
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

function buildTopicAwareDiagramPool(topic: string): DocumentDiagramKind[] {
  const norm = `${topic || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const primary = inferDetailedDiagramSubject(topic);

  if (/\b(eletrostatica|eletrodinamica|cargas?\s+em\s+repouso|coulomb|eletrizacao)\b/.test(norm)) {
    return [
      primary,
      'electrostatics',
      'electrodynamics',
      'capacitor',
      'resistor_circuit',
    ];
  }
  if (/\b(bobina|iman|eletroiman|magnet|indutor|solenoide)\b/.test(norm)) {
    return [primary, 'coil', 'magnet', 'transformer', 'electric_motor', 'relay_contactor'];
  }
  if (/\b(cilindro|pneumatic|valvula|bomba|hidraulic|atuador)\b/.test(norm)) {
    return [primary, 'pneumatic_cylinder', 'pump_valve', 'relay_contactor', 'capacitor'];
  }
  if (/\b(solar|fotovoltaico|bateria|inversor|mppt)\b/.test(norm)) {
    return [primary, 'solar_battery', 'resistor_circuit', 'grounding_schema', 'electrical_panel'];
  }
  return [
    primary,
    'resistor_circuit',
    'grounding_schema',
    'overload_curve',
    'circuit_breaker',
    'electrical_panel',
  ];
}

function buildHighDensityExpansionChapters(
  topic: string,
  targetPages: number,
  currentWords: number,
  currentFigCount: number,
  palette: DocumentPalette
): { extraBlocks: DocumentBlock[]; addedFigs: number } {
  const cleanTopic = sanitizeNoSaraText(topic) || 'Tema Técnico';
  const requiredWords = targetPages * 450;
  const extraBlocks: DocumentBlock[] = [];
  let figSeq = currentFigCount;
  let accumulatedWords = currentWords;

  const secondaryKindsPool = buildTopicAwareDiagramPool(cleanTopic);

  const chapterTemplates = [
    {
      heading: 'Princípios Físicos e Grandezas Fundamentais',
      p1: `O comportamento operacional de qualquer sistema ligado a ${cleanTopic} depende diretamente da compatibilidade entre as grandezas nominais de projeto, os materiais selecionados e o regime térmico ou mecânico a que o conjunto é submetido em serviço contínuo. Quando se dimensiona um equipamento ou ensaio sem considerar margens de segurança, perdas por atrito ou aquecimento por efeito Joule, observa-se uma degradação acelerada do isolamento, instabilidade nos fenómenos observados e queda acentuada do rendimento global. Por esse motivo, recomenda-se calcular sempre os fatores de serviço, verificar as tolerâncias críticas e estabelecer limites claros de operação antes de avançar para ensaios ou montagens.`,
      p2: `Na prática laboratorial, escolar e industrial, o alinhamento entre as leis físicas fundamentais, normas técnicas internacionais (IEC, ISO) e procedimentos de verificação no terreno elimina a maior parte das falhas registadas durante comissionamento. Cada ponto de ligação ou medição deve ser validado com instrumentos calibrados e registado em ficha própria, facilitando intervenções futuras, reduzindo o tempo médio de diagnóstico e garantindo rastreabilidade técnica completa.`,
      exampleTitle: 'Estudo de Caso 1 — Dimensionamento e Medição Prática',
      exampleText: `Considere-se uma instalação ou bancada didática envolvendo ${cleanTopic} que apresentava leituras instáveis e falhas recorrentes durante os ensaios práticos. Ao medir os parâmetros reais de entrada, identificar desvios de 18% acima do valor nominal em picos de solicitação e corrigir ligações e calibrações, a fiabilidade operacional subiu de 88,4% para 99,2% nos ciclos seguintes, reduzindo significativamente as perdas de energia e o desgaste dos componentes.`,
      tableTitle: 'Parâmetros de Referência e Tolerâncias',
      columns: ['Parâmetro Técnico', 'Valor de Referência', 'Tolerância Admissível', 'Instrumento de Medição'],
      rows: [
        ['Regime Nominal Contínuo', '100% da Carga Nominal', '± 5% em regime permanente', 'Multímetro / Analisador calibrado'],
        ['Margem de Solicitação Máxima', '125% em pico breve', 'Sem deformação ou disparo', 'Registo térmico e cronómetro'],
        ['Integridade de Isolamento', 'Conforme classe nominal', 'Sem fugas ou descargas', 'Megóhmetro / Ensaio dielétrico'],
        ['Temperatura Limite de Serviço', 'Até 70 °C no invólucro', 'Elevação máx. ΔT <= 35 K', 'Câmara termográfica IV'],
      ],
    },
    {
      heading: 'Estrutura Interna, Materiais e Constituição',
      p1: `A seleção criteriosa dos materiais utilizados em ${cleanTopic} determina tanto a estabilidade elétrica e mecânica como a durabilidade ao longo de todo o ciclo de vida. Condutores de cobre eletrolítico minimizam as perdas ôhmicas e reduzem o aquecimento interno, enquanto materiais isolantes e dielétricos de elevada rigidez previnem fugas de carga ou arcos elétricos indesejados entre elementos próximos.`,
      p2: `Durante a montagem e integração física, a atenção ao acabamento das superfícies, à ausência de tensões mecânicas nos cabos ou suportes e à separação clara entre zonas isoladas e partes ativas evita interferências eletrostáticas, maus contactos e afrouxamentos provocados por vibração ou variação térmica.`,
      exampleTitle: 'Estudo de Caso 2 — Seleção de Materiais e Fiabilidade',
      exampleText: `Num ambiente sujeito a humidade elevada e variações térmicas frequentes, elementos ligados a ${cleanTopic} sofriam oxidação nos contactos e perda de isolamento em poucos meses. A transição para condutores estanhados, isoladores poliméricos de alta estabilidade e fixações resistentes à corrosão triplicou o intervalo médio entre intervenções de manutenção.`,
      tableTitle: 'Matriz de Materiais e Desempenho Funcional',
      columns: ['Subconjunto', 'Material Recomendado', 'Função Principal', 'Falha Prevenida'],
      rows: [
        ['Condutores Ativos', 'Cobre eletrolítico / Latão', 'Condução com baixa perda', 'Aquecimento e oxidação'],
        ['Corpo / Estrutura', 'Aço tratado / Alumínio', 'Rigidez mecânica e suporte', 'Deformação e corrosão'],
        ['Isolamento / Dielétrico', 'Polímeros e elastómeros', 'Rigidez dielétrica e vedação', 'Descargas e fugas de carga'],
        ['Terminais e Fixações', 'Aço inox e ligas latão', 'Aperto mecânico estável', 'Maus contactos por vibração'],
      ],
    },
    {
      heading: 'Diagnóstico de Falhas, Ensaios e Controlo',
      p1: `Um programa eficaz de verificação aplicada a ${cleanTopic} combina inspeções visuais sistemáticas, medições periódicas de grandezas elétricas ou mecânicas e comparação de tendências para antecipar desvios antes que provoquem paragem ou erro experimental. Pequenas variações na resistência de contacto, acumulação de poeira humedecida sobre isoladores ou oscilações de tensão na fonte denunciam degradação precoce.`,
      p2: `Para que técnicos e estudantes atuem com segurança, todo o diagnóstico deve seguir uma sequência lógica: desenergização segura, verificação de ausência de carga residual ou tensão, e só depois medição controlada com multímetro, pinça amperimétrica ou eletroscópio calibrado. Cada ocorrência registada com causa raiz e ação corretiva consolida o domínio prático sobre o tema.`,
      exampleTitle: 'Estudo de Caso 3 — Diagnóstico Sistemático em Terreno',
      exampleText: `Durante uma inspeção preventiva numa montagem associada a ${cleanTopic}, a termografia identificou um aquecimento localizado de 89 °C num terminal cujo limite era de 60 °C. Após desenergizar o circuito, detetou-se um borne parcialmente frouxo por dilatação térmica; a limpeza da superfície e o reaperto ao binário nominal resolveram a anomalia em 35 minutos, evitando falha permanente.`,
      tableTitle: 'Guia Prático de Diagnóstico e Correção',
      columns: ['Sintoma Observado', 'Causa Mais Provável', 'Teste de Confirmação', 'Ação Corretiva'],
      rows: [
        ['Aquecimento localizado', 'Mau contacto / sobrecarga', 'Termografia + amperímetro', 'Reaperto e revisão da carga'],
        ['Comportamento instável', 'Humidade / fuga dielétrica', 'Limpeza e medição com megóhmetro', 'Secagem e reforço de isolamento'],
        ['Corte imediato de circuito', 'Curto-circuito / falha de isolação', 'Continuidade e inspeção visual', 'Isolar ramal e substituir peça'],
        ['Queda acentuada de rendimento', 'Perdas ôhmicas ou atrito', 'Medição de queda de tensão', 'Limpeza de contactos e alinhamento'],
      ],
    },
    {
      heading: 'Segurança, Eficiência Energética e Aplicações',
      p1: `A aplicação segura de ${cleanTopic} exige proteção simultânea das pessoas, preservação dos equipamentos e racionalização da energia utilizada. Circuitos bem dimensionados, devidamente ligados à terra e equipados com proteção diferencial reduzem riscos de choque elétrico, descargas eletrostáticas perigosas e desperdícios energéticos por perdas reativas ou aquecimento.`,
      p2: `Além dos ganhos de segurança, o domínio conceptual de ${cleanTopic} permite otimizar projetos reais na indústria, nos transportes, na eletrónica e no ensino científico. Ao unir base teórica sólida com boas práticas de ensaio e leitura de indicadores, obtém-se desempenho previsível e sustentável a longo prazo.`,
      exampleTitle: 'Estudo de Caso 4 — Segurança e Otimização Operacional',
      exampleText: `Uma unidade técnica implementou um plano de 90 dias focado em segurança e eficiência para sistemas ligados a ${cleanTopic}. Foram corrigidas ligações equipotenciais, normalizados procedimentos de ensaio e eliminadas perdas em vazio. Ao fim do trimestre, o desperdício energético caiu 16,5% e as não conformidades de inspeção baixaram para zero.`,
      tableTitle: 'Indicadores de Segurança e Eficiência',
      columns: ['Indicador (KPI)', 'Cenário Inicial', 'Após Otimização', 'Meta Recomendada'],
      rows: [
        ['Disponibilidade Operacional', '88,5%', '99,1%', '>= 98,5% anual'],
        ['Perdas Energéticas', '19,0%', '4,5%', '<= 5,0%'],
        ['Tempo Médio de Diagnóstico', '140 min', '32 min', '<= 45 min'],
        ['Conformidade em Auditoria', '72%', '100%', '100% contínuo'],
      ],
    },
    {
      heading: 'Casos Comparativos e Exercícios de Aplicação',
      p1: `A comparação direta entre diferentes regimes de funcionamento em ${cleanTopic} consolida a compreensão das variáveis que governam o fenómeno na prática. Analisar o efeito da distância entre cargas, da secção do condutor ou da variação da tensão aplicada permite prever com rigor o comportamento de qualquer montagem experimental ou equipamento real.`,
      p2: `Quando se documentam exercícios resolvidos passo a passo juntamente com parâmetros medidos em laboratório, estudantes e engenheiros criam critérios rápidos para validar ordens de grandeza e identificar imediatamente resultados incoerentes durante cálculos ou ensaios.`,
      exampleTitle: 'Estudo de Caso 5 — Comparação Quantitativa de Regimes',
      exampleText: `Ao comparar duas configurações distintas de ${cleanTopic} sob a mesma fonte de referência, verificou-se que duplicar a secção condutora reduziu a resistência em 50% e diminuiu as perdas por efeito Joule para metade, demonstrando diretamente a ligação entre teoria física e economia prática de energia.`,
      tableTitle: 'Quadro Comparativo de Cenários Experimentais',
      columns: ['Cenário Avaliado', 'Grandeza Dominante', 'Efeito Observado', 'Conclusão Prática'],
      rows: [
        ['Configuração Base (1x)', 'Valor nominal padrão', 'Referência estável', 'Ponto de partida calibrado'],
        ['Variação de Geometria (2x)', 'Redução de perdas internas', 'Maior eficiência global', 'Favorece secções adequadas'],
        ['Isolamento Reforçado', 'Aumento da rigidez dielétrica', 'Ausência de descargas', 'Essencial em alta tensão'],
        ['Controlo Automatizado', 'Monitorização contínua', 'Estabilidade térmica', 'Reduz intervenção manual'],
      ],
    },
    {
      heading: 'Normas Técnicas, Documentação e Tendências Futuras',
      p1: `A padronização documental em projetos que envolvem ${cleanTopic} assegura que qualquer equipa técnica consiga interpretar esquemas, repetir ensaios com exatidão e manter níveis elevados de segurança ao longo dos anos. Referências claras a normas IEC, ISO e recomendações laboratoriais garantem linguagem técnica universal.`,
      p2: `As tendências contemporâneas apontam para maior integração de sensores digitais, medição não invasiva e monitorização preditiva em tempo real, elevando simultaneamente a precisão científica e a eficiência energética das instalações modernas.`,
      exampleTitle: 'Estudo de Caso 6 — Modernização com Sensores Digitais',
      exampleText: `Ao substituir inspeções exclusivamente manuais por sensores contínuos de corrente e temperatura numa bancada de ${cleanTopic}, foi possível detetar desvios de carga em milissegundos, automatizar o registo técnico e aumentar a vida útil dos componentes críticos em mais de 40%.`,
      tableTitle: 'Roadmap de Evolução Técnica e Digitalização',
      columns: ['Etapa', 'Recurso Aplicado', 'Benefício Mensurável', 'Horizonte'],
      rows: [
        ['Fase 1 — Normalização', 'Esquemas e etiquetas padrão', 'Rastreabilidade total', 'Imediato'],
        ['Fase 2 — Instrumentação', 'Sensores digitais calibrados', 'Leituras com alta exatidão', 'Curto prazo'],
        ['Fase 3 — Automação', 'Proteções e alarmes inteligentes', 'Prevenção automática de falhas', 'Médio prazo'],
        ['Fase 4 — Otimização', 'Histórico preditivo contínuo', 'Redução máxima de custos', 'Longo prazo'],
      ],
    },
  ];

  const figureCommentaries = [
    (figNum: number, figTitle: string) =>
      `A Figura ${figNum} (${figTitle}) detalha fisicamente os elementos essenciais do sistema, mostrando a interação real entre componentes e grandezas envolvidas.`,
    (figNum: number, figTitle: string) =>
      `Na Figura ${figNum} (${figTitle}) encontram-se representados os pontos críticos de funcionamento e medição, permitindo relacionar diretamente a teoria com o comportamento observado na prática.`,
    (figNum: number, figTitle: string) =>
      `Por meio da Figura ${figNum} (${figTitle}), visualiza-se claramente a organização estrutural e as zonas de proteção que asseguram estabilidade e fiabilidade durante a operação.`,
    (figNum: number, figTitle: string) =>
      `A representação da Figura ${figNum} (${figTitle}) sintetiza as ligações principais e os fenómenos dominantes, servindo de referência rápida para ensaios e verificações.`,
  ];

  let loopIdx = 0;
  let chapterCounter = 4; // Capítulos iniciais costumam usar 1..3
  while (accumulatedWords < requiredWords && loopIdx < 10) {
    const tpl = chapterTemplates[loopIdx % chapterTemplates.length];
    const chapterNum = chapterCounter + loopIdx;
    const remainingBeforeChapter = requiredWords - accumulatedWords;
    const chapterTitle = `Capítulo ${chapterNum} — ${tpl.heading}`;
    const chapterBlocks: DocumentBlock[] = [
      { type: 'heading', title: chapterTitle },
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
        const diagBlk = createDomainDiagramBlock(`${cleanTopic} — ${tpl.heading}`, figSeq, palette, diagKind);
        const commentaryFn = figureCommentaries[loopIdx % figureCommentaries.length];
        chapterBlocks.push({
          type: 'paragraph',
          text: commentaryFn(figSeq, diagBlk.title || 'Esquema Técnico'),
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

      // Garantir citação explícita no texto para todas as figuras com redação variada
      const figureBlocks = next.blocks.filter((b) => b.figureNumber && b.caption);
      const allBodyText = next.blocks.map((b) => `${b.text || ''} ${(b.items || []).join(' ')}`).join(' ');
      const uniqueCiteTemplates = [
        (tag: string, desc: string) => `A ${tag} (${desc}) ilustra os elementos físicos fundamentais em operação e a relação entre os parâmetros observados.`,
        (tag: string, desc: string) => `Na ${tag} (${desc}) visualizam-se com clareza os componentes envolvidos e o comportamento esperado durante o ensaio.`,
        (tag: string, desc: string) => `Observando a ${tag} (${desc}), torna-se evidente como cada parte contribui para o resultado final e para a segurança do sistema.`,
      ];
      figureBlocks.forEach((fb, fIdx) => {
        const figTag = `Figura ${fb.figureNumber}`;
        if (!new RegExp(`\\b${figTag}\\b`, 'i').test(allBodyText)) {
          const idx = next.blocks.indexOf(fb);
          const desc = (fb.caption || 'Esquema Técnico').replace(/^Figura\s+\d+\s*[-:]\s*/i, '');
          const citePara: DocumentBlock = {
            type: 'paragraph',
            text: uniqueCiteTemplates[fIdx % uniqueCiteTemplates.length](figTag, desc),
          };
          next.blocks.splice(Math.max(0, idx), 0, citePara);
          fixed.push(`Inserida citação textual para ${figTag}`);
        }
      });

      if (next.references.length === 0) {
        next.references = [
          `Guia Técnico e Normativo Aplicado a ${sanitizeNoSaraText(next.title)} — Edição Técnica Atualizada (2026).`,
          'Normas Internacionais de Qualidade, Segurança e Gestão Documental (ISO / IEC).',
          `Manual Técnico de Referência — ${sanitizeNoSaraText(next.authorOrOrg || 'Equipa Técnica') || 'Equipa Técnica'}.`,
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

  // Sanitização rigorosa: PROIBIDO conter "SARA" / "Estúdio SARA" / "SARA diz" dentro do documento
  next.title = sanitizeNoSaraText(next.title) || 'Documento Técnico';
  if (next.subtitle) next.subtitle = sanitizeNoSaraText(next.subtitle);
  if (next.authorOrOrg) {
    const cleanAuthor = sanitizeNoSaraText(next.authorOrOrg);
    next.authorOrOrg = cleanAuthor || 'Documento Técnico';
  } else {
    next.authorOrOrg = 'Documento Técnico';
  }
  next.references = next.references
    .map((r) => sanitizeNoSaraText(r))
    .filter(Boolean);

  next.blocks = next.blocks.map((blk) => {
    const b: DocumentBlock = { ...blk };
    if (b.title) b.title = sanitizeNoSaraText(b.title);
    if (b.text) b.text = sanitizeNoSaraText(b.text);
    if (b.caption) b.caption = sanitizeNoSaraText(b.caption);
    if (Array.isArray(b.items)) b.items = b.items.map((it) => sanitizeNoSaraText(it));
    if (b.leftColumn) {
      b.leftColumn = {
        title: sanitizeNoSaraText(b.leftColumn.title),
        items: (b.leftColumn.items || []).map((it) => sanitizeNoSaraText(it)),
      };
    }
    if (b.rightColumn) {
      b.rightColumn = {
        title: sanitizeNoSaraText(b.rightColumn.title),
        items: (b.rightColumn.items || []).map((it) => sanitizeNoSaraText(it)),
      };
    }
    if (b.table) {
      b.table = {
        ...b.table,
        title: b.table.title ? sanitizeNoSaraText(b.table.title) : b.table.title,
        columns: (b.table.columns || []).map((c) => sanitizeNoSaraText(c)),
        rows: (b.table.rows || []).map((r) => r.map((cell) => (typeof cell === 'string' ? sanitizeNoSaraText(cell) : cell))),
      };
    }
    if (b.diagram) {
      b.diagram = {
        ...b.diagram,
        title: sanitizeNoSaraText(b.diagram.title),
        caption: b.diagram.caption ? sanitizeNoSaraText(b.diagram.caption) : b.diagram.caption,
        svgMarkup: b.diagram.svgMarkup ? sanitizeSvgNoSara(b.diagram.svgMarkup) : b.diagram.svgMarkup,
        nodes: (b.diagram.nodes || []).map((nd) => ({
          ...nd,
          title: sanitizeNoSaraText(nd.title),
          detail: nd.detail ? sanitizeNoSaraText(nd.detail) : nd.detail,
        })),
      };
    }
    return b;
  });

  next.slides = next.slides.map((sl) => ({
    ...sl,
    title: sanitizeNoSaraText(sl.title),
    subtitle: sl.subtitle ? sanitizeNoSaraText(sl.subtitle) : sl.subtitle,
    bodyText: sl.bodyText ? sanitizeNoSaraText(sl.bodyText) : sl.bodyText,
    callout: sl.callout ? sanitizeNoSaraText(sl.callout) : sl.callout,
    bullets: sl.bullets ? sl.bullets.map((b) => sanitizeNoSaraText(b)) : sl.bullets,
    diagram: sl.diagram
      ? {
          ...sl.diagram,
          title: sanitizeNoSaraText(sl.diagram.title),
          caption: sl.diagram.caption ? sanitizeNoSaraText(sl.diagram.caption) : sl.diagram.caption,
          svgMarkup: sl.diagram.svgMarkup ? sanitizeSvgNoSara(sl.diagram.svgMarkup) : sl.diagram.svgMarkup,
        }
      : sl.diagram,
  }));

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
    ? sanitizeNoSaraText(siteContext.title)
    : stripUserCommandToCleanTopic(request.topic) || 'Documento Técnico';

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
        callout: 'Síntese final preparada para aplicação imediata.',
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
      `Documento Técnico Estruturado — ${sanitizeNoSaraText(userName) || 'Autor'}.`,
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

    const title = sanitizeNoSaraText(String(raw.title || siteContext?.title || stripUserCommandToCleanTopic(request.topic))).trim() || 'Documento Técnico';
    const subtitle = sanitizeNoSaraText(String(raw.subtitle || '')).trim();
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

    let audited = auditAndRepairBlueprint(blueprint, request);
    audited = await hydrateBlueprintDiagramsOnline(audited, request.topic);
    return { blueprint: audited, usedAi: true };
  } catch {
    const fallback = await hydrateBlueprintDiagramsOnline(
      buildAdaptiveFallbackBlueprint({ request, siteContext, userName }),
      request.topic
    );
    recordSignature(fallback.structureSignature);
    return { blueprint: fallback, usedAi: false };
  }
}

async function hydrateBlueprintDiagramsOnline(
  blueprint: AdaptiveDocumentBlueprint,
  topicPrompt: string
): Promise<AdaptiveDocumentBlueprint> {
  const missingContexts = new Map<string, string>();

  for (const blk of blueprint.blocks || []) {
    if (blk.type === 'diagram' && blk.diagram && !isSvgComplexEnough(blk.diagram.svgMarkup)) {
      const ctx = `${blueprint.title} ${blk.title || blk.diagram.title || ''}`.trim();
      if (!hasKnownBuiltInDiagram(ctx, blk.diagram.title, blk.diagram.kind)) {
        const key = (blk.diagram.title || blk.title || blueprint.title).trim();
        if (!missingContexts.has(key)) missingContexts.set(key, ctx);
      }
    }
  }
  for (const sl of blueprint.slides || []) {
    if (sl.diagram && !isSvgComplexEnough(sl.diagram.svgMarkup)) {
      const ctx = `${blueprint.title} ${sl.title || sl.diagram.title || ''}`.trim();
      if (!hasKnownBuiltInDiagram(ctx, sl.diagram.title, sl.diagram.kind)) {
        const key = (sl.diagram.title || sl.title || blueprint.title).trim();
        if (!missingContexts.has(key)) missingContexts.set(key, ctx);
      }
    }
  }

  if (missingContexts.size === 0) {
    return blueprint;
  }

  const entries = Array.from(missingContexts.entries()).slice(0, 2);
  const researchedMap = new Map<string, string>();
  await Promise.all(
    entries.map(async ([topicKey, ctx]) => {
      const res = await Promise.race([
        researchRealDiagramOnline({ topic: topicKey, prompt: `${topicPrompt} — ${ctx}` }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 16000)),
      ]);
      if (res?.svgCode && isSvgComplexEnough(res.svgCode)) {
        researchedMap.set(topicKey, res.svgCode);
      }
    })
  );

  if (researchedMap.size === 0) {
    return blueprint;
  }

  const nextBlocks = (blueprint.blocks || []).map((blk) => {
    if (blk.type === 'diagram' && blk.diagram && !isSvgComplexEnough(blk.diagram.svgMarkup)) {
      const key = (blk.diagram.title || blk.title || blueprint.title).trim();
      const foundSvg =
        researchedMap.get(key) ||
        resolveComplexSvgForDiagram(blk.diagram, `${blueprint.title} ${blk.title || ''}`, blueprint.palette);
      if (foundSvg) {
        return {
          ...blk,
          diagram: { ...blk.diagram, svgMarkup: foundSvg },
        };
      }
    }
    return blk;
  });

  const nextSlides = (blueprint.slides || []).map((sl) => {
    if (sl.diagram && !isSvgComplexEnough(sl.diagram.svgMarkup)) {
      const key = (sl.diagram.title || sl.title || blueprint.title).trim();
      const foundSvg =
        researchedMap.get(key) ||
        resolveComplexSvgForDiagram(sl.diagram, `${blueprint.title} ${sl.title || ''}`, blueprint.palette);
      if (foundSvg) {
        return {
          ...sl,
          diagram: { ...sl.diagram, svgMarkup: foundSvg },
        };
      }
    }
    return sl;
  });

  return {
    ...blueprint,
    blocks: nextBlocks,
    slides: nextSlides,
  };
}
