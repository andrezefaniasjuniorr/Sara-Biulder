import {
  clearBackendImageError,
  getBackendImageKey,
  recordBackendImageError,
} from '../_coreImageVault.js';

const USER_GENERIC_ERROR = 'Não consegui gerar agora, tenta de novo em alguns segundos.';
const QUALITY_PROMPT_SUFFIX =
  'ultra detailed, sharp focus, high quality, 8k, professional lighting, no blur, no distortion';
const HF_TOP_PROVIDERS = [
  {
    url: 'https://router.huggingface.co/together/black-forest-labs/FLUX.1-dev',
    label: 'together/black-forest-labs/FLUX.1-dev',
    buildPayloads: (fullPrompt, seed) => [
      {
        inputs: fullPrompt,
        parameters: {
          width: 1280,
          height: 1280,
          seed,
          num_inference_steps: 28,
          guidance_scale: 3.5,
        },
      },
      {
        prompt: fullPrompt,
        width: 1280,
        height: 1280,
        steps: 28,
        seed,
        response_format: 'b64_json',
      },
    ],
  },
  {
    url: 'https://router.huggingface.co/fal-ai/black-forest-labs/FLUX.1-schnell',
    label: 'fal-ai/black-forest-labs/FLUX.1-schnell',
    buildPayloads: (fullPrompt, seed) => [
      {
        prompt: fullPrompt,
        image_size: { width: 1280, height: 1280 },
        seed,
        num_inference_steps: 4,
        output_format: 'jpeg',
      },
      {
        inputs: fullPrompt,
        parameters: {
          width: 1280,
          height: 1280,
          seed,
          num_inference_steps: 4,
        },
      },
    ],
  },
];

const IMAGE_STYLE_SUFFIXES = {
  realistic: 'ultra realistic, professional photography, detailed skin, cinematic lighting, 4k',
  drawing: 'beautiful digital illustration, vibrant colors, detailed art, clean lines',
  pixar3d:
    '3D pixar style, cute character, big expressive eyes, soft lighting, high quality 3D render',
};

function resolveImageStyle(rawStyle) {
  const clean = String(rawStyle || '').trim().toLowerCase();
  if (clean === 'drawing' || clean === 'desenho') return 'drawing';
  if (clean === 'pixar3d' || clean === '3d_pixar' || clean === 'pixar') return 'pixar3d';
  return 'realistic';
}

function resolveSeed(rawSeed) {
  const num = Number(rawSeed);
  if (Number.isFinite(num) && num > 0) {
    return Math.trunc(num);
  }
  return Math.floor(Math.random() * 2000000000) + 1;
}

function resolveGenerationMode(rawMode) {
  const clean = String(rawMode || '').trim().toLowerCase();
  if (clean === 'top' || clean === 'hf') return 'top';
  if (clean === 'fast' || clean === 'pollinations') return 'fast';
  return 'auto';
}

function isSafeRemoteImageUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local')) return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) {
      return false;
    }
    if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function detectImageMimeFromBuffer(arrayBuffer, headerContentType) {
  if (!arrayBuffer || arrayBuffer.byteLength === 0) return null;
  const bytes = new Uint8Array(arrayBuffer, 0, Math.min(32, arrayBuffer.byteLength));
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  let headStr = '';
  for (let i = 0; i < bytes.length; i += 1) {
    headStr += String.fromCharCode(bytes[i]);
  }
  if (headStr.includes('JFIF') || headStr.includes('Exif')) {
    return 'image/jpeg';
  }
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (headStr.startsWith('GIF8')) {
    return 'image/gif';
  }
  if (headStr.startsWith('RIFF') && headStr.slice(8, 12) === 'WEBP') {
    return 'image/webp';
  }
  const normalizedType = String(headerContentType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (normalizedType.startsWith('image/')) {
    return normalizedType;
  }
  return null;
}

function base64ToArrayBuffer(b64) {
  const clean = String(b64 || '').replace(/^data:image\/[^;]+;base64,/, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

async function translatePromptToEnglish(rawPrompt) {
  const clean = String(rawPrompt || '').trim();
  if (!clean) return '';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=${encodeURIComponent(clean)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.[0])) {
        const translated = data[0]
          .map((part) => (Array.isArray(part) && typeof part[0] === 'string' ? part[0] : ''))
          .join('')
          .trim();
        if (translated) return translated;
      }
    }
  } catch {
    // fallback below
  } finally {
    clearTimeout(timer);
  }

  return clean;
}

