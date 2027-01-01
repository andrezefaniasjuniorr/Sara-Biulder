/**
 * Geometria vetorial e malha wireframe simétrica para o holograma de corpo inteiro da Sara.
 * Sistema de coordenadas normalizado (design space):
 *   - Largura útil (incluindo anéis orbitais): x ∈ [-160, 160]
 *   - Altura útil (anel superior → base projetora): y ∈ [0, 560]
 *   - Corpo da Sara centrado em x = 0, de y ≈ 42 (topo da cabeça) a y ≈ 512 (ponta dos pés)
 */

export interface HolVertex {
  x: number;
  y: number;
  /** Profundidade ligeira (-1 atrás .. +1 frente) para paralaxe subtil 2.5D */
  z: number;
  /** Secção anatómica para animações independentes (respiração, cabeça, pulso de pensamento) */
  part: 'head' | 'neck' | 'torso' | 'armL' | 'armR' | 'pelvis' | 'legL' | 'legR';
}

export interface HolTri {
  a: number;
  b: number;
  c: number;
  /** 0 = fundo suave, 1 = destaque normal, 2 = faceta principal brilhante */
  accent?: number;
}

export interface HolJoint {
  x: number;
  y: number;
  z: number;
  part: HolVertex['part'];
  r: number;
  tint?: 'cyan' | 'ice' | 'pink';
}

export interface HolOrbitalRing {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** Inclinação do eixo da elipse em radianos */
  tilt: number;
  speed: number;
  direction: 1 | -1;
  color: 'cyan' | 'red';
  lineWidth: number;
  alpha: number;
  dashed?: boolean;
  /** Segmentos de arco brilhante (fase inicial + comprimento) */
  arcOnly?: { start: number; span: number };
  /** Pontos luminosos em órbita neste anel */
  nodes?: Array<{ phase: number; r: number }>;
}

export const DESIGN_W = 320;
export const DESIGN_H = 560;
export const CHEST_CORE = { x: 0, y: 170 };
export const HEAD_CENTER = { x: 0, y: 78, rx: 24, ry: 31 };
export const PROJECTOR_BASE = { x: 0, y: 528, rx: 108, ry: 17 };

