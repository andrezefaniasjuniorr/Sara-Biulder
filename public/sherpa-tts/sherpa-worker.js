/* eslint-disable no-restricted-globals */
/**
 * Web Worker LOCAL / OFFLINE da Sara — Sherpa-ONNX (Piper/VITS pt_PT-dii-high)
 * - ZERO chamadas remotas/online
 * - ZERO app externa, ZERO Google Play, ZERO subscrição
 * - Cache persistente em Cache Storage ("sara-sherpa-offline-v1") para modo avião
 */

const CACHE_NAME = 'sara-sherpa-offline-v1';
const BASE_PATH = '/sherpa-tts';
const MODEL_NAME = 'pt_PT-dii-high.onnx';
const MODEL_LABEL = 'Sherpa Piper/VITS Dii (PT Feminina Local)';
const FIXED_NOISE_SCALE = 0.45;
const FIXED_NOISE_SCALE_W = 0.55;
const FIXED_LENGTH_SCALE = 1.0;
const FIXED_SID = 0;

const LOCAL_ASSETS = [
  { key: 'wasm', path: `${BASE_PATH}/sherpa-onnx-wasm-main-tts.wasm`, approxBytes: 11540000, mountPath: null },
  { key: 'jsGlue', path: `${BASE_PATH}/sherpa-onnx-wasm-main-tts.js`, approxBytes: 95000, mountPath: null },
  { key: 'model', path: `${BASE_PATH}/model/pt_PT-dii-high.onnx`, approxBytes: 63510000, mountPath: '/sara-model/model.onnx' },
  { key: 'tokens', path: `${BASE_PATH}/model/tokens.txt`, approxBytes: 4000, mountPath: '/sara-model/tokens.txt' },
  { key: 'esp_int', path: `${BASE_PATH}/model/espeak-ng-data/intonations`, approxBytes: 2100, mountPath: '/sara-model/espeak-ng-data/intonations' },
  { key: 'esp_pd', path: `${BASE_PATH}/model/espeak-ng-data/phondata`, approxBytes: 550400, mountPath: '/sara-model/espeak-ng-data/phondata' },
  { key: 'esp_pdm', path: `${BASE_PATH}/model/espeak-ng-data/phondata-manifest`, approxBytes: 21800, mountPath: '/sara-model/espeak-ng-data/phondata-manifest' },
  { key: 'esp_pi', path: `${BASE_PATH}/model/espeak-ng-data/phonindex`, approxBytes: 39100, mountPath: '/sara-model/espeak-ng-data/phonindex' },
  { key: 'esp_pt', path: `${BASE_PATH}/model/espeak-ng-data/phontab`, approxBytes: 55800, mountPath: '/sara-model/espeak-ng-data/phontab' },
  { key: 'esp_dict', path: `${BASE_PATH}/model/espeak-ng-data/pt_dict`, approxBytes: 67800, mountPath: '/sara-model/espeak-ng-data/pt_dict' },
  { key: 'esp_lpt', path: `${BASE_PATH}/model/espeak-ng-data/lang/roa/pt`, approxBytes: 200, mountPath: '/sara-model/espeak-ng-data/lang/roa/pt' },
  { key: 'esp_lbr', path: `${BASE_PATH}/model/espeak-ng-data/lang/roa/pt-BR`, approxBytes: 200, mountPath: '/sara-model/espeak-ng-data/lang/roa/pt-BR' },
];

const TOTAL_APPROX_BYTES = LOCAL_ASSETS.reduce((acc, a) => acc + a.approxBytes, 0);

let initPromise = null;
let ttsHandle = 0;
let ttsSampleRate = 22050;
let ttsNumSpeakers = 1;
let wasmModule = null;

