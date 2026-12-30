import {
  formatFriendlyAiError,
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
    console.error('Erro /api/transcribe:', err?.message || err);
    const isOwner = Boolean(req.body?.userIdentity?.isOwner);
    const authFail = isAuthCredentialError(err);
    const status = authFail
      ? 401
      : err?.status === 400 || err?.status === 413 || err?.status === 403
      ? err.status
      : 500;
    const message =
      status === 400 || status === 413
        ? String(err?.message || 'Áudio inválido.')
        : formatFriendlyAiError(err, isOwner);
    return res.status(status).json({
      ok: false,
      error: message,
      retryable: !authFail && status >= 500,
      code: authFail ? 'AUTH_INVALID' : undefined,
    });
  }
}
