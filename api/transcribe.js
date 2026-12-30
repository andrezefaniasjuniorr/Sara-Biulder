import {
  isAuthCredentialError,
  transcribeAudioNode,
} from './_saraCore.js';

export const config = {
  maxDuration: 30,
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
    const headerKey = req.headers['x-gemini-api-key'];
    const customKey = typeof headerKey === 'string' ? headerKey : undefined;
    const result = await transcribeAudioNode(req.body || {}, customKey);
    return res.status(200).json(result);
  } catch (err) {
    const authFail = isAuthCredentialError(err);
    const status = authFail
      ? 401
      : Number(err?.status) >= 400 && Number(err?.status) < 600
      ? Number(err.status)
      : 500;
    const apiError = String(err?.rawApiError || err?.message || 'Erro desconhecido ao transcrever.');
    const diagnostics = err?.diagnostics || {};
    console.error('Erro /api/transcribe:', {
      status,
      apiError,
      modelTried: err?.modelTried || diagnostics?.modelTried,
      receivedMimeType: diagnostics?.receivedMimeType,
      recordedMimeType: diagnostics?.recordedMimeType,
      sizeKb: diagnostics?.sizeKb,
      durationMs: diagnostics?.durationMs,
      attempts: diagnostics?.attempts,
    });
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
}