/** Constrói a malha simétrica triangulada do corpo inteiro uma única vez (zero alocação por frame). */
function buildSaraBodyMesh() {
  const verts: HolVertex[] = [];
  const tris: HolTri[] = [];
  const edges: Array<[number, number]> = [];
  const edgeSet = new Set<string>();

  const addV = (x: number, y: number, z: number, part: HolVertex['part']) => {
    verts.push({ x, y, z, part });
    return verts.length - 1;
  };

  const addEdge = (a: number, b: number) => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      edges.push([a, b]);
    }
  };

  const addTri = (a: number, b: number, c: number, accent = 1) => {
    tris.push({ a, b, c, accent });
    addEdge(a, b);
    addEdge(b, c);
    addEdge(c, a);
  };

  const addQuad = (a: number, b: number, c: number, d: number, accent = 1, flipDiag = false) => {
    if (flipDiag) {
      addTri(a, b, d, accent);
      addTri(b, c, d, accent);
    } else {
      addTri(a, b, c, accent);
      addTri(a, c, d, accent);
    }
  };

  const connectRings = (
    r1: number[],
    r2: number[],
    accent = 1,
    alternate = true
  ) => {
    const n = Math.min(r1.length, r2.length);
    for (let i = 0; i < n - 1; i++) {
      addQuad(r1[i], r1[i + 1], r2[i + 1], r2[i], accent, alternate && i % 2 === 1);
    }
  };

  // === 1. PESCOÇO ===
  const neckRings: number[][] = [];
  const neckRows: Array<{ y: number; hw: number; zf: number }> = [
    { y: 112, hw: 10.5, zf: 0.35 },
    { y: 122, hw: 10.0, zf: 0.35 },
    { y: 132, hw: 11.8, zf: 0.4 },
    { y: 141, hw: 16.5, zf: 0.48 },
  ];
  for (const row of neckRows) {
    const idxs: number[] = [];
    const xs = [-1, -0.58, -0.22, 0.22, 0.58, 1];
    for (const f of xs) {
      const z = (1 - f * f * 0.85) * row.zf;
      idxs.push(addV(f * row.hw, row.y, z, 'neck'));
    }
    neckRings.push(idxs);
  }
  for (let i = 0; i < neckRings.length - 1; i++) {
    connectRings(neckRings[i], neckRings[i + 1], 1);
  }

  // === 2. TRONCO (clavícula → busto → costelas → cintura → anca) ===
  const torsoRows: Array<{
    y: number;
    xs: number[];
    zBoost: number;
    part: HolVertex['part'];
    accent: number;
  }> = [
    // Ombros e clavícula
    { y: 141, xs: [-44, -30, -18, -8, 0, 8, 18, 30, 44], zBoost: 0.45, part: 'torso', accent: 1 },
    // Parte alta do peito
    { y: 155, xs: [-47, -34, -22, -10, 0, 10, 22, 34, 47], zBoost: 0.65, part: 'torso', accent: 1 },
    // Centro do busto / núcleo
    { y: 170, xs: [-42, -31, -21, -11, 0, 11, 21, 31, 42], zBoost: 0.85, part: 'torso', accent: 2 },
    // Linha inferior do busto
    { y: 189, xs: [-35, -26, -18, -9, 0, 9, 18, 26, 35], zBoost: 0.92, part: 'torso', accent: 2 },
    // Costelas superiores
    { y: 205, xs: [-31, -22, -14, -7, 0, 7, 14, 22, 31], zBoost: 0.65, part: 'torso', accent: 1 },
    // Cintura alta
    { y: 224, xs: [-26.5, -19, -12, -6, 0, 6, 12, 19, 26.5], zBoost: 0.52, part: 'torso', accent: 1 },
    // Cintura mais estreita
    { y: 243, xs: [-26, -18.5, -12, -6, 0, 6, 12, 18.5, 26], zBoost: 0.55, part: 'torso', accent: 2 },
    // Topo da bacia / ancas
    { y: 263, xs: [-35, -25, -16, -8, 0, 8, 16, 25, 35], zBoost: 0.65, part: 'pelvis', accent: 1 },
    // Curva cheia da anca
    { y: 284, xs: [-44, -32, -21, -10, 0, 10, 21, 32, 44], zBoost: 0.72, part: 'pelvis', accent: 2 },
    // Base pélvica
    { y: 303, xs: [-47, -34, -22, -11, 0, 11, 22, 34, 47], zBoost: 0.55, part: 'pelvis', accent: 1 },
  ];

  const torsoRings: number[][] = [];
  for (const row of torsoRows) {
    const idxs: number[] = [];
    const maxAbs = row.xs[row.xs.length - 1];
    for (const x of row.xs) {
      const nx = x / maxAbs;
      // Escultura do busto e abdómen no eixo Z para dar sensação 3D real
      const bustBump =
        row.y >= 165 && row.y <= 198
          ? Math.exp(-Math.pow((Math.abs(nx) - 0.42) / 0.25, 2)) * 0.28
          : 0;
      const z = Math.max(0.08, (1 - nx * nx * 0.85) * row.zBoost + bustBump);
      idxs.push(addV(x, row.y, z, row.part));
    }
    torsoRings.push(idxs);
  }
  for (let i = 0; i < torsoRings.length - 1; i++) {
    connectRings(torsoRings[i], torsoRings[i + 1], torsoRows[i + 1].accent, true);
  }

  // Ligação suave do pescoço ao topo do torso
  connectRings(
    [neckRings[3][0], neckRings[3][1], neckRings[3][2], neckRings[3][3], neckRings[3][4], neckRings[3][5]],
    [torsoRings[0][2], torsoRings[0][3], torsoRings[0][4], torsoRings[0][4], torsoRings[0][5], torsoRings[0][6]],
    1,
    false
  );

  // V-pélvico inferior (contorno característico de armadura/holograma feminino)
  const pelvisCenter = addV(0, 319, 0.45, 'pelvis');
  const pRow = torsoRings[torsoRings.length - 1];
  addTri(pRow[2], pRow[3], pelvisCenter, 2);
  addTri(pRow[3], pRow[4], pelvisCenter, 2);
  addTri(pRow[4], pRow[5], pelvisCenter, 2);
  addTri(pRow[5], pRow[6], pelvisCenter, 2);

  // === 3. PERNAS (coxa → joelho → barriga da perna → tornozelo → pé flutuante) ===
  const buildLeg = (side: -1 | 1) => {
    const part: HolVertex['part'] = side === -1 ? 'legL' : 'legR';
    // Perfis: [y, innerX (em abs), outerX (em abs), midZ, accent]
    const profiles: Array<[number, number, number, number, number]> = [
      [301, 6, 46, 0.55, 1],
      [320, 4, 45, 0.62, 2],
      [340, 5, 42, 0.60, 1],
      [362, 7.5, 36.5, 0.56, 2],
      [382, 10, 31.5, 0.52, 1],
      // Articulação do joelho
      [396, 11.5, 29.5, 0.60, 2],
      [410, 11, 29.5, 0.54, 1],
      // Barriga da perna
      [428, 10.5, 31.5, 0.52, 2],
      [452, 11, 28, 0.46, 1],
      [476, 11.5, 23, 0.40, 1],
      // Tornozelo
      [492, 11.5, 20.5, 0.38, 2],
      // Dorso do pé flutuante (ligeiramente em ponta para baixo)
      [508, 10.5, 22.5, 0.48, 2],
      [521, 13.5, 21, 0.32, 1],
    ];

    const rings: number[][] = [];
    for (const [y, inX, outX, zMax, accent] of profiles) {
      const f = [0, 0.28, 0.58, 0.84, 1.0];
      const idxs: number[] = [];
      for (const t of f) {
        const ax = inX + (outX - inX) * t;
        const arc = Math.sin(t * Math.PI);
        const z = 0.14 + arc * zMax;
        idxs.push(addV(side * ax, y, z, part));
      }
      // Para lado esquerdo inverte a ordem para manter orientação consistente
      rings.push(idxs);
      void accent;
    }

    for (let i = 0; i < rings.length - 1; i++) {
      connectRings(rings[i], rings[i + 1], profiles[i + 1][4], true);
    }

    // Fecho suave no topo da coxa ligado à bacia
    const topHip = torsoRings[torsoRings.length - 1];
    const hipIdxOuter = side === -1 ? topHip[0] : topHip[8];
    const hipIdxMid = side === -1 ? topHip[1] : topHip[7];
    const hipIdxInner = side === -1 ? topHip[2] : topHip[6];
    addTri(hipIdxOuter, hipIdxMid, rings[0][3], 1);
    addTri(hipIdxMid, hipIdxInner, rings[0][1], 1);
    addTri(hipIdxInner, pelvisCenter, rings[0][0], 1);

    // Ponta final do pé
    const tip = addV(side * 16.5, 526, 0.2, part);
    const last = rings[rings.length - 1];
    for (let i = 0; i < last.length - 1; i++) {
      addTri(last[i], last[i + 1], tip, 2);
    }
  };

  buildLeg(-1);
  buildLeg(1);

  // === 4. BRAÇOS E MÃOS ARTICULADAS ===
  const buildArm = (side: -1 | 1) => {
    const part: HolVertex['part'] = side === -1 ? 'armL' : 'armR';
    // Perfis: [y, innerX, outerX, zCenter, accent]
    const armRows: Array<[number, number, number, number, number]> = [
      // Ombro (liga ao deltóide)
      [148, 39, 55, 0.35, 1],
      [164, 41, 58, 0.42, 2],
      // Braço superior
      [186, 46, 61, 0.36, 1],
      [212, 52, 67, 0.32, 1],
      // Cotovelo
      [226, 56, 70, 0.38, 2],
      [239, 60, 74, 0.34, 1],
      // Antebraço
      [262, 67, 81, 0.30, 2],
      [285, 74, 85, 0.28, 1],
      // Pulso
      [301, 79, 88, 0.30, 2],
      // Palma
      [314, 80, 94, 0.32, 2],
    ];

    const rings: number[][] = [];
    for (const [y, inX, outX, zMax] of armRows) {
      const f = [0, 0.35, 0.7, 1.0];
      const idxs: number[] = [];
      for (const t of f) {
        const ax = inX + (outX - inX) * t;
        const z = 0.1 + Math.sin(t * Math.PI) * zMax;
        idxs.push(addV(side * ax, y, z, part));
      }
      rings.push(idxs);
    }

    for (let i = 0; i < rings.length - 1; i++) {
      connectRings(rings[i], rings[i + 1], armRows[i + 1][4], true);
    }

    // União ombro ao tronco
    addTri(torsoRings[0][side === -1 ? 0 : 8], rings[0][1], rings[0][3], 1);
    addTri(torsoRings[1][side === -1 ? 0 : 8], torsoRings[0][side === -1 ? 0 : 8], rings[0][0], 1);
    addTri(torsoRings[1][side === -1 ? 0 : 8], rings[0][0], rings[1][0], 1);

    // Dedos esguios ligeiramente afastados (silhueta elegante da referência)
    const wristBase = rings[rings.length - 1];
    const fingerSpecs: Array<{
      baseIdx: number;
      mid: [number, number];
      tip: [number, number];
    }> = [
      // Polegar (para dentro)
      { baseIdx: 0, mid: [76.5, 323], tip: [75, 333] },
      // Indicador
      { baseIdx: 1, mid: [82.5, 329], tip: [82.5, 342] },
      // Médio
      { baseIdx: 1, mid: [88, 331], tip: [88.5, 346] },
      // Anelar
      { baseIdx: 2, mid: [93, 329], tip: [93.5, 342] },
      // Mindinho
      { baseIdx: 3, mid: [97, 325], tip: [97.5, 336] },
    ];
    for (const fg of fingerSpecs) {
      const m = addV(side * fg.mid[0], fg.mid[1], 0.25, part);
      const t = addV(side * fg.tip[0], fg.tip[1], 0.16, part);
      addEdge(wristBase[fg.baseIdx], m);
      addEdge(m, t);
    }
  };

  buildArm(-1);
  buildArm(1);

  // === 5. CABEÇA (malha craniofacial lisa e simétrica) ===
  const headRows = 9;
  const headCols = 11; // ímpar para coluna central no nariz
  const headRings: number[][] = [];
  for (let r = 0; r <= headRows; r++) {
    const v = r / headRows; // 0 topo → 1 queixo
    const phi = (v - 0.5) * Math.PI * 0.94;
    const y = HEAD_CENTER.y + Math.sin(phi) * HEAD_CENTER.ry;
    // Afunila suavemente para o queixo (mandíbula feminina delicada)
    const jawTaper = v > 0.55 ? 1 - (v - 0.55) * 0.72 : 1;
    const ringRx = Math.cos(phi) * HEAD_CENTER.rx * jawTaper;
    const idxs: number[] = [];
    for (let c = 0; c < headCols; c++) {
      const u = (c / (headCols - 1)) * 2 - 1; // -1 .. +1
      const theta = u * Math.PI * 0.52;
      const x = Math.sin(theta) * ringRx;
      const z = Math.cos(theta) * (0.4 + Math.cos(phi) * 0.55);
      idxs.push(addV(x, y, z, 'head'));
    }
    headRings.push(idxs);
  }
  for (let r = 0; r < headRings.length - 1; r++) {
    connectRings(headRings[r], headRings[r + 1], r >= 2 && r <= 5 ? 2 : 1, true);
  }

  return { verts, tris, edges };
}

