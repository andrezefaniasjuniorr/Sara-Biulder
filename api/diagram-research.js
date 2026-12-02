import {
  formatFriendlyAiError,
  getGeminiClient,
  runDiagramResearchNode,
} from './_saraCore.js';

export const config = {
  maxDuration: 60,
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
    const ai = getGeminiClient(customKey);
    const result = await runDiagramResearchNode(ai, req.body);
    return res.status(200).json(result);
  } catch (err) {
    console.error('Erro /api/diagram-research:', err);
    const isOwner = Boolean(req.body?.userIdentity?.isOwner);
    return res.status(err?.status === 503 ? 503 : 500).json({
      error: formatFriendlyAiError(err, isOwner),
    });
  }
}
