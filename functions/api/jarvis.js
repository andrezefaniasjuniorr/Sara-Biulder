import {
  fetchHudLiveFeedEdge,
  formatFriendlyEdgeError,
  handleOptions,
  jsonResponse,
  resolveEdgeApiKeys,
  runJarvisAssistantEdge,
  searchYouTubeTrackEdge,
  synthesizeSpeechEdge,
  transcribeAudioEdge,
} from './_saraEdge.js';

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestPost(context) {
  let body = {};
  try {
    body = await context.request.json();
    if (body?.action === 'warmup') {
      return jsonResponse({ ok: true, warm: true, ts: Date.now() }, 200);
    }
    if (body?.action === 'youtube_search') {
      const track = await searchYouTubeTrackEdge(body?.query || '', body?.kind || 'music');
      return jsonResponse({ track }, 200);
    }
    if (body?.action === 'hud_live_feed') {
      const feed = await fetchHudLiveFeedEdge();
      return jsonResponse(feed, 200);
    }
    if (body?.action === 'transcribe_audio') {
      const apiKeys = resolveEdgeApiKeys(context.request, context.env);
      const result = await transcribeAudioEdge(apiKeys, body);
      return jsonResponse(result, 200);
    }
    if (body?.action === 'tts_speak') {
      const apiKeys = resolveEdgeApiKeys(context.request, context.env);
      const result = await synthesizeSpeechEdge(apiKeys, body);
      return jsonResponse(result, 200);
    }

    const apiKeys = resolveEdgeApiKeys(context.request, context.env);
    const result = await runJarvisAssistantEdge(apiKeys, body);
    return jsonResponse(result, 200);
  } catch (err) {
    if (body?.action === 'transcribe_audio') {
      const status =
        err?.isAuthError || err?.status === 401
          ? 401
          : Number(err?.status) >= 400 && Number(err?.status) < 600
          ? Number(err.status)
          : 500;
      const apiError = String(err?.rawApiError || err?.message || 'Erro desconhecido ao transcrever.');
      const diagnostics = err?.diagnostics || {};
      return jsonResponse(
        {
          ok: false,
          error: apiError,
          apiError,
          httpStatus: status,
          modelTried: err?.modelTried || diagnostics?.modelTried || null,
          receivedMimeType: diagnostics?.receivedMimeType || body?.mimeType || null,
          recordedMimeType: diagnostics?.recordedMimeType || body?.recordedMimeType || null,
          sizeKb: diagnostics?.sizeKb ?? null,
          durationMs: diagnostics?.durationMs ?? body?.durationMs ?? null,
          attempts: diagnostics?.attempts || [],
          retryable: !err?.isAuthError && status >= 500,
          code: err?.isAuthError || status === 401 ? 'AUTH_INVALID' : undefined,
        },
        status
      );
    }
    if (body?.action === 'tts_speak') {
      const quotaFail = !err?.isAuthError && (Boolean(err?.isQuotaError) || Number(err?.status) === 429);
      const status =
        err?.isAuthError || err?.status === 401
          ? 401
          : quotaFail
          ? 429
          : Number(err?.status) >= 400 && Number(err?.status) < 600
          ? Number(err.status)
          : 500;
      const apiError = String(err?.rawApiError || err?.message || 'Erro desconhecido ao gerar voz.');
      const diagnostics = err?.diagnostics || {};
      return jsonResponse(
        {
          ok: false,
          error: apiError,
          apiError,
          httpStatus: status,
          quotaExceeded: quotaFail,
          modelTried: err?.modelTried || diagnostics?.modelTried || null,
          attempts: diagnostics?.attempts || [],
          retryable: !err?.isAuthError && !quotaFail && status >= 500,
          code: err?.isAuthError || status === 401 ? 'AUTH_INVALID' : quotaFail ? 'QUOTA_EXCEEDED' : undefined,
        },
        status
      );
    }
    return jsonResponse({ error: formatFriendlyEdgeError(err, false) }, err?.status === 503 ? 503 : 500);
  }
}