function parsePollinationsError(status, rawBody, headers) {
  let parsed = null;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    parsed = null;
  }
  const errMsg = String(parsed?.error?.message || parsed?.message || rawBody || '').trim();
  const errCode = String(parsed?.error?.code || '').trim().toUpperCase();
  const retryHdr = Number(headers?.get?.('retry-after'));
  const retryMatch = errMsg.match(/retry\s+after\s+(\d+)\s*s/i);
  const retryAfterSec =
    Number.isFinite(retryHdr) && retryHdr > 0
      ? Math.ceil(retryHdr)
      : retryMatch
      ? Number(retryMatch[1])
      : null;

  if (status === 402 || errCode === 'FREE_LIMIT' || /free\s+limit\s+reached|payment/i.test(errMsg)) {
    return {
      code: 'QUOTA_LIMIT',
      retryAfterSec,
      userMessage: retryAfterSec
        ? `Limite gratuito de imagens atingido neste momento (HTTP 402). Aguarda ${retryAfterSec}s e toca em Tentar outra vez.`
        : 'Limite gratuito de imagens atingido neste momento (HTTP 402). Aguarda alguns segundos e tenta outra vez.',
      detail: `HTTP ${status} (${errCode || 'FREE_LIMIT'}) — ${errMsg.slice(0, 220)}`,
    };
  }
  if (status === 429) {
    return {
      code: 'RATE_LIMIT',
      retryAfterSec,
      userMessage: retryAfterSec
        ? `Muitos pedidos de imagem seguidos (HTTP 429). Aguarda ${retryAfterSec}s e tenta outra vez.`
        : 'Muitos pedidos de imagem seguidos (HTTP 429). Tenta outra vez em breve.',
      detail: `HTTP 429 — ${errMsg.slice(0, 220)}`,
    };
  }
  if (status === 401 || status === 403) {
    return {
      code: 'AUTH_BLOCKED',
      retryAfterSec: null,
      userMessage: `Serviço de imagem bloqueou o pedido ou exige chave (HTTP ${status}).`,
      detail: `HTTP ${status} — ${errMsg.slice(0, 220)}`,
    };
  }
  return {
    code: status === 504 ? 'TIMEOUT' : 'UPSTREAM_ERROR',
    retryAfterSec: null,
    userMessage: `Não foi possível gerar a imagem agora (HTTP ${status}). Tenta outra vez.`,
    detail: `HTTP ${status}${errMsg ? ` — ${errMsg.slice(0, 220)}` : ' — Resposta sem imagem.'}`,
  };
}

