import React, { useEffect, useRef } from 'react';
import type { JarvisHeadMood } from '../../types/jarvis';
import { getSmartPerfProfile } from '../../utils/devicePerf';
import {
  CHEST_CORE,
  DESIGN_H,
  DESIGN_W,
  HEAD_CENTER,
  PROJECTOR_BASE,
  SARA_JOINTS,
  SARA_MESH,
  SARA_ORBITALS,
  THINKING_SPINE_PATHS,
  type HolOrbitalRing,
  type HolVertex,
} from './saraHologramData';

export interface SaraJarvisHeadProps {
  mood: JarvisHeadMood;
  isSpeaking: boolean;
  isListening: boolean;
  isThinking: boolean;
  isPaused?: boolean;
  isSuspended?: boolean;
  /** Quando true (erro / sem rede), o brilho vermelho domina, anéis param e surge interferência leve. */
  hasError?: boolean;
  conversationPhase?: 'off' | 'listening' | 'transcribing' | 'thinking' | 'speaking';
  size?: 'full' | 'split' | 'corner';
  onClickHead?: () => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  tint: 'cyan' | 'ice' | 'pink';
  phase: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rgbStr(r: number, g: number, b: number, a: number): string {
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${clamp01(a).toFixed(3)})`;
}

function createParticles(count: number): Particle[] {
  const arr: Particle[] = [];
  for (let i = 0; i < count; i++) {
    const r = Math.random();
    arr.push({
      x: (Math.random() * 2 - 1) * 124,
      y: 40 + Math.random() * 488,
      vx: (Math.random() - 0.5) * 3.5,
      vy: -(10 + Math.random() * 19),
      r: 0.7 + Math.random() * 1.45,
      alpha: 0.25 + Math.random() * 0.65,
      tint: r < 0.68 ? 'cyan' : r < 0.88 ? 'ice' : 'pink',
      phase: Math.random() * Math.PI * 2,
    });
  }
  return arr;
}

/** Calcula o vértice animado (flutuação, respiração, inclinação da cabeça e paralaxe 2.5D). */
function projectVert(
  v: HolVertex,
  floatY: number,
  breath: number,
  headTiltRad: number,
  yawOffset: number,
  pitchOffset: number,
  glitchOffsetX: number,
  out: { x: number; y: number }
) {
  let x = v.x;
  let y = v.y;
  const z = v.z;

  // Respiração subtil no tronco e ligeiro levantar dos ombros/braços
  if (v.part === 'torso') {
    const chestFactor = Math.max(0, 1 - Math.abs(y - 178) / 56);
    x *= 1 + breath * 0.022 * chestFactor;
    y -= breath * 1.3 * chestFactor;
  } else if (v.part === 'armL' || v.part === 'armR') {
    const shoulderFactor = Math.max(0, 1 - (y - 148) / 140);
    y -= breath * 1.2 * shoulderFactor;
    x += (v.part === 'armL' ? -1 : 1) * breath * 0.8 * shoulderFactor;
  } else if (v.part === 'head') {
    // Inclinação acolhedora da cabeça (ex: quando está a ouvir)
    const dx = x - HEAD_CENTER.x;
    const dy = y - (HEAD_CENTER.y + 28);
    const c = Math.cos(headTiltRad);
    const s = Math.sin(headTiltRad);
    x = HEAD_CENTER.x + dx * c - dy * s;
    y = HEAD_CENTER.y + 28 + dx * s + dy * c;
  } else if (v.part === 'neck') {
    const frac = Math.max(0, 1 - (y - 112) / 30);
    x += Math.sin(headTiltRad) * 4.2 * frac;
  }

  // Paralaxe 2.5D ligeira com ponteiro (PC)
  x += z * yawOffset;
  y += z * pitchOffset;

  out.x = x + glitchOffsetX;
  out.y = y + floatY;
}

/** Desenha metade traseira ou dianteira de um anel orbital inclinado (profundidade real!). */
function drawOrbitalHalf(
  ctx: CanvasRenderingContext2D,
  ring: HolOrbitalRing,
  angleOffset: number,
  half: 'back' | 'front',
  floatY: number,
  colorBlendErr: number,
  colorBlendPause: number,
  glowBoost: number,
  glitchOffsetX: number,
  isLowEnd: boolean
) {
  const segs = isLowEnd ? 40 : 60;
  const cx = ring.cx + glitchOffsetX * 0.6;
  const cy = ring.cy + floatY * 0.35;
  const cosT = Math.cos(ring.tilt);
  const sinT = Math.sin(ring.tilt);

  // Cor base do anel misturada com estado de erro / pausa
  let cr: number;
  let cg: number;
  let cb: number;
  if (ring.color === 'cyan') {
    cr = lerp(lerp(0, 245, colorBlendPause), 255, colorBlendErr);
    cg = lerp(lerp(229, 178, colorBlendPause), 54, colorBlendErr);
    cb = lerp(lerp(255, 64, colorBlendPause), 82, colorBlendErr);
  } else {
    cr = lerp(lerp(255, 245, colorBlendPause), 255, colorBlendErr);
    cg = lerp(lerp(66, 158, colorBlendPause), 40, colorBlendErr);
    cb = lerp(lerp(108, 48, colorBlendPause), 68, colorBlendErr);
  }

  const baseAlpha = ring.alpha * (0.85 + glowBoost * 0.32);

  // Amostra e traça arcos contínuos apenas do lado pretendido (back: sin < 0, front: sin >= 0)
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const startBase = ring.arcOnly ? ring.arcOnly.start + angleOffset : 0;
  const span = ring.arcOnly ? ring.arcOnly.span : Math.PI * 2;

  const traceSegments = (lw: number, alpha: number, dashed: boolean) => {
    ctx.lineWidth = lw;
    ctx.strokeStyle = rgbStr(cr, cg, cb, alpha);
    if (dashed) {
      ctx.setLineDash([2.2, 4.4]);
      ctx.lineDashOffset = -angleOffset * 28;
    } else {
      ctx.setLineDash([]);
    }

    ctx.beginPath();
    let drawing = false;
    for (let i = 0; i <= segs; i++) {
      const t = startBase + (i / segs) * span;
      const sx = Math.cos(t);
      const sy = Math.sin(t);
      const inHalf = half === 'back' ? sy < 0.02 : sy >= -0.02;
      if (!inHalf) {
        drawing = false;
        continue;
      }
      const ex = sx * ring.rx;
      const ey = sy * ring.ry;
      const px = cx + ex * cosT - ey * sinT;
      const py = cy + ex * sinT + ey * cosT;
      if (!drawing) {
        ctx.moveTo(px, py);
        drawing = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.stroke();
  };

  // Brilho exterior suave (sem shadowBlur!) + traço nítido central
  if (!ring.dashed) {
    traceSegments(ring.lineWidth * (half === 'front' ? 3.2 : 2.3), baseAlpha * (half === 'front' ? 0.22 : 0.14), false);
  }
  traceSegments(
    ring.lineWidth * (half === 'front' ? 1.05 : 0.72),
    baseAlpha * (half === 'front' ? 0.95 : 0.45),
    Boolean(ring.dashed)
  );

  // Pequenos pontos luminosos em órbita no anel
  if (ring.nodes && ring.nodes.length > 0) {
    ctx.setLineDash([]);
    for (const nd of ring.nodes) {
      const nt = nd.phase + angleOffset * ring.direction;
      const sy = Math.sin(nt);
      const inHalf = half === 'back' ? sy < 0 : sy >= 0;
      if (!inHalf) continue;
      const ex = Math.cos(nt) * ring.rx;
      const ey = sy * ring.ry;
      const px = cx + ex * cosT - ey * sinT;
      const py = cy + ex * sinT + ey * cosT;

      const grad = ctx.createRadialGradient(px, py, 0, px, py, nd.r * 3.8);
      grad.addColorStop(0, rgbStr(235, 252, 255, 0.95));
      grad.addColorStop(0.35, rgbStr(cr, cg, cb, 0.75));
      grad.addColorStop(1, rgbStr(cr, cg, cb, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, nd.r * 3.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = rgbStr(240, 252, 255, 0.95);
      ctx.beginPath();
      ctx.arc(px, py, nd.r * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

export const SaraJarvisHead: React.FC<SaraJarvisHeadProps> = ({
  mood,
  isSpeaking,
  isListening,
  isThinking,
  isPaused = false,
  isSuspended = false,
  hasError = false,
  conversationPhase,
  size = 'full',
  onClickHead,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const stateRef = useRef({
    mood,
    isSpeaking,
    isListening,
    isThinking,
    isPaused,
    isSuspended,
    hasError,
    conversationPhase,
    targetYaw: 0,
    targetPitch: 0,
  });

  const resumeLoopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    stateRef.current.mood = mood;
    stateRef.current.isSpeaking = isSpeaking;
    stateRef.current.isListening = isListening;
    stateRef.current.isThinking = isThinking;
    stateRef.current.isPaused = isPaused;
    stateRef.current.isSuspended = isSuspended;
    stateRef.current.hasError = hasError;
    stateRef.current.conversationPhase = conversationPhase;
    if (!isSuspended) {
      resumeLoopRef.current?.();
    }
  }, [mood, isSpeaking, isListening, isThinking, isPaused, isSuspended, hasError, conversationPhase]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const perf = getSmartPerfProfile();
    const isCorner = size === 'corner';
    const baseParticles = isCorner ? 10 : perf.isWatch ? 14 : perf.isLowEnd ? 18 : perf.isMobile ? 24 : 44;
    const particles = createParticles(Math.max(8, Math.round(baseParticles * perf.particleScale)));

    // Cache de vértices projetados (evita GC por frame)
    const proj: Array<{ x: number; y: number }> = SARA_MESH.verts.map(() => ({ x: 0, y: 0 }));

    let cssW = 1;
    let cssH = 1;
    let dpr = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      cssW = Math.max(2, Math.floor(rect.width));
      cssH = Math.max(2, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, perf.maxDpr);
      const pw = Math.floor(cssW * dpr);
      const ph = Math.floor(cssH * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
    };
    resize();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    // Estado contínuo suavizado para transições naturais entre estados
    let rafId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let simTime = 0;
    let orbitClock = 0;
    let speakWavePhase = 0;
    let baseRingAngle = 0;

    let blendListening = 0;
    let blendThinking = 0;
    let blendSpeaking = 0;
    let blendError = 0;
    let blendPause = 0;
    let yaw = 0;
    let pitch = 0;

    // Piscar natural dos olhos
    let nextBlinkAt = 2.6 + Math.random() * 2.4;
    let blinkTimer = -1;

    // Interferência / glitch no modo erro
    let glitchClock = 0;
    let glitchOffsetX = 0;
    let glitchSliceY = -100;
    let glitchSliceH = 0;
    let glitchSliceDX = 0;

    // Ondas de luz emitidas do núcleo ao falar
    const chestWaves: Array<{ r: number; alpha: number }> = [];
    let waveCooldown = 0;

    const minFrameMs = 1000 / Math.max(15, perf.targetFps);

    const drawBackgroundGrid = (errB: number, pauseB: number) => {
      const pr = lerp(lerp(0, 220, pauseB), 255, errB);
      const pg = lerp(lerp(205, 165, pauseB), 48, errB);
      const pb = lerp(lerp(245, 70, pauseB), 78, errB);

      // Halo escuro azul-petróleo suave com máscara radial (nunca tampa botões com caixa dura!)
      const bgGrad = ctx.createRadialGradient(
        cssW * 0.5,
        cssH * 0.48,
        Math.min(cssW, cssH) * 0.04,
        cssW * 0.5,
        cssH * 0.5,
        Math.max(cssW, cssH) * 0.56
      );
      if (errB > 0.25) {
        bgGrad.addColorStop(0, `rgba(60, 12, 24, ${(0.45 * errB + 0.12).toFixed(3)})`);
        bgGrad.addColorStop(0.58, `rgba(18, 6, 16, ${(0.32 * errB + 0.08).toFixed(3)})`);
      } else {
        bgGrad.addColorStop(0, 'rgba(6, 36, 56, 0.52)');
        bgGrad.addColorStop(0.58, 'rgba(4, 18, 34, 0.26)');
      }
      bgGrad.addColorStop(1, 'rgba(2, 8, 18, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, cssW, cssH);

      if (isCorner) return;

      // Grelha fina discreta azul-petróleo que desvanece suavemente nos bordos
      const step = perf.isMobile ? 28 : 26;
      const centerX = cssW * 0.5;
      const centerY = cssH * 0.48;
      const maxDist = Math.max(cssW, cssH) * 0.52;

      ctx.save();
      ctx.lineWidth = 0.7;

      // Linhas verticais suaves
      for (let gx = centerX % step; gx < cssW; gx += step) {
        const dx = Math.abs(gx - centerX) / maxDist;
        const fade = Math.max(0, 1 - dx * dx * 1.45);
        if (fade < 0.05) continue;
        const lg = ctx.createLinearGradient(gx, 0, gx, cssH);
        lg.addColorStop(0, rgbStr(pr, pg, pb, 0));
        lg.addColorStop(0.28, rgbStr(pr, pg, pb, 0.058 * fade));
        lg.addColorStop(0.75, rgbStr(pr, pg, pb, 0.068 * fade));
        lg.addColorStop(1, rgbStr(pr, pg, pb, 0));
        ctx.strokeStyle = lg;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, cssH);
        ctx.stroke();
      }

      // Linhas horizontais suaves
      for (let gy = centerY % step; gy < cssH; gy += step) {
        const dy = Math.abs(gy - centerY) / maxDist;
        const fade = Math.max(0, 1 - dy * dy * 1.5);
        if (fade < 0.05) continue;
        const lg = ctx.createLinearGradient(0, gy, cssW, gy);
        lg.addColorStop(0, rgbStr(pr, pg, pb, 0));
        lg.addColorStop(0.25, rgbStr(pr, pg, pb, 0.052 * fade));
        lg.addColorStop(0.5, rgbStr(pr, pg, pb, 0.072 * fade));
        lg.addColorStop(0.75, rgbStr(pr, pg, pb, 0.052 * fade));
        lg.addColorStop(1, rgbStr(pr, pg, pb, 0));
        ctx.strokeStyle = lg;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(cssW, gy);
        ctx.stroke();
      }

      ctx.restore();
    };

    const drawProjectorBaseAndBeam = (
      t: number,
      baseAngle: number,
      errB: number,
      pauseB: number,
      glowBoost: number
    ) => {
      const pr = lerp(lerp(0, 245, pauseB), 255, errB);
      const pg = lerp(lerp(229, 178, pauseB), 48, errB);
      const pb = lerp(lerp(255, 64, pauseB), 76, errB);

      const { x: bx, y: by, rx, ry } = PROJECTOR_BASE;
      const pulse = 0.85 + 0.15 * Math.sin(t * 2.2);

      // Grelha de perspetiva no chão sob a base projetora
      if (!isCorner) {
        ctx.save();
        ctx.lineWidth = 0.7;
        ctx.strokeStyle = rgbStr(pr, pg, pb, 0.095);
        const floorTopY = by - 26;
        const floorBotY = by + 28;
        for (let i = -4; i <= 4; i++) {
          ctx.beginPath();
          ctx.moveTo(bx + i * 24, floorTopY);
          ctx.lineTo(bx + i * 44, floorBotY);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(-152, floorTopY + 12);
        ctx.lineTo(152, floorTopY + 12);
        ctx.moveTo(-162, floorBotY - 12);
        ctx.lineTo(162, floorBotY - 12);
        ctx.stroke();
        ctx.restore();
      }

      // Feixe de luz volumétrico a subir da base até aos pés / canelas
      ctx.save();
      const beamGrad = ctx.createLinearGradient(bx, by + 2, bx, by - 135);
      beamGrad.addColorStop(0, rgbStr(pr, pg, pb, (0.34 + glowBoost * 0.14) * pulse));
      beamGrad.addColorStop(0.28, rgbStr(pr, pg, pb, (0.19 + glowBoost * 0.08) * pulse));
      beamGrad.addColorStop(0.68, rgbStr(pr, pg, pb, 0.05 * pulse));
      beamGrad.addColorStop(1, rgbStr(pr, pg, pb, 0));
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(bx - rx * 0.56, by);
      ctx.lineTo(bx - rx * 0.92, by - 135);
      ctx.lineTo(bx + rx * 0.92, by - 135);
      ctx.lineTo(bx + rx * 0.56, by);
      ctx.closePath();
      ctx.fill();

      // Anéis concêntricos da base do projetor
      // Exterior ténue segmentado
      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(1, ry / rx);

      ctx.strokeStyle = rgbStr(pr, pg, pb, 0.24 * pulse);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([28, 16, 8, 14]);
      ctx.beginPath();
      ctx.arc(0, 0, rx * 1.02, baseAngle * 0.6, baseAngle * 0.6 + Math.PI * 2);
      ctx.stroke();

      // Anel principal luminoso
      ctx.setLineDash([]);
      ctx.strokeStyle = rgbStr(pr, pg, pb, 0.28 * pulse);
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.arc(0, 0, rx * 0.72, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = rgbStr(220, 248, 255, 0.78 * pulse);
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(0, 0, rx * 0.72, 0, Math.PI * 2);
      ctx.stroke();

      // Anel interior segmentado em rotação contrária
      ctx.strokeStyle = rgbStr(pr, pg, pb, 0.62 * pulse);
      ctx.lineWidth = 2.0;
      ctx.setLineDash([14, 10, 4, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, rx * 0.55, -baseAngle * 1.25, -baseAngle * 1.25 + Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.strokeStyle = rgbStr(pr, pg, pb, 0.48 * pulse);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, rx * 0.36, 0, Math.PI * 2);
      ctx.stroke();

      // Ponto central luminoso intenso
      const spot = ctx.createRadialGradient(0, 0, 0, 0, 0, rx * 0.52);
      spot.addColorStop(0, rgbStr(240, 254, 255, 0.92 * pulse));
      spot.addColorStop(0.28, rgbStr(pr, pg, pb, 0.55 * pulse));
      spot.addColorStop(0.7, rgbStr(pr, pg, pb, 0.14 * pulse));
      spot.addColorStop(1, rgbStr(pr, pg, pb, 0));
      ctx.fillStyle = spot;
      ctx.beginPath();
      ctx.arc(0, 0, rx * 0.52, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      ctx.restore();
    };

    const drawHeadFeatures = (
      floatY: number,
      headTiltRad: number,
      yawOffset: number,
      pitchOffset: number,
      glitchX: number,
      blinkScale: number,
      t: number,
      errB: number,
      pauseB: number,
      listenB: number,
      thinkB: number,
      speakB: number,
      voiceAmp: number
    ) => {
      const cy = HEAD_CENTER.y + floatY;
      const cx = HEAD_CENTER.x + yawOffset * 0.85 + glitchX;
      const pivotY = HEAD_CENTER.y + 28 + floatY;

      const mainR = lerp(lerp(0, 245, pauseB), 255, errB);
      const mainG = lerp(lerp(229, 178, pauseB), 52, errB);
      const mainB = lerp(lerp(255, 64, pauseB), 80, errB);

      const sideR = lerp(lerp(255, 245, pauseB), 255, errB);
      const sideG = lerp(lerp(56, 145, pauseB), 36, errB);
      const sideB = lerp(lerp(100, 62, pauseB), 62, errB);

      ctx.save();
      ctx.translate(cx, pivotY);
      ctx.rotate(headTiltRad);
      ctx.translate(0, cy - pivotY + pitchOffset * 0.45);

      // 1. Brilho e malha lateral vermelho/rosa nos lados da cabeça (exatamente como na referência!)
      for (const side of [-1, 1] as const) {
        const sx = side * 22.5;
        const glow = ctx.createRadialGradient(sx, -1, 1, sx, -1, 19);
        glow.addColorStop(0, rgbStr(sideR, sideG, sideB, 0.5 + errB * 0.25));
        glow.addColorStop(0.55, rgbStr(sideR, sideG, sideB, 0.22 + errB * 0.12));
        glow.addColorStop(1, rgbStr(sideR, sideG, sideB, 0));
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(sx, -1, 19, 0, Math.PI * 2);
        ctx.fill();

        // Arcos laterais de auscultadores/têmporas wireframe
        ctx.strokeStyle = rgbStr(sideR, sideG, sideB, 0.78);
        ctx.lineWidth = 1.65;
        ctx.beginPath();
        if (side === -1) {
          ctx.ellipse(side * 19.5, -1, 7.5, 20.5, 0.08, Math.PI * 0.58, Math.PI * 1.42);
        } else {
          ctx.ellipse(side * 19.5, -1, 7.5, 20.5, -0.08, -Math.PI * 0.42, Math.PI * 0.42);
        }
        ctx.stroke();

        // Arco exterior fino rosa
        ctx.strokeStyle = rgbStr(sideR, sideG, sideB, 0.48);
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        if (side === -1) {
          ctx.ellipse(side * 22.5, -1, 7.5, 23, 0.05, Math.PI * 0.65, Math.PI * 1.35);
        } else {
          ctx.ellipse(side * 22.5, -1, 7.5, 23, -0.05, -Math.PI * 0.35, Math.PI * 0.35);
        }
        ctx.stroke();
      }

      // 2. Losango luminoso na testa (pulsa intensamente ao pensar)
      const diamondPulse = 1 + thinkB * (0.28 + 0.22 * Math.sin(t * 7.5)) + listenB * 0.12;
      const dY = -14.5;
      const dH = 5.4 * diamondPulse;
      const dW = 3.2 * diamondPulse;

      const dGlow = ctx.createRadialGradient(0, dY, 0, 0, dY, 12 * diamondPulse);
      dGlow.addColorStop(0, rgbStr(240, 253, 255, 0.9 + thinkB * 0.1));
      dGlow.addColorStop(0.35, rgbStr(mainR, mainG, mainB, 0.58 + thinkB * 0.32));
      dGlow.addColorStop(1, rgbStr(mainR, mainG, mainB, 0));
      ctx.fillStyle = dGlow;
      ctx.beginPath();
      ctx.arc(0, dY, 12 * diamondPulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = errB > 0.5 ? rgbStr(255, 200, 210, 0.96) : rgbStr(235, 252, 255, 0.98);
      ctx.beginPath();
      ctx.moveTo(0, dY - dH);
      ctx.lineTo(dW, dY);
      ctx.lineTo(0, dY + dH);
      ctx.lineTo(-dW, dY);
      ctx.closePath();
      ctx.fill();

      // 3. Sobrancelhas delicadas
      ctx.strokeStyle = rgbStr(mainR, mainG, mainB, 0.72 + listenB * 0.22);
      ctx.lineWidth = 0.95;
      const browLift = listenB * 1.1;
      for (const side of [-1, 1] as const) {
        ctx.beginPath();
        ctx.moveTo(side * 4.5, -5.2 - browLift);
        ctx.quadraticCurveTo(side * 9.5, -7.2 - browLift, side * 14.5, -4.6 - browLift * 0.5);
        ctx.stroke();
      }

      // 4. Olhos brancos brilhantes com pestanejar suave
      const eyeBoost = 1 + listenB * 0.28 + speakB * 0.14;
      const eyeRy = Math.max(0.45, 2.55 * blinkScale * (1 + listenB * 0.12));
      for (const side of [-1, 1] as const) {
        const ex = side * 9.4;
        const ey = -1.2;

        // Halo suave do olho
        const eGlow = ctx.createRadialGradient(ex, ey, 0, ex, ey, 8.8 * eyeBoost);
        eGlow.addColorStop(0, rgbStr(255, 255, 255, 0.92 * Math.max(0.3, blinkScale)));
        eGlow.addColorStop(0.38, rgbStr(mainR, mainG, mainB, 0.62 * eyeBoost));
        eGlow.addColorStop(1, rgbStr(mainR, mainG, mainB, 0));
        ctx.fillStyle = eGlow;
        ctx.beginPath();
        ctx.arc(ex, ey, 8.8 * eyeBoost, 0, Math.PI * 2);
        ctx.fill();

        // Contorno amendoado e íris brilhante
        ctx.fillStyle = errB > 0.45 ? rgbStr(255, 210, 218, 0.98) : rgbStr(242, 253, 255, 0.98);
        ctx.beginPath();
        ctx.ellipse(ex, ey, 3.85, eyeRy, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. Nariz wireframe sutil
      ctx.strokeStyle = rgbStr(mainR, mainG, mainB, 0.52);
      ctx.lineWidth = 0.72;
      ctx.beginPath();
      ctx.moveTo(0, -1.5);
      ctx.lineTo(-1.8, 7.6);
      ctx.lineTo(0, 8.8);
      ctx.lineTo(1.8, 7.6);
      ctx.lineTo(0, -1.5);
      ctx.stroke();

      // 6. Boca serena (com leve movimento e brilho sincronizado ao falar!)
      const mouthY = 14.8;
      const mouthHalfW = 5.4 + speakB * voiceAmp * 1.1;
      const mouthOpen = speakB * (0.65 + voiceAmp * 2.1);

      if (mouthOpen > 0.35) {
        const mGlow = ctx.createRadialGradient(0, mouthY, 0, 0, mouthY, 9);
        mGlow.addColorStop(0, rgbStr(mainR, mainG, mainB, 0.55 * speakB));
        mGlow.addColorStop(1, rgbStr(mainR, mainG, mainB, 0));
        ctx.fillStyle = mGlow;
        ctx.beginPath();
        ctx.arc(0, mouthY, 9, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = rgbStr(225, 252, 255, 0.78);
        ctx.beginPath();
        ctx.ellipse(0, mouthY, mouthHalfW * 0.75, mouthOpen * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = rgbStr(210, 250, 255, 0.72 + speakB * 0.25);
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(-mouthHalfW, mouthY);
      ctx.quadraticCurveTo(0, mouthY + (mouthOpen > 0.35 ? mouthOpen * 0.5 : 0.4), mouthHalfW, mouthY);
      ctx.stroke();

      ctx.restore();
    };

    const drawChestCoreAndWaves = (
      floatY: number,
      breath: number,
      yawOffset: number,
      pitchOffset: number,
      glitchX: number,
      t: number,
      errB: number,
      pauseB: number,
      listenB: number,
      thinkB: number,
      speakB: number,
      voiceAmp: number
    ) => {
      const cx = CHEST_CORE.x + yawOffset * 0.85 + glitchX;
      const cy = CHEST_CORE.y + floatY - breath * 1.1 + pitchOffset * 0.45;

      const cr = lerp(lerp(0, 245, pauseB), 255, errB);
      const cg = lerp(lerp(229, 178, pauseB), 48, errB);
      const cb = lerp(lerp(255, 64, pauseB), 76, errB);

      const corePulse =
        1 +
        0.04 * Math.sin(t * 2.5) +
        listenB * 0.12 +
        thinkB * 0.08 * Math.sin(t * 5.2) +
        speakB * voiceAmp * 0.26;

      // Ondas concêntricas que saem do peito enquanto a Sara fala
      if (chestWaves.length > 0) {
        ctx.save();
        for (const w of chestWaves) {
          ctx.strokeStyle = rgbStr(cr, cg, cb, w.alpha * 0.65);
          ctx.lineWidth = 1.65;
          ctx.beginPath();
          ctx.arc(cx, cy, w.r, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Halo principal atrás do núcleo
      const haloR = 30 * corePulse;
      const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, haloR);
      halo.addColorStop(0, rgbStr(240, 254, 255, 0.92));
      halo.addColorStop(0.28, rgbStr(cr, cg, cb, 0.62 + speakB * 0.22 + listenB * 0.18));
      halo.addColorStop(0.65, rgbStr(cr, cg, cb, 0.18));
      halo.addColorStop(1, rgbStr(cr, cg, cb, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
      ctx.fill();

      // Anel circular brilhante do núcleo
      const ringR = 11.4 * corePulse;
      ctx.strokeStyle = rgbStr(cr, cg, cb, 0.42);
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = errB > 0.5 ? rgbStr(255, 200, 210, 0.96) : rgbStr(225, 252, 255, 0.98);
      ctx.lineWidth = 2.05;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
      ctx.stroke();

      // Triângulo luminoso apontado para baixo dentro do núcleo (exatamente igual à referência!)
      const triR = 6.2 * corePulse;
      ctx.fillStyle = errB > 0.5 ? rgbStr(255, 210, 218, 0.95) : rgbStr(236, 253, 255, 0.97);
      ctx.beginPath();
      ctx.moveTo(cx - triR * 0.95, cy - triR * 0.52);
      ctx.lineTo(cx + triR * 0.95, cy - triR * 0.52);
      ctx.lineTo(cx, cy + triR * 0.96);
      ctx.closePath();
      ctx.fill();
    };

    const drawShoulderAccentArcs = (floatY: number, breath: number, glitchX: number, errB: number, pauseB: number) => {
      const ar = lerp(lerp(255, 245, pauseB), 255, errB);
      const ag = lerp(lerp(66, 158, pauseB), 38, errB);
      const ab = lerp(lerp(112, 54, pauseB), 68, errB);
      const dy = floatY - breath * 1.25;

      ctx.save();
      ctx.lineCap = 'round';

      // Ombro esquerdo (arco exterior superior esquerdo)
      const left = { cx: -41 + glitchX * 0.7, cy: 152 + dy, r: 16.5 };
      ctx.strokeStyle = rgbStr(ar, ag, ab, 0.3);
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.arc(left.cx, left.cy, left.r, Math.PI * 0.85, Math.PI * 1.48);
      ctx.stroke();

      ctx.strokeStyle = rgbStr(ar, ag, ab, 0.92);
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.arc(left.cx, left.cy, left.r, Math.PI * 0.85, Math.PI * 1.48);
      ctx.stroke();

      // Ombro direito (espelho exato no exterior superior direito)
      const right = { cx: 41 + glitchX * 0.7, cy: 152 + dy, r: 16.5 };
      ctx.strokeStyle = rgbStr(ar, ag, ab, 0.3);
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.arc(right.cx, right.cy, right.r, -Math.PI * 0.48, Math.PI * 0.15);
      ctx.stroke();

      ctx.strokeStyle = rgbStr(ar, ag, ab, 0.92);
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.arc(right.cx, right.cy, right.r, -Math.PI * 0.48, Math.PI * 0.15);
      ctx.stroke();

      ctx.restore();
    };

    const drawThinkingPulses = (
      floatY: number,
      t: number,
      thinkB: number,
      errB: number
    ) => {
      if (thinkB < 0.05) return;
      const pr = lerp(190, 255, errB);
      const pg = lerp(250, 80, errB);
      const pb = lerp(255, 100, errB);

      ctx.save();
      for (let p = 0; p < THINKING_SPINE_PATHS.length; p++) {
        const path = THINKING_SPINE_PATHS[p];
        const segCount = path.length - 1;
        const raw = ((t * 1.6 + p * 0.31) % 1) * segCount;
        const idx = Math.floor(raw);
        const frac = raw - idx;
        const [x1, y1] = path[Math.min(idx, segCount)];
        const [x2, y2] = path[Math.min(idx + 1, segCount)];
        const px = lerp(x1, x2, frac);
        const py = lerp(y1, y2, frac) + floatY;

        const g = ctx.createRadialGradient(px, py, 0, px, py, 9.5);
        g.addColorStop(0, rgbStr(255, 255, 255, 0.95 * thinkB));
        g.addColorStop(0.35, rgbStr(pr, pg, pb, 0.72 * thinkB));
        g.addColorStop(1, rgbStr(0, 229, 255, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, 9.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawParticles = (dt: number, errB: number, pauseB: number, speedMult: number) => {
      const pr = lerp(lerp(0, 245, pauseB), 255, errB);
      const pg = lerp(lerp(229, 178, pauseB), 55, errB);
      const pb = lerp(lerp(255, 70, pauseB), 85, errB);

      for (const p of particles) {
        p.y += p.vy * dt * speedMult;
        p.x += (p.vx + Math.sin(simTime * 0.9 + p.phase) * 4) * dt * speedMult;
        if (p.y < 28) {
          p.y = 516;
          p.x = (Math.random() * 2 - 1) * 116;
        }
        const edgeFade = Math.min(1, (p.y - 24) / 60, (526 - p.y) / 60);
        const twinkle = 0.55 + 0.45 * Math.sin(simTime * 2.7 + p.phase);
        const a = p.alpha * edgeFade * twinkle;
        if (a < 0.04) continue;

        let cr = pr;
        let cg = pg;
        let cb = pb;
        if (p.tint === 'ice' && errB < 0.4) {
          cr = 230;
          cg = 250;
          cb = 255;
        } else if (p.tint === 'pink') {
          cr = 255;
          cg = 90;
          cb = 128;
        }

        ctx.fillStyle = rgbStr(cr, cg, cb, a * 0.9);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const drawGlitchOverlay = (errB: number) => {
      if (errB < 0.12) return;
      ctx.save();
      // Linhas finas de interferência horizontal tipo CRT/holograma em falha
      ctx.fillStyle = `rgba(255, 42, 75, ${(0.075 * errB).toFixed(3)})`;
      for (let y = 18; y < DESIGN_H; y += 16) {
        if ((y + Math.floor(simTime * 30)) % 32 < 4) {
          ctx.fillRect(-150, y, 300, 1.4);
        }
      }
      if (glitchSliceH > 0) {
        ctx.fillStyle = `rgba(255, 92, 118, ${(0.18 * errB).toFixed(3)})`;
        ctx.fillRect(-130 + glitchSliceDX, glitchSliceY, 260, glitchSliceH);
      }
      ctx.restore();
    };

    const render = (now: number) => {
      if (disposed) return;

      const s = stateRef.current;
      if (document.hidden || s.isSuspended) {
        rafId = 0;
        return;
      }

      const elapsedMs = now - lastTime;
      if (elapsedMs < minFrameMs) {
        rafId = window.requestAnimationFrame(render);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.008, elapsedMs / 1000));
      lastTime = now;

      // Interpretar estado ativo (5 estados claros)
      const isErr = Boolean(s.hasError);
      const isPause = !isErr && Boolean(s.isPaused);
      const isSpeak =
        !isErr && !isPause && (s.conversationPhase === 'speaking' || s.isSpeaking);
      const isThink =
        !isErr &&
        !isPause &&
        !isSpeak &&
        (s.conversationPhase === 'thinking' ||
          s.conversationPhase === 'transcribing' ||
          s.isThinking);
      const isListen =
        !isErr &&
        !isPause &&
        !isSpeak &&
        !isThink &&
        (s.conversationPhase === 'listening' || s.isListening);

      const rate = 1 - Math.exp(-dt * 5.2);
      blendError = lerp(blendError, isErr ? 1 : 0, rate);
      blendPause = lerp(blendPause, isPause ? 1 : 0, rate);
      blendSpeaking = lerp(blendSpeaking, isSpeak ? 1 : 0, rate);
      blendThinking = lerp(blendThinking, isThink ? 1 : 0, rate);
      blendListening = lerp(blendListening, isListen ? 1 : 0, rate);

      yaw = lerp(yaw, s.targetYaw, 1 - Math.exp(-dt * 5.0));
      pitch = lerp(pitch, s.targetPitch, 1 - Math.exp(-dt * 5.0));

      simTime += dt;

      // Velocidade dos anéis conforme o estado (em erro param!)
      const ringSpeedMult =
        blendError > 0.45
          ? 0.0
          : lerp(1.0 + blendListening * 0.58 + blendThinking * 1.9 + blendSpeaking * 0.45, 0.14, blendPause);
      orbitClock += dt * ringSpeedMult;
      baseRingAngle += dt * (blendError > 0.45 ? 0 : isPause ? 0.08 : 0.35);

      // Flutuação vertical suave e respiração leve
      const floatY = Math.sin(simTime * (1.25 + blendListening * 0.18)) * 5.2 * (1 - blendPause * 0.5);
      const breath = 0.5 + 0.5 * Math.sin(simTime * 1.85);

      // Inclinação suave da cabeça ao ouvir
      const headTiltRad =
        blendListening * Math.sin(simTime * 0.85) * 0.065 +
        yaw * 0.085 +
        (blendThinking * 0.025 * Math.sin(simTime * 1.3));

      // Modulação natural de voz simulada ao falar
      speakWavePhase += dt * (7.5 + 2.4 * Math.sin(simTime * 2.1));
      const voiceAmp =
        0.48 +
        0.32 * Math.abs(Math.sin(speakWavePhase)) +
        0.2 * Math.sin(simTime * 13.7 + 0.8) ** 2;

      // Ondas concêntricas saindo do peito quando fala
      if (blendSpeaking > 0.25) {
        waveCooldown -= dt;
        if (waveCooldown <= 0) {
          chestWaves.push({ r: 12, alpha: 0.9 * blendSpeaking });
          waveCooldown = 0.52;
        }
      }
      for (let i = chestWaves.length - 1; i >= 0; i--) {
        chestWaves[i].r += dt * 76;
        chestWaves[i].alpha -= dt * 0.72;
        if (chestWaves[i].alpha <= 0.02) {
          chestWaves.splice(i, 1);
        }
      }

      // Piscar ocasional dos olhos
      if (simTime >= nextBlinkAt && blinkTimer < 0) {
        blinkTimer = 0;
      }
      let blinkScale = 1;
      if (blinkTimer >= 0) {
        blinkTimer += dt;
        if (blinkTimer < 0.085) {
          blinkScale = 1 - blinkTimer / 0.085;
        } else if (blinkTimer < 0.175) {
          blinkScale = (blinkTimer - 0.085) / 0.09;
        } else {
          blinkTimer = -1;
          nextBlinkAt = simTime + 3.0 + Math.random() * 2.8;
          blinkScale = 1;
        }
      }

      // Interferência / glitch ocasional em modo erro/sem rede
      if (blendError > 0.2) {
        glitchClock -= dt;
        if (glitchClock <= 0) {
          glitchClock = 0.09 + Math.random() * 0.18;
          if (Math.random() < 0.52) {
            glitchOffsetX = (Math.random() - 0.5) * 7.5 * blendError;
            glitchSliceY = 55 + Math.random() * 430;
            glitchSliceH = 2 + Math.random() * 7;
            glitchSliceDX = (Math.random() - 0.5) * 14 * blendError;
          } else {
            glitchOffsetX = 0;
            glitchSliceH = 0;
          }
        }
      } else {
        glitchOffsetX = 0;
        glitchSliceH = 0;
      }

      // === DESENHO NO CANVAS ===
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      // 1. Fundo azul petróleo suave com grelha fina
      drawBackgroundGrid(blendError, blendPause);

      // Transformação proporcional (sempre corpo inteiro visível sem cortar nem deformar!)
      const scale = Math.min(cssW / DESIGN_W, cssH / DESIGN_H) * 0.96;
      const offsetX = cssW * 0.5;
      const offsetY = (cssH - DESIGN_H * scale) * 0.5;

      ctx.save();
      ctx.translate(offsetX, offsetY);
      ctx.scale(scale, scale);

      const glowBoost = Math.min(
        1,
        blendListening * 0.55 + blendThinking * 0.65 + blendSpeaking * (0.4 + voiceAmp * 0.45) + blendError * 0.5
      );

      // Cores principais da malha (ciano → âmbar em pausa → vermelho em erro)
      const wireR = lerp(lerp(18, 245, blendPause), 255, blendError);
      const wireG = lerp(lerp(222, 185, blendPause), 54, blendError);
      const wireB = lerp(lerp(255, 75, blendPause), 84, blendError);

      // 2. Base do projetor e feixe de luz vertical
      drawProjectorBaseAndBeam(simTime, baseRingAngle, blendError, blendPause, glowBoost);

      // 3. Partículas sutis atrás e à volta
      drawParticles(dt, blendError, blendPause, blendError > 0.45 ? 0.15 : isPause ? 0.35 : 1 + blendThinking * 0.45);

      // 4. Metade TRASEIRA dos anéis orbitais (antes do corpo para efeito real de profundidade)
      ctx.globalCompositeOperation = 'lighter';
      for (const ring of SARA_ORBITALS) {
        drawOrbitalHalf(
          ctx,
          ring,
          orbitClock * ring.speed,
          'back',
          floatY,
          blendError,
          blendPause,
          glowBoost,
          glitchOffsetX,
          perf.isLowEnd || isCorner
        );
      }
      ctx.globalCompositeOperation = 'source-over';

      // 5. Projeta vértices do corpo da Sara
      const yawOffset = yaw * 11;
      const pitchOffset = pitch * 6;
      for (let i = 0; i < SARA_MESH.verts.length; i++) {
        projectVert(
          SARA_MESH.verts[i],
          floatY,
          breath,
          headTiltRad,
          yawOffset,
          pitchOffset,
          glitchOffsetX,
          proj[i]
        );
      }

      // 6. Corpo semitransparente (faceta triangular holográfica suave)
      const bodyAlphaPulse = 0.9 + 0.1 * Math.sin(simTime * 2.0) + glowBoost * 0.16;
      ctx.save();
      for (let i = 0; i < SARA_MESH.tris.length; i++) {
        const tri = SARA_MESH.tris[i];
        const pa = proj[tri.a];
        const pb = proj[tri.b];
        const pc = proj[tri.c];
        const fillAlpha = (tri.accent === 2 ? 0.135 : 0.072) * bodyAlphaPulse;
        ctx.fillStyle = rgbStr(wireR, wireG, wireB, fillAlpha);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.lineTo(pc.x, pc.y);
        ctx.closePath();
        ctx.fill();
      }

      // Brilho suave de aura central ao redor do tronco e cabeça
      const auraGrad = ctx.createRadialGradient(glitchOffsetX, 240 + floatY, 12, glitchOffsetX, 240 + floatY, 148);
      auraGrad.addColorStop(0, rgbStr(wireR, wireG, wireB, 0.16 + glowBoost * 0.08));
      auraGrad.addColorStop(0.55, rgbStr(wireR, wireG, wireB, 0.055));
      auraGrad.addColorStop(1, rgbStr(wireR, wireG, wireB, 0));
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(glitchOffsetX, 240 + floatY, 148, 0, Math.PI * 2);
      ctx.fill();

      // 7. Arestas wireframe nítidas (brilho em camada + traço fino sem shadowBlur!)
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < SARA_MESH.edges.length; i++) {
        const [a, b] = SARA_MESH.edges[i];
        ctx.moveTo(proj[a].x, proj[a].y);
        ctx.lineTo(proj[b].x, proj[b].y);
      }
      ctx.strokeStyle = rgbStr(wireR, wireG, wireB, 0.16 * bodyAlphaPulse);
      ctx.lineWidth = isCorner ? 2.4 : 2.1;
      ctx.stroke();

      ctx.strokeStyle = rgbStr(
        lerp(wireR, 210, 0.25),
        lerp(wireG, 248, 0.35),
        lerp(wireB, 255, 0.4),
        0.58 * bodyAlphaPulse
      );
      ctx.lineWidth = isCorner ? 0.95 : 0.78;
      ctx.stroke();

      // 8. Arcos vermelhos/rosa nos ombros
      drawShoulderAccentArcs(floatY, breath, glitchOffsetX, blendError, blendPause);

      // 9. Pontos de luz nas articulações
      for (const j of SARA_JOINTS) {
        const jp = { x: 0, y: 0 };
        projectVert(
          { x: j.x, y: j.y, z: j.z, part: j.part },
          floatY,
          breath,
          headTiltRad,
          yawOffset,
          pitchOffset,
          glitchOffsetX,
          jp
        );
        const jr = j.r * (1 + 0.16 * Math.sin(simTime * 2.8 + j.y * 0.04) + glowBoost * 0.2);
        const g = ctx.createRadialGradient(jp.x, jp.y, 0, jp.x, jp.y, jr * 3.8);
        g.addColorStop(0, rgbStr(240, 253, 255, 0.95));
        g.addColorStop(0.32, rgbStr(wireR, wireG, wireB, 0.62));
        g.addColorStop(1, rgbStr(wireR, wireG, wireB, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(jp.x, jp.y, jr * 3.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = rgbStr(240, 253, 255, 0.96);
        ctx.beginPath();
        ctx.arc(jp.x, jp.y, Math.max(0.9, jr * 0.52), 0, Math.PI * 2);
        ctx.fill();
      }

      // 10. Pulsos de energia a percorrer o corpo ao pensar
      drawThinkingPulses(floatY, simTime, blendThinking, blendError);

      // 11. Núcleo circular do peito com triângulo + ondas ao falar
      drawChestCoreAndWaves(
        floatY,
        breath,
        yawOffset,
        pitchOffset,
        glitchOffsetX,
        simTime,
        blendError,
        blendPause,
        blendListening,
        blendThinking,
        blendSpeaking,
        voiceAmp
      );

      // 12. Cabeça: brilho lateral vermelho/rosa, olhos brancos, losango na testa e boca
      drawHeadFeatures(
        floatY,
        headTiltRad,
        yawOffset,
        pitchOffset,
        glitchOffsetX,
        blinkScale,
        simTime,
        blendError,
        blendPause,
        blendListening,
        blendThinking,
        blendSpeaking,
        voiceAmp
      );

      // 13. Metade DIANTEIRA dos anéis orbitais (passa à frente do corpo!)
      for (const ring of SARA_ORBITALS) {
        drawOrbitalHalf(
          ctx,
          ring,
          orbitClock * ring.speed,
          'front',
          floatY,
          blendError,
          blendPause,
          glowBoost,
          glitchOffsetX,
          perf.isLowEnd || isCorner
        );
      }

      ctx.restore();

      // 14. Interferência horizontal sutil no estado de erro/sem rede
      drawGlitchOverlay(blendError);

      ctx.restore();

      rafId = window.requestAnimationFrame(render);
    };

    const startLoop = () => {
      if (disposed || rafId || document.hidden || stateRef.current.isSuspended) return;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(render);
    };
    resumeLoopRef.current = startLoop;

    const handleVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    startLoop();

    return () => {
      disposed = true;
      resumeLoopRef.current = null;
      document.removeEventListener('visibilitychange', handleVisibility);
      ro?.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [size]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!containerRef.current || size === 'corner') return;
    const rect = containerRef.current.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    stateRef.current.targetYaw = nx * 0.45;
    stateRef.current.targetPitch = ny * 0.25;
  };

  const handlePointerLeave = () => {
    stateRef.current.targetYaw = 0;
    stateRef.current.targetPitch = 0;
  };

  // Mantém corpo inteiro sempre visível da cabeça aos pés sem cortar nem deformar
  const dimClass =
    size === 'corner'
      ? 'w-[100px] h-[148px]'
      : size === 'split'
      ? 'w-[220px] h-[290px] sm:w-[240px] sm:h-[325px]'
      : 'w-full max-w-[300px] sm:max-w-[360px] xl:max-w-[400px] h-[min(50vh,370px)] sm:h-[min(56vh,430px)] xl:h-[min(58vh,470px)]';

  const statusText = hasError
    ? 'SEM REDE / ERRO'
    : isPaused
    ? '⏸️ PAUSADO - À ESPERA'
    : conversationPhase === 'transcribing' || conversationPhase === 'thinking' || isThinking
    ? 'A PENSAR'
    : conversationPhase === 'speaking' || isSpeaking
    ? 'A FALAR'
    : conversationPhase === 'listening' || isListening
    ? 'A OUVIR'
    : mood === 'focus'
    ? 'MODO FOCO CALIBRADO'
    : 'DESLIGADO';

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={onClickHead}
      className={`relative flex flex-col items-center justify-center select-none ${
        size === 'full' ? 'w-full' : ''
      } ${onClickHead ? 'cursor-pointer' : ''}`}
    >
      <div className={`relative ${dimClass} flex items-center justify-center`}>
        <canvas
          ref={canvasRef}
          className="relative z-10 w-full h-full block"
          aria-label="SARA Holograma Corpo Inteiro"
        />
      </div>

      {size !== 'corner' && (
        <div
          className={`mt-1 px-3 py-1 rounded-full bg-[#040B1A] border flex items-center gap-2 text-[10px] font-mono tracking-[0.2em] uppercase ${
            hasError ? 'border-rose-500/60' : 'border-cyan-500/35'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              hasError
                ? 'bg-[#FF2A4B] animate-pulse'
                : isPaused
                ? 'bg-amber-400'
                : isThinking || conversationPhase === 'transcribing' || conversationPhase === 'thinking'
                ? 'bg-[#FF2A4B] animate-pulse'
                : isSpeaking || conversationPhase === 'speaking'
                ? 'bg-[#00E5FF] animate-pulse'
                : isListening || conversationPhase === 'listening'
                ? 'bg-emerald-400 animate-pulse'
                : 'bg-slate-500'
            }`}
          />
          <span
            className={
              hasError
                ? 'text-rose-300'
                : isPaused
                ? 'text-amber-300'
                : isThinking || conversationPhase === 'transcribing' || conversationPhase === 'thinking'
                ? 'text-rose-300'
                : isSpeaking || conversationPhase === 'speaking'
                ? 'text-cyan-300'
                : isListening || conversationPhase === 'listening'
                ? 'text-emerald-300'
                : 'text-slate-300'
            }
          >
            {statusText}
          </span>
        </div>
      )}
    </div>
  );
};