export const SARA_MESH = buildSaraBodyMesh();

/** Pontos luminosos nas articulações e linhas de energia do corpo (igual à referência). */
export const SARA_JOINTS: HolJoint[] = [
  // Cabeça
  { x: 0, y: 63, z: 0.95, part: 'head', r: 1.5, tint: 'ice' },
  { x: 0, y: 109, z: 0.55, part: 'head', r: 1.5, tint: 'cyan' },
  // Pescoço / clavícula
  { x: 0, y: 141, z: 0.55, part: 'torso', r: 2.0, tint: 'cyan' },
  { x: -30, y: 144, z: 0.45, part: 'torso', r: 2.0, tint: 'cyan' },
  { x: 30, y: 144, z: 0.45, part: 'torso', r: 2.0, tint: 'cyan' },
  // Tronco / costelas / umbigo
  { x: -16, y: 196, z: 0.85, part: 'torso', r: 1.8, tint: 'cyan' },
  { x: 16, y: 196, z: 0.85, part: 'torso', r: 1.8, tint: 'cyan' },
  { x: 0, y: 212, z: 0.72, part: 'torso', r: 1.9, tint: 'ice' },
  { x: 0, y: 243, z: 0.62, part: 'torso', r: 2.1, tint: 'cyan' },
  // Ancas e coxas
  { x: -29, y: 274, z: 0.65, part: 'pelvis', r: 2.2, tint: 'cyan' },
  { x: 29, y: 274, z: 0.65, part: 'pelvis', r: 2.2, tint: 'cyan' },
  { x: -39, y: 298, z: 0.55, part: 'pelvis', r: 2.0, tint: 'cyan' },
  { x: 39, y: 298, z: 0.55, part: 'pelvis', r: 2.0, tint: 'cyan' },
  { x: -28, y: 332, z: 0.62, part: 'legL', r: 2.2, tint: 'ice' },
  { x: 28, y: 332, z: 0.62, part: 'legR', r: 2.2, tint: 'ice' },
  { x: -16, y: 344, z: 0.58, part: 'legL', r: 1.6, tint: 'cyan' },
  { x: 16, y: 344, z: 0.58, part: 'legR', r: 1.6, tint: 'cyan' },
  // Joelhos
  { x: -20.5, y: 396, z: 0.62, part: 'legL', r: 2.4, tint: 'ice' },
  { x: 20.5, y: 396, z: 0.62, part: 'legR', r: 2.4, tint: 'ice' },
  // Tornozelos
  { x: -16, y: 492, z: 0.42, part: 'legL', r: 1.9, tint: 'cyan' },
  { x: 16, y: 492, z: 0.42, part: 'legR', r: 1.9, tint: 'cyan' },
  // Ombros, cotovelos, pulsos
  { x: -49, y: 158, z: 0.45, part: 'armL', r: 2.1, tint: 'cyan' },
  { x: 49, y: 158, z: 0.45, part: 'armR', r: 2.1, tint: 'cyan' },
  { x: -63, y: 226, z: 0.42, part: 'armL', r: 2.3, tint: 'ice' },
  { x: 63, y: 226, z: 0.42, part: 'armR', r: 2.3, tint: 'ice' },
  { x: -84, y: 301, z: 0.34, part: 'armL', r: 2.1, tint: 'cyan' },
  { x: 84, y: 301, z: 0.34, part: 'armR', r: 2.1, tint: 'cyan' },
];