async function tryGeneratePollinations(fullPrompt, seed, styleKey, opts = {}) {
  const pModel = opts.model || 'flux';
  const w = opts.width || 1024;
  const h = opts.height || 1024;
  const timeoutMs = opts.timeoutMs || 20000;
  const modelLabel = `pollinations.ai/${pModel} (${styleKey}, ${w}x${h})`;
  const pollinationsUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(fullPrompt)}?width=${w}&height=${h}&seed=${seed}&model=${pModel}&nologo=true`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const upstream = await fetch(pollinationsUrl, {
      method: 'GET',
      headers: { Accept: 'image/*' },
      signal: controller.signal,
    });
    const buf = await upstream.arrayBuffer();
    clearTimeout(timer);

    const detectedMime = detectImageMimeFromBuffer(buf, upstream.headers.get('content-type'));
    if (detectedMime) {
      const usedModel = upstream.headers.get('x-model-used') || pModel;
      return { ok: true, buffer: buf, mime: detectedMime, modelLabel: `pollinations.ai/${usedModel} (${w}x${h})` };
    }
    const status = upstream.status || 503;
    const rawErr = new TextDecoder().decode(buf).trim().slice(0, 500);
    const parsedErr = parsePollinationsError(status, rawErr, upstream.headers);
    return {
      ok: false,
      status,
      code: parsedErr.code,
      retryAfterSec: parsedErr.retryAfterSec,
      userMessage: parsedErr.userMessage,
      detail: parsedErr.detail,
      modelLabel,
    };
  } catch (err) {
    clearTimeout(timer);
    const isTimeout = err?.name === 'AbortError';
    const status = isTimeout ? 504 : 503;
    return {
      ok: false,
      status,
      code: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      retryAfterSec: null,
      userMessage: isTimeout
        ? `Tempo esgotado ao gerar imagem (${Math.round(timeoutMs / 1000)}s). Tenta outra vez.`
        : `Erro de ligação ao serviço de imagem: ${err?.message || 'falha de rede'}.`,
      detail: isTimeout ? `Timeout após ${Math.round(timeoutMs / 1000)}s` : err?.message || 'Erro de rede',
      modelLabel,
    };
  }
}

async function tryGenerateHuggingFaceTop(fullPrompt, seed) {
  const vault = await getBackendImageKey();
  const imageKey = String(vault?.imageKey || '').trim();
  if (!imageKey) {
    return {
      ok: false,
      status: 401,
      detail: 'Chave de Imagem SARA não configurada no painel de Admin.',
      modelLabel: HF_TOP_PROVIDERS[0].label,
    };
  }

  let lastStatus = 503;
  let lastDetail = 'Erro desconhecido ao gerar em Qualidade Top.';
  let lastModelLabel = HF_TOP_PROVIDERS[0].label;

  for (const provider of HF_TOP_PROVIDERS) {
    lastModelLabel = provider.label;
    const payloads = provider.buildPayloads(fullPrompt, seed);

    for (let i = 0; i < payloads.length; i += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);
      try {
        const upstream = await fetch(provider.url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${imageKey}`,
            'Content-Type': 'application/json',
            Accept: 'image/*, application/json',
          },
          body: JSON.stringify(payloads[i]),
          signal: controller.signal,
        });

        const buf = await upstream.arrayBuffer();
        clearTimeout(timer);

        const detectedMime = detectImageMimeFromBuffer(buf, upstream.headers.get('content-type'));
        if (detectedMime) {
          return { ok: true, buffer: buf, mime: detectedMime, modelLabel: provider.label };
        }

        const rawText = new TextDecoder().decode(buf);
        let parsed = null;
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = null;
        }

        if (parsed && typeof parsed === 'object') {
          const b64 =
            parsed?.data?.[0]?.b64_json ||
            parsed?.images?.[0]?.b64_json ||
            parsed?.b64_json ||
            null;
          if (typeof b64 === 'string' && b64.length > 50) {
            const decodedBuf = base64ToArrayBuffer(b64);
            const b64Mime = detectImageMimeFromBuffer(decodedBuf, 'image/jpeg') || 'image/jpeg';
            return { ok: true, buffer: decodedBuf, mime: b64Mime, modelLabel: provider.label };
          }

          const remoteUrl =
            parsed?.images?.[0]?.url ||
            parsed?.image?.url ||
            parsed?.data?.[0]?.url ||
            parsed?.url ||
            null;
          if (typeof remoteUrl === 'string' && isSafeRemoteImageUrl(remoteUrl)) {
            const imgController = new AbortController();
            const imgTimer = setTimeout(() => imgController.abort(), 30000);
            try {
              const imgRes = await fetch(remoteUrl, {
                method: 'GET',
                headers: { Accept: 'image/*' },
                signal: imgController.signal,
              });
              const imgBuf = await imgRes.arrayBuffer();
              clearTimeout(imgTimer);
              const imgMime = detectImageMimeFromBuffer(imgBuf, imgRes.headers.get('content-type'));
              if (imgMime) {
                return { ok: true, buffer: imgBuf, mime: imgMime, modelLabel: provider.label };
              }
            } catch {
              clearTimeout(imgTimer);
            }
          }
        }

        lastStatus = upstream.status || 503;
        const snippet = rawText.trim().slice(0, 220);
        lastDetail = `HTTP ${lastStatus}${snippet ? ` — ${snippet}` : ''}`;

        if (/model\s+not\s+supported/i.test(rawText)) {
          break;
        }
        if (lastStatus !== 400 && lastStatus !== 422) {
          break;
        }
      } catch (err) {
        clearTimeout(timer);
        lastStatus = err?.name === 'AbortError' ? 504 : 503;
        lastDetail = err?.name === 'AbortError' ? 'Timeout após 60s' : err?.message || 'Erro de rede';
        break;
      }
    }
  }

  return {
    ok: false,
    status: lastStatus,
    detail: lastDetail,
    modelLabel: lastModelLabel,
  };
}

