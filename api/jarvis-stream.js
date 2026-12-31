import { ThinkingLevel } from '@google/genai';
import {
  FAST_VOICE_MODEL_CHAIN,
  MODEL_PRIORITY_CHAIN,
  SARA_JARVIS_STREAM_PROTOCOL,
  buildJarvisEnvelopeParts,
  enrichJarvisActionsNode,
  formatFriendlyAiError,
  getGeminiClient,
  getSaraJarvisStreamPrompt,
  isAuthCredentialError,
  isModelOnlyError,
  isRetryableModelError,
  prepareJarvisContextNode,
  readJsonBody,
  setCorsHeaders,
  shouldEnableGoogleSearchForPrompt,
  withTimeout,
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

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEvent = (payload) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    const body = await readJsonBody(req);
    const headerKey = req.headers?.['x-gemini-api-key'];
    const customKey = typeof headerKey === 'string' ? headerKey : undefined;
    const ai = getGeminiClient(customKey);
    const clients = Array.isArray(ai?.__saraRotatedClients) && ai.__saraRotatedClients.length > 0
      ? ai.__saraRotatedClients
      : [ai];
    const maxClients = Math.min(clients.length, 6);
    const preparedBody = await prepareJarvisContextNode(body);
    const contents = buildJarvisEnvelopeParts(preparedBody);

    let streamed = false;
    let lastError = null;

    const hasDirectAudio = Boolean(body?.audioBase64 && String(body.audioBase64).length > 100);
    let streamContents = contents;
    if (hasDirectAudio) {
      const cleanB64 = String(body.audioBase64)
        .replace(/^data:audio\/[^;]+;base64,/i, '')
        .replace(/\s+/g, '');
      const audioMime = String(body?.audioMimeType || 'audio/wav')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const audioInstr =
        '\n[ÁUDIO DIRETO DO UTILIZADOR]: Ouve o áudio anexado e responde logo em português (pt-PT). ' +
        'Primeiro emite <JARVIS_TRANSCRIPT>transcrição exata do que foi dito</JARVIS_TRANSCRIPT>. ' +
        'Se for silêncio, ruído ou não tiver sentido, emite <JARVIS_TRANSCRIPT></JARVIS_TRANSCRIPT><JARVIS_REPLY></JARVIS_REPLY> e mais nada. ' +
        'Se for dirigido a ti: emite primeiro <JARVIS_SPEAK>resposta falada completa e humana em frases curtas encadeadas (Voz Longo por defeito: resposta direta, explicação do porquê, exemplo prático e pergunta natural de continuação quando fizer sentido; se o tema for simples, vai direto ao ponto sem enrolar; se houver fórmula central, lê-a por extenso com pausa antes e depois e sem símbolos crus; NÃO leias tabelas nem painéis inteiros; sem markdown, símbolos nem emojis)</JARVIS_SPEAK>, depois <JARVIS_CHAT>resumo curto</JARVIS_CHAT>, depois <JARVIS_REPLY>resposta completa e clara para o ecrã</JARVIS_REPLY>, depois <JARVIS_ACTIONS>[ações JSON: show_explanation com 3-5 colunas + fórmula + legenda + exemplo numérico + everydayExample + quickQuestion, show_math, show_svg/show_3d, ou generate_image quando pedir imagem]</JARVIS_ACTIONS> e <JARVIS_MOOD>speaking</JARVIS_MOOD>.';
      streamContents = [
        ...(Array.isArray(contents) ? contents : []),
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: audioMime || 'audio/wav', data: cleanB64 } },
            { text: audioInstr },
          ],
        },
      ];
    }

    const baseSystemText =
      getSaraJarvisStreamPrompt(body?.userIdentity, body) || SARA_JARVIS_STREAM_PROTOCOL;
    const screenRichHint =
      '\n[FALA DETALHADA E HUMANA + ECRÃ RICO]: Em <JARVIS_SPEAK>, por defeito fala com detalhe natural (Voz Longo): dá a resposta direta, explica o porquê, traz um exemplo prático e termina com um próximo passo ou pergunta natural de continuação quando fizer sentido (ex.: "Queres que eu mostre um exemplo?"). Usa frases curtas encadeadas com vírgulas e pontos para pausas suaves, contrações naturais, números por extenso quando ajudar, sem markdown, sem símbolos nem emojis, e sem exagero teatral. Se o tema for simples, não enroles; se for técnico, pessoal ou pedido de ajuda, desenvolve com calma. Não leias tabelas nem painéis inteiros. Quando uma fórmula for CENTRAL (ex.: Lei de Ohm), lê-a com pausa antes e depois por extenso sem símbolos crus (ex.: "V igual a R vezes I, onde V é a tensão, R a resistência e I a corrente"; com cálculo: "I igual a V sobre R, duzentos e vinte sobre quarenta e quatro, igual a cinco amperes"). Em <JARVIS_REPLY> e <JARVIS_ACTIONS> entrega sempre painéis/colunas (show_explanation), passos KaTeX (show_math), diagramas (show_svg/show_3d) ou generate_image quando pedirem imagem.';

    const chain = preparedBody?.documentAttachment ? MODEL_PRIORITY_CHAIN : FAST_VOICE_MODEL_CHAIN;
    for (const model of chain) {
      let modelUnavailableGlobally = false;

      for (let kIdx = 0; kIdx < maxClients; kIdx++) {
        const client = clients[kIdx];
        let chunkWatchdog;
        try {
          sendEvent({ type: 'status', model });
          const useGoogleSearch = !hasDirectAudio && shouldEnableGoogleSearchForPrompt(body?.prompt);
          const streamResp = await withTimeout(
            client.models.generateContentStream({
              model,
              contents: streamContents,
              config: {
                systemInstruction: `${baseSystemText}${screenRichHint}`,
                ...(useGoogleSearch ? { tools: [{ googleSearch: {} }] } : {}),
                ...(model.startsWith('gemini-4')
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : model.startsWith('gemini-3.1')
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
                  : { temperature: 0.9 }),
              },
            }),
            hasDirectAudio ? 14000 : 9000,
            model
          );

          let chunkCount = 0;
          let fullText = '';
          const iterator = streamResp[Symbol.asyncIterator]();
          while (true) {
            const nextStep = await Promise.race([
              iterator.next(),
              new Promise((_, reject) => {
                chunkWatchdog = setTimeout(() => reject(new Error(`Timeout stream chunk em ${model}`)), 12000);
              }),
            ]);
            clearTimeout(chunkWatchdog);
            if (nextStep.done) break;
            const text = nextStep.value?.text || '';
            if (text) {
              chunkCount++;
              fullText += text;
              sendEvent({ type: 'chunk', text, model });
            }
          }

          if (chunkCount > 0) {
            streamed = true;
            const actMatch = fullText.match(/<JARVIS_ACTIONS>([\s\S]*?)<\/JARVIS_ACTIONS>/i);
            if (actMatch?.[1]) {
              try {
                const rawActions = JSON.parse(actMatch[1].trim());
                if (Array.isArray(rawActions) && rawActions.some((a) => a?.type === 'play_music' || a?.type === 'play_video')) {
                  const enriched = await enrichJarvisActionsNode(rawActions);
                  sendEvent({ type: 'enriched_actions', actions: enriched });
                }
              } catch {
                // client parser handles fallback
              }
            }
            sendEvent({ type: 'done', model });
            break;
          }
          lastError = new Error(`Streaming vazio em ${model}`);
        } catch (err) {
          clearTimeout(chunkWatchdog);
          lastError = err;
          if (isAuthCredentialError(err)) {
            if (kIdx < maxClients - 1) continue;
            modelUnavailableGlobally = false;
            break;
          }
          if (isModelOnlyError(err)) {
            modelUnavailableGlobally = true;
            break;
          }
          if (!isRetryableModelError(err)) break;
        }
      }

      if (streamed || isAuthCredentialError(lastError)) break;
      if (modelUnavailableGlobally) continue;
    }

    if (!streamed) {
      const authFail = isAuthCredentialError(lastError);
      sendEvent({
        type: 'error',
        retryable: !authFail,
        code: authFail ? 'AUTH_INVALID' : undefined,
        error: formatFriendlyAiError(lastError, Boolean(preparedBody?.userIdentity?.isOwner)),
      });
    }
  } catch (err) {
    const authFail = isAuthCredentialError(err);
    sendEvent({
      type: 'error',
      retryable: !authFail,
      code: authFail ? 'AUTH_INVALID' : undefined,
      error: formatFriendlyAiError(err, Boolean(req.body?.userIdentity?.isOwner)),
    });
  } finally {
    res.end();
  }
}