function isStrictlyLocalSameOriginPath(rawPath) {
  if (typeof rawPath !== 'string') return false;
  if (!rawPath.startsWith(`${BASE_PATH}/`)) return false;
  if (/^https?:\/\//i.test(rawPath) || rawPath.startsWith('//')) return false;
  return true;
}

function postProgress(pct, label, cachedOffline) {
  self.postMessage({
    type: 'progress',
    pct: Math.max(0, Math.min(100, Math.round(pct))),
    label,
    cachedOffline: Boolean(cachedOffline),
    modelName: MODEL_NAME,
    origin: 'LOCAL_OFFLINE',
    isRemote: false,
  });
}

async function fetchLocalAssetBytes(asset, cache, onBytes) {
  if (!isStrictlyLocalSameOriginPath(asset.path)) {
    throw new Error(`BLOQUEADO REMOTO: tentativa de carregar ficheiro fora de ${BASE_PATH}/ -> ${asset.path}`);
  }

  let response = null;
  let fromCache = false;
  if (cache) {
    try {
      const hit = await cache.match(asset.path);
      if (hit && hit.ok) {
        response = hit;
        fromCache = true;
      }
    } catch {
      // ignore cache read error
    }
  }

  if (!response) {
    const netRes = await fetch(asset.path, { cache: 'force-cache', credentials: 'same-origin' });
    if (!netRes || !netRes.ok) {
      throw new Error(`Falha ao carregar ficheiro local ${asset.path} (HTTP ${netRes ? netRes.status : 'sem resposta'}).`);
    }
    if (cache) {
      try {
        await cache.put(asset.path, netRes.clone());
      } catch {
        // ignore quota/cache write failure, still use response in memory
      }
    }
    response = netRes;
  }

  const contentLength = Number(response.headers.get('content-length')) || asset.approxBytes;
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      onBytes(value.byteLength, fromCache);
    }
    const merged = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return { bytes: merged, fromCache, total: Math.max(received, contentLength) };
  }

  const buf = new Uint8Array(await response.arrayBuffer());
  onBytes(buf.byteLength, fromCache);
  return { bytes: buf, fromCache, total: buf.byteLength };
}

function createOfflineTtsDirect(M, config) {
  function allocStr(str) {
    const s = String(str || '');
    const len = M.lengthBytesUTF8(s) + 1;
    const ptr = M._malloc(len);
    M.stringToUTF8(s, ptr, len);
    return { ptr, len };
  }

  const v = config.vits;
  const sModel = allocStr(v.model);
  const sLex = allocStr('');
  const sTokens = allocStr(v.tokens);
  const sData = allocStr(v.dataDir);
  const sDict = allocStr('');
  const sProvider = allocStr('cpu');
  const sRuleFsts = allocStr('');
  const sRuleFars = allocStr('');

  // Struct sizes aligned with sherpa-onnx-tts.js (32-bit WASM)
  const vitsLen = 8 * 4;
  const modelLen = vitsLen + 3 * 4;
  const ttsLen = modelLen + 3 * 4;
  const cfgPtr = M._malloc(ttsLen);

  // OfflineTtsVitsModelConfig (32 bytes)
  M.setValue(cfgPtr + 0, sModel.ptr, 'i8*');
  M.setValue(cfgPtr + 4, sLex.ptr, 'i8*');
  M.setValue(cfgPtr + 8, sTokens.ptr, 'i8*');
  M.setValue(cfgPtr + 12, sData.ptr, 'i8*');
  M.setValue(cfgPtr + 16, v.noiseScale, 'float');
  M.setValue(cfgPtr + 20, v.noiseScaleW, 'float');
  M.setValue(cfgPtr + 24, v.lengthScale, 'float');
  M.setValue(cfgPtr + 28, sDict.ptr, 'i8*');

  // OfflineTtsModelConfig tail (12 bytes)
  M.setValue(cfgPtr + 32, 1, 'i32'); // numThreads
  M.setValue(cfgPtr + 36, 0, 'i32'); // debug
  M.setValue(cfgPtr + 40, sProvider.ptr, 'i8*');

  // OfflineTtsConfig tail (12 bytes)
  M.setValue(cfgPtr + 44, sRuleFsts.ptr, 'i8*');
  M.setValue(cfgPtr + 48, 1, 'i32'); // maxNumSentences
  M.setValue(cfgPtr + 52, sRuleFars.ptr, 'i8*');

  const handle = M._SherpaOnnxCreateOfflineTts(cfgPtr);

  M._free(cfgPtr);
  M._free(sModel.ptr);
  M._free(sLex.ptr);
  M._free(sTokens.ptr);
  M._free(sData.ptr);
  M._free(sDict.ptr);
  M._free(sProvider.ptr);
  M._free(sRuleFsts.ptr);
  M._free(sRuleFars.ptr);

  return handle;
}

