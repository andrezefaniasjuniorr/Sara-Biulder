import {
  formatFriendlyAiError,
  getGeminiClient,
  readJsonBody,
  runSaraConversation,
  setCorsHeaders,
  streamSaraConversation,
} from './_saraCore.js';

export const config = {
  maxDuration: 60,
};

export default async function handler(req, res) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Método não permitido. Usa POST.' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const headerKey = req.headers?.['x-gemini-api-key'];
    const customKey = typeof headerKey === 'string' ? headerKey : undefined;
    const ai = getGeminiClient(customKey);

    if (body?.stream === true && body?.kickoff !== true) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
      const sendEvent = (payload) => {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      };
      try {
        const { modelUsed } = await streamSaraConversation(
          ai,
          body,
          (text, model) => sendEvent({ type: 'chunk', text, model }),
          (model) => sendEvent({ type: 'status', model })
        );
        sendEvent({ type: 'done', model: modelUsed });
      } catch (err) {
        sendEvent({
          type: 'error',
          retryable: true,
          error: formatFriendlyAiError(err, Boolean(body?.userIdentity?.isOwner)),
        });
      } finally {
        res.end();
      }
      return;
    }

    const result = await runSaraConversation(ai, body);
    res.status(200).json(result);
  } catch (err) {
    console.error('Erro /api/sara:', err);
    res.status(err?.status === 403 ? 403 : 500).json({
      error: formatFriendlyAiError(err),
    });
  }
}
