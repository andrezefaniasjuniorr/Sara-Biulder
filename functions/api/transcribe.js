import {
  handleOptions,
  jsonResponse,
  resolveEdgeApiKeys,
  transcribeAudioEdge,
} from './_saraEdge.js';

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestPost(context) {
  let body = {};
  try {
    body = await context.request.json();
    const apiKeys = resolveEdgeApiKeys(context.request, context.env);
    const result = await transcribeAudioEdge(apiKeys, body);
    return jsonResponse(result, 200);
  } catch (err) {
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
}