function encodeWav16BitMono(samples, sampleRate) {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, s) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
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
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

async function initEngine() {
  if (ttsHandle && wasmModule) {
    return {
      modelName: MODEL_NAME,
      modelLabel: MODEL_LABEL,
      origin: 'LOCAL_OFFLINE',
      isRemote: false,
      sampleRate: ttsSampleRate,
      numSpeakers: ttsNumSpeakers,
      noiseScale: FIXED_NOISE_SCALE,
      noiseScaleW: FIXED_NOISE_SCALE_W,
      sid: FIXED_SID,
    };
  }
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const t0 = performance.now();
    postProgress(2, 'A verificar cache local offline...', false);

    let cache = null;
    if (typeof caches !== 'undefined') {
      try {
        cache = await caches.open(CACHE_NAME);
      } catch {
        cache = null;
      }
    }

    let loadedBytes = 0;
    let allCached = true;
    let lastEmit = 0;
    const loadedMap = new Map();

    for (const asset of LOCAL_ASSETS) {
      const res = await fetchLocalAssetBytes(asset, cache, (chunkLen, fromCache) => {
        loadedBytes += chunkLen;
        if (!fromCache) allCached = false;
        const now = performance.now();
        if (now - lastEmit > 120) {
          lastEmit = now;
          const pct = Math.min(82, (loadedBytes / TOTAL_APPROX_BYTES) * 82);
          postProgress(
            pct,
            fromCache
              ? 'A carregar voz local offline do dispositivo...'
              : 'A guardar modelo local offline para modo avião...',
            fromCache
          );
        }
      });
      if (!res.fromCache) allCached = false;
      loadedMap.set(asset.key, res.bytes);
    }

    postProgress(86, 'A iniciar motor Sherpa-ONNX WebAssembly...', allCached);

    const wasmBytes = loadedMap.get('wasm');
    const jsGlueBytes = loadedMap.get('jsGlue');
    const jsGlueText = new TextDecoder('utf-8').decode(jsGlueBytes);
    const jsGlueBlobUrl = URL.createObjectURL(
      new Blob([jsGlueText], { type: 'application/javascript' })
    );

    await new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Timeout ao inicializar runtime WebAssembly do Sherpa local.'));
        }
      }, 30000);

      self.Module = {
        wasmBinary: wasmBytes,
        locateFile: (p) => `${BASE_PATH}/${p}`,
        printErr: () => {},
        onAbort: (msg) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(new Error(`WASM abortou: ${String(msg || 'desconhecido')}`));
          }
        },
        onRuntimeInitialized: () => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve();
          }
        },
      };

      try {
        importScripts(jsGlueBlobUrl);
      } catch (err) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      } finally {
        URL.revokeObjectURL(jsGlueBlobUrl);
      }
    });

    const M = self.Module;
    const emFS = typeof FS !== 'undefined' ? FS : M && M.FS ? M.FS : null;
    if (!emFS || typeof M._SherpaOnnxCreateOfflineTts !== 'function') {
      throw new Error('Runtime Sherpa-ONNX WASM incompleto (sem FS ou símbolo CreateOfflineTts).');
    }

    postProgress(92, 'A montar modelo pt_PT-dii-high.onnx em memória local...', allCached);

    emFS.mkdirTree('/sara-model/espeak-ng-data/lang/roa');
    for (const asset of LOCAL_ASSETS) {
      if (!asset.mountPath) continue;
      emFS.writeFile(asset.mountPath, loadedMap.get(asset.key));
      loadedMap.delete(asset.key); // liberta memória JS duplicada imediatamente
    }
    loadedMap.clear();

    const handle = createOfflineTtsDirect(M, {
      vits: {
        model: '/sara-model/model.onnx',
        tokens: '/sara-model/tokens.txt',
        dataDir: '/sara-model/espeak-ng-data',
        noiseScale: FIXED_NOISE_SCALE,
        noiseScaleW: FIXED_NOISE_SCALE_W,
        lengthScale: FIXED_LENGTH_SCALE,
      },
    });

    if (!handle) {
      throw new Error('Sherpa-ONNX não conseguiu abrir o modelo local pt_PT-dii-high.onnx.');
    }

    wasmModule = M;
    ttsHandle = handle;
    ttsSampleRate = M._SherpaOnnxOfflineTtsSampleRate(handle) || 22050;
    ttsNumSpeakers = M._SherpaOnnxOfflineTtsNumSpeakers(handle) || 1;
    const initMs = Math.round(performance.now() - t0);

    postProgress(100, 'Voz local offline pronta (modo avião OK).', true);

    return {
      modelName: MODEL_NAME,
      modelLabel: MODEL_LABEL,
      origin: 'LOCAL_OFFLINE',
      isRemote: false,
      sampleRate: ttsSampleRate,
      numSpeakers: ttsNumSpeakers,
      noiseScale: FIXED_NOISE_SCALE,
      noiseScaleW: FIXED_NOISE_SCALE_W,
      sid: FIXED_SID,
      cachedOffline: allCached,
      initMs,
    };
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  if (msg.type === 'init') {
    try {
      const info = await initEngine();
      self.postMessage({ type: 'ready', requestId: msg.requestId, info });
    } catch (err) {
      self.postMessage({
        type: 'init_error',
        requestId: msg.requestId,
        error: err && err.message ? err.message : String(err),
      });
    }
    return;
  }

  if (msg.type === 'synthesize') {
    const requestId = msg.requestId;
    try {
      await initEngine();
      const text = String(msg.text || '').trim();
      if (!text) {
        self.postMessage({
          type: 'synth_error',
          requestId,
          error: 'Texto vazio enviado para o Sherpa local.',
        });
        return;
      }

      const speed = Math.max(0.7, Math.min(1.3, Number(msg.speed) || 0.93));
      const sid = Math.max(0, Math.min(Math.max(0, ttsNumSpeakers - 1), Number(msg.sid) || FIXED_SID));

      const t0 = performance.now();
      const M = wasmModule;
      const textLen = M.lengthBytesUTF8(text) + 1;
      const textPtr = M._malloc(textLen);
      M.stringToUTF8(text, textPtr, textLen);

      let audioPtr = 0;
      let samples;
      let sampleRate = ttsSampleRate;
      try {
        audioPtr = M._SherpaOnnxOfflineTtsGenerate(ttsHandle, textPtr, sid, speed);
        if (!audioPtr) {
          throw new Error('Sherpa local devolveu ponteiro de áudio nulo.');
        }
        const numSamples = M.HEAP32[audioPtr / 4 + 1];
        sampleRate = M.HEAP32[audioPtr / 4 + 2] || ttsSampleRate;
        const samplesPtr = M.HEAP32[audioPtr / 4] / 4;
        if (!numSamples || numSamples <= 0) {
          throw new Error('Sherpa local gerou áudio vazio (0 amostras).');
        }
        samples = new Float32Array(numSamples);
        for (let i = 0; i < numSamples; i++) {
          samples[i] = M.HEAPF32[samplesPtr + i];
        }
      } finally {
        if (audioPtr) M._SherpaOnnxDestroyOfflineTtsGeneratedAudio(audioPtr);
        M._free(textPtr); // corrige leak do wrapper upstream
      }

      let sumSq = 0;
      let peak = 0;
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        sumSq += s * s;
        const a = Math.abs(s);
        if (a > peak) peak = a;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, samples.length));
      const wavBuffer = encodeWav16BitMono(samples, sampleRate);
      const genMs = Math.round(performance.now() - t0);
      const durationSec = Number((samples.length / sampleRate).toFixed(2));

      self.postMessage(
        {
          type: 'synth_ok',
          requestId,
          wavBuffer,
          sampleRate,
          durationSec,
          genMs,
          rms: Number(rms.toFixed(4)),
          peak: Number(peak.toFixed(4)),
          modelName: MODEL_NAME,
          modelLabel: MODEL_LABEL,
          origin: 'LOCAL_OFFLINE',
          isRemote: false,
          noiseScale: FIXED_NOISE_SCALE,
          noiseScaleW: FIXED_NOISE_SCALE_W,
          lengthScale: FIXED_LENGTH_SCALE,
          speed,
          sid,
          sizeKb: Number((wavBuffer.byteLength / 1024).toFixed(1)),
        },
        [wavBuffer]
      );
    } catch (err) {
      self.postMessage({
        type: 'synth_error',
        requestId,
        error: err && err.message ? err.message : String(err),
      });
    }
  }
};
