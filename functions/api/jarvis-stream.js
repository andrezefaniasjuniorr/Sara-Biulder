import {
  CORS_HEADERS,
  FAST_VOICE_MODEL_CHAIN,
  MODEL_PRIORITY_CHAIN,
  SARA_JARVIS_STREAM_PROTOCOL,
  buildJarvisEdgeContents,
  enrichJarvisActionsEdge,
  formatFriendlyEdgeError,
  getSaraJarvisStreamPrompt,
  handleOptions,
  isModelOnlyError,
  isRetryableHttpStatus,
  prepareJarvisContextEdge,
  resolveEdgeApiKeys,
  shouldEnableGoogleSearchForPromptEdge,
} from './_saraEdge.js';

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  let apiKeys;
  try {
    apiKeys = resolveEdgeApiKeys(request, env);
    body = await request.json();
  } catch (err) {
    const encoder = new TextEncoder();
    const errorStream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: 'error', retryable: true, error: formatFriendlyEdgeError(err) })}\n\n`)
        );
        controller.close();
      },
    });
    return new Response(errorStream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        ...CORS_HEADERS,
      },
    });
  }

  const preparedBody = await prepareJarvisContextEdge(body);
  const contents = buildJarvisEdgeContents(preparedBody);
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8');

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (payload) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      let streamed = false;
      let lastError = null;
      const maxKeys = Math.min(apiKeys.length, 6);

      const hasDirectAudio = Boolean(body?.audioBase64 && String(body.audioBase64).length > 100);
      const rawPromptStr = String(body?.prompt || '');
      const isComplexPrompt = Boolean(
        preparedBody?.documentAttachment ||
          rawPromptStr.length > 420 ||
          /\b(explica\s+em\s+detalhe|calcula\s+passo\s+a\s+passo|analisa\s+profund|arquitetura\s+completa|c[oó]digo\s+completo|demonstra[cç][aã]o\s+matem[aá]tica|prova\s+formal)\b/i.test(
            rawPromptStr
          )
      );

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

      const chain = isComplexPrompt ? MODEL_PRIORITY_CHAIN : FAST_VOICE_MODEL_CHAIN;
      const baseSystemText =
        getSaraJarvisStreamPrompt(body?.userIdentity, body) || SARA_JARVIS_STREAM_PROTOCOL;
      const fastBrevityHint =
        '\n[FALA DETALHADA E HUMANA + ECRÃ RICO]: Em <JARVIS_SPEAK>, por defeito fala com detalhe natural (Voz Longo): dá a resposta direta, explica o porquê, traz um exemplo prático e termina com um próximo passo ou pergunta natural de continuação quando fizer sentido (ex.: "Queres que eu mostre um exemplo?"). Usa frases curtas encadeadas com vírgulas e pontos para pausas suaves, contrações naturais, números por extenso quando ajudar, sem markdown, sem símbolos nem emojis, e sem exagero teatral. Se o tema for simples, não enroles; se for técnico, pessoal ou pedido de ajuda, desenvolve com calma. Não leias tabelas nem painéis inteiros. Quando uma fórmula for CENTRAL (ex.: Lei de Ohm), lê-a com pausa antes e depois por extenso sem símbolos crus (ex.: "V igual a R vezes I, onde V é a tensão, R a resistência e I a corrente"; com cálculo: "I igual a V sobre R, duzentos e vinte sobre quarenta e quatro, igual a cinco amperes"). Em <JARVIS_REPLY> e <JARVIS_ACTIONS> entrega sempre painéis/colunas (show_explanation), passos KaTeX (show_math), diagramas (show_svg/show_3d) ou generate_image quando pedirem imagem.';

      for (const model of chain) {
        let modelUnavailableGlobally = false;

        for (let kIdx = 0; kIdx < maxKeys; kIdx++) {
          const activeKey = apiKeys[kIdx];
          const abortCtrl = new AbortController();
          const connectTimeoutId = setTimeout(() => abortCtrl.abort(), hasDirectAudio ? 14000 : 10000);

          try {
            sendEvent({ type: 'status', model });

            const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
            const useMinimal = model.startsWith('gemini-3.1');
            const generationConfig = model.startsWith('gemini-4')
              ? { thinkingConfig: { thinkingLevel: 'LOW' } }
              : useMinimal
              ? { thinkingConfig: { thinkingLevel: 'MINIMAL' } }
              : { temperature: 0.85 };

            const useGoogleSearch = !hasDirectAudio && shouldEnableGoogleSearchForPromptEdge(body?.prompt);
            const resp = await fetch(url, {
              method: 'POST',
              signal: abortCtrl.signal,
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': activeKey,
                'User-Agent': 'aistudio-build',
              },
              body: JSON.stringify({
                system_instruction: { parts: [{ text: `${baseSystemText}${fastBrevityHint}` }] },
                contents: streamContents,
                ...(useGoogleSearch ? { tools: [{ googleSearch: {} }] } : {}),
                generationConfig,
              }),
            });

            clearTimeout(connectTimeoutId);

            if (!resp.ok || !resp.body) {
              const err = new Error(`Motor HTTP ${resp.status}`);
              err.status = resp.status;
              throw err;
            }

            const reader = resp.body.getReader();
            let sseBuffer = '';
            let chunkCount = 0;
            let fullText = '';

            while (true) {
              let chunkTimer;
              const readResult = await Promise.race([
                reader.read(),
                new Promise((_, reject) => {
                  chunkTimer = setTimeout(() => {
                    abortCtrl.abort();
                    reject(new Error(`Timeout de chunk no streaming do modelo ${model}`));
                  }, 12000);
                }),
              ]).finally(() => clearTimeout(chunkTimer));

              const { done, value } = readResult;
              if (done) break;
              sseBuffer += decoder.decode(value, { stream: true });
              const lines = sseBuffer.split('\n');
              sseBuffer = lines.pop() || '';

              for (const line of lines) {
                if (!line.startsWith('data: ')) continue;
                const raw = line.slice(6).trim();
                if (!raw || raw === '[DONE]') continue;
                try {
                  const parsed = JSON.parse(raw);
                  const text =
                    parsed?.candidates?.[0]?.content?.parts
                      ?.map((p) => p?.text || '')
                      .join('') || '';
                  if (text) {
                    chunkCount++;
                    fullText += text;
                    sendEvent({ type: 'chunk', text, model });
                  }
                } catch {
                  // ignore partial JSON frame
                }
              }
            }

            if (chunkCount > 0) {
              streamed = true;
              const actMatch = fullText.match(/<JARVIS_ACTIONS>([\s\S]*?)<\/JARVIS_ACTIONS>/i);
              if (actMatch?.[1]) {
                try {
                  const rawActions = JSON.parse(actMatch[1].trim());
                  if (Array.isArray(rawActions) && rawActions.some((a) => a?.type === 'play_music' || a?.type === 'play_video')) {
                    const enriched = await enrichJarvisActionsEdge(rawActions);
                    sendEvent({ type: 'enriched_actions', actions: enriched });
                  }
                } catch {
                  // ignore
                }
              }
              sendEvent({ type: 'done', model });
              break;
            }
            lastError = new Error(`Streaming vazio no modelo ${model}`);
          } catch (err) {
            clearTimeout(connectTimeoutId);
            lastError = err;
            if (isModelOnlyError(err?.status, err?.message)) {
              modelUnavailableGlobally = true;
              break;
            }
            if (!isRetryableHttpStatus(err?.status, err?.message)) {
              break;
            }
          }
        }

        if (streamed) break;
        if (modelUnavailableGlobally) continue;
      }

      if (!streamed) {
        sendEvent({
          type: 'error',
          retryable: true,
          error: formatFriendlyEdgeError(lastError, Boolean(body?.userIdentity?.isOwner)),
        });
      }

      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      ...CORS_HEADERS,
    },
  });
}