/** Anéis orbitais inclinados em torno da cabeça, tronco, cintura, coxas e pernas (igual à referência). */
export const SARA_ORBITALS: HolOrbitalRing[] = [
  // Anel fino ciano inclinado à volta da cabeça
  {
    cx: 0,
    cy: 86,
    rx: 92,
    ry: 15,
    tilt: -0.09,
    speed: 0.32,
    direction: 1,
    color: 'cyan',
    lineWidth: 1.15,
    alpha: 0.78,
    nodes: [{ phase: 2.65, r: 2.6 }],
  },
  // Anel largo vermelho/rosa inclinado envolvendo cabeça e pescoço
  {
    cx: 4,
    cy: 112,
    rx: 88,
    ry: 29,
    tilt: -0.26,
    speed: 0.22,
    direction: -1,
    color: 'red',
    lineWidth: 1.35,
    alpha: 0.74,
    nodes: [{ phase: 0.5, r: 2.1 }],
  },
  // Anel pontilhado ciano suave cruzando cintura e braços
  {
    cx: 0,
    cy: 232,
    rx: 108,
    ry: 31,
    tilt: -0.34,
    speed: 0.16,
    direction: 1,
    color: 'cyan',
    lineWidth: 0.95,
    alpha: 0.45,
    dashed: true,
    nodes: [{ phase: 1.1, r: 1.8 }],
  },
  // Grande anel diagonal vermelho/rosa na cintura e antebraços
  {
    cx: 0,
    cy: 244,
    rx: 98,
    ry: 28,
    tilt: -0.33,
    speed: 0.28,
    direction: 1,
    color: 'red',
    lineWidth: 2.1,
    alpha: 0.88,
    nodes: [
      { phase: 0.22, r: 2.8 },
      { phase: 3.45, r: 2.0 },
    ],
  },
  // Anel ciano fino a contrabalancear cintura / ancas
  {
    cx: -2,
    cy: 256,
    rx: 86,
    ry: 21,
    tilt: -0.38,
    speed: 0.36,
    direction: -1,
    color: 'cyan',
    lineWidth: 1.05,
    alpha: 0.65,
    nodes: [{ phase: 5.1, r: 2.2 }],
  },
  // Anéis inclinados nas coxas (ciano + vermelho/rosa)
  {
    cx: 2,
    cy: 342,
    rx: 69,
    ry: 19,
    tilt: -0.42,
    speed: 0.25,
    direction: -1,
    color: 'red',
    lineWidth: 1.55,
    alpha: 0.78,
    nodes: [{ phase: 2.15, r: 2.3 }],
  },
  {
    cx: -1,
    cy: 336,
    rx: 76,
    ry: 20,
    tilt: -0.36,
    speed: 0.19,
    direction: 1,
    color: 'cyan',
    lineWidth: 1.0,
    alpha: 0.56,
    nodes: [{ phase: 0.15, r: 2.3 }],
  },
  // Anéis inferiores suaves em torno das canelas / tornozelos
  {
    cx: 0,
    cy: 432,
    rx: 56,
    ry: 15,
    tilt: -0.30,
    speed: 0.30,
    direction: 1,
    color: 'red',
    lineWidth: 1.35,
    alpha: 0.72,
    nodes: [{ phase: 2.8, r: 2.0 }],
  },
  {
    cx: 2,
    cy: 454,
    rx: 38,
    ry: 13,
    tilt: -0.38,
    speed: 0.42,
    direction: -1,
    color: 'cyan',
    lineWidth: 1.15,
    alpha: 0.68,
    arcOnly: { start: -0.6, span: 2.4 },
  },
];

/** Arcos luminosos vermelhos/rosa de destaque junto aos ombros (igual à referência). */
export const SHOULDER_ACCENT_ARCS = [
  { cx: -41, cy: 152, r: 16, start: Math.PI * 0.72, end: Math.PI * 1.48 },
  { cx: 41, cy: 152, r: 16, start: Math.PI * 1.52, end: Math.PI * 2.08 },
] as const;

/** Linhas de energia que percorrem o tronco em estado "A PENSAR". */
export const THINKING_SPINE_PATHS: Array<Array<[number, number]>> = [
  [
    [0, 52],
    [0, 141],
    [0, 170],
    [0, 243],
    [0, 319],
  ],
  [
    [-49, 158],
    [-28, 146],
    [0, 170],
    [-29, 274],
    [-20.5, 396],
    [-16, 492],
  ],
  [
    [49, 158],
    [28, 146],
    [0, 170],
    [29, 274],
    [20.5, 396],
    [16, 492],
  ],
  [
    [-49, 158],
    [-63, 226],
    [-84, 301],
  ],
  [
    [49, 158],
    [63, 226],
    [84, 301],
  ],
];