export async function onRequestPost(context) {
  const { request } = context;
  const body = await request.json().catch(() => ({}));
  const prompt = String(body?.prompt || '').trim();
  const styleKey = resolveImageStyle(body?.style);
  const seed = resolveSeed(body?.seed);
  const mode = resolveGenerationMode(body?.mode);

  if (!prompt || prompt.length > 1000) {
    return new Response(USER_GENERIC_ERROR, {
      status: 400,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  const reqStartMs = Date.now();
  const sendSuccess = async (buffer, mime, modelLabel, fallbackUsed) => {
    await clearBackendImageError(modelLabel);
    return new Response(buffer, {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Cache-Control': 'no-store',
        'X-Image-Model': modelLabel,
        'X-Image-Elapsed-Ms': String(Date.now() - reqStartMs),
        'X-Image-Fallback-Used': fallbackUsed ? '1' : '0',
      },
    });
  };
  const sendErrorJson = async (payload) => {
    await recordBackendImageError(payload.detail, payload.status, payload.modelLabel);
    const httpStatus = payload.status >= 400 && payload.status < 600 ? payload.status : 503;
    return new Response(
      JSON.stringify({
        ok: false,
        code: payload.code,
        status: payload.status,
        error: payload.userMessage,
        detail: payload.detail,
        model: payload.modelLabel,
        stage: payload.stage,
        retryAfterSec: payload.retryAfterSec ?? null,
        elapsedMs: Date.now() - reqStartMs,
      }),
      {
        status: httpStatus,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  };

  const englishPrompt = await translatePromptToEnglish(prompt);
  const styleSuffix = IMAGE_STYLE_SUFFIXES[styleKey] || IMAGE_STYLE_SUFFIXES.realistic;
  const fullPrompt = `${englishPrompt}, ${styleSuffix}, ${QUALITY_PROMPT_SUFFIX}`;

  if (mode === 'top') {
    const topResult = await tryGenerateHuggingFaceTop(fullPrompt, seed);
    if (topResult.ok) {
      return sendSuccess(topResult.buffer, topResult.mime, topResult.modelLabel, false);
    }
    const isMissingKey = topResult.status === 401;
    return sendErrorJson({
      status: topResult.status || 503,
      code: isMissingKey ? 'MISSING_KEY' : 'TOP_ERROR',
      userMessage: isMissingKey
        ? 'Qualidade Top requer a Chave de Imagem configurada no painel Admin.'
        : `Qualidade Top falhou (${topResult.detail}). Tenta outra vez.`,
      detail: topResult.detail,
      modelLabel: topResult.modelLabel,
      stage: 'top_provider',
    });
  }

  const fastResult = await tryGeneratePollinations(fullPrompt, seed, styleKey, {
    model: 'flux',
    width: 1024,
    height: 1024,
    timeoutMs: 20000,
  });
  if (fastResult.ok) {
    return sendSuccess(fastResult.buffer, fastResult.mime, fastResult.modelLabel, false);
  }

  if (
    mode === 'auto' &&
    fastResult.code !== 'QUOTA_LIMIT' &&
    fastResult.code !== 'RATE_LIMIT' &&
    fastResult.code !== 'AUTH_BLOCKED'
  ) {
    const altResult = await tryGeneratePollinations(fullPrompt, seed, styleKey, {
      model: 'sana',
      width: 768,
      height: 768,
      timeoutMs: 16000,
    });
    if (altResult.ok) {
      return sendSuccess(altResult.buffer, altResult.mime, altResult.modelLabel, true);
    }
    const topFallback = await tryGenerateHuggingFaceTop(fullPrompt, seed);
    if (topFallback.ok) {
      return sendSuccess(topFallback.buffer, topFallback.mime, topFallback.modelLabel, true);
    }
    return sendErrorJson({
      status: altResult.status || fastResult.status,
      code: altResult.code || fastResult.code,
      userMessage: altResult.userMessage || fastResult.userMessage || USER_GENERIC_ERROR,
      detail: `Flux: ${fastResult.detail} | Sana: ${altResult.detail} | Top: ${topFallback.detail}`,
      modelLabel: `${fastResult.modelLabel} -> ${altResult.modelLabel}`,
      retryAfterSec: altResult.retryAfterSec ?? fastResult.retryAfterSec,
      stage: 'fallback',
    });
  }

  if (mode === 'auto') {
    const vault = await getBackendImageKey();
    if (String(vault?.imageKey || '').trim()) {
      const topFallback = await tryGenerateHuggingFaceTop(fullPrompt, seed);
      if (topFallback.ok) {
        return sendSuccess(topFallback.buffer, topFallback.mime, topFallback.modelLabel, true);
      }
      return sendErrorJson({
        status: topFallback.status || fastResult.status,
        code: fastResult.code,
        userMessage: `${fastResult.userMessage} (Alternativo falhou: HTTP ${topFallback.status}.)`,
        detail: `Pollinations: ${fastResult.detail} | Qualidade Top: ${topFallback.detail}`,
        modelLabel: `${fastResult.modelLabel} -> ${topFallback.modelLabel}`,
        retryAfterSec: fastResult.retryAfterSec,
        stage: 'fallback',
      });
    }
  }

  return sendErrorJson({
    status: fastResult.status || 503,
    code: fastResult.code || 'IMAGE_ERROR',
    userMessage: fastResult.userMessage || USER_GENERIC_ERROR,
    detail: fastResult.detail,
    modelLabel: fastResult.modelLabel,
    retryAfterSec: fastResult.retryAfterSec,
    stage: 'primary',
  });
}
