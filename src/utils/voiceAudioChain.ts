/**
 * Cadeia leve de suavização de áudio em Web Audio API para a voz da Sara:
 * - Normalização suave (DynamicsCompressor) sem picos nem partes baixas
 * - Filtro anti-aspereza nos agudos (highshelf + lowpass suave) para tirar som metálico sem abafar
 * - Reverberação de sala muito discreta (~0.18s sintética em memória) para não soar seca
 * - Fade in (18ms) e fade out (32ms) por frase para não cortar seco
 * - Zero atraso extra no arranque; fallback transparente para o <audio> cru se Web Audio indisponível.
 */

export interface AudioSmoothingParams {
  /** 0.0 (mais direta) a 1.0 (mais suave/quente). Padrão: 0.65 */
  smoothness: number;
  /** 0.2 a 1.0. Padrão: 0.95 */
  volume: number;
}

interface AttachedAudioGraph {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  highShelf: BiquadFilterNode;
  lowPass: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  dryGain: GainNode;
  wetGain: GainNode;
  convolver: ConvolverNode;
  fadeGain: GainNode;
  masterGain: GainNode;
}

let graphByElement = new WeakMap<HTMLAudioElement, AttachedAudioGraph>();

/** Gera um impulso de sala curta (~0.18s) determinístico e super leve em memória. */
function buildSoftRoomImpulse(ctx: AudioContext): AudioBuffer {
  const durationSec = 0.18;
  const sampleRate = ctx.sampleRate || 24000;
  const length = Math.max(256, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // Decaimento exponencial suave, sem cauda longa
      const env = Math.pow(1 - t, 3.2) * (t < 0.03 ? t / 0.03 : 1);
      data[i] = (nextRand() * 2 - 1) * env * 0.35;
    }
  }
  return buffer;
}

function getOrCreateGraph(audioEl: HTMLAudioElement): AttachedAudioGraph | null {
  if (typeof window === 'undefined') return null;
  const existing = graphByElement.get(audioEl);
  if (existing) return existing;

  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    const source = ctx.createMediaElementSource(audioEl);

    // 1. Filtro anti-metálico nos agudos (high-shelf suave)
    const highShelf = ctx.createBiquadFilter();
    highShelf.type = 'highshelf';
    highShelf.frequency.value = 4200;
    highShelf.gain.value = -4.2;

    // 2. Corte de agudos ásperos muito altos sem abafar vogais/consoantes
    const lowPass = ctx.createBiquadFilter();
    lowPass.type = 'lowpass';
    lowPass.frequency.value = 10800;
    lowPass.Q.value = 0.55;

    // 3. Normalização suave de volume (compressor leve para evitar picos e partes baixas)
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 24;
    compressor.ratio.value = 3.2;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.16;

    // 4. Reverberação de sala muito discreta
    const convolver = ctx.createConvolver();
    convolver.buffer = buildSoftRoomImpulse(ctx);
    const dryGain = ctx.createGain();
    const wetGain = ctx.createGain();
    dryGain.gain.value = 0.94;
    wetGain.gain.value = 0.075;

    // 5. Fade in/out curto + volume mestre
    const fadeGain = ctx.createGain();
    fadeGain.gain.value = 1;
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.95;

    // Topologia: source -> highShelf -> lowPass -> compressor -> (dry + convolver/wet) -> fadeGain -> masterGain -> destination
    source.connect(highShelf);
    highShelf.connect(lowPass);
    lowPass.connect(compressor);
    compressor.connect(dryGain);
    compressor.connect(convolver);
    convolver.connect(wetGain);
    dryGain.connect(fadeGain);
    wetGain.connect(fadeGain);
    fadeGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    const graph: AttachedAudioGraph = {
      ctx,
      source,
      highShelf,
      lowPass,
      compressor,
      dryGain,
      wetGain,
      convolver,
      fadeGain,
      masterGain,
    };
    graphByElement.set(audioEl, graph);
    return graph;
  } catch {
    return null;
  }
}

/**
 * Aplica suavidade (filtro + reverb discreta) e volume normalizado ao elemento <audio>.
 */
export function applyAudioSmoothingChain(
  audioEl: HTMLAudioElement,
  params: AudioSmoothingParams
): boolean {
  const smoothness = Math.max(0, Math.min(1, Number.isFinite(params.smoothness) ? params.smoothness : 0.65));
  const volume = Math.max(0.2, Math.min(1, Number.isFinite(params.volume) ? params.volume : 0.95));

  const graph = getOrCreateGraph(audioEl);
  if (!graph) {
    // Fallback limpo: ajusta volume diretamente no elemento <audio>
    try {
      audioEl.volume = volume;
    } catch {
      // ignore
    }
    return false;
  }

  try {
    if (graph.ctx.state === 'suspended') {
      void graph.ctx.resume().catch(() => {});
    }
    const now = graph.ctx.currentTime;
    // smoothness 0 -> -1dB / 13.5kHz / 2% reverb | smoothness 1 -> -6.5dB / 8.8kHz / 11% reverb
    const shelfDb = -(1.0 + smoothness * 5.5);
    const lpHz = 13500 - smoothness * 4700;
    const wet = 0.02 + smoothness * 0.09;
    const dry = 1 - wet * 0.35;

    graph.highShelf.gain.setTargetAtTime(shelfDb, now, 0.04);
    graph.lowPass.frequency.setTargetAtTime(lpHz, now, 0.04);
    graph.wetGain.gain.setTargetAtTime(wet, now, 0.04);
    graph.dryGain.gain.setTargetAtTime(dry, now, 0.04);
    graph.masterGain.gain.setTargetAtTime(volume, now, 0.03);
    audioEl.volume = 1;
    return true;
  } catch {
    try {
      audioEl.volume = volume;
    } catch {
      // ignore
    }
    return false;
  }
}

/**
 * Fade-in curto (18ms) no arranque de cada frase para evitar estalidos/cortes secos.
 */
export function triggerShortFadeIn(audioEl: HTMLAudioElement, durationSec = 0.018): void {
  const graph = graphByElement.get(audioEl);
  if (!graph) return;
  try {
    const now = graph.ctx.currentTime;
    graph.fadeGain.gain.cancelScheduledValues(now);
    graph.fadeGain.gain.setValueAtTime(0.02, now);
    graph.fadeGain.gain.linearRampToValueAtTime(1.0, now + durationSec);
  } catch {
    // ignore
  }
}

/**
 * Fade-out curto (32ms) perto do final de cada frase para evitar corte seco.
 */
export function triggerShortFadeOut(audioEl: HTMLAudioElement, durationSec = 0.032): void {
  const graph = graphByElement.get(audioEl);
  if (!graph) return;
  try {
    const now = graph.ctx.currentTime;
    graph.fadeGain.gain.cancelScheduledValues(now);
    graph.fadeGain.gain.setValueAtTime(Math.max(0.05, graph.fadeGain.gain.value), now);
    graph.fadeGain.gain.linearRampToValueAtTime(0.001, now + durationSec);
  } catch {
    // ignore
  }
}
