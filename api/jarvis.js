import {
  fetchHudLiveFeedNode,
  formatFriendlyAiError,
  getGeminiClient,
  isAuthCredentialError,
  runJarvisAssistant,
  searchGoogleImagesNode,
  searchYouTubeTrackNode,
  synthesizeSpeechNode,
  transcribeAudioNode,
} from './_saraCore.js';

export const config = {
  maxDuration: 60,
  api: {
    bodyParser: {
      sizeLimit: '15mb',
    },
  },
};

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-gemini-api-key');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Use POST.' });
  }

  try {
    if (req.body?.action === 'warmup') {
      return res.status(200).json({ ok: true, warm: true, ts: Date.now() });
    }
    if (req.body?.action === 'youtube_search') {
      const track = await searchYouTubeTrackNode(req.body?.query || '', req.body?.kind || 'music');
      return res.status(200).json({ track });
    }
    if (req.body?.action === 'google_images') {
      const imgRes = await searchGoogleImagesNode(req.body?.query || '');
      return res.status(200).json(imgRes);
    }
    if (req.body?.action === 'hud_live_feed') {
      const feed = await fetchHudLiveFeedNode();
      return res.status(200).json(feed);
    }
    if (req.body?.action === 'transcribe_audio') {
      const headerKey = req.headers['x-gemini-api-key'];
      const customKey = typeof headerKey === 'string' ? headerKey : undefined;
      const result = await transcribeAudioNode(req.body || {}, customKey);
      return res.status(200).json(result);
    }
    if (req.body?.action === 'tts_speak') {
      const headerKey = req.headers['x-gemini-api-key'];
      const customKey = typeof headerKey === 'string' ? headerKey : undefined;
      const result = await synthesizeSpeechNode(req.body || {}, customKey);
      return res.status(200).json(result);
    }

    const headerKey = req.headers['x-gemini-api-key'];
    const customKey = typeof headerKey === 'string' ? headerKey : undefined;
    const ai = getGeminiClient(customKey);
    const result = await runJarvisAssistant(ai, req.body);
    return res.status(200).json(result);
  } catch (err) {
    if (req.body?.action === 'transcribe_audio') {
      const authFail = isAuthCredentialError(err);
      const status = authFail
        ? 401
        : Number(err?.status) >= 400 && Number(err?.status) < 600
        ? Number(err.status)
        : 500;
      const apiError = String(err?.rawApiError || err?.message || 'Erro desconhecido ao transcrever.');
      const diagnostics = err?.diagnostics || {};
      return res.status(status).json({
        ok: false,
        error: apiError,
        apiError,
        httpStatus: status,
        modelTried: err?.modelTried || diagnostics?.modelTried || null,
        receivedMimeType: diagnostics?.receivedMimeType || req.body?.mimeType || null,
        recordedMimeType: diagnostics?.recordedMimeType || req.body?.recordedMimeType || null,
        sizeKb: diagnostics?.sizeKb ?? null,
        durationMs: diagnostics?.durationMs ?? req.body?.durationMs ?? null,
        attempts: diagnostics?.attempts || [],
        retryable: !authFail && status >= 500,
        code: authFail ? 'AUTH_INVALID' : undefined,
      });
    }
    if (req.body?.action === 'tts_speak') {
      const authFail = isAuthCredentialError(err);
      const quotaFail = !authFail && (Boolean(err?.isQuotaError) || Number(err?.status) === 429);
      const status = authFail
        ? 401
        : quotaFail
        ? 429
        : Number(err?.status) >= 400 && Number(err?.status) < 600
        ? Number(err.status)
        : 500;
      const apiError = String(err?.rawApiError || err?.message || 'Erro desconhecido ao gerar voz.');
      const diagnostics = err?.diagnostics || {};
      return res.status(status).json({
        ok: false,
        error: apiError,
        apiError,
        httpStatus: status,
        quotaExceeded: quotaFail,
        modelTried: err?.modelTried || diagnostics?.modelTried || null,
        attempts: diagnostics?.attempts || [],
        retryable: !authFail && !quotaFail && status >= 500,
        code: authFail ? 'AUTH_INVALID' : quotaFail ? 'QUOTA_EXCEEDED' : undefined,
      });
    }
    console.error('Erro /api/jarvis:', err);
    const isOwner = Boolean(req.body?.userIdentity?.isOwner);
    const authFail = isAuthCredentialError(err);
    return res.status(authFail ? 401 : err?.status === 403 ? 403 : 500).json({
      error: formatFriendlyAiError(err, isOwner),
      retryable: !authFail,
      code: authFail ? 'AUTH_INVALID' : undefined,
    });
  }
}
