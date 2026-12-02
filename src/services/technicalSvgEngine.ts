import type { DocumentDiagramKind, DocumentDiagramSpec, DocumentPalette } from '../types/builder';

const DEFAULT_PALETTE: DocumentPalette = {
  primary: '#1D4ED8',
  secondary: '#0F172A',
  accent: '#0284C7',
  background: '#FFFFFF',
  surface: '#F8FAFC',
  text: '#0F172A',
  mutedText: '#475569',
};

function escXml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function sanitizeSvgNoSara(raw: string): string {
  return String(raw || '')
    .replace(/\best[uú]dio\s+sara\b/gi, 'Sistema Técnico')
    .replace(/\bsara\s+v\d+(?:\.\d+)?\b/gi, 'Edição Técnica')
    .replace(/\b(?:a\s+|da\s+|pela\s+|com\s+a\s+|para\s+a\s+)?sara\b(?:\s+(?:explica|diz|mostra|criou|gerou|apresenta))?/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

const BANNED_TEMPLATE_MARKERS = [
  'entrada & análise',
  'entrada & analise',
  'levantamento de parâmetros',
  'levantamento de parametros',
  'aplicação técnica controlada',
  'aplicacao tecnica controlada',
  'inspeção de conformidade',
  'inspecao de conformidade',
  'operação validada',
  'operacao validada',
  'arquitetura modular e fluxo operacional',
  'diagnóstico inicial',
  'diagnostico inicial',
  'estruturação técnica',
  'estruturacao tecnica',
  'execução validada',
  'execucao validada',
  'saida util',
  'carga / medicao',
  'nucleo funcional',
  '01 entrada',
  '02 processamento',
  '03 controlo',
  '04 entrega',
  'fonte / excitacao',
  'fonte / excitação',
  'meio / elemento ativo',
  'controlo / protecao',
  'controlo / proteção',
  'efeito / aplicacao',
  'efeito / aplicação',
  'origem da grandeza',
  'interacao principal, campo',
  'interação principal, campo',
  'regulacao de limites',
  'regulação de limites',
  'trabalho util mensuravel',
  'trabalho útil mensurável',
  'subconjunto dedicado',
];

export function hasTruncatedSvgText(svg: string | undefined | null): boolean {
  if (!svg || typeof svg !== 'string') return false;
  const textMatches = svg.match(/<text\b[^>]*>([\s\S]*?)<\/text>/gi) || [];
  return textMatches.some((node) => {
    const plain = node.replace(/<[^>]+>/g, '').trim();
    return /\.\.\.$|…$/.test(plain);
  });
}

export function containsBannedFourBoxTemplate(svgOrText: string | undefined | null): boolean {
  const withoutComments = String(svgOrText || '').replace(/<!--[\s\S]*?-->/g, ' ');
  const norm = withoutComments
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (BANNED_TEMPLATE_MARKERS.some((marker) => {
    const mNorm = marker.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return norm.includes(mNorm);
  })) {
    return true;
  }
  // Rejeita fluxogramas genéricos "ENTRADA -> PROCESSAMENTO -> SAÍDA" / "ENTRADA -> ... -> SAÍDA"
  if (
    (/\bentrada\b/.test(norm) && /\bprocessamento\b/.test(norm)) ||
    />\s*entrada\s*</.test(norm) ||
    />\s*saida\s*</.test(norm) ||
    /\bentrada\s*[-=]*>\s*.*\bsaida\b/.test(norm)
  ) {
    return true;
  }
  return false;
}

const researchedSvgCache = new Map<string, string>();

function normalizeSvgTopicKey(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(o que e|explica|como funciona|desenha|mostra|cria|faz|figura|diagrama|pdf|slide|sobre|de|da|do|dos|das|a|o|um|uma)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function registerResearchedSvg(topicOrTitle: string, svgMarkup: string): void {
  const key = normalizeSvgTopicKey(topicOrTitle);
  if (!key || !isSvgComplexEnough(svgMarkup)) return;
  researchedSvgCache.set(key, sanitizeSvgNoSara(svgMarkup));
}

export function getRegisteredResearchedSvg(topicContext: string, titleHint?: string): string | null {
  const candidates = [
    normalizeSvgTopicKey(`${topicContext} ${titleHint || ''}`),
    normalizeSvgTopicKey(titleHint || ''),
    normalizeSvgTopicKey(topicContext),
  ].filter(Boolean);

  for (const key of candidates) {
    const exact = researchedSvgCache.get(key);
    if (exact && isSvgComplexEnough(exact)) return exact;
  }

  for (const key of candidates) {
    const tokens = key.split(' ').filter((w) => w.length >= 4);
    if (tokens.length === 0) continue;
    for (const [cachedKey, cachedSvg] of researchedSvgCache.entries()) {
      if (tokens.every((t) => cachedKey.includes(t)) && isSvgComplexEnough(cachedSvg)) {
        return cachedSvg;
      }
    }
  }
  return null;
}

/**
 * Valida se um SVG tem complexidade técnica real (gradientes, sombras, múltiplos elementos e etiquetas completas).
 * Rejeita desenhos pobres, qualquer template genérico de 4 caixas e qualquer texto cortado com "...".
 */
export function isSvgComplexEnough(svg: string | undefined | null): boolean {
  if (!svg || typeof svg !== 'string') return false;
  const trimmed = svg.trim();
  if (!/<svg[\s>]/i.test(trimmed) || !/<\/svg>/i.test(trimmed)) return false;
  if (containsBannedFourBoxTemplate(trimmed)) return false;
  if (hasTruncatedSvgText(trimmed)) return false;

  const hasDefs = /<defs[\s>]/i.test(trimmed) && /<(linearGradient|radialGradient)[\s>]/i.test(trimmed);
  const primitiveMatches = trimmed.match(/<(path|circle|ellipse|polygon|polyline|rect|line)\b/gi) || [];
  const textMatches = trimmed.match(/<text\b/gi) || [];

  return hasDefs && primitiveMatches.length >= 18 && textMatches.length >= 5;
}

const BUILTIN_DETAILED_KINDS = new Set<DocumentDiagramKind>([
  'electrostatics',
  'electrodynamics',
  'electrostatics_vs_electrodynamics',
  'oersted',
  'faraday_induction',
  'photosynthesis',
  'water_cycle',
  'joule_effect',
  'pneumatic_cylinder',
  'relay_contactor',
  'coil',
  'magnet',
  'transformer',
  'circuit_breaker',
  'electric_motor',
  'grounding_schema',
  'electrical_panel',
  'overload_curve',
  'capacitor',
  'resistor_circuit',
  'pump_valve',
  'solar_battery',
]);

export function hasKnownBuiltInDiagram(
  topicText: string,
  titleHint?: string,
  kindHint?: DocumentDiagramKind
): boolean {
  const inferred = inferDetailedDiagramSubject(topicText, titleHint, kindHint);
  return BUILTIN_DETAILED_KINDS.has(inferred);
}

/**
 * Identifica o equipamento, experiência ou fenómeno exato com base no título/tópico.
 */
export function inferDetailedDiagramSubject(
  topicText: string,
  titleHint?: string,
  kindHint?: DocumentDiagramKind
): DocumentDiagramKind {
  const combined = `${topicText || ''} ${titleHint || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (/\b(oersted|hans\s+christian\s+oersted|bussola.*corrente|corrente.*bussola|desvio\s+da\s+bussola)\b/.test(combined)) {
    return 'oersted';
  }
  if (/\b(faraday|inducao\s+eletromagnetica|inducao\s+magnetica|galvanometro|lenz|fem\s+induzida)\b/.test(combined)) {
    return 'faraday_induction';
  }
  if (/\b(fotossintese|cloroplasto|clorofila|estomas|glicose\s+e\s+oxigenio)\b/.test(combined)) {
    return 'photosynthesis';
  }
  if (/\b(ciclo\s+da\s+agua|ciclo\s+hidrologico|evaporacao.*precipitacao|precipitacao.*evaporacao|condensacao.*chuva)\b/.test(combined)) {
    return 'water_cycle';
  }
  if (/\b(efeito\s+joule|lei\s+de\s+joule|aquecimento\s+por\s+corrente|dissipacao\s+termica)\b/.test(combined)) {
    return 'joule_effect';
  }

  const hasElectrostatics = /\b(eletrostatica|cargas?\s+em\s+repouso|cargas?\s+paradas?|bastao\s+eletrizado|eletrizacao|atrito\s+eletrico|lei\s+de\s+coulomb|eletroscopio|triboeletrico)\b/.test(combined);
  const hasElectrodynamics = /\b(eletrodinamica|cargas?\s+em\s+movimento|corrente\s+eletrica\s+continua|fluxo\s+de\s+eletroes|deriva\s+de\s+eletroes|pilha\s+e\s+lampada|circuito\s+fechado)\b/.test(combined);
  if (
    (hasElectrostatics && hasElectrodynamics) ||
    (/\b(eletrostatica|eletrodinamica)\b/.test(combined) && /\b(diferenca|comparac|versus|vs\b|lado\s+a\s+lado)\b/.test(combined))
  ) {
    return 'electrostatics_vs_electrodynamics';
  }
  if (hasElectrostatics) {
    return 'electrostatics';
  }
  if (hasElectrodynamics) {
    return 'electrodynamics';
  }

  if (/\b(cilindro|pneumatic|atuador|simples acao|dupla acao|valvula\s*3\/2|ar comprimido|mola de retorno|embolo|pistao)\b/.test(combined)) {
    return 'pneumatic_cylinder';
  }
  if (/\b(contator|contactor|rele|relais|contato auxiliar|l1|t1|a1 a2)\b/.test(combined)) {
    return 'relay_contactor';
  }
  if (/\b(bobina|enrolamento|indutor|solenoide|espiras|eletroiman|eletroima|indutancia)\b/.test(combined)) {
    return 'coil';
  }
  if (/\b(iman|ima|magneto|campo magnetico|polo norte|polo sul|ferradura|fluxo magnetico)\b/.test(combined)) {
    return 'magnet';
  }
  if (/\b(transformador|trafo|nucleo magnetico|primario|secundario|relacao de transformacao)\b/.test(combined)) {
    return 'transformer';
  }
  if (/\b(disjuntor|termomagnetico|camara de extincao|bimetal|curto[- ]?circuito)\b/.test(combined)) {
    return 'circuit_breaker';
  }
  if (/\b(motor eletrico|estator|rotor|gaiola de esquilo|trifasico|inducao|rolamento|veio|eixo)\b/.test(combined)) {
    return 'electric_motor';
  }
  if (/\b(aterramento|haste de terra|bep|equipotencial|eletrodo de terra|ligacao a terra)\b/.test(combined)) {
    return 'grounding_schema';
  }
  if (/\b(quadro eletrico|quadro de distribuicao|barramento|dps|diferencial|din)\b/.test(combined)) {
    return 'electrical_panel';
  }
  if (/\b(curva|sobrecarga|tempo[- ]?corrente|disparo|curva b|curva c|curva d)\b/.test(combined)) {
    return 'overload_curve';
  }
  if (/\b(condensador|capacitor|capacitancia|dielectrico|farad|banco de condensadores)\b/.test(combined)) {
    return 'capacitor';
  }
  if (/\b(resistor|resistencia|lei de ohm|ohm|circuito eletrico|diodo|led|amperimetro|voltimetro|tensao eletrica)\b/.test(combined)) {
    return 'resistor_circuit';
  }
  if (/\b(bomba|compressor|hidraulic|impulsor|manometro|caudal|turbina|valvula de retencao)\b/.test(combined)) {
    return 'pump_valve';
  }
  if (/\b(solar|fotovoltaico|painel solar|bateria|inversor|mppt|acumulador|autonomia energetica)\b/.test(combined)) {
    return 'solar_battery';
  }
  if (kindHint) return kindHint;
  if (/\b(arquitetura|servidor|api|cloud|microsservico|rede|dados)\b/.test(combined)) return 'architecture';
  if (/\b(ciclo|pdca|melhoria continua|fases)\b/.test(combined)) return 'cycle';
  return 'flowchart';
}

function buildSvgShell(
  title: string,
  subtitle: string,
  legendItems: string[],
  innerContent: string,
  palette: DocumentPalette
): string {
  const safeLegend = legendItems.slice(0, 6);
  const cols = safeLegend.length <= 4 ? 2 : 3;
  const legendMarkup = safeLegend
    .map((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = 32 + col * (cols === 2 ? 430 : 288);
      const y = 456 + row * 24;
      return `<g>
        <circle cx="${x}" cy="${y - 4}" r="9" fill="#0F172A" />
        <text x="${x}" y="${y}" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="700" fill="#FFFFFF">${idx + 1}</text>
        <text x="${x + 15}" y="${y}" font-family="Arial, sans-serif" font-size="11" font-weight="600" fill="#1E293B">${escXml(item.slice(0, cols === 2 ? 52 : 36))}</text>
      </g>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 920 520" width="920" height="520">
  <defs>
    <filter id="shadowSoft" x="-10%" y="-10%" width="125%" height="125%">
      <feDropShadow dx="2" dy="4" stdDeviation="4" flood-color="#0F172A" flood-opacity="0.18"/>
    </filter>
    <linearGradient id="bgCanvas" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="100%" stop-color="#F8FAFC"/>
    </linearGradient>
    <linearGradient id="metalSilver" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#F1F5F9"/>
      <stop offset="35%" stop-color="#CBD5E1"/>
      <stop offset="70%" stop-color="#94A3B8"/>
      <stop offset="100%" stop-color="#64748B"/>
    </linearGradient>
    <linearGradient id="metalDark" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#475569"/>
      <stop offset="50%" stop-color="#1E293B"/>
      <stop offset="100%" stop-color="#0F172A"/>
    </linearGradient>
    <linearGradient id="chromeRod" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#94A3B8"/>
      <stop offset="35%" stop-color="#FFFFFF"/>
      <stop offset="65%" stop-color="#E2E8F0"/>
      <stop offset="100%" stop-color="#475569"/>
    </linearGradient>
    <linearGradient id="copperCoil" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#FDE68A"/>
      <stop offset="35%" stop-color="#D97706"/>
      <stop offset="75%" stop-color="#B45309"/>
      <stop offset="100%" stop-color="#78350F"/>
    </linearGradient>
    <linearGradient id="brassGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FEF08A"/>
      <stop offset="50%" stop-color="#EAB308"/>
      <stop offset="100%" stop-color="#A16207"/>
    </linearGradient>
    <linearGradient id="redPole" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F87171"/>
      <stop offset="50%" stop-color="#DC2626"/>
      <stop offset="100%" stop-color="#991B1B"/>
    </linearGradient>
    <linearGradient id="bluePole" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#60A5FA"/>
      <stop offset="50%" stop-color="#2563EB"/>
      <stop offset="100%" stop-color="#1E3A8A"/>
    </linearGradient>
    <linearGradient id="headerBar" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${escXml(palette.secondary || '#0F172A')}"/>
      <stop offset="100%" stop-color="${escXml(palette.primary || '#1D4ED8')}"/>
    </linearGradient>
    <pattern id="hatchCut" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="8" stroke="#64748B" stroke-width="1.5" opacity="0.45"/>
    </pattern>
    <pattern id="techGrid" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#E2E8F0" stroke-width="0.7"/>
    </pattern>
    <marker id="arrowBlue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284C7"/>
    </marker>
    <marker id="arrowRed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#DC2626"/>
    </marker>
    <marker id="arrowDark" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#0F172A"/>
    </marker>
  </defs>

  <rect x="1" y="1" width="918" height="518" rx="10" fill="url(#bgCanvas)" stroke="#CBD5E1" stroke-width="2"/>
  <rect x="20" y="72" width="880" height="352" rx="8" fill="url(#techGrid)" stroke="#E2E8F0" stroke-width="1"/>

  <path d="M 1 10 Q 1 1 10 1 L 910 1 Q 919 1 919 10 L 919 58 L 1 58 Z" fill="url(#headerBar)"/>
  <text x="24" y="29" font-family="Arial, sans-serif" font-size="17" font-weight="800" fill="#FFFFFF">${escXml(title.slice(0, 70))}</text>
  <text x="24" y="48" font-family="Arial, sans-serif" font-size="11" font-weight="500" fill="#CBD5E1">${escXml(subtitle.slice(0, 92))}</text>
  <rect x="752" y="14" width="144" height="28" rx="5" fill="#FFFFFF" fill-opacity="0.14" stroke="#FFFFFF" stroke-opacity="0.3"/>
  <text x="824" y="32" text-anchor="middle" font-family="monospace" font-size="10.5" font-weight="700" fill="#F8FAFC">ESQUEMA TÉCNICO</text>

  ${innerContent}

  <rect x="20" y="432" width="880" height="76" rx="6" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1.2"/>
  <text x="32" y="446" font-family="Arial, sans-serif" font-size="10" font-weight="800" fill="#475569" letter-spacing="0.8">LEGENDA DE COMPONENTES</text>
  ${legendMarkup}
</svg>`;
}

function calloutPin(cx: number, cy: number, num: number, tx: number, ty: number): string {
  return `<g>
    <line x1="${tx}" y1="${ty}" x2="${cx}" y2="${cy}" stroke="#0F172A" stroke-width="1.6" stroke-dasharray="3,2"/>
    <circle cx="${tx}" cy="${ty}" r="3.2" fill="#DC2626"/>
    <circle cx="${cx}" cy="${cy}" r="11" fill="#0F172A" stroke="#FFFFFF" stroke-width="1.8" filter="url(#shadowSoft)"/>
    <text x="${cx}" y="${cy + 3.8}" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#FFFFFF">${num}</text>
  </g>`;
}

function screwHead(cx: number, cy: number, r = 5.5): string {
  return `<g>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#metalSilver)" stroke="#334155" stroke-width="1.2"/>
    <line x1="${cx - r * 0.65}" y1="${cy - r * 0.35}" x2="${cx + r * 0.65}" y2="${cy + r * 0.35}" stroke="#1E293B" stroke-width="1.3"/>
  </g>`;
}

function buildCoilSvg(title: string, palette: DocumentPalette): string {
  // 18 espiras 3D individuais em cobre sobre carretel isolante e núcleo laminado
  const turns = 18;
  const startX = 270;
  const stepX = 21;
  const backLoops: string[] = [];
  const frontLoops: string[] = [];
  for (let i = 0; i < turns; i++) {
    const x = startX + i * stepX;
    backLoops.push(
      `<path d="M ${x - 4} 185 C ${x - 10} 158, ${x + 12} 158, ${x + 12} 185 L ${x + 12} 312 C ${x + 12} 336, ${x - 4} 336, ${x - 4} 312 Z" fill="#78350F" stroke="#451A03" stroke-width="1"/>`
    );
    frontLoops.push(
      `<path d="M ${x} 178 C ${x + 6} 178, ${x + 11} 195, ${x + 11} 248 C ${x + 11} 302, ${x + 6} 322, ${x} 322 C ${x - 5} 322, ${x - 7} 302, ${x - 7} 248 C ${x - 7} 195, ${x - 5} 178, ${x} 178 Z" fill="url(#copperCoil)" stroke="#78350F" stroke-width="1.2"/>`
    );
  }
  const corePlates = Array.from({ length: 7 }, (_, i) => {
    const y = 205 + i * 12;
    return `<line x1="150" y1="${y}" x2="770" y2="${y}" stroke="#64748B" stroke-width="1.1"/>`;
  }).join('\n');

  const body = `
    <!-- Linhas de campo magnético B -->
    <path d="M 150 230 C 80 120, 840 120, 770 230" fill="none" stroke="#0284C7" stroke-width="2" stroke-dasharray="7,5" marker-end="url(#arrowBlue)"/>
    <path d="M 150 268 C 70 385, 850 385, 770 268" fill="none" stroke="#0284C7" stroke-width="2" stroke-dasharray="7,5" marker-end="url(#arrowBlue)"/>
    <text x="460" y="128" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="700" fill="#0369A1">Fluxo Magnético Induzido (Φ / B)</text>

    <!-- Núcleo ferromagnético laminado -->
    <rect x="145" y="198" width="630" height="100" rx="6" fill="url(#metalSilver)" stroke="#334155" stroke-width="2.2" filter="url(#shadowSoft)"/>
    <rect x="145" y="198" width="630" height="100" rx="6" fill="url(#hatchCut)" opacity="0.25"/>
    ${corePlates}
    ${screwHead(170, 218, 6)}
    ${screwHead(170, 278, 6)}
    ${screwHead(750, 218, 6)}
    ${screwHead(750, 278, 6)}

    <!-- Espiras traseiras -->
    ${backLoops.join('\n')}

    <!-- Flanges isolantes do carretel -->
    <rect x="242" y="164" width="18" height="168" rx="4" fill="url(#metalDark)" stroke="#0F172A" stroke-width="1.5"/>
    <rect x="658" y="164" width="18" height="168" rx="4" fill="url(#metalDark)" stroke="#0F172A" stroke-width="1.5"/>

    <!-- 18 Espiras frontais de cobre esmaltado -->
    ${frontLoops.join('\n')}

    <!-- Cabos de entrada / saída e bornes de latão -->
    <path d="M 270 320 L 270 374 L 185 374" fill="none" stroke="#DC2626" stroke-width="5" stroke-linecap="round"/>
    <path d="M 642 320 L 642 374 L 735 374" fill="none" stroke="#0F172A" stroke-width="5" stroke-linecap="round"/>
    <rect x="155" y="356" width="38" height="34" rx="5" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.5"/>
    <rect x="726" y="356" width="38" height="34" rx="5" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.5"/>
    ${screwHead(174, 373, 6.5)}
    ${screwHead(745, 373, 6.5)}
    <text x="142" y="377" text-anchor="end" font-family="monospace" font-size="12" font-weight="800" fill="#DC2626">+I (A1)</text>
    <text x="776" y="377" font-family="monospace" font-size="12" font-weight="800" fill="#0F172A">-I (A2)</text>

    <!-- Setas de corrente I -->
    <line x1="205" y1="358" x2="252" y2="358" stroke="#DC2626" stroke-width="2.4" marker-end="url(#arrowRed)"/>
    <line x1="665" y1="358" x2="712" y2="358" stroke="#0F172A" stroke-width="2.4" marker-end="url(#arrowDark)"/>

    ${calloutPin(112, 178, 1, 165, 224)}
    ${calloutPin(460, 95, 2, 460, 184)}
    ${calloutPin(212, 128, 3, 250, 168)}
    ${calloutPin(112, 336, 4, 174, 362)}
    ${calloutPin(812, 162, 5, 760, 146)}
  `;

  return buildSvgShell(
    title || 'Bobina Eletromagnética com Núcleo Laminado',
    'Enrolamento multi-espira em cobre esmaltado, núcleo em aço-silício laminado e fluxo magnético',
    [
      'Núcleo de aço-silício laminado',
      'Enrolamento de cobre (18 espiras 3D)',
      'Flange isolante do carretel',
      'Bornes de ligação A1 / A2 com parafusos',
      'Linhas de fluxo magnético induzido (B)',
    ],
    body,
    palette
  );
}

function buildMagnetSvg(title: string, palette: DocumentPalette): string {
  const fluxLines = [1, 2, 3, 4].map((n) => {
    const gap = 12 + n * 17;
    return `
      <path d="M 605 ${182 - n * 6} C ${660 + gap} ${182 - gap}, ${660 + gap} ${318 + gap}, 605 ${318 + n * 6}" fill="none" stroke="#0284C7" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#arrowBlue)"/>
      <path d="M 555 204 L 555 294" fill="none" stroke="#0284C7" stroke-width="1.8" stroke-dasharray="4,3" marker-end="url(#arrowBlue)"/>
    `;
  });

  const body = `
    <!-- Íman em U / Ferradura de alta definição -->
    <g filter="url(#shadowSoft)">
      <!-- Corpo curvo metálico traseiro -->
      <path d="M 380 140 L 285 140 C 175 140, 175 358, 285 358 L 380 358 L 380 296 L 295 296 C 242 296, 242 202, 295 202 L 380 202 Z" fill="url(#metalSilver)" stroke="#334155" stroke-width="2.2"/>
      <!-- Braço Norte (Vermelho) -->
      <rect x="380" y="140" width="215" height="62" rx="4" fill="url(#redPole)" stroke="#7F1D1D" stroke-width="2"/>
      <rect x="535" y="136" width="66" height="70" rx="5" fill="url(#metalDark)" fill-opacity="0.22" stroke="#7F1D1D" stroke-width="1.5"/>
      <!-- Braço Sul (Azul) -->
      <rect x="380" y="296" width="215" height="62" rx="4" fill="url(#bluePole)" stroke="#1E3A8A" stroke-width="2"/>
      <rect x="535" y="292" width="66" height="70" rx="5" fill="url(#metalDark)" fill-opacity="0.22" stroke="#1E3A8A" stroke-width="1.5"/>
      <!-- Parafusos de fixação das sapatas polares -->
      ${screwHead(404, 171, 6.5)}
      ${screwHead(404, 327, 6.5)}
      ${screwHead(232, 249, 7)}
    </g>

    <text x="565" y="179" text-anchor="middle" font-family="Arial, sans-serif" font-size="26" font-weight="900" fill="#FFFFFF">N</text>
    <text x="565" y="335" text-anchor="middle" font-family="Arial, sans-serif" font-size="26" font-weight="900" fill="#FFFFFF">S</text>
    <text x="455" y="176" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="700" fill="#FEE2E2">POLO NORTE</text>
    <text x="455" y="332" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="700" fill="#DBEAFE">POLO SUL</text>

    <!-- Campo magnético interno e externo (N -> S) -->
    <line x1="485" y1="204" x2="485" y2="294" stroke="#0284C7" stroke-width="2.2" marker-end="url(#arrowBlue)"/>
    <line x1="520" y1="204" x2="520" y2="294" stroke="#0284C7" stroke-width="2.2" marker-end="url(#arrowBlue)"/>
    ${fluxLines.join('\n')}
    <text x="748" y="248" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="800" fill="#0369A1">Entreferro / Fluxo B</text>
    <text x="748" y="266" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" fill="#475569">(Sentido N → S)</text>

    <!-- Barra de aço ferromagnética atraída -->
    <rect x="705" y="198" width="128" height="24" rx="4" fill="url(#metalDark)" stroke="#0F172A" stroke-width="1.5" filter="url(#shadowSoft)"/>
    <text x="769" y="214" text-anchor="middle" font-family="Arial, sans-serif" font-size="10.5" font-weight="700" fill="#F8FAFC">Armadura Ferro</text>
    <line x1="700" y1="210" x2="624" y2="210" stroke="#DC2626" stroke-width="2.4" marker-end="url(#arrowRed)"/>

    ${calloutPin(158, 175, 1, 212, 224)}
    ${calloutPin(482, 102, 2, 540, 148)}
    ${calloutPin(482, 394, 3, 540, 350)}
    ${calloutPin(662, 118, 4, 650, 178)}
    ${calloutPin(832, 152, 5, 780, 198)}
  `;

  return buildSvgShell(
    title || 'Íman Permanente e Linhas de Campo Magnético',
    'Polaridade Norte/Sul, sapatas polares metálicas e distribuição do campo magnético',
    [
      'Culassa ferromagnética laminada',
      'Polo Norte (N) em vermelho com parafusos',
      'Polo Sul (S) em azul com sapata polar',
      'Linhas de campo magnético (N → S)',
      'Elemento ferromagnético sob atração',
    ],
    body,
    palette
  );
}

function buildPneumaticCylinderSvg(title: string, palette: DocumentPalette): string {
  // 10 espirais da mola helicoidal de retorno no interior do cilindro
  const springCoils = Array.from({ length: 10 }, (_, i) => {
    const x = 355 + i * 20;
    return `<path d="M ${x} 162 L ${x + 10} 266 M ${x + 10} 266 L ${x + 20} 162" stroke="#334155" stroke-width="3.4" stroke-linecap="round" fill="none"/>`;
  }).join('\n');

  const body = `
    <!-- Corpo do Cilindro Pneumático em Corte Seccional -->
    <g filter="url(#shadowSoft)">
      <!-- Parede externa & tampas extremas com tirantes -->
      <rect x="170" y="138" width="420" height="152" rx="6" fill="url(#metalSilver)" stroke="#334155" stroke-width="2.2"/>
      <!-- Corte superior e inferior com hachura técnica -->
      <rect x="196" y="138" width="368" height="18" fill="url(#hatchCut)" stroke="#475569" stroke-width="1.2"/>
      <rect x="196" y="272" width="368" height="18" fill="url(#hatchCut)" stroke="#475569" stroke-width="1.2"/>
      <!-- Câmara interna -->
      <rect x="196" y="156" width="368" height="116" fill="#F8FAFC" stroke="#64748B" stroke-width="1.5"/>
      <!-- Câmara de pressão de ar (azul claro à esquerda do êmbolo) -->
      <rect x="196" y="156" width="106" height="116" fill="#BAE6FD" opacity="0.65"/>

      <!-- Tampas aparafusadas -->
      <rect x="166" y="132" width="32" height="164" rx="4" fill="url(#metalDark)" stroke="#0F172A" stroke-width="1.8"/>
      <rect x="562" y="132" width="34" height="164" rx="4" fill="url(#metalDark)" stroke="#0F172A" stroke-width="1.8"/>
      ${screwHead(182, 146, 5.5)}
      ${screwHead(182, 282, 5.5)}
      ${screwHead(579, 146, 5.5)}
      ${screwHead(579, 282, 5.5)}

      <!-- Bucha guia em bronze -->
      <rect x="558" y="191" width="44" height="46" rx="3" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.4"/>

      <!-- Haste cromada espelhada -->
      <rect x="330" y="198" width="430" height="32" rx="4" fill="url(#chromeRod)" stroke="#475569" stroke-width="1.8"/>
      <!-- Rosca na ponta da haste -->
      <path d="M 730 202 L 730 226 M 737 202 L 737 226 M 744 202 L 744 226 M 751 202 L 751 226" stroke="#334155" stroke-width="1.5"/>

      <!-- Êmbolo / Pistão com anéis O-ring -->
      <rect x="302" y="158" width="38" height="112" rx="4" fill="url(#metalSilver)" stroke="#1E293B" stroke-width="2"/>
      <rect x="308" y="154" width="9" height="8" rx="3" fill="#0F172A"/>
      <rect x="325" y="154" width="9" height="8" rx="3" fill="#0F172A"/>
      <rect x="308" y="266" width="9" height="8" rx="3" fill="#0F172A"/>
      <rect x="325" y="266" width="9" height="8" rx="3" fill="#0F172A"/>
    </g>

    <!-- Mola helicoidal de retorno (simples ação) -->
    ${springCoils}

    <!-- Orifício de escape/respiro com filtro na tampa dianteira -->
    <rect x="524" y="114" width="22" height="24" rx="3" fill="url(#brassGrad)" stroke="#78350F" stroke-width="1.2"/>
    <text x="535" y="108" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="700" fill="#475569">Escape Ar</text>

    <!-- Conexão de ar comprimido e tubagem até a válvula 3/2 -->
    <rect x="210" y="286" width="24" height="22" rx="3" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.4"/>
    <path d="M 222 308 L 222 362 L 152 362" fill="none" stroke="#0284C7" stroke-width="4.5" stroke-linecap="round"/>
    <line x1="234" y1="242" x2="294" y2="214" stroke="#0284C7" stroke-width="2.5" marker-end="url(#arrowBlue)"/>
    <line x1="772" y1="214" x2="842" y2="214" stroke="#DC2626" stroke-width="3" marker-end="url(#arrowRed)"/>
    <text x="807" y="198" text-anchor="middle" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#DC2626">Avanço (F)</text>

    <!-- Símbolo Real Norma ISO 1219: Válvula Direcional 3/2 Vias (NF) -->
    <g transform="translate(56, 326)" filter="url(#shadowSoft)">
      <rect x="0" y="0" width="96" height="48" rx="3" fill="#FFFFFF" stroke="#0F172A" stroke-width="2"/>
      <line x1="48" y1="0" x2="48" y2="48" stroke="#0F172A" stroke-width="1.8"/>
      <!-- Câmara esquerda (acionada: 1 -> 2, 3 bloqueado) -->
      <line x1="16" y1="44" x2="16" y2="8" stroke="#0284C7" stroke-width="2" marker-end="url(#arrowBlue)"/>
      <line x1="34" y1="44" x2="34" y2="33" stroke="#0F172A" stroke-width="2"/>
      <line x1="27" y1="33" x2="41" y2="33" stroke="#0F172A" stroke-width="2"/>
      <!-- Câmara direita (repouso: 2 -> 3, 1 bloqueado) -->
      <line x1="64" y1="44" x2="64" y2="33" stroke="#0F172A" stroke-width="2"/>
      <line x1="57" y1="33" x2="71" y2="33" stroke="#0F172A" stroke-width="2"/>
      <line x1="64" y1="6" x2="82" y2="44" stroke="#0F172A" stroke-width="1.8" marker-end="url(#arrowDark)"/>
      <!-- Acionamento manual + Mola -->
      <path d="M -22 16 L 0 16 M -22 32 L 0 32 M -22 10 L -22 38" stroke="#0F172A" stroke-width="2" fill="none"/>
      <path d="M 96 24 L 103 16 L 109 32 L 115 16 L 121 32 L 126 24" stroke="#0F172A" stroke-width="1.8" fill="none"/>
      <text x="16" y="62" text-anchor="middle" font-family="monospace" font-size="10" font-weight="700" fill="#0369A1">1(P)</text>
      <text x="82" y="62" text-anchor="middle" font-family="monospace" font-size="10" font-weight="700" fill="#475569">3(R)</text>
      <text x="48" y="-8" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="800" fill="#0F172A">Válvula 3/2 NF</text>
    </g>

    ${calloutPin(130, 146, 1, 178, 174)}
    ${calloutPin(318, 102, 2, 320, 158)}
    ${calloutPin(452, 102, 3, 448, 180)}
    ${calloutPin(676, 152, 4, 665, 200)}
    ${calloutPin(310, 344, 5, 224, 298)}
    ${calloutPin(112, 405, 6, 105, 374)}
  `;

  return buildSvgShell(
    title || 'Cilindro Pneumático de Simples Ação + Válvula 3/2 Vias',
    'Corte longitudinal com êmbolo, anéis de vedação, mola helicoidal de retorno e comando ISO 1219',
    [
      'Camisa em aço com tampas aparafusadas',
      'Êmbolo metálico com anéis O-ring',
      'Mola helicoidal de retorno (10 espiras)',
      'Haste cromada e bucha de bronze',
      'Entrada de ar comprimido (P)',
      'Válvula direcional 3/2 vias NF',
    ],
    body,
    palette
  );
}

function buildElectricMotorSvg(title: string, palette: DocumentPalette): string {
  const coolingFins = Array.from({ length: 8 }, (_, i) => {
    const y = 132 + i * 28;
    return `<line x1="250" y1="${y}" x2="625" y2="${y}" stroke="#334155" stroke-width="2" opacity="0.55"/>`;
  }).join('\n');

  const body = `
    <g filter="url(#shadowSoft)">
      <!-- Caixa de bornes superior -->
      <rect x="372" y="92" width="122" height="44" rx="5" fill="url(#metalDark)" stroke="#0F172A" stroke-width="2"/>
      <rect x="386" y="102" width="94" height="24" rx="3" fill="#F8FAFC"/>
      <circle cx="406" cy="114" r="6" fill="url(#brassGrad)" stroke="#713F12"/>
      <circle cx="433" cy="114" r="6" fill="url(#brassGrad)" stroke="#713F12"/>
      <circle cx="460" cy="114" r="6" fill="url(#brassGrad)" stroke="#713F12"/>
      <text x="433" y="85" text-anchor="middle" font-family="monospace" font-size="10.5" font-weight="800" fill="#0F172A">BORNES U1 · V1 · W1</text>

      <!-- Pés de fixação com parafusos -->
      <rect x="260" y="346" width="76" height="24" rx="3" fill="url(#metalDark)"/>
      <rect x="536" y="346" width="76" height="24" rx="3" fill="url(#metalDark)"/>
      ${screwHead(282, 358, 6)}
      ${screwHead(590, 358, 6)}

      <!-- Carcaça com alhetas e cobertura traseira do ventilador -->
      <path d="M 168 158 C 145 158, 145 316, 168 316 L 235 326 L 235 148 Z" fill="url(#metalDark)" stroke="#0F172A" stroke-width="2"/>
      <rect x="235" y="128" width="405" height="222" rx="14" fill="url(#metalSilver)" stroke="#1E293B" stroke-width="2.2"/>
      ${coolingFins}

      <!-- Janela de corte seccional mostrando estator, enrolamentos e rotor -->
      <rect x="285" y="152" width="305" height="174" rx="8" fill="#F8FAFC" stroke="#334155" stroke-width="2"/>
      <!-- Estator laminado + bobinas de cobre nas extremidades -->
      <rect x="305" y="160" width="265" height="28" fill="url(#hatchCut)" stroke="#475569" stroke-width="1.3"/>
      <rect x="305" y="290" width="265" height="28" fill="url(#hatchCut)" stroke="#475569" stroke-width="1.3"/>
      <ellipse cx="304" cy="174" rx="16" ry="18" fill="url(#copperCoil)" stroke="#78350F" stroke-width="1.5"/>
      <ellipse cx="571" cy="174" rx="16" ry="18" fill="url(#copperCoil)" stroke="#78350F" stroke-width="1.5"/>
      <ellipse cx="304" cy="304" rx="16" ry="18" fill="url(#copperCoil)" stroke="#78350F" stroke-width="1.5"/>
      <ellipse cx="571" cy="304" rx="16" ry="18" fill="url(#copperCoil)" stroke="#78350F" stroke-width="1.5"/>

      <!-- Rotor Gaiola de Esquilo -->
      <rect x="330" y="198" width="215" height="82" rx="5" fill="url(#metalDark)" stroke="#0F172A" stroke-width="1.8"/>
      <line x1="336" y1="214" x2="538" y2="220" stroke="#E2E8F0" stroke-width="3"/>
      <line x1="336" y1="238" x2="538" y2="244" stroke="#E2E8F0" stroke-width="3"/>
      <line x1="336" y1="262" x2="538" y2="268" stroke="#E2E8F0" stroke-width="3"/>

      <!-- Rolamentos e veio / eixo em aço cromado -->
      <rect x="246" y="218" width="26" height="42" rx="3" fill="url(#brassGrad)" stroke="#78350F" stroke-width="1.4"/>
      <rect x="598" y="218" width="26" height="42" rx="3" fill="url(#brassGrad)" stroke="#78350F" stroke-width="1.4"/>
      <rect x="195" y="226" width="585" height="26" rx="3" fill="url(#chromeRod)" stroke="#334155" stroke-width="1.6"/>
      <!-- Chaveta do eixo -->
      <rect x="705" y="222" width="56" height="7" fill="#334155"/>

      <!-- Ventoinha traseira -->
      <rect x="184" y="176" width="16" height="126" rx="4" fill="url(#bluePole)" stroke="#1E3A8A"/>
    </g>

    <!-- Seta de rotação e fluxo de ar -->
    <path d="M 795 204 C 818 220, 818 258, 795 274" fill="none" stroke="#DC2626" stroke-width="2.6" marker-end="url(#arrowRed)"/>
    <line x1="120" y1="210" x2="152" y2="210" stroke="#0284C7" stroke-width="2.2" marker-end="url(#arrowBlue)"/>
    <line x1="120" y1="268" x2="152" y2="268" stroke="#0284C7" stroke-width="2.2" marker-end="url(#arrowBlue)"/>

    ${calloutPin(112, 134, 1, 192, 184)}
    ${calloutPin(318, 108, 2, 305, 174)}
    ${calloutPin(562, 108, 3, 470, 114)}
    ${calloutPin(690, 128, 4, 575, 224)}
    ${calloutPin(832, 304, 5, 745, 250)}
  `;

  return buildSvgShell(
    title || 'Motor Elétrico Trifásico de Indução (Corte)',
    'Carcaça ventilada, estator bobinado em cobre, rotor gaiola de esquilo, rolamentos e veio',
    [
      'Ventoinha de arrefecimento traseira',
      'Enrolamento do estator em cobre',
      'Caixa de bornes trifásicos (U1-V1-W1)',
      'Rotor em gaiola de esquilo e rolamento',
      'Veio/eixo cromado com chaveta',
    ],
    body,
    palette
  );
}

function buildTransformerSvg(title: string, palette: DocumentPalette): string {
  const priTurns = Array.from({ length: 12 }, (_, i) => {
    const y = 174 + i * 15;
    return `<rect x="262" y="${y}" width="84" height="11" rx="4" fill="url(#copperCoil)" stroke="#78350F" stroke-width="1"/>`;
  }).join('\n');
  const secTurns = Array.from({ length: 8 }, (_, i) => {
    const y = 180 + i * 21;
    return `<rect x="574" y="${y}" width="84" height="15" rx="4" fill="url(#copperCoil)" stroke="#78350F" stroke-width="1"/>`;
  }).join('\n');

  const body = `
    <g filter="url(#shadowSoft)">
      <!-- Núcleo magnético laminado fechado (janela retangular) -->
      <rect x="275" y="136" width="370" height="244" rx="8" fill="url(#metalSilver)" stroke="#334155" stroke-width="2.4"/>
      <rect x="336" y="188" width="248" height="140" rx="4" fill="#F8FAFC" stroke="#475569" stroke-width="2"/>
      ${screwHead(296, 156, 5.5)}
      ${screwHead(624, 156, 5.5)}
      ${screwHead(296, 360, 5.5)}
      ${screwHead(624, 360, 5.5)}

      <!-- Enrolamento Primário (Alta Tensão) e Secundário (Baixa Tensão) -->
      ${priTurns}
      ${secTurns}
    </g>

    <!-- Fluxo magnético Φ dentro do núcleo -->
    <rect x="306" y="162" width="308" height="192" rx="6" fill="none" stroke="#0284C7" stroke-width="2.4" stroke-dasharray="8,5" marker-end="url(#arrowBlue)"/>
    <text x="460" y="155" text-anchor="middle" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#0369A1">Fluxo Magnético Comum (Φ)</text>

    <!-- Terminais e cabos Primário / Secundário -->
    <path d="M 262 180 L 188 180 M 262 344 L 188 344" stroke="#DC2626" stroke-width="4.5" stroke-linecap="round"/>
    <path d="M 658 188 L 734 188 M 658 334 L 734 334" stroke="#1D4ED8" stroke-width="5.5" stroke-linecap="round"/>
    <rect x="160" y="166" width="30" height="28" rx="4" fill="url(#brassGrad)" stroke="#713F12"/>
    <rect x="160" y="330" width="30" height="28" rx="4" fill="url(#brassGrad)" stroke="#713F12"/>
    <rect x="732" y="174" width="30" height="28" rx="4" fill="url(#brassGrad)" stroke="#713F12"/>
    <rect x="732" y="320" width="30" height="28" rx="4" fill="url(#brassGrad)" stroke="#713F12"/>
    <text x="150" y="264" text-anchor="end" font-family="Arial, sans-serif" font-size="13" font-weight="800" fill="#DC2626">V1 / N1</text>
    <text x="772" y="264" font-family="Arial, sans-serif" font-size="13" font-weight="800" fill="#1D4ED8">V2 / N2</text>

    ${calloutPin(460, 106, 1, 460, 138)}
    ${calloutPin(158, 124, 2, 268, 224)}
    ${calloutPin(762, 124, 3, 646, 224)}
    ${calloutPin(460, 260, 4, 460, 162)}
  `;

  return buildSvgShell(
    title || 'Transformador Elétrico — Núcleo Laminado e Enrolamentos',
    'Indução mútua entre enrolamento primário (N1) e secundário (N2) através do núcleo ferromagnético',
    [
      'Núcleo laminado em aço-silício com tirantes',
      'Enrolamento primário em cobre (N1 espiras)',
      'Enrolamento secundário em cobre (N2 espiras)',
      'Circuito de fluxo magnético alternado (Φ)',
    ],
    body,
    palette
  );
}

function buildCircuitBreakerSvg(title: string, palette: DocumentPalette): string {
  const arcPlates = Array.from({ length: 8 }, (_, i) => {
    const x = 515 + i * 14;
    return `<rect x="${x}" y="294" width="6" height="58" rx="1.5" fill="url(#metalSilver)" stroke="#334155" stroke-width="1"/>`;
  }).join('\n');

  const solenoidTurns = Array.from({ length: 8 }, (_, i) => {
    const x = 350 + i * 11;
    return `<rect x="${x}" y="220" width="8" height="44" rx="3" fill="url(#copperCoil)" stroke="#78350F" stroke-width="1"/>`;
  }).join('\n');

  const body = `
    <g filter="url(#shadowSoft)">
      <!-- Invólucro isolante DIN -->
      <rect x="200" y="114" width="520" height="282" rx="12" fill="#F1F5F9" stroke="#1E293B" stroke-width="2.5"/>
      <rect x="218" y="132" width="484" height="246" rx="8" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.2"/>

      <!-- Manípulo / Alavanca externa -->
      <path d="M 412 114 L 424 78 L 490 78 L 498 114 Z" fill="url(#bluePole)" stroke="#1E3A8A" stroke-width="1.8"/>
      <text x="456" y="102" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#FFFFFF">ON</text>

      <!-- Bornes de ligação superior e inferior com parafusos -->
      <rect x="225" y="160" width="48" height="42" rx="4" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.5"/>
      <rect x="646" y="160" width="48" height="42" rx="4" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.5"/>
      ${screwHead(249, 181, 7)}
      ${screwHead(670, 181, 7)}

      <!-- Cabos de entrada e saída -->
      <path d="M 135 181 L 225 181" stroke="#DC2626" stroke-width="6" stroke-linecap="round"/>
      <path d="M 694 181 L 785 181" stroke="#0F172A" stroke-width="6" stroke-linecap="round"/>

      <!-- Lâmina bimetálica (Disparo Térmico) -->
      <rect x="278" y="218" width="14" height="106" rx="2" fill="url(#redPole)" stroke="#7F1D1D" stroke-width="1.2"/>
      <rect x="292" y="218" width="10" height="106" rx="2" fill="url(#metalSilver)" stroke="#334155" stroke-width="1.2"/>

      <!-- Bobina magnética + núcleo móvel (Disparo Magnético) -->
      <rect x="342" y="232" width="104" height="20" rx="3" fill="url(#metalDark)"/>
      ${solenoidTurns}

      <!-- Contactos de prata -->
      <line x1="454" y1="242" x2="510" y2="278" stroke="#475569" stroke-width="5" stroke-linecap="round"/>
      <circle cx="512" cy="280" r="7" fill="url(#metalSilver)" stroke="#0F172A" stroke-width="1.5"/>

      <!-- Câmara de extinção de arco voltaico (8 placas metálicas) -->
      <rect x="504" y="286" width="132" height="74" rx="4" fill="#E2E8F0" stroke="#475569" stroke-width="1.5"/>
      ${arcPlates}
    </g>

    ${calloutPin(158, 124, 1, 249, 162)}
    ${calloutPin(248, 392, 2, 286, 322)}
    ${calloutPin(396, 152, 3, 396, 220)}
    ${calloutPin(572, 146, 4, 495, 266)}
    ${calloutPin(748, 344, 5, 628, 324)}
  `;

  return buildSvgShell(
    title || 'Disjuntor Termomagnético DIN — Corte Técnico Interno',
    'Proteção dupla: lâmina bimetálica contra sobrecarga térmica e solenoide contra curto-circuito',
    [
      'Bornes de entrada/saída com parafusos',
      'Lâmina bimetálica (proteção térmica)',
      'Bobina magnética em cobre (curto-circuito)',
      'Contactos móveis e fixos em prata',
      'Câmara de extinção de arco (8 placas)',
    ],
    body,
    palette
  );
}

function buildGroundingSvg(title: string, palette: DocumentPalette): string {
  const body = `
    <!-- Camadas do solo -->
    <rect x="24" y="274" width="872" height="146" rx="4" fill="#E7E5E4" stroke="#A8A29E"/>
    <rect x="24" y="330" width="872" height="90" fill="#D6D3D1"/>
    <rect x="24" y="274" width="872" height="18" fill="#86EFAC" opacity="0.7"/>

    <!-- Quadro + Equipamento metálico protegido -->
    <g filter="url(#shadowSoft)">
      <rect x="65" y="102" width="210" height="154" rx="6" fill="url(#metalSilver)" stroke="#334155" stroke-width="2"/>
      <rect x="85" y="122" width="76" height="92" rx="4" fill="#FFFFFF" stroke="#475569"/>
      <rect x="96" y="136" width="54" height="28" rx="3" fill="url(#bluePole)"/>
      <text x="123" y="154" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#FFFFFF">DR 30mA</text>
      <!-- Barramento BEP em cobre -->
      <rect x="176" y="184" width="84" height="24" rx="3" fill="url(#copperCoil)" stroke="#78350F" stroke-width="1.5"/>
      ${screwHead(192, 196, 4.5)}
      ${screwHead(218, 196, 4.5)}
      ${screwHead(244, 196, 4.5)}

      <!-- Máquina / Massa Metálica -->
      <rect x="355" y="124" width="190" height="132" rx="6" fill="url(#metalDark)" stroke="#0F172A" stroke-width="2"/>
      <rect x="375" y="144" width="150" height="72" rx="4" fill="#334155"/>
      <text x="450" y="185" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="700" fill="#F8FAFC">Massa Metálica</text>
      ${screwHead(370, 240, 5)}

      <!-- Caixa de inspeção e Haste Copperweld enterrada -->
      <rect x="676" y="246" width="124" height="50" rx="3" fill="#CBD5E1" stroke="#475569" stroke-width="2"/>
      <rect x="731" y="256" width="14" height="154" rx="3" fill="url(#copperCoil)" stroke="#78350F" stroke-width="1.6"/>
      <rect x="720" y="264" width="36" height="14" rx="2" fill="url(#brassGrad)" stroke="#713F12"/>
    </g>

    <!-- Condutor de Proteção PE (Verde/Amarelo tracejado) -->
    <path d="M 370 240 L 218 240 L 218 208" fill="none" stroke="#16A34A" stroke-width="5"/>
    <path d="M 244 208 L 244 268 L 722 268" fill="none" stroke="#16A34A" stroke-width="5"/>
    <path d="M 244 268 L 722 268" fill="none" stroke="#FACC15" stroke-width="2.5" stroke-dasharray="10,10"/>

    ${calloutPin(122, 92, 1, 122, 136)}
    ${calloutPin(282, 102, 2, 224, 184)}
    ${calloutPin(450, 96, 3, 450, 144)}
    ${calloutPin(612, 232, 4, 595, 268)}
    ${calloutPin(832, 324, 5, 745, 344)}
  `;

  return buildSvgShell(
    title || 'Esquema Técnico de Aterramento e Equipotencialização (TN-S / TT)',
    'Dispositivo diferencial residual (DR), barramento BEP em cobre, condutor PE e elétrodo de terra',
    [
      'Interruptor Diferencial Residual (DR 30mA)',
      'Barramento Equipotencial Principal (BEP)',
      'Carcaça / massa metálica ligada à terra',
      'Condutor de proteção PE (Verde/Amarelo)',
      'Haste de cobre em caixa de inspeção (<10 Ω)',
    ],
    body,
    palette
  );
}

function buildPanelSvg(title: string, palette: DocumentPalette): string {
  const breakers = [0, 1, 2, 3, 4].map((i) => {
    const x = 135 + i * 110;
    const isMain = i === 0;
    const isDr = i === 2;
    const lbl = isMain ? 'GERAL 40A' : isDr ? 'DR 30mA' : `C${i} ${i === 1 ? '16A' : '20A'}`;
    const color = isMain ? '#DC2626' : isDr ? '#0284C7' : '#1E293B';
    return `<g>
      <rect x="${x}" y="138" width="88" height="128" rx="5" fill="#FFFFFF" stroke="#475569" stroke-width="1.6"/>
      <rect x="${x + 12}" y="150" width="64" height="22" rx="3" fill="${color}"/>
      <text x="${x + 44}" y="165" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="800" fill="#FFFFFF">${lbl}</text>
      <rect x="${x + 28}" y="186" width="32" height="24" rx="3" fill="#0F172A"/>
      ${screwHead(x + 44, 246, 5)}
    </g>`;
  }).join('\n');

  const body = `
    <g filter="url(#shadowSoft)">
      <rect x="85" y="96" width="750" height="306" rx="10" fill="url(#metalSilver)" stroke="#334155" stroke-width="2.4"/>
      <rect x="106" y="116" width="708" height="266" rx="6" fill="#F8FAFC" stroke="#94A3B8" stroke-width="1.5"/>
      <!-- Calha DIN -->
      <rect x="118" y="188" width="684" height="24" fill="url(#metalDark)"/>
      ${breakers}
      <!-- Barramento pente de cobre -->
      <rect x="150" y="122" width="540" height="14" rx="2" fill="url(#copperCoil)" stroke="#78350F"/>
      <!-- Barramento Neutro (Azul) e Terra PE (Verde) -->
      <rect x="150" y="328" width="270" height="24" rx="3" fill="url(#bluePole)" stroke="#1E3A8A"/>
      <rect x="460" y="328" width="270" height="24" rx="3" fill="#16A34A" stroke="#14532D"/>
      ${screwHead(190, 340, 5)}
      ${screwHead(245, 340, 5)}
      ${screwHead(300, 340, 5)}
      ${screwHead(500, 340, 5)}
      ${screwHead(555, 340, 5)}
      ${screwHead(610, 340, 5)}
      <text x="285" y="368" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#1E3A8A">Barramento Neutro (N)</text>
      <text x="595" y="368" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#14532D">Barramento Terra (PE)</text>
    </g>

    ${calloutPin(112, 92, 1, 178, 154)}
    ${calloutPin(422, 90, 2, 422, 128)}
    ${calloutPin(776, 152, 3, 710, 200)}
    ${calloutPin(120, 340, 4, 155, 340)}
  `;

  return buildSvgShell(
    title || 'Quadro Elétrico de Distribuição em Calha DIN',
    'Disjuntor geral, proteção diferencial (DR), disjuntores parciais, barramento pente e bornes N/PE',
    [
      'Disjuntor Geral de corte e proteção',
      'Barramento pente em cobre',
      'Calha DIN com disjuntores parciais e DR',
      'Barramentos separados Neutro (N) e Terra (PE)',
    ],
    body,
    palette
  );
}

function buildOverloadCurveSvg(title: string, palette: DocumentPalette): string {
  const gridX = Array.from({ length: 7 }, (_, i) => {
    const x = 130 + i * 95;
    return `<line x1="${x}" y1="104" x2="${x}" y2="366" stroke="#CBD5E1" stroke-width="1"/>
      <text x="${x}" y="384" text-anchor="middle" font-family="monospace" font-size="10.5" fill="#475569">${[1, 1.45, 3, 5, 10, 14, 20][i]}×In</text>`;
  }).join('\n');

  const body = `
    <rect x="130" y="104" width="210" height="262" fill="#FEF3C7" opacity="0.55"/>
    <rect x="340" y="104" width="360" height="262" fill="#FEE2E2" opacity="0.45"/>
    ${gridX}
    <line x1="130" y1="366" x2="720" y2="366" stroke="#0F172A" stroke-width="2.4" marker-end="url(#arrowDark)"/>
    <line x1="130" y1="366" x2="130" y2="96" stroke="#0F172A" stroke-width="2.4" marker-end="url(#arrowDark)"/>
    <text x="122" y="114" text-anchor="end" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#0F172A">Tempo t (s)</text>
    <text x="728" y="370" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#0F172A">Corrente I / In</text>

    <!-- Curva Térmica e Magnética B, C, D -->
    <path d="M 152 120 Q 220 220, 320 284 L 332 342 L 700 342" fill="none" stroke="#16A34A" stroke-width="3.5"/>
    <path d="M 164 120 Q 250 225, 415 284 L 430 348 L 700 348" fill="none" stroke="#0284C7" stroke-width="3.5"/>
    <path d="M 178 120 Q 285 232, 510 284 L 526 354 L 700 354" fill="none" stroke="#DC2626" stroke-width="3.5"/>

    <text x="235" y="128" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#B45309">ZONA TÉRMICA (SOBRECARGA)</text>
    <text x="530" y="128" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#991B1B">ZONA MAGNÉTICA (CURTO-CIRCUITO)</text>

    <!-- Painel lateral das curvas -->
    <rect x="742" y="114" width="144" height="148" rx="6" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5" filter="url(#shadowSoft)"/>
    <line x1="756" y1="142" x2="788" y2="142" stroke="#16A34A" stroke-width="3.5"/>
    <text x="796" y="146" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="#0F172A">Curva B (3–5×In)</text>
    <line x1="756" y1="184" x2="788" y2="184" stroke="#0284C7" stroke-width="3.5"/>
    <text x="796" y="188" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="#0F172A">Curva C (5–10×In)</text>
    <line x1="756" y1="226" x2="788" y2="226" stroke="#DC2626" stroke-width="3.5"/>
    <text x="796" y="230" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="#0F172A">Curva D (10–20×In)</text>
  `;

  return buildSvgShell(
    title || 'Curvas Características de Disparo Tempo × Corrente',
    'Atuação térmica lenta na sobrecarga e disparo magnético instantâneo no curto-circuito',
    [
      'Zona térmica (lâmina bimetálica)',
      'Zona magnética (bobina de corte rápido)',
      'Curva B — cargas resistivas',
      'Curva C — uso geral e tomadas',
      'Curva D — motores e transformadores',
    ],
    body,
    palette
  );
}

function buildResistorCircuitSvg(title: string, palette: DocumentPalette): string {
  const body = `
    <!-- Malha principal do circuito elétrico DC/Ohm -->
    <path d="M 160 175 L 160 120 L 340 120" fill="none" stroke="#DC2626" stroke-width="5" stroke-linejoin="round"/>
    <path d="M 380 120 L 760 120 L 760 185" fill="none" stroke="#DC2626" stroke-width="5" stroke-linejoin="round"/>
    <path d="M 760 285 L 760 365 L 160 365 L 160 295" fill="none" stroke="#0F172A" stroke-width="5" stroke-linejoin="round"/>

    <!-- Fonte de Alimentação DC -->
    <g filter="url(#shadowSoft)">
      <rect x="118" y="175" width="84" height="120" rx="8" fill="url(#metalDark)" stroke="#0F172A" stroke-width="2"/>
      <line x1="138" y1="215" x2="182" y2="215" stroke="#EF4444" stroke-width="5"/>
      <line x1="148" y1="235" x2="172" y2="235" stroke="#60A5FA" stroke-width="4"/>
      <line x1="138" y1="255" x2="182" y2="255" stroke="#EF4444" stroke-width="5"/>
      <line x1="148" y1="275" x2="172" y2="275" stroke="#60A5FA" stroke-width="4"/>
      <text x="160" y="198" text-anchor="middle" font-family="monospace" font-size="11" font-weight="800" fill="#F8FAFC">FONTE V</text>
      <text x="188" y="192" font-family="monospace" font-size="13" font-weight="900" fill="#EF4444">+</text>
      <text x="188" y="286" font-family="monospace" font-size="14" font-weight="900" fill="#93C5FD">-</text>
    </g>

    <!-- Interruptor / Fusível S1 -->
    <g>
      <circle cx="340" cy="120" r="6" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.5"/>
      <circle cx="382" cy="120" r="6" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.5"/>
      <line x1="340" y1="120" x2="379" y2="108" stroke="#0F172A" stroke-width="4" stroke-linecap="round"/>
      <text x="361" y="96" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#0F172A">Interruptor S1</text>
    </g>

    <!-- Amperímetro em Série (A) -->
    <g filter="url(#shadowSoft)">
      <circle cx="520" cy="120" r="28" fill="#FFFFFF" stroke="#0284C7" stroke-width="3"/>
      <text x="520" y="128" text-anchor="middle" font-family="Arial, sans-serif" font-size="22" font-weight="900" fill="#0284C7">A</text>
      <text x="520" y="162" text-anchor="middle" font-family="monospace" font-size="10.5" font-weight="700" fill="#0369A1">Série: Corrente (I)</text>
    </g>

    <!-- Resistor Cerâmico Detalhado com 4 Faixas de Cor -->
    <g filter="url(#shadowSoft)">
      <path d="M 730 185 Q 722 185, 722 195 L 722 275 Q 722 285, 730 285 L 790 285 Q 798 285, 798 275 L 798 195 Q 798 185, 790 185 Z" fill="#FDE68A" stroke="#92400E" stroke-width="2"/>
      <rect x="722" y="202" width="76" height="10" fill="#78350F"/>
      <rect x="722" y="220" width="76" height="10" fill="#1E293B"/>
      <rect x="722" y="238" width="76" height="10" fill="#DC2626"/>
      <rect x="722" y="260" width="76" height="8" fill="#CA8A04"/>
      <text x="710" y="236" text-anchor="end" font-family="Arial, sans-serif" font-size="12" font-weight="800" fill="#78350F">Resistor (R)</text>
      <text x="710" y="252" text-anchor="end" font-family="monospace" font-size="10.5" font-weight="700" fill="#475569">Código de Cores</text>
    </g>

    <!-- Voltímetro em Paralelo (V) -->
    <path d="M 760 165 L 855 165 L 855 305 L 760 305" fill="none" stroke="#16A34A" stroke-width="2.5" stroke-dasharray="5,3"/>
    <circle cx="855" cy="235" r="24" fill="#FFFFFF" stroke="#16A34A" stroke-width="3" filter="url(#shadowSoft)"/>
    <text x="855" y="243" text-anchor="middle" font-family="Arial, sans-serif" font-size="20" font-weight="900" fill="#15803D">V</text>

    <!-- Sentido da corrente e Bloco Lei de Ohm -->
    <line x1="230" y1="106" x2="295" y2="106" stroke="#DC2626" stroke-width="2.5" marker-end="url(#arrowRed)"/>
    <text x="262" y="96" text-anchor="middle" font-family="monospace" font-size="11" font-weight="800" fill="#DC2626">I = V / R</text>
    <line x1="540" y1="382" x2="430" y2="382" stroke="#0F172A" stroke-width="2.5" marker-end="url(#arrowDark)"/>

    <rect x="305" y="205" width="290" height="110" rx="10" fill="#FFFFFF" stroke="#0284C7" stroke-width="2" filter="url(#shadowSoft)"/>
    <text x="450" y="234" text-anchor="middle" font-family="Arial, sans-serif" font-size="14" font-weight="800" fill="#0F172A">Relação Fundamental (Lei de Ohm)</text>
    <text x="450" y="264" text-anchor="middle" font-family="monospace" font-size="20" font-weight="900" fill="#0284C7">V = R × I   |   P = V × I</text>
    <text x="450" y="294" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" fill="#475569">Tensão medida em paralelo (V) · Corrente em série (A)</text>

    ${calloutPin(112, 140, 1, 145, 195)}
    ${calloutPin(361, 152, 2, 361, 122)}
    ${calloutPin(615, 165, 3, 542, 126)}
    ${calloutPin(655, 295, 4, 725, 240)}
    ${calloutPin(855, 145, 5, 855, 210)}
  `;

  return buildSvgShell(
    title || 'Circuito Elétrico de Carga Resistiva e Medição',
    'Fonte DC, seccionador S1, amperímetro em série, resistor com faixas coloridas e voltímetro em paralelo',
    [
      'Fonte de tensão contínua (V)',
      'Interruptor de manobra S1',
      'Amperímetro A ligado em série',
      'Resistor com faixas de tolerância (R)',
      'Voltímetro V ligado em paralelo',
    ],
    body,
    palette
  );
}

function buildCapacitorSvg(title: string, palette: DocumentPalette): string {
  const eLines = Array.from({ length: 6 }, (_, i) => {
    const y = 165 + i * 32;
    return `<line x1="368" y1="${y}" x2="548" y2="${y}" stroke="#0284C7" stroke-width="2" stroke-dasharray="5,3" marker-end="url(#arrowBlue)"/>`;
  }).join('\n');

  const body = `
    <!-- Terminais condutores externos -->
    <path d="M 150 245 L 330 245" fill="none" stroke="#DC2626" stroke-width="6" stroke-linecap="round"/>
    <path d="M 590 245 L 770 245" fill="none" stroke="#0F172A" stroke-width="6" stroke-linecap="round"/>
    <rect x="130" y="226" width="34" height="38" rx="5" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.5"/>
    <rect x="756" y="226" width="34" height="38" rx="5" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.5"/>
    ${screwHead(147, 245, 6)}
    ${screwHead(773, 245, 6)}
    <text x="118" y="250" text-anchor="end" font-family="monospace" font-size="14" font-weight="900" fill="#DC2626">+Q</text>
    <text x="802" y="250" font-family="monospace" font-size="14" font-weight="900" fill="#0F172A">-Q</text>

    <!-- Invólucro em corte seccional -->
    <rect x="295" y="122" width="330" height="248" rx="14" fill="url(#metalSilver)" fill-opacity="0.3" stroke="#334155" stroke-width="2.4" filter="url(#shadowSoft)"/>

    <!-- Placa Positiva (+Q) -->
    <rect x="330" y="142" width="30" height="208" rx="4" fill="url(#redPole)" stroke="#7F1D1D" stroke-width="2"/>
    <text x="345" y="176" text-anchor="middle" font-family="monospace" font-size="16" font-weight="900" fill="#FFFFFF">+</text>
    <text x="345" y="248" text-anchor="middle" font-family="monospace" font-size="16" font-weight="900" fill="#FFFFFF">+</text>
    <text x="345" y="322" text-anchor="middle" font-family="monospace" font-size="16" font-weight="900" fill="#FFFFFF">+</text>

    <!-- Camada Dielétrica Isolante Central -->
    <rect x="364" y="146" width="192" height="200" rx="4" fill="#FEF3C7" fill-opacity="0.82" stroke="#D97706" stroke-width="1.5"/>
    <rect x="364" y="146" width="192" height="200" rx="4" fill="url(#hatchCut)" opacity="0.22"/>
    ${eLines}
    <rect x="392" y="220" width="136" height="44" rx="6" fill="#FFFFFF" fill-opacity="0.92" stroke="#0284C7" stroke-width="1.5"/>
    <text x="460" y="239" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#0369A1">Campo Elétrico E</text>
    <text x="460" y="255" text-anchor="middle" font-family="monospace" font-size="10.5" font-weight="700" fill="#0F172A">C = ε · A / d</text>

    <!-- Placa Negativa (-Q) -->
    <rect x="560" y="142" width="30" height="208" rx="4" fill="url(#bluePole)" stroke="#1E3A8A" stroke-width="2"/>
    <text x="575" y="176" text-anchor="middle" font-family="monospace" font-size="18" font-weight="900" fill="#FFFFFF">-</text>
    <text x="575" y="248" text-anchor="middle" font-family="monospace" font-size="18" font-weight="900" fill="#FFFFFF">-</text>
    <text x="575" y="322" text-anchor="middle" font-family="monospace" font-size="18" font-weight="900" fill="#FFFFFF">-</text>

    <!-- Cota de distância d -->
    <line x1="360" y1="392" x2="560" y2="392" stroke="#0F172A" stroke-width="1.8" marker-start="url(#arrowDark)" marker-end="url(#arrowDark)"/>
    <text x="460" y="410" text-anchor="middle" font-family="monospace" font-size="11.5" font-weight="800" fill="#0F172A">Espessura Dielétrica (d)</text>

    ${calloutPin(250, 128, 1, 345, 162)}
    ${calloutPin(460, 96, 2, 460, 152)}
    ${calloutPin(670, 128, 3, 575, 162)}
    ${calloutPin(215, 340, 4, 298, 320)}
  `;

  return buildSvgShell(
    title || 'Condensador / Capacitor de Placas Paralelas em Corte',
    'Armazenamento de energia em campo eletrostático entre armaduras separadas por dielétrico',
    [
      'Armadura positiva (+Q) de elevada área A',
      'Material dielétrico isolante e linhas de campo E',
      'Armadura negativa (-Q) oposta',
      'Invólucro isolado e terminais de ligação',
    ],
    body,
    palette
  );
}

function buildRelayContactorSvg(title: string, palette: DocumentPalette): string {
  const coilTurns = Array.from({ length: 12 }, (_, i) => {
    const y = 266 + i * 7.5;
    return `<rect x="210" y="${y}" width="110" height="5.5" rx="2.5" fill="url(#copperCoil)" stroke="#78350F" stroke-width="0.9"/>`;
  }).join('\n');

  const body = `
    <!-- Corpo modular do Contator / Relé de Potência -->
    <rect x="130" y="108" width="660" height="292" rx="12" fill="url(#metalSilver)" stroke="#334155" stroke-width="2.4" filter="url(#shadowSoft)"/>
    <rect x="148" y="124" width="624" height="260" rx="8" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5"/>

    <!-- Bloco Eletromagnético Esquerdo (Bobina + Núcleo Móvel + Mola) -->
    <rect x="172" y="250" width="186" height="114" rx="6" fill="#E2E8F0" stroke="#64748B" stroke-width="1.8"/>
    <path d="M 192 270 L 192 350 L 338 350 L 338 270" fill="none" stroke="#334155" stroke-width="12"/>
    ${coilTurns}
    <rect x="242" y="220" width="46" height="56" rx="4" fill="url(#metalDark)" stroke="#0F172A" stroke-width="1.5"/>
    <!-- Mola de retorno -->
    <path d="M 265 220 L 252 210 L 278 200 L 252 190 L 278 180 L 265 170" fill="none" stroke="#475569" stroke-width="3"/>
    <text x="265" y="158" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#0F172A">Mola de Retorno</text>

    <!-- Bornes A1 / A2 da bobina -->
    <rect x="160" y="346" width="28" height="24" rx="3" fill="url(#brassGrad)" stroke="#713F12"/>
    <rect x="342" y="346" width="28" height="24" rx="3" fill="url(#brassGrad)" stroke="#713F12"/>
    <text x="174" y="384" text-anchor="middle" font-family="monospace" font-size="11" font-weight="800" fill="#DC2626">A1</text>
    <text x="356" y="384" text-anchor="middle" font-family="monospace" font-size="11" font-weight="800" fill="#0F172A">A2</text>

    <!-- Haste de acoplamento mecânico -->
    <rect x="288" y="196" width="380" height="12" rx="4" fill="url(#chromeRod)" stroke="#475569" stroke-width="1.4"/>
    <line x1="265" y1="242" x2="265" y2="212" stroke="#DC2626" stroke-width="2.5" marker-end="url(#arrowRed)"/>

    <!-- Polos de Potência L1-T1, L2-T2, L3-T3 e Auxiliar 13-14 -->
    ${[
      { x: 430, top: 'L1', bot: 'T1', aux: false },
      { x: 525, top: 'L2', bot: 'T2', aux: false },
      { x: 620, top: 'L3', bot: 'T3', aux: false },
      { x: 715, top: '13 NO', bot: '14 NO', aux: true },
    ]
      .map(
        (p) => `
      <g>
        <rect x="${p.x - 24}" y="136" width="48" height="30" rx="4" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.4"/>
        ${screwHead(p.x, 151, 5.5)}
        <text x="${p.x}" y="120" text-anchor="middle" font-family="monospace" font-size="11" font-weight="800" fill="${p.aux ? '#0284C7' : '#DC2626'}">${p.top}</text>
        <!-- Contacto fixo e ponte móvel -->
        <rect x="${p.x - 16}" y="176" width="32" height="10" rx="2" fill="#CBD5E1" stroke="#334155"/>
        <rect x="${p.x - 18}" y="206" width="36" height="14" rx="3" fill="${p.aux ? '#0284C7' : 'url(#copperCoil)'}" stroke="#0F172A"/>
        <rect x="${p.x - 16}" y="294" width="32" height="10" rx="2" fill="#CBD5E1" stroke="#334155"/>
        <rect x="${p.x - 24}" y="314" width="48" height="30" rx="4" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.4"/>
        ${screwHead(p.x, 329, 5.5)}
        <text x="${p.x}" y="362" text-anchor="middle" font-family="monospace" font-size="11" font-weight="800" fill="#0F172A">${p.bot}</text>
      </g>`
      )
      .join('\n')}

    ${calloutPin(105, 310, 1, 210, 310)}
    ${calloutPin(265, 95, 2, 265, 178)}
    ${calloutPin(525, 92, 3, 525, 148)}
    ${calloutPin(785, 210, 4, 735, 212)}
  `;

  return buildSvgShell(
    title || 'Contator Eletromagnético de Potência e Contacto Auxiliar',
    'Bobina de comando A1/A2, armadura móvel com mola de retorno e pontes de contacto L1–L3 / 13–14',
    [
      'Bobina eletromagnética de comando (A1/A2)',
      'Núcleo móvel e mola mecânica de reposição',
      'Contactos principais de potência (L1/T1 a L3/T3)',
      'Contacto auxiliar normalmente aberto (13–14 NO)',
    ],
    body,
    palette
  );
}

function buildPumpValveSvg(title: string, palette: DocumentPalette): string {
  const blades = [0, 60, 120, 180, 240, 300]
    .map((deg) => {
      const rad = (deg * Math.PI) / 180;
      const x2 = 430 + Math.cos(rad) * 68;
      const y2 = 265 + Math.sin(rad) * 68;
      return `<line x1="430" y1="265" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#0284C7" stroke-width="8" stroke-linecap="round"/>`;
    })
    .join('\n');

  const body = `
    <!-- Tubagem de Sucção (Entrada Esquerda) e Descarga (Saída Superior) -->
    <rect x="110" y="232" width="180" height="66" rx="4" fill="url(#metalSilver)" stroke="#334155" stroke-width="2.2"/>
    <rect x="104" y="220" width="18" height="90" rx="3" fill="url(#metalDark)" stroke="#0F172A"/>
    <rect x="462" y="96" width="66" height="120" rx="4" fill="url(#metalSilver)" stroke="#334155" stroke-width="2.2"/>
    <rect x="450" y="90" width="90" height="18" rx="3" fill="url(#metalDark)" stroke="#0F172A"/>

    <!-- Voluta / Carcaça Espiral da Bomba em Corte -->
    <circle cx="430" cy="265" r="118" fill="url(#metalSilver)" stroke="#1E293B" stroke-width="3" filter="url(#shadowSoft)"/>
    <circle cx="430" cy="265" r="96" fill="#0F172A" stroke="#475569" stroke-width="2"/>
    <circle cx="430" cy="265" r="84" fill="#E0F2FE" stroke="#0284C7" stroke-width="2"/>

    <!-- Impulsor / Rotor com pás curvas -->
    ${blades}
    <circle cx="430" cy="265" r="24" fill="url(#brassGrad)" stroke="#713F12" stroke-width="2"/>
    <circle cx="430" cy="265" r="9" fill="url(#metalDark)"/>

    <!-- Válvula de Retenção na Descarga -->
    <rect x="572" y="114" width="188" height="58" rx="6" fill="url(#metalSilver)" stroke="#334155" stroke-width="2"/>
    <path d="M 528 143 L 572 143" stroke="#334155" stroke-width="18"/>
    <polygon points="642,118 690,143 642,168" fill="#FFFFFF" stroke="#DC2626" stroke-width="2.5"/>
    <text x="666" y="192" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#991B1B">Válvula de Retenção</text>

    <!-- Manómetro Analógico de Pressão -->
    <line x1="600" y1="220" x2="600" y2="255" stroke="#334155" stroke-width="6"/>
    <path d="M 520 265 L 600 265 L 600 250" fill="none" stroke="#475569" stroke-width="4"/>
    <circle cx="675" cy="285" r="46" fill="#FFFFFF" stroke="#0F172A" stroke-width="3" filter="url(#shadowSoft)"/>
    <circle cx="675" cy="285" r="38" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.2"/>
    <line x1="675" y1="285" x2="698" y2="262" stroke="#DC2626" stroke-width="3" stroke-linecap="round"/>
    <circle cx="675" cy="285" r="5" fill="#0F172A"/>
    <text x="675" y="312" text-anchor="middle" font-family="monospace" font-size="11" font-weight="800" fill="#0F172A">BAR / PSI</text>

    <!-- Fluxo do Fluido -->
    <line x1="138" y1="265" x2="238" y2="265" stroke="#0284C7" stroke-width="3" marker-end="url(#arrowBlue)"/>
    <text x="188" y="216" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#0369A1">Sucção (Baixa P)</text>
    <line x1="495" y1="195" x2="495" y2="120" stroke="#DC2626" stroke-width="3" marker-end="url(#arrowRed)"/>
    <text x="768" y="147" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#DC2626">Descarga →</text>

    ${calloutPin(270, 145, 1, 355, 195)}
    ${calloutPin(345, 375, 2, 425, 280)}
    ${calloutPin(666, 92, 3, 666, 128)}
    ${calloutPin(765, 285, 4, 720, 285)}
  `;

  return buildSvgShell(
    title || 'Sistema Hidráulico: Bomba Centrífuga, Manómetro e Retenção',
    'Impulsor rotativo em carcaça voluta, entrada de sucção, saída pressurizada e válvula antirretorno',
    [
      'Carcaça voluta e câmara de compressão',
      'Impulsor centrífugo com pás radiais',
      'Válvula de retenção unidirecional',
      'Manómetro analógico de leitura em bar',
    ],
    body,
    palette
  );
}

function buildSolarBatterySvg(title: string, palette: DocumentPalette): string {
  const cells = Array.from({ length: 12 }, (_, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 116 + col * 52;
    const y = 148 + row * 46;
    return `<rect x="${x}" y="${y}" width="46" height="40" rx="3" fill="#1E3A8A" stroke="#93C5FD" stroke-width="1.2"/>`;
  }).join('\n');

  const body = `
    <!-- Painel Fotovoltaico -->
    <g filter="url(#shadowSoft)">
      <rect x="104" y="132" width="176" height="212" rx="8" fill="url(#metalSilver)" stroke="#334155" stroke-width="2.2"/>
      ${cells}
      <text x="192" y="366" text-anchor="middle" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#0F172A">Módulo Solar PV (DC)</text>
    </g>

    <!-- Controlador MPPT -->
    <g filter="url(#shadowSoft)">
      <rect x="352" y="138" width="144" height="104" rx="8" fill="url(#metalDark)" stroke="#0F172A" stroke-width="2"/>
      <rect x="372" y="156" width="104" height="36" rx="4" fill="#064E3B" stroke="#34D399" stroke-width="1.2"/>
      <text x="424" y="179" text-anchor="middle" font-family="monospace" font-size="13" font-weight="800" fill="#6EE7B7">MPPT 98%</text>
      <text x="424" y="218" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="#F8FAFC">Controlador Carga</text>
    </g>

    <!-- Banco de Baterias LiFePO4 -->
    <g filter="url(#shadowSoft)">
      <rect x="352" y="280" width="144" height="96" rx="8" fill="url(#metalSilver)" stroke="#334155" stroke-width="2"/>
      <rect x="372" y="268" width="22" height="12" rx="2" fill="#DC2626"/>
      <rect x="454" y="268" width="22" height="12" rx="2" fill="#0F172A"/>
      <rect x="372" y="302" width="104" height="24" rx="4" fill="#10B981"/>
      <text x="424" y="318" text-anchor="middle" font-family="monospace" font-size="11" font-weight="800" fill="#FFFFFF">48V · 100Ah</text>
      <text x="424" y="352" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#0F172A">Banco Baterias</text>
    </g>

    <!-- Inversor Híbrido DC/AC -->
    <g filter="url(#shadowSoft)">
      <rect x="572" y="154" width="150" height="176" rx="10" fill="#FFFFFF" stroke="#0284C7" stroke-width="2.5"/>
      <rect x="572" y="154" width="150" height="34" rx="8" fill="url(#headerBar)"/>
      <text x="647" y="176" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="800" fill="#FFFFFF">INVERSOR DC/AC</text>
      <text x="647" y="226" text-anchor="middle" font-family="monospace" font-size="18" font-weight="900" fill="#0284C7">230V ~ 50Hz</text>
      <path d="M 602 268 Q 624 238, 647 268 T 692 268" fill="none" stroke="#16A34A" stroke-width="3.2"/>
      <text x="647" y="304" text-anchor="middle" font-family="Arial, sans-serif" font-size="10.5" font-weight="700" fill="#475569">Onda Sinusoidal Pura</text>
    </g>

    <!-- Quadro de Cargas AC -->
    <rect x="774" y="190" width="96" height="104" rx="8" fill="url(#metalDark)" stroke="#0F172A" stroke-width="2" filter="url(#shadowSoft)"/>
    <text x="822" y="236" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="800" fill="#FFFFFF">Cargas AC</text>
    <text x="822" y="256" text-anchor="middle" font-family="monospace" font-size="10.5" fill="#93C5FD">230V Utilização</text>

    <!-- Ligações de Energia -->
    <line x1="280" y1="190" x2="348" y2="190" stroke="#DC2626" stroke-width="3.2" marker-end="url(#arrowRed)"/>
    <line x1="424" y1="242" x2="424" y2="276" stroke="#0284C7" stroke-width="3" marker-end="url(#arrowBlue)"/>
    <line x1="496" y1="190" x2="568" y2="190" stroke="#DC2626" stroke-width="3" marker-end="url(#arrowRed)"/>
    <line x1="496" y1="316" x2="568" y2="274" stroke="#0F172A" stroke-width="3" marker-end="url(#arrowDark)"/>
    <line x1="722" y1="242" x2="770" y2="242" stroke="#0284C7" stroke-width="3.2" marker-end="url(#arrowBlue)"/>

    ${calloutPin(192, 102, 1, 192, 134)}
    ${calloutPin(424, 104, 2, 424, 138)}
    ${calloutPin(424, 404, 3, 424, 374)}
    ${calloutPin(647, 114, 4, 647, 154)}
  `;

  return buildSvgShell(
    title || 'Sistema Fotovoltaico com Controlador MPPT, Baterias e Inversor',
    'Conversão solar fotovoltaica em corrente contínua, regulação MPPT, acumulação e inversão AC 230V',
    [
      'Painel solar fotovoltaico (DC)',
      'Regulador de carga MPPT de alta eficiência',
      'Banco de baterias de armazenamento (48V)',
      'Inversor DC/AC de onda sinusoidal pura',
    ],
    body,
    palette
  );
}

function buildElectrostaticsSvg(title: string, palette: DocumentPalette): string {
  const rodCharges = [
    { x: 132, y: 158, sign: '−' },
    { x: 172, y: 158, sign: '−' },
    { x: 212, y: 158, sign: '−' },
    { x: 252, y: 158, sign: '−' },
    { x: 292, y: 158, sign: '−' },
    { x: 332, y: 158, sign: '−' },
  ]
    .map(
      (c) => `<circle cx="${c.x}" cy="${c.y}" r="11" fill="url(#bluePole)" stroke="#FFFFFF" stroke-width="1.6"/>
      <text x="${c.x}" y="${c.y + 4}" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="900" fill="#FFFFFF">${c.sign}</text>`
    )
    .join('\n');

  const fieldRays = [132, 172, 212, 252, 292, 332]
    .map(
      (x) => `<line x1="${x}" y1="184" x2="${x}" y2="230" stroke="#0284C7" stroke-width="1.8" stroke-dasharray="4,3" marker-end="url(#arrowBlue)"/>`
    )
    .join('\n');

  const body = `
    <!-- Painel esquerdo: Bastão eletrizado atraindo pedaços de papel polarizados -->
    <g filter="url(#shadowSoft)">
      <rect x="44" y="92" width="400" height="316" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.6"/>
      <text x="64" y="116" font-family="Arial, sans-serif" font-size="12.5" font-weight="800" fill="#0F172A">1. Eletrização por Atrito e Indução (Cargas Paradas)</text>

      <!-- Bastão isolante eletrizado (negativo) -->
      <rect x="78" y="140" width="290" height="36" rx="18" fill="url(#metalDark)" stroke="#0F172A" stroke-width="2"/>
      ${rodCharges}
      <text x="386" y="162" font-family="monospace" font-size="10.5" font-weight="800" fill="#1E293B">v = 0 m/s</text>

      <!-- Linhas de campo eletrostático -->
      ${fieldRays}

      <!-- Pedaços de papel neutros polarizados a subir -->
      <g transform="translate(120, 248) rotate(-8)">
        <rect x="0" y="0" width="54" height="28" rx="4" fill="#FEF3C7" stroke="#D97706" stroke-width="1.8"/>
        <circle cx="15" cy="9" r="6" fill="#DC2626"/><text x="15" y="12.5" text-anchor="middle" font-size="10" font-weight="900" fill="#FFFFFF">+</text>
        <circle cx="38" cy="19" r="6" fill="#2563EB"/><text x="38" y="22.5" text-anchor="middle" font-size="10" font-weight="900" fill="#FFFFFF">−</text>
      </g>
      <g transform="translate(206, 240) rotate(5)">
        <rect x="0" y="0" width="58" height="28" rx="4" fill="#FEF3C7" stroke="#D97706" stroke-width="1.8"/>
        <circle cx="16" cy="9" r="6" fill="#DC2626"/><text x="16" y="12.5" text-anchor="middle" font-size="10" font-weight="900" fill="#FFFFFF">+</text>
        <circle cx="41" cy="19" r="6" fill="#2563EB"/><text x="41" y="22.5" text-anchor="middle" font-size="10" font-weight="900" fill="#FFFFFF">−</text>
      </g>
      <g transform="translate(294, 250) rotate(-5)">
        <rect x="0" y="0" width="54" height="28" rx="4" fill="#FEF3C7" stroke="#D97706" stroke-width="1.8"/>
        <circle cx="16" cy="9" r="6" fill="#DC2626"/><text x="16" y="12.5" text-anchor="middle" font-size="10" font-weight="900" fill="#FFFFFF">+</text>
        <circle cx="39" cy="19" r="6" fill="#2563EB"/><text x="39" y="22.5" text-anchor="middle" font-size="10" font-weight="900" fill="#FFFFFF">−</text>
      </g>

      <!-- Mesa / Superfície isolante -->
      <rect x="78" y="316" width="332" height="22" rx="4" fill="url(#metalSilver)" stroke="#64748B" stroke-width="1.5"/>
      <text x="244" y="331" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="700" fill="#0F172A">Superfície Isolante (Papel Polarizado Atraído)</text>
      <rect x="78" y="352" width="332" height="38" rx="6" fill="#EFF6FF" stroke="#BFDBFE"/>
      <text x="244" y="375" text-anchor="middle" font-family="monospace" font-size="11.5" font-weight="800" fill="#1E3A8A">Sem circuito fechado: I = 0 A (Cargas em Repouso)</text>
    </g>

    <!-- Painel direito: Atração vs Repulsão (Lei de Coulomb) -->
    <g filter="url(#shadowSoft)">
      <rect x="472" y="92" width="404" height="316" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.6"/>
      <text x="492" y="116" font-family="Arial, sans-serif" font-size="12.5" font-weight="800" fill="#0F172A">2. Força Eletrostática — Lei de Coulomb</text>

      <!-- Atração (+ e -) -->
      <rect x="494" y="136" width="360" height="106" rx="8" fill="#F0FDF4" stroke="#86EFAC" stroke-width="1.5"/>
      <text x="510" y="156" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#166534">Sinais Opostos → ATRAÇÃO</text>
      <circle cx="568" cy="196" r="24" fill="url(#redPole)" stroke="#7F1D1D" stroke-width="2"/>
      <text x="568" y="203" text-anchor="middle" font-family="Arial, sans-serif" font-size="22" font-weight="900" fill="#FFFFFF">+</text>
      <line x1="600" y1="196" x2="652" y2="196" stroke="#16A34A" stroke-width="3.2" marker-end="url(#arrowDark)"/>
      <line x1="744" y1="196" x2="692" y2="196" stroke="#16A34A" stroke-width="3.2" marker-end="url(#arrowDark)"/>
      <circle cx="776" cy="196" r="24" fill="url(#bluePole)" stroke="#1E3A8A" stroke-width="2"/>
      <text x="776" y="203" text-anchor="middle" font-family="Arial, sans-serif" font-size="22" font-weight="900" fill="#FFFFFF">−</text>

      <!-- Repulsão (+ e +) -->
      <rect x="494" y="256" width="360" height="106" rx="8" fill="#FEF2F2" stroke="#FCA5A5" stroke-width="1.5"/>
      <text x="510" y="276" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#991B1B">Sinais Iguais → REPULSÃO</text>
      <line x1="564" y1="316" x2="514" y2="316" stroke="#DC2626" stroke-width="3.2" marker-end="url(#arrowRed)"/>
      <circle cx="596" cy="316" r="24" fill="url(#redPole)" stroke="#7F1D1D" stroke-width="2"/>
      <text x="596" y="323" text-anchor="middle" font-family="Arial, sans-serif" font-size="22" font-weight="900" fill="#FFFFFF">+</text>
      <circle cx="748" cy="316" r="24" fill="url(#redPole)" stroke="#7F1D1D" stroke-width="2"/>
      <text x="748" y="323" text-anchor="middle" font-family="Arial, sans-serif" font-size="22" font-weight="900" fill="#FFFFFF">+</text>
      <line x1="780" y1="316" x2="830" y2="316" stroke="#DC2626" stroke-width="3.2" marker-end="url(#arrowRed)"/>

      <text x="674" y="388" text-anchor="middle" font-family="monospace" font-size="12" font-weight="800" fill="#0F172A">F = k · |q1 · q2| / r²</text>
    </g>

    ${calloutPin(210, 122, 1, 210, 148)}
    ${calloutPin(235, 294, 2, 235, 268)}
    ${calloutPin(672, 180, 3, 672, 196)}
    ${calloutPin(672, 296, 4, 672, 316)}
  `;

  return buildSvgShell(
    sanitizeSvgNoSara(title || 'Eletrostática — Cargas Elétricas em Repouso e Lei de Coulomb'),
    'Fenómenos com cargas estacionárias: eletrização, polarização e interação elétrica sem corrente contínua',
    [
      'Bastão isolante carregado (cargas em repouso)',
      'Papel polarizado atraído por indução eletrostática',
      'Atração entre cargas elétricas de sinais opostos (+ / −)',
      'Repulsão entre cargas de mesmo sinal (+ / +)',
    ],
    body,
    palette
  );
}

function buildElectrodynamicsSvg(title: string, palette: DocumentPalette): string {
  const electrons = [308, 376, 444, 512, 580]
    .map(
      (x) => `<g>
        <circle cx="${x}" cy="336" r="12" fill="url(#bluePole)" stroke="#FFFFFF" stroke-width="1.6"/>
        <text x="${x}" y="340" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="900" fill="#FFFFFF">e⁻</text>
        <line x1="${x + 15}" y1="336" x2="${x + 36}" y2="336" stroke="#0284C7" stroke-width="2.4" marker-end="url(#arrowBlue)"/>
      </g>`
    )
    .join('\n');

  const body = `
    <!-- Circuito fechado com pilha, interruptor, condutor e lâmpada acesa -->
    <!-- Bateria / Pilha 12V à esquerda -->
    <g filter="url(#shadowSoft)">
      <rect x="92" y="176" width="84" height="148" rx="10" fill="url(#metalDark)" stroke="#0F172A" stroke-width="2"/>
      <rect x="122" y="160" width="24" height="16" rx="3" fill="url(#brassGrad)" stroke="#78350F"/>
      <rect x="104" y="196" width="60" height="44" rx="4" fill="#DC2626"/>
      <text x="134" y="224" text-anchor="middle" font-family="Arial, sans-serif" font-size="18" font-weight="900" fill="#FFFFFF">+</text>
      <rect x="104" y="256" width="60" height="44" rx="4" fill="#1E293B" stroke="#475569"/>
      <text x="134" y="284" text-anchor="middle" font-family="Arial, sans-serif" font-size="18" font-weight="900" fill="#93C5FD">−</text>
      <text x="134" y="346" text-anchor="middle" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#0F172A">Fonte / Pilha (U = 12 V)</text>
    </g>

    <!-- Condutor superior com corrente convencional I -->
    <line x1="134" y1="160" x2="134" y2="120" stroke="#DC2626" stroke-width="5"/>
    <line x1="134" y1="120" x2="368" y2="120" stroke="#DC2626" stroke-width="5" marker-end="url(#arrowRed)"/>
    <line x1="478" y1="120" x2="740" y2="120" stroke="#DC2626" stroke-width="5" marker-end="url(#arrowRed)"/>
    <line x1="740" y1="120" x2="740" y2="178" stroke="#DC2626" stroke-width="5"/>
    <text x="278" y="106" text-anchor="middle" font-family="monospace" font-size="12" font-weight="800" fill="#DC2626">Corrente Convencional I →</text>

    <!-- Interruptor S1 Fechado -->
    <g filter="url(#shadowSoft)">
      <rect x="356" y="96" width="134" height="48" rx="8" fill="#FFFFFF" stroke="#334155" stroke-width="1.8"/>
      <circle cx="378" cy="120" r="6" fill="#0F172A"/>
      <circle cx="468" cy="120" r="6" fill="#0F172A"/>
      <line x1="378" y1="120" x2="468" y2="112" stroke="#16A34A" stroke-width="4"/>
      <text x="423" y="138" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="800" fill="#166534">Interruptor S1 (Fechado)</text>
    </g>

    <!-- Lâmpada Acesa à direita -->
    <g filter="url(#shadowSoft)">
      <circle cx="740" cy="222" r="56" fill="#FEF08A" fill-opacity="0.45"/>
      <circle cx="740" cy="222" r="40" fill="#FEF9C3" stroke="#EAB308" stroke-width="2.6"/>
      <!-- Filamento incandescente -->
      <path d="M 724 236 L 732 206 L 740 226 L 748 206 L 756 236" fill="none" stroke="#EA580C" stroke-width="3.2" stroke-linejoin="round"/>
      <!-- Casquilho -->
      <rect x="720" y="260" width="40" height="28" rx="4" fill="url(#metalSilver)" stroke="#475569" stroke-width="1.6"/>
      <!-- Raios de luz -->
      <line x1="794" y1="194" x2="818" y2="180" stroke="#F59E0B" stroke-width="2.6"/>
      <line x1="802" y1="222" x2="828" y2="222" stroke="#F59E0B" stroke-width="2.6"/>
      <line x1="794" y1="250" x2="818" y2="264" stroke="#F59E0B" stroke-width="2.6"/>
      <text x="740" y="308" text-anchor="middle" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#0F172A">Lâmpada Acesa (Carga R)</text>
    </g>

    <!-- Condutor inferior ampliado em corte: fluxo real de eletrões livres -->
    <line x1="740" y1="288" x2="740" y2="336" stroke="#1E3A8A" stroke-width="5"/>
    <line x1="740" y1="336" x2="646" y2="336" stroke="#1E3A8A" stroke-width="5"/>
    <line x1="256" y1="336" x2="176" y2="336" stroke="#1E3A8A" stroke-width="5"/>

    <g filter="url(#shadowSoft)">
      <rect x="256" y="302" width="390" height="68" rx="12" fill="url(#copperCoil)" stroke="#78350F" stroke-width="2.4"/>
      <rect x="268" y="312" width="366" height="48" rx="8" fill="#FFFBEB" stroke="#D97706" stroke-width="1.2"/>
      ${electrons}
      <text x="451" y="388" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#0F172A">Corte do Fio de Cobre — Movimento Ordenado de Eletrões (I = ΔQ / Δt)</text>
    </g>

    <!-- Fórmula resumo -->
    <rect x="280" y="184" width="320" height="78" rx="8" fill="#EFF6FF" stroke="#93C5FD" stroke-width="1.5"/>
    <text x="440" y="210" text-anchor="middle" font-family="monospace" font-size="14" font-weight="900" fill="#1E3A8A">I = ΔQ / Δt  |  U = R · I</text>
    <text x="440" y="232" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="600" fill="#334155">Circuito fechado permite fluxo contínuo de cargas</text>
    <text x="440" y="249" text-anchor="middle" font-family="Arial, sans-serif" font-size="10.5" font-weight="700" fill="#0284C7">Energia elétrica → Luz e calor no filamento</text>

    ${calloutPin(100, 140, 1, 134, 176)}
    ${calloutPin(423, 86, 2, 423, 112)}
    ${calloutPin(740, 154, 3, 740, 182)}
    ${calloutPin(451, 286, 4, 451, 312)}
  `;

  return buildSvgShell(
    sanitizeSvgNoSara(title || 'Eletrodinâmica — Cargas Elétricas em Movimento e Corrente Contínua'),
    'Circuito fechado com fonte de tensão, interruptor, fio condutor em corte e carga ativa',
    [
      'Fonte de tensão contínua (diferença de potencial U)',
      'Interruptor de comando em circuito fechado',
      'Carga elétrica ativa (lâmpada incandescente / LED)',
      'Condutor metálico com movimento ordenado de eletrões (e⁻)',
    ],
    body,
    palette
  );
}

function buildElectrostaticsVsElectrodynamicsSvg(title: string, palette: DocumentPalette): string {
  const electrons = [536, 594, 652, 710]
    .map(
      (x) => `<circle cx="${x}" cy="318" r="10" fill="url(#bluePole)" stroke="#FFFFFF" stroke-width="1.5"/>
      <text x="${x}" y="321.5" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="900" fill="#FFFFFF">e⁻</text>
      <line x1="${x + 12}" y1="318" x2="${x + 28}" y2="318" stroke="#0284C7" stroke-width="2.2" marker-end="url(#arrowBlue)"/>`
    )
    .join('\n');

  const body = `
    <!-- LADO ESQUERDO: ELETROSTÁTICA -->
    <g filter="url(#shadowSoft)">
      <rect x="36" y="88" width="406" height="328" rx="10" fill="#FFFFFF" stroke="#0284C7" stroke-width="2.2"/>
      <rect x="36" y="88" width="406" height="36" rx="10" fill="#0369A1"/>
      <text x="239" y="111" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="800" fill="#FFFFFF">ELETROSTÁTICA — Cargas em Repouso</text>

      <!-- Bastão carregado -->
      <rect x="82" y="152" width="290" height="34" rx="17" fill="url(#metalDark)" stroke="#0F172A" stroke-width="2"/>
      <circle cx="122" cy="169" r="10" fill="url(#redPole)"/><text x="122" y="173" text-anchor="middle" font-size="12" font-weight="900" fill="#FFFFFF">+</text>
      <circle cx="176" cy="169" r="10" fill="url(#redPole)"/><text x="176" y="173" text-anchor="middle" font-size="12" font-weight="900" fill="#FFFFFF">+</text>
      <circle cx="230" cy="169" r="10" fill="url(#redPole)"/><text x="230" y="173" text-anchor="middle" font-size="12" font-weight="900" fill="#FFFFFF">+</text>
      <circle cx="284" cy="169" r="10" fill="url(#redPole)"/><text x="284" y="173" text-anchor="middle" font-size="12" font-weight="900" fill="#FFFFFF">+</text>
      <circle cx="338" cy="169" r="10" fill="url(#redPole)"/><text x="338" y="173" text-anchor="middle" font-size="12" font-weight="900" fill="#FFFFFF">+</text>

      <!-- Linhas de atração -->
      <line x1="150" y1="194" x2="150" y2="236" stroke="#0284C7" stroke-width="2" stroke-dasharray="4,3" marker-end="url(#arrowBlue)"/>
      <line x1="238" y1="194" x2="238" y2="236" stroke="#0284C7" stroke-width="2" stroke-dasharray="4,3" marker-end="url(#arrowBlue)"/>
      <line x1="320" y1="194" x2="320" y2="236" stroke="#0284C7" stroke-width="2" stroke-dasharray="4,3" marker-end="url(#arrowBlue)"/>

      <!-- Pedaços de papel -->
      <rect x="122" y="246" width="56" height="26" rx="4" fill="#FEF3C7" stroke="#D97706" stroke-width="1.6"/>
      <text x="150" y="263" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="800" fill="#92400E">− Papel +</text>
      <rect x="210" y="246" width="56" height="26" rx="4" fill="#FEF3C7" stroke="#D97706" stroke-width="1.6"/>
      <text x="238" y="263" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="800" fill="#92400E">− Papel +</text>
      <rect x="294" y="246" width="56" height="26" rx="4" fill="#FEF3C7" stroke="#D97706" stroke-width="1.6"/>
      <text x="322" y="263" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="800" fill="#92400E">− Papel +</text>

      <rect x="64" y="300" width="350" height="96" rx="8" fill="#F0F9FF" stroke="#BAE6FD"/>
      <text x="239" y="324" text-anchor="middle" font-family="monospace" font-size="12" font-weight="800" fill="#0369A1">v = 0 m/s  |  I = 0 A</text>
      <text x="239" y="346" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="#0F172A">• Sem fluxo contínuo num circuito</text>
      <text x="239" y="366" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="#0F172A">• Atrito, contacto e indução (Lei de Coulomb)</text>
      <text x="239" y="384" text-anchor="middle" font-family="monospace" font-size="10.5" font-weight="700" fill="#475569">F = k · |q1 · q2| / r²</text>
    </g>

    <!-- DIVISOR CENTRAL VS -->
    <circle cx="460" cy="252" r="20" fill="#0F172A" stroke="#FFFFFF" stroke-width="2.5" filter="url(#shadowSoft)"/>
    <text x="460" y="257" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="900" fill="#FFFFFF">VS</text>

    <!-- LADO DIREITO: ELETRODINÂMICA -->
    <g filter="url(#shadowSoft)">
      <rect x="478" y="88" width="406" height="328" rx="10" fill="#FFFFFF" stroke="#DC2626" stroke-width="2.2"/>
      <rect x="478" y="88" width="406" height="36" rx="10" fill="#B91C1C"/>
      <text x="681" y="111" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="800" fill="#FFFFFF">ELETRODINÂMICA — Cargas em Movimento</text>

      <!-- Pilha à esquerda do mini-circuito -->
      <rect x="506" y="168" width="46" height="86" rx="6" fill="url(#metalDark)" stroke="#0F172A" stroke-width="1.8"/>
      <text x="529" y="196" text-anchor="middle" font-size="15" font-weight="900" fill="#F87171">+</text>
      <text x="529" y="234" text-anchor="middle" font-size="15" font-weight="900" fill="#93C5FD">−</text>
      <text x="529" y="216" text-anchor="middle" font-family="monospace" font-size="10" font-weight="800" fill="#FFFFFF">12V</text>

      <!-- Fios superior e inferior -->
      <line x1="529" y1="168" x2="529" y2="146" stroke="#DC2626" stroke-width="4"/>
      <line x1="529" y1="146" x2="808" y2="146" stroke="#DC2626" stroke-width="4" marker-end="url(#arrowRed)"/>
      <line x1="808" y1="146" x2="808" y2="180" stroke="#DC2626" stroke-width="4"/>
      <text x="676" y="139" text-anchor="middle" font-family="monospace" font-size="10.5" font-weight="800" fill="#DC2626">Corrente I →</text>

      <!-- Lâmpada acesa -->
      <circle cx="808" cy="212" r="30" fill="#FEF08A" stroke="#EAB308" stroke-width="2.2"/>
      <path d="M 796 222 L 802 198 L 808 214 L 814 198 L 820 222" fill="none" stroke="#EA580C" stroke-width="2.6"/>
      <text x="808" y="256" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="800" fill="#0F172A">Lâmpada</text>

      <!-- Condutor com eletrões em movimento -->
      <line x1="808" y1="242" x2="808" y2="318" stroke="#1E3A8A" stroke-width="4"/>
      <line x1="808" y1="318" x2="746" y2="318" stroke="#1E3A8A" stroke-width="4"/>
      <line x1="529" y1="254" x2="529" y2="318" stroke="#1E3A8A" stroke-width="4"/>
      <rect x="518" y="294" width="234" height="46" rx="8" fill="#FFFBEB" stroke="#D97706" stroke-width="1.8"/>
      ${electrons}

      <rect x="506" y="348" width="350" height="52" rx="8" fill="#FEF2F2" stroke="#FECACA"/>
      <text x="681" y="369" text-anchor="middle" font-family="monospace" font-size="12" font-weight="800" fill="#991B1B">I = ΔQ / Δt &gt; 0  |  U = R · I</text>
      <text x="681" y="388" text-anchor="middle" font-family="Arial, sans-serif" font-size="10.5" font-weight="700" fill="#0F172A">Fluxo ordenado contínuo em circuito fechado</text>
    </g>

    ${calloutPin(239, 134, 1, 239, 152)}
    ${calloutPin(238, 286, 2, 238, 272)}
    ${calloutPin(529, 162, 3, 529, 180)}
    ${calloutPin(642, 282, 4, 642, 306)}
  `;

  return buildSvgShell(
    sanitizeSvgNoSara(title || 'Comparação Física: Eletrostática vs Eletrodinâmica'),
    'Diferença visual entre cargas elétricas paradas (equilíbrio) e cargas em movimento ordenado num circuito',
    [
      'Bastão eletrizado com cargas estáticas (sem corrente)',
      'Papel polarizado atraído por campo eletrostático',
      'Fonte de tensão (diferença de potencial U)',
      'Eletrões livres em movimento ordenado (corrente I)',
    ],
    body,
    palette
  );
}

function buildOerstedSvg(title: string, palette: DocumentPalette): string {
  const body = `
    <!-- Painel Esquerdo: ANTES (Chave Aberta, I = 0 A) -->
    <g filter="url(#shadowSoft)">
      <rect x="44" y="88" width="404" height="320" rx="12" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.8"/>
      <rect x="44" y="88" width="404" height="36" rx="12" fill="#334155"/>
      <text x="246" y="111" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="800" fill="#FFFFFF">ANTES: Chave Aberta (I = 0 A) — Agulha para o Norte</text>

      <!-- Pilha 1,5V -->
      <rect x="74" y="210" width="46" height="82" rx="6" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.8"/>
      <rect x="87" y="198" width="20" height="12" rx="3" fill="#CBD5E1" stroke="#334155"/>
      <text x="97" y="246" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#0F172A">1,5 V</text>
      <text x="97" y="264" text-anchor="middle" font-family="monospace" font-size="10" font-weight="700" fill="#DC2626">+   -</text>

      <!-- Circuito com fio reto superior e interruptor aberto -->
      <path d="M 97 198 L 97 154 L 392 154 L 392 344 L 250 344" fill="none" stroke="url(#copperCoil)" stroke-width="5.5" stroke-linecap="round"/>
      <path d="M 97 292 L 97 344 L 185 344" fill="none" stroke="#334155" stroke-width="4.5" stroke-linecap="round"/>
      <!-- Interruptor aberto -->
      <circle cx="185" cy="344" r="4.5" fill="#0F172A"/>
      <circle cx="250" cy="344" r="4.5" fill="#0F172A"/>
      <line x1="185" y1="344" x2="238" y2="318" stroke="#DC2626" stroke-width="3.5" stroke-linecap="round"/>
      <text x="218" y="366" text-anchor="middle" font-family="Arial, sans-serif" font-size="10.5" font-weight="700" fill="#475569">Chave aberta (sem corrente)</text>

      <!-- Fio condutor reto acima da bússola -->
      <line x1="168" y1="154" x2="342" y2="154" stroke="#B45309" stroke-width="7"/>
      <text x="255" y="142" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="#78350F">Fio condutor reto (I = 0)</text>

      <!-- Bússola abaixo do fio com agulha apontando Norte (vertical/paralela) -->
      <circle cx="255" cy="242" r="56" fill="#FFFFFF" stroke="#334155" stroke-width="3"/>
      <circle cx="255" cy="242" r="48" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1.2"/>
      <text x="255" y="206" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#DC2626">N</text>
      <text x="255" y="286" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#1D4ED8">S</text>
      <text x="216" y="246" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="700" fill="#64748B">O</text>
      <text x="294" y="246" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="700" fill="#64748B">E</text>
      <!-- Agulha alinhada ao Norte (0 graus) -->
      <polygon points="255,208 263,242 247,242" fill="#DC2626"/>
      <polygon points="255,276 263,242 247,242" fill="#1D4ED8"/>
      <circle cx="255" cy="242" r="4.5" fill="#0F172A"/>
      <text x="255" y="314" text-anchor="middle" font-family="Arial, sans-serif" font-size="10.5" font-weight="700" fill="#0F172A">Agulha imóvel rumo ao Norte</text>
    </g>

    <!-- Seta de transição -->
    <line x1="452" y1="248" x2="468" y2="248" stroke="#0284C7" stroke-width="3" marker-end="url(#arrowBlue)"/>

    <!-- Painel Direito: DEPOIS (Chave Fechada, I > 0 -> Agulha Desviada + Campo Circular B) -->
    <g filter="url(#shadowSoft)">
      <rect x="472" y="88" width="404" height="320" rx="12" fill="#EFF6FF" stroke="#0284C7" stroke-width="2"/>
      <rect x="472" y="88" width="404" height="36" rx="12" fill="#0369A1"/>
      <text x="674" y="111" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="800" fill="#FFFFFF">DEPOIS: Corrente Ativa (I &gt; 0) — Agulha Desvia</text>

      <!-- Pilha 1,5V -->
      <rect x="502" y="210" width="46" height="82" rx="6" fill="url(#brassGrad)" stroke="#713F12" stroke-width="1.8"/>
      <rect x="515" y="198" width="20" height="12" rx="3" fill="#CBD5E1" stroke="#334155"/>
      <text x="525" y="246" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#0F172A">1,5 V</text>
      <text x="525" y="264" text-anchor="middle" font-family="monospace" font-size="10" font-weight="700" fill="#DC2626">+   -</text>

      <!-- Circuito fechado com corrente I -->
      <path d="M 525 198 L 525 154 L 820 154 L 820 344 L 525 344 L 525 292" fill="none" stroke="url(#copperCoil)" stroke-width="5.5" stroke-linecap="round"/>
      <!-- Interruptor fechado -->
      <circle cx="615" cy="344" r="4.5" fill="#16A34A"/>
      <circle cx="680" cy="344" r="4.5" fill="#16A34A"/>
      <line x1="615" y1="344" x2="680" y2="344" stroke="#16A34A" stroke-width="4"/>
      <text x="648" y="366" text-anchor="middle" font-family="Arial, sans-serif" font-size="10.5" font-weight="700" fill="#15803D">Chave fechada (corrente I)</text>

      <!-- Setas de corrente no fio reto -->
      <line x1="590" y1="154" x2="645" y2="154" stroke="#DC2626" stroke-width="3" marker-end="url(#arrowRed)"/>
      <line x1="695" y1="154" x2="755" y2="154" stroke="#DC2626" stroke-width="3" marker-end="url(#arrowRed)"/>
      <text x="675" y="141" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#DC2626">Corrente elétrica I no fio reto</text>

      <!-- Linhas circulares de Campo Magnético B à volta do fio -->
      <ellipse cx="680" cy="154" rx="22" ry="42" fill="none" stroke="#0284C7" stroke-width="2" stroke-dasharray="5,3"/>
      <ellipse cx="720" cy="154" rx="16" ry="30" fill="none" stroke="#0284C7" stroke-width="1.8" stroke-dasharray="4,3"/>
      <polygon points="702,154 696,144 708,144" fill="#0284C7"/>
      <text x="772" y="180" font-family="Arial, sans-serif" font-size="10.5" font-weight="800" fill="#0369A1">Campo B circular</text>

      <!-- Bússola com agulha CLARAMENTE DESVIADA (~70 graus) -->
      <circle cx="680" cy="248" r="56" fill="#FFFFFF" stroke="#0369A1" stroke-width="3"/>
      <circle cx="680" cy="248" r="48" fill="#F0F9FF" stroke="#BAE6FD" stroke-width="1.2"/>
      <text x="680" y="212" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#64748B">N</text>
      <text x="680" y="292" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#64748B">S</text>
      <text x="641" y="252" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="700" fill="#64748B">O</text>
      <text x="719" y="252" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="700" fill="#64748B">E</text>
      <!-- Arco do ângulo de desvio -->
      <path d="M 680 222 A 26 26 0 0 1 704 239" fill="none" stroke="#F59E0B" stroke-width="2.5"/>
      <!-- Agulha desviada a ~70 graus -->
      <g transform="rotate(70 680 248)">
        <polygon points="680,213 688,248 672,248" fill="#DC2626"/>
        <polygon points="680,283 688,248 672,248" fill="#1D4ED8"/>
      </g>
      <circle cx="680" cy="248" r="4.5" fill="#0F172A"/>
      <text x="680" y="319" text-anchor="middle" font-family="Arial, sans-serif" font-size="10.5" font-weight="800" fill="#B45309">Agulha DESVIA perpendicular ao fio</text>
    </g>

    <!-- Barra da lei física real -->
    <rect x="170" y="412" width="580" height="22" rx="6" fill="#0F172A"/>
    <text x="460" y="427" text-anchor="middle" font-family="monospace" font-size="11.5" font-weight="700" fill="#38BDF8">Lei de Biot-Savart: B = (mu0 * I) / (2 * pi * r)   |   Corrente gera Campo Magnético</text>
  `;

  return buildSvgShell(
    title || 'Experiência de Oersted — Corrente Elétrica Gera Campo Magnético',
    'Comparação antes e depois: circuito com pilha, fio condutor reto, campo circular B e desvio real da bússola',
    [
      'Pilha CC (1,5 V) e interruptor de circuito',
      'Fio condutor reto acima da bússola',
      'Linhas de campo magnético circulares B ao redor do fio',
      'Bússola graduada: imóvel no Norte (I = 0) e desviada com corrente (I > 0)',
    ],
    body,
    palette
  );
}

function buildFaradayInductionSvg(title: string, palette: DocumentPalette): string {
  const turns = 12;
  const coilLoops = Array.from({ length: turns }, (_, i) => {
    const x = 490 + i * 18;
    return `<path d="M ${x} 188 C ${x + 7} 188, ${x + 11} 206, ${x + 11} 248 C ${x + 11} 290, ${x + 7} 308, ${x} 308 C ${x - 6} 308, ${x - 7} 290, ${x - 7} 248 C ${x - 7} 206, ${x - 6} 188, ${x} 188 Z" fill="url(#copperCoil)" stroke="#78350F" stroke-width="1.2"/>`;
  }).join('\n');

  const body = `
    <!-- Painel Esquerdo: Íman parado vs em movimento -->
    <g filter="url(#shadowSoft)">
      <rect x="44" y="88" width="832" height="316" rx="14" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.8"/>
      <!-- Íman permanente em barra em movimento -->
      <rect x="148" y="218" width="128" height="60" rx="5" fill="url(#bluePole)" stroke="#1E3A8A" stroke-width="2"/>
      <rect x="276" y="218" width="128" height="60" rx="5" fill="url(#redPole)" stroke="#7F1D1D" stroke-width="2"/>
      <text x="212" y="255" text-anchor="middle" font-family="Arial, sans-serif" font-size="22" font-weight="800" fill="#FFFFFF">S</text>
      <text x="340" y="255" text-anchor="middle" font-family="Arial, sans-serif" font-size="22" font-weight="800" fill="#FFFFFF">N</text>
      <!-- Seta de movimento v -->
      <line x1="390" y1="194" x2="474" y2="194" stroke="#16A34A" stroke-width="3.5" marker-end="url(#arrowGreen)"/>
      <text x="432" y="182" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="800" fill="#15803D">Movimento v</text>

      <!-- Linhas de fluxo magnético entrando na bobina -->
      <path d="M 404 232 C 450 220, 495 215, 560 228" fill="none" stroke="#0284C7" stroke-width="2" stroke-dasharray="6,4" marker-end="url(#arrowBlue)"/>
      <path d="M 404 248 L 570 248" fill="none" stroke="#0284C7" stroke-width="2.2" stroke-dasharray="6,4" marker-end="url(#arrowBlue)"/>
      <path d="M 404 264 C 450 276, 495 282, 560 268" fill="none" stroke="#0284C7" stroke-width="2" stroke-dasharray="6,4" marker-end="url(#arrowBlue)"/>
      <text x="442" y="302" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="#0369A1">Variação de fluxo ΔΦ</text>

      <!-- Tubo isolante da bobina + espiras -->
      <rect x="478" y="196" width="234" height="104" rx="10" fill="url(#metalSilver)" stroke="#475569" stroke-width="1.8"/>
      ${coilLoops}
      <text x="595" y="164" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="800" fill="#78350F">Bobina com N espiras</text>

      <!-- Ligações ao galvanómetro -->
      <path d="M 490 308 L 490 364 L 744 364 L 744 294" fill="none" stroke="#DC2626" stroke-width="4" stroke-linecap="round"/>
      <path d="M 688 308 L 688 340 L 814 340 L 814 294" fill="none" stroke="#0F172A" stroke-width="4" stroke-linecap="round"/>

      <!-- Galvanómetro com ponteiro defletido -->
      <rect x="714" y="158" width="132" height="136" rx="12" fill="#FFFFFF" stroke="#0F172A" stroke-width="2.5"/>
      <path d="M 734 236 A 46 46 0 0 1 826 236" fill="none" stroke="#334155" stroke-width="2"/>
      <text x="780" y="180" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="800" fill="#0F172A">Galvanómetro</text>
      <text x="780" y="274" text-anchor="middle" font-family="monospace" font-size="13" font-weight="800" fill="#0284C7">mA / mV</text>
      <!-- Ponteiro desviado -->
      <line x1="780" y1="242" x2="812" y2="198" stroke="#DC2626" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="780" cy="242" r="5" fill="#0F172A"/>

      <!-- Quadro comparativo antes / durante -->
      <rect x="74" y="330" width="368" height="58" rx="8" fill="#EFF6FF" stroke="#93C5FD"/>
      <text x="90" y="352" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#1E3A8A">Íman parado (v = 0): Fluxo constante → Tensão induzida = 0 V</text>
      <text x="90" y="374" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#15803D">Íman a mover-se (v ≠ 0): Ponteiro desvia → Corrente induzida</text>
    </g>

    <rect x="190" y="410" width="540" height="22" rx="6" fill="#0F172A"/>
    <text x="460" y="425" text-anchor="middle" font-family="monospace" font-size="11.5" font-weight="700" fill="#38BDF8">Lei de Faraday-Lenz: epsilon = -N * (Delta Phi / Delta t)</text>
  `;

  return buildSvgShell(
    title || 'Indução Eletromagnética — Experiência de Faraday',
    'Movimento relativo entre íman N/S e bobina varia o fluxo magnético e gera corrente elétrica medida no galvanómetro',
    [
      'Íman permanente N/S em movimento relativo (v)',
      'Bobina enrolada em cobre com N espiras',
      'Linhas de fluxo magnético variável ΔΦ',
      'Galvanómetro com ponteiro desviado durante o movimento',
    ],
    body,
    palette
  );
}

function buildPhotosynthesisSvg(title: string, palette: DocumentPalette): string {
  const body = `
    <!-- Céu, Sol e Folha / Planta real -->
    <g filter="url(#shadowSoft)">
      <rect x="44" y="88" width="832" height="316" rx="14" fill="#F0FDF4" stroke="#86EFAC" stroke-width="1.8"/>
      <!-- Solo / raízes -->
      <rect x="44" y="328" width="832" height="76" rx="10" fill="#78350F" fill-opacity="0.88"/>
      <path d="M 380 328 Q 365 360 330 385 M 380 328 Q 382 365 385 392 M 380 328 Q 405 358 438 386" fill="none" stroke="#FDE68A" stroke-width="3" stroke-linecap="round"/>

      <!-- Sol e raios luminosos -->
      <circle cx="132" cy="148" r="38" fill="#FACC15" stroke="#EAB308" stroke-width="2.5"/>
      <line x1="176" y1="168" x2="296" y2="214" stroke="#EAB308" stroke-width="3.5" stroke-dasharray="6,4" marker-end="url(#arrowOrange)"/>
      <line x1="166" y1="186" x2="282" y2="236" stroke="#EAB308" stroke-width="3.5" stroke-dasharray="6,4" marker-end="url(#arrowOrange)"/>
      <text x="132" y="206" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="800" fill="#B45309">Energia Luminosa (Sol)</text>

      <!-- Caule e Folha principal detalhada -->
      <path d="M 380 328 L 380 230" stroke="#15803D" stroke-width="9" stroke-linecap="round"/>
      <path d="M 380 250 C 260 220, 230 142, 345 142 C 440 142, 465 210, 380 250 Z" fill="#22C55E" stroke="#166534" stroke-width="2.5"/>
      <line x1="380" y1="248" x2="332" y2="164" stroke="#DCFCE7" stroke-width="2.5"/>
      <line x1="358" y1="210" x2="310" y2="195" stroke="#DCFCE7" stroke-width="1.6"/>
      <line x1="346" y1="190" x2="386" y2="176" stroke="#DCFCE7" stroke-width="1.6"/>
      <text x="348" y="128" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="800" fill="#166534">Folha (Estomas e Clorofila)</text>

      <!-- Cloroplasto Ampliado à Direita -->
      <ellipse cx="678" cy="222" rx="166" ry="88" fill="#DCFCE7" stroke="#15803D" stroke-width="3"/>
      <ellipse cx="678" cy="222" rx="150" ry="74" fill="#86EFAC" fill-opacity="0.45" stroke="#16A34A" stroke-width="1.5"/>
      <text x="678" y="158" text-anchor="middle" font-family="Arial, sans-serif" font-size="12.5" font-weight="800" fill="#14532D">Cloroplasto (Tilacoides + Estroma)</text>
      <!-- Pilhas de tilacoides (grana) -->
      <rect x="590" y="196" width="44" height="10" rx="4" fill="#15803D"/>
      <rect x="590" y="210" width="44" height="10" rx="4" fill="#15803D"/>
      <rect x="590" y="224" width="44" height="10" rx="4" fill="#15803D"/>
      <rect x="660" y="204" width="44" height="10" rx="4" fill="#15803D"/>
      <rect x="660" y="218" width="44" height="10" rx="4" fill="#15803D"/>
      <rect x="730" y="196" width="44" height="10" rx="4" fill="#15803D"/>
      <rect x="730" y="210" width="44" height="10" rx="4" fill="#15803D"/>
      <line x1="634" y1="215" x2="660" y2="215" stroke="#166534" stroke-width="2.5"/>
      <line x1="704" y1="215" x2="730" y2="215" stroke="#166534" stroke-width="2.5"/>

      <!-- Entradas e Saídas reais -->
      <line x1="458" y1="184" x2="528" y2="198" stroke="#475569" stroke-width="3" marker-end="url(#arrowDark)"/>
      <text x="488" y="176" text-anchor="middle" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#334155">Entrada de CO2</text>

      <line x1="388" y1="358" x2="388" y2="294" stroke="#0284C7" stroke-width="3.2" marker-end="url(#arrowBlue)"/>
      <text x="456" y="356" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#BAE6FD">Água (H2O) pelas raízes</text>

      <line x1="762" y1="266" x2="838" y2="286" stroke="#0284C7" stroke-width="3" marker-end="url(#arrowBlue)"/>
      <text x="772" y="304" text-anchor="middle" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#0369A1">Liberta Oxigénio (O2)</text>

      <text x="678" y="264" text-anchor="middle" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#78350F">Produz Glicose (C6H12O6)</text>
    </g>

    <rect x="165" y="410" width="590" height="22" rx="6" fill="#14532D"/>
    <text x="460" y="425" text-anchor="middle" font-family="monospace" font-size="11.5" font-weight="700" fill="#DCFCE7">Equação Global: 6 CO2 + 6 H2O + Energia Solar -> C6H12O6 (Glicose) + 6 O2</text>
  `;

  return buildSvgShell(
    title || 'Fotossíntese — Conversão de Luz Solar em Energia Química',
    'Processo real na folha e cloroplasto: absorção de luz solar, CO2 e H2O para produzir glicose e oxigénio O2',
    [
      'Sol fornecendo energia luminosa à clorofila',
      'Folha com estomas (entrada CO2 / saída O2) e raízes (H2O)',
      'Cloroplasto ampliado com tilacoides e estroma',
      'Produtos finais: glicose (C6H12O6) e oxigénio (O2)',
    ],
    body,
    palette
  );
}

function buildWaterCycleSvg(title: string, palette: DocumentPalette): string {
  const body = `
    <g filter="url(#shadowSoft)">
      <rect x="44" y="88" width="832" height="316" rx="14" fill="#EFF6FF" stroke="#93C5FD" stroke-width="1.8"/>
      <!-- Sol aquecendo o mar -->
      <circle cx="122" cy="146" r="34" fill="#FACC15" stroke="#EAB308" stroke-width="2.5"/>
      <line x1="154" y1="176" x2="210" y2="262" stroke="#F59E0B" stroke-width="2.8" stroke-dasharray="5,4"/>
      <text x="122" y="198" text-anchor="middle" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#B45309">Calor Solar</text>

      <!-- Montanhas e solo à direita -->
      <polygon points="480,322 620,168 740,322" fill="#64748B" stroke="#334155" stroke-width="2"/>
      <polygon points="620,168 656,210 584,210" fill="#FFFFFF"/>
      <polygon points="648,322 778,192 876,322" fill="#475569" stroke="#334155" stroke-width="2"/>
      <rect x="44" y="322" width="832" height="82" rx="8" fill="#78350F" fill-opacity="0.85"/>
      <!-- Oceano / Mar à esquerda -->
      <rect x="44" y="302" width="420" height="58" fill="#0284C7"/>
      <path d="M 44 306 Q 110 296 176 306 T 308 306 T 464 306" fill="none" stroke="#BAE6FD" stroke-width="2.5"/>
      <text x="230" y="336" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="800" fill="#FFFFFF">Oceano / Rio (Estado Líquido)</text>

      <!-- Setas de Evaporação -->
      <path d="M 164 294 C 150 264, 178 238, 164 208" fill="none" stroke="#0369A1" stroke-width="3" marker-end="url(#arrowBlue)"/>
      <path d="M 244 294 C 230 264, 258 238, 244 208" fill="none" stroke="#0369A1" stroke-width="3" marker-end="url(#arrowBlue)"/>
      <text x="206" y="252" text-anchor="middle" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#0369A1">Evaporação (Vapor)</text>

      <!-- Transpiração (árvore na encosta) -->
      <rect x="488" y="274" width="12" height="30" fill="#78350F"/>
      <circle cx="494" cy="258" r="24" fill="#16A34A"/>
      <line x1="494" y1="226" x2="494" y2="188" stroke="#15803D" stroke-width="2.8" marker-end="url(#arrowGreen)"/>
      <text x="488" y="218" text-anchor="middle" font-family="Arial, sans-serif" font-size="10.5" font-weight="800" fill="#15803D">Transpiração</text>

      <!-- Nuvens e Condensação -->
      <path d="M 285 154 C 268 154, 260 132, 282 126 C 290 105, 326 105, 336 124 C 358 122, 366 154, 344 154 Z" fill="#CBD5E1" stroke="#64748B" stroke-width="2"/>
      <line x1="368" y1="138" x2="476" y2="138" stroke="#0284C7" stroke-width="2.5" stroke-dasharray="5,3" marker-end="url(#arrowBlue)"/>
      <text x="422" y="126" text-anchor="middle" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#0F172A">Condensação</text>

      <!-- Nuvem carregada + Precipitação -->
      <path d="M 520 156 C 498 156, 488 128, 514 120 C 526 94, 578 94, 594 118 C 624 116, 634 156, 604 156 Z" fill="#64748B" stroke="#334155" stroke-width="2"/>
      <line x1="532" y1="164" x2="522" y2="198" stroke="#2563EB" stroke-width="2.5"/>
      <line x1="556" y1="164" x2="546" y2="202" stroke="#2563EB" stroke-width="2.5"/>
      <line x1="580" y1="164" x2="570" y2="198" stroke="#2563EB" stroke-width="2.5"/>
      <text x="556" y="138" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#FFFFFF">Precipitação</text>

      <!-- Escoamento e Infiltração de volta ao mar -->
      <path d="M 590 250 L 456 314" fill="none" stroke="#38BDF8" stroke-width="4" marker-end="url(#arrowBlue)"/>
      <text x="692" y="346" text-anchor="middle" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#BAE6FD">Infiltração e Lençol Freático -> Volta ao Mar</text>
      <path d="M 650 368 L 410 368" fill="none" stroke="#38BDF8" stroke-width="3" stroke-dasharray="6,4" marker-end="url(#arrowBlue)"/>
    </g>

    <rect x="180" y="410" width="560" height="22" rx="6" fill="#0F172A"/>
    <text x="460" y="425" text-anchor="middle" font-family="monospace" font-size="11.5" font-weight="700" fill="#38BDF8">Conservação da Massa Hídrica: Evaporação + Transpiração = Precipitação + Escoamento</text>
  `;

  return buildSvgShell(
    title || 'Ciclo Hidrológico (Ciclo da Água)',
    'Movimento contínuo da água na Terra entre os estados líquido, vapor e sólido impulsionado pelo Sol e pela gravidade',
    [
      'Evaporação nos oceanos e transpiração das plantas',
      'Condensação do vapor formando nuvens',
      'Precipitação (chuva e neve) sobre o relevo',
      'Escoamento superficial e infiltração para o lençol freático',
    ],
    body,
    palette
  );
}

function buildJouleEffectSvg(title: string, palette: DocumentPalette): string {
  const body = `
    <g filter="url(#shadowSoft)">
      <rect x="44" y="88" width="832" height="316" rx="14" fill="#FFF7ED" stroke="#FDBA74" stroke-width="1.8"/>
      <!-- Fonte CC à esquerda -->
      <rect x="76" y="180" width="76" height="122" rx="8" fill="#0F172A" stroke="#334155" stroke-width="2"/>
      <text x="114" y="230" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="800" fill="#FBBF24">Fonte U</text>
      <text x="114" y="254" text-anchor="middle" font-family="monospace" font-size="12" font-weight="700" fill="#FFFFFF">I constante</text>

      <!-- Condutor em corte ampliado com rede cristalina e colisões de eletrões -->
      <path d="M 152 212 L 245 212 M 152 278 L 245 278" stroke="#B45309" stroke-width="5"/>
      <rect x="245" y="170" width="420" height="148" rx="14" fill="url(#copperCoil)" fill-opacity="0.22" stroke="#C2410C" stroke-width="3"/>
      <text x="455" y="154" text-anchor="middle" font-family="Arial, sans-serif" font-size="12.5" font-weight="800" fill="#9A3412">Condutor Resistivo R (Eletrões a colidir com Átomos da Rede)</text>

      <!-- Átomos da rede vibrando -->
      <circle cx="320" cy="215" r="14" fill="#EA580C" stroke="#7C2D12" stroke-width="2"/>
      <circle cx="430" cy="215" r="14" fill="#EA580C" stroke="#7C2D12" stroke-width="2"/>
      <circle cx="540" cy="215" r="14" fill="#EA580C" stroke="#7C2D12" stroke-width="2"/>
      <circle cx="375" cy="272" r="14" fill="#EA580C" stroke="#7C2D12" stroke-width="2"/>
      <circle cx="485" cy="272" r="14" fill="#EA580C" stroke="#7C2D12" stroke-width="2"/>
      <circle cx="595" cy="272" r="14" fill="#EA580C" stroke="#7C2D12" stroke-width="2"/>

      <!-- Eletrões em movimento colidindo -->
      <circle cx="282" cy="242" r="8" fill="#0284C7"/>
      <line x1="292" y1="242" x2="314" y2="225" stroke="#0284C7" stroke-width="2.4" marker-end="url(#arrowBlue)"/>
      <circle cx="395" cy="242" r="8" fill="#0284C7"/>
      <line x1="405" y1="242" x2="424" y2="225" stroke="#0284C7" stroke-width="2.4" marker-end="url(#arrowBlue)"/>
      <circle cx="508" cy="242" r="8" fill="#0284C7"/>
      <line x1="518" y1="242" x2="534" y2="225" stroke="#0284C7" stroke-width="2.4" marker-end="url(#arrowBlue)"/>

      <!-- Ondas térmicas Q libertadas -->
      <path d="M 350 164 Q 340 140 356 118" fill="none" stroke="#DC2626" stroke-width="3"/>
      <path d="M 455 164 Q 445 140 461 118" fill="none" stroke="#DC2626" stroke-width="3"/>
      <path d="M 560 164 Q 550 140 566 118" fill="none" stroke="#DC2626" stroke-width="3"/>
      <text x="455" y="108" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="800" fill="#DC2626">Libertação de Calor (Energia Térmica Q)</text>

      <!-- Termómetro Antes / Depois -->
      <rect x="708" y="142" width="136" height="218" rx="10" fill="#FFFFFF" stroke="#EA580C" stroke-width="2"/>
      <text x="776" y="166" text-anchor="middle" font-family="Arial, sans-serif" font-size="11.5" font-weight="800" fill="#0F172A">Temperatura T</text>
      <rect x="766" y="182" width="20" height="122" rx="10" fill="#F1F5F9" stroke="#475569" stroke-width="2"/>
      <rect x="770" y="210" width="12" height="94" rx="6" fill="#DC2626"/>
      <circle cx="776" cy="310" r="15" fill="#DC2626" stroke="#7F1D1D" stroke-width="2"/>
      <text x="776" y="346" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="800" fill="#B91C1C">Sobe de 25 °C -> 85 °C</text>
    </g>

    <rect x="190" y="410" width="540" height="22" rx="6" fill="#0F172A"/>
    <text x="460" y="425" text-anchor="middle" font-family="monospace" font-size="11.5" font-weight="700" fill="#FCA5A5">Lei de Joule: Q = I^2 * R * t   (Joules)</text>
  `;

  return buildSvgShell(
    title || 'Efeito Joule — Conversão de Energia Elétrica em Calor',
    'Colisões dos eletrões com os iões da rede metálica convertem energia elétrica em calor proporcional a I² · R · t',
    [
      'Fonte de tensão U impulsionando corrente I',
      'Condutor de resistência R com rede cristalina',
      'Colisão de eletrões livres gerando calor Q',
      'Termómetro registando o aumento real de temperatura',
    ],
    body,
    palette
  );
}

function wrapSvgNodeLine(text: string, maxCharsPerLine: number): [string, string] {
  const clean = sanitizeSvgNoSara(String(text || '')).trim();
  if (clean.length <= maxCharsPerLine) return [clean, ''];
  const words = clean.split(/\s+/);
  let line1 = '';
  let line2 = '';
  for (const w of words) {
    if (!line2 && (line1 ? `${line1} ${w}` : w).length <= maxCharsPerLine) {
      line1 = line1 ? `${line1} ${w}` : w;
    } else {
      line2 = line2 ? `${line2} ${w}` : w;
    }
  }
  return [line1 || clean.slice(0, maxCharsPerLine), line2];
}

function buildDetailedFlowSvg(diagram: DocumentDiagramSpec, palette: DocumentPalette): string {
  // PROIBIDO inventar template padrão de 4 caixas ("01 Fonte / Excitação -> 02 Meio -> 03 Controlo -> 04 Efeito")
  const explicitValidNodes = (diagram.nodes || [])
    .filter((nd) => nd && nd.title && !containsBannedFourBoxTemplate(`${nd.title} ${nd.detail}`))
    .slice(0, 4);

  if (explicitValidNodes.length < 2) {
    return '';
  }

  const safeTitle = sanitizeSvgNoSara(diagram.title || 'Esquema Técnico');
  const safeCaption = sanitizeSvgNoSara(diagram.caption || 'Relação entre os componentes reais do fenómeno');

  const count = explicitValidNodes.length;
  const startX = 44;
  const gap = 22;
  const boxW = Math.floor((832 - gap * (count - 1)) / count);
  const maxChars = Math.max(18, Math.floor((boxW - 24) / 6.2));

  const cards = explicitValidNodes
    .map((nd, i) => {
      const x = startX + i * (boxW + gap);
      const y = 132 + (i % 2 === 1 && diagram.kind === 'cycle' ? 28 : 0);
      const [titleL1, titleL2] = wrapSvgNodeLine(nd.title, maxChars);
      const [detL1, detL2] = wrapSvgNodeLine(nd.detail || '', maxChars + 2);
      const arrow =
        i < count - 1
          ? `<line x1="${x + boxW}" y1="${y + 96}" x2="${x + boxW + gap - 4}" y2="${y + 96}" stroke="#0284C7" stroke-width="3" marker-end="url(#arrowBlue)"/>`
          : '';
      return `<g filter="url(#shadowSoft)">
        <rect x="${x}" y="${y}" width="${boxW}" height="196" rx="10" fill="#FFFFFF" stroke="${i === 0 ? '#0284C7' : '#334155'}" stroke-width="2"/>
        <rect x="${x}" y="${y}" width="${boxW}" height="44" rx="10" fill="${i % 2 === 0 ? 'url(#headerBar)' : 'url(#metalDark)'}"/>
        <circle cx="${x + 22}" cy="${y + 22}" r="12" fill="#FFFFFF" fill-opacity="0.22"/>
        <text x="${x + 22}" y="${y + 26}" text-anchor="middle" font-family="monospace" font-size="11" font-weight="800" fill="#FFFFFF">${escXml(String(nd.badge || `0${i + 1}`))}</text>
        <text x="${x + 42}" y="${y + 26}" font-family="Arial, sans-serif" font-size="11.5" font-weight="700" fill="#FFFFFF">${escXml(titleL1)}</text>
        <rect x="${x + 10}" y="${y + 54}" width="${boxW - 20}" height="122" rx="6" fill="#F8FAFC" stroke="#E2E8F0"/>
        <text x="${x + 16}" y="${y + 78}" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="#0F172A">${escXml(titleL1)}${titleL2 ? `<tspan x="${x + 16}" dy="15">${escXml(titleL2)}</tspan>` : ''}</text>
        <text x="${x + 16}" y="${titleL2 ? y + 114 : y + 102}" font-family="Arial, sans-serif" font-size="10.2" fill="#334155">${escXml(detL1)}${detL2 ? `<tspan x="${x + 16}" dy="14">${escXml(detL2)}</tspan>` : ''}</text>
      </g>
      ${arrow}`;
    })
    .join('\n');

  const returnLine =
    diagram.kind === 'cycle'
      ? `<path d="M 850 356 C 850 404, 68 404, 68 336" fill="none" stroke="#DC2626" stroke-width="2.2" stroke-dasharray="6,4" marker-end="url(#arrowRed)"/>`
      : '';

  return buildSvgShell(
    safeTitle,
    safeCaption,
    explicitValidNodes.map((n) => `${sanitizeSvgNoSara(n.title)}${n.detail ? ` — ${sanitizeSvgNoSara(n.detail)}` : ''}`),
    `${cards}\n${returnLine}`,
    palette
  );
}

/**
 * Gera ou valida SVG complexo para qualquer diagrama técnico pedido.
 * Nunca devolve template genérico de 4 caixas; se não houver modelo específico nem SVG pesquisado, devolve '' para disparar pesquisa na internet.
 */
export function resolveComplexSvgForDiagram(
  diagram: DocumentDiagramSpec,
  topicContext = '',
  palette: DocumentPalette = DEFAULT_PALETTE
): string {
  const cleanTitle = sanitizeSvgNoSara(diagram.title);
  if (isSvgComplexEnough(diagram.svgMarkup)) {
    return sanitizeSvgNoSara(diagram.svgMarkup!.trim());
  }

  const cachedResearched = getRegisteredResearchedSvg(topicContext, cleanTitle);
  if (cachedResearched) {
    return sanitizeSvgNoSara(cachedResearched);
  }

  const effectiveKind = inferDetailedDiagramSubject(topicContext, cleanTitle, diagram.kind);
  let rawSvg = '';
  switch (effectiveKind) {
    case 'electrostatics':
      rawSvg = buildElectrostaticsSvg(cleanTitle, palette);
      break;
    case 'electrodynamics':
      rawSvg = buildElectrodynamicsSvg(cleanTitle, palette);
      break;
    case 'electrostatics_vs_electrodynamics':
      rawSvg = buildElectrostaticsVsElectrodynamicsSvg(cleanTitle, palette);
      break;
    case 'oersted':
      rawSvg = buildOerstedSvg(cleanTitle, palette);
      break;
    case 'faraday_induction':
      rawSvg = buildFaradayInductionSvg(cleanTitle, palette);
      break;
    case 'photosynthesis':
      rawSvg = buildPhotosynthesisSvg(cleanTitle, palette);
      break;
    case 'water_cycle':
      rawSvg = buildWaterCycleSvg(cleanTitle, palette);
      break;
    case 'joule_effect':
      rawSvg = buildJouleEffectSvg(cleanTitle, palette);
      break;
    case 'coil':
      rawSvg = buildCoilSvg(cleanTitle, palette);
      break;
    case 'magnet':
      rawSvg = buildMagnetSvg(cleanTitle, palette);
      break;
    case 'pneumatic_cylinder':
      rawSvg = buildPneumaticCylinderSvg(cleanTitle, palette);
      break;
    case 'electric_motor':
      rawSvg = buildElectricMotorSvg(cleanTitle, palette);
      break;
    case 'transformer':
      rawSvg = buildTransformerSvg(cleanTitle, palette);
      break;
    case 'circuit_breaker':
      rawSvg = buildCircuitBreakerSvg(cleanTitle, palette);
      break;
    case 'grounding_schema':
      rawSvg = buildGroundingSvg(cleanTitle, palette);
      break;
    case 'electrical_panel':
      rawSvg = buildPanelSvg(cleanTitle, palette);
      break;
    case 'overload_curve':
      rawSvg = buildOverloadCurveSvg(cleanTitle, palette);
      break;
    case 'resistor_circuit':
      rawSvg = buildResistorCircuitSvg(cleanTitle, palette);
      break;
    case 'capacitor':
      rawSvg = buildCapacitorSvg(cleanTitle, palette);
      break;
    case 'relay_contactor':
      rawSvg = buildRelayContactorSvg(cleanTitle, palette);
      break;
    case 'pump_valve':
      rawSvg = buildPumpValveSvg(cleanTitle, palette);
      break;
    case 'solar_battery':
      rawSvg = buildSolarBatterySvg(cleanTitle, palette);
      break;
    default:
      rawSvg = buildDetailedFlowSvg({ ...diagram, title: cleanTitle, kind: effectiveKind }, palette);
      break;
  }
  return rawSvg ? sanitizeSvgNoSara(rawSvg) : '';
}

export function svgMarkupToDataUrl(svg: string): string {
  const clean = String(svg || '').trim();
  if (!clean) return '';
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}`;
}

/**
 * Converte SVG vetorial complexo para PNG de alta resolução (1280x724) para PDF, PowerPoint e Word.
 */
export async function svgMarkupToPngDataUrlAsync(
  svg: string,
  width = 1280,
  height = 724
): Promise<string | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }

  const dataUrl = svgMarkupToDataUrl(svg);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}
