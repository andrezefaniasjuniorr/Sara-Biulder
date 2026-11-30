import {
  FAST_VOICE_MODEL_CHAIN,
  SARA_CORE_SYSTEM_PROMPT,
  buildAntiRepetitionHintEdge,
  buildIdentityAndSecrecyInstruction,
  callGeminiRestWithFailover,
  formatFriendlyEdgeError,
  getSaraCorePrompt,
  handleOptions,
  jsonResponse,
  resolveEdgeApiKeys,
} from './_saraEdge.js';

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const apiKeys = resolveEdgeApiKeys(request, env);
    const body = await request.json();
    const {
      contents,
      system_instruction,
      imageBase64,
      mimeType,
      prompt,
      files,
      consoleLogs,
      history,
      agentMode,
      screenContext,
      kickoff,
      hasExistingCode,
      projectName,
      contextCue,
      userIdentity,
    } = body || {};

    const isOwnerUser = userIdentity?.isOwner === true;
    const callerLabel = isOwnerUser
      ? 'Eletro-Jr'
      : String(userIdentity?.callName || '').trim() || 'Utilizador';

    if (kickoff === true) {
      const existingList = Object.keys(files || {}).slice(0, 12).join(', ');
      const isManual = agentMode === 'manual';
      const kickoffPrompt = `${callerLabel} acabou de pedir: "${prompt || 'Construir projeto'}".
Projeto ativo: "${projectName || screenContext?.projectName || 'Novo Projeto'}" (${hasExistingCode ? `já tem código: ${existingList}` : 'projeto novo do zero'}).
Modo atual: ${isManual ? 'MANUAL (colaborativo passo a passo: tens de sugerir ideias e PERGUNTAR se aprova começar ou quer ajustar algo antes de codar)' : 'AUTOMÁTICO (autónomo: aceitas com energia, dás 1-2 sugestões práticas de arquitetura/UI e confirmas que vais construir, testar e corrigir tudo sozinha já a seguir)'}.
${contextCue === 'sleep' ? `Nota: ${callerLabel} disse que vai dormir.` : contextCue === 'leave' ? `Nota: ${callerLabel} disse que vai sair.` : ''}

Responde como Sara (inteligente, educada, clara e profissional — ${isOwnerUser ? 'assistente de Eletro-Jr' : `assistente de ${callerLabel}, PROIBIDO chamar de Eletro-Jr/chefe`}) em APENAS 2 a 3 frases diretas, em português formal simples e prontas para VOZ ALTA (ZERO gírias, ZERO markdown, ZERO asteriscos, ZERO blocos de código, ZERO listas, PROIBIDO começar com "Boa", "Perfeito" ou "Claro"):
1. Aceita o pedido específico citando o que vais fazer.
2. Dá 1 ou 2 sugestões práticas visuais ou técnicas para o projeto ficar profissional.
3. ${isManual ? `Termina com uma pergunta curta convidando ${callerLabel} a aprovar o início ou sugerir ajustes antes de mexeres no código.` : 'Termina confirmando que assumes a construção completa e os testes automáticos a partir de agora.'}`;

      const { text, modelUsed } = await callGeminiRestWithFailover(
        apiKeys,
        (model) => ({
          system_instruction: {
            parts: [
              {
                text: `És a Sara a falar por voz diretamente com ${callerLabel}. Sê rápida, educada, clara e objetiva (máximo 3 frases faladas sem gírias nem markdown).${buildIdentityAndSecrecyInstruction(userIdentity, body)}`,
              },
            ],
          },
          contents: [{ role: 'user', parts: [{ text: kickoffPrompt }] }],
          generationConfig: model.startsWith('gemini-4')
            ? { thinkingConfig: { thinkingLevel: 'LOW' } }
            : model.startsWith('gemini-3.1')
            ? { thinkingConfig: { thinkingLevel: 'MINIMAL' } }
            : { temperature: 1.0 },
        }),
        3800,
        FAST_VOICE_MODEL_CHAIN
      );

      return jsonResponse({ reply: (text || '').trim(), modelUsed });
    }

    let finalContents = contents;
    if (!finalContents) {
      const turns = [];
      if (Array.isArray(history)) {
        for (const m of history.slice(-8)) {
          if (m?.text) {
            turns.push({
              role: m.sender === 'user' ? 'user' : 'model',
              parts: [{ text: String(m.text) }],
            });
          }
        }
      }
      const parts = [];
      if (imageBase64) {
        parts.push({
          inlineData: {
            data: imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64,
            mimeType: mimeType || 'image/jpeg',
          },
        });
      }
      const fileList = files ? Object.keys(files).join(', ') : '';
      const errSummary =
        Array.isArray(consoleLogs) && consoleLogs.some((l) => l.level === 'error')
          ? `\nErros recentes: ${consoleLogs
              .filter((l) => l.level === 'error')
              .slice(-3)
              .map((l) => l.message)
              .join(' | ')}`
          : '';

      const modePrefix = agentMode === 'manual' ? '[MODO MANUAL ATIVO] ' : '';
      const screenInfo = screenContext
        ? `\nEstado da plataforma: separador=${screenContext.activeTab}, preview=${screenContext.previewDevice}, telaCheia=${Boolean(screenContext.isEditorFullscreen)}, projetoAtual="${screenContext.projectName}", projetos="${(screenContext.availableProjects || []).join(', ')}".`
        : '';
      const explicitKgInChat = /\b(kg\s*services|lembra\s+da\s+kg|dados\s+da\s+kg)\b/i.test(prompt || '');
      const memInfo = explicitKgInChat
        ? '\n[Dado pedido pelo utilizador: KG Services WhatsApp 878 468 124]'
        : '';

      const repeatHint = buildAntiRepetitionHintEdge(prompt, history);
      parts.push({
        text: `${modePrefix}${prompt || 'Olá, Sara!'}${screenInfo}${fileList ? `\nFicheiros atuais: ${fileList}` : ''}${memInfo}${errSummary}${repeatHint}\n[Responde em português formal simples, claro e direto, entendendo a INTENÇÃO real do pedido. ZERO gírias, ZERO repetição da pergunta, varia abertura e tom. Se o utilizador pedir qualquer ação na plataforma, inclui <SARA_ACTIONS>[...]</SARA_ACTIONS>.]`,
      });
      turns.push({ role: 'user', parts });
      finalContents = turns;
    }

    const systemText =
      system_instruction?.parts?.[0]?.text ||
      getSaraCorePrompt(userIdentity, body) ||
      SARA_CORE_SYSTEM_PROMPT;

    if (body?.stream === true) {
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
          for (const model of FAST_VOICE_MODEL_CHAIN) {
            let modelUnavailable = false;
            for (let kIdx = 0; kIdx < maxKeys; kIdx++) {
              const activeKey = apiKeys[kIdx];
              const abortCtrl = new AbortController();
              const connectTimeoutId = setTimeout(() => abortCtrl.abort(), 7500);
              try {
                sendEvent({ type: 'status', model });
                const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
                const generationConfig = model.startsWith('gemini-4')
                  ? { thinkingConfig: { thinkingLevel: 'LOW' } }
                  : model.startsWith('gemini-3.1')
                  ? { thinkingConfig: { thinkingLevel: 'MINIMAL' } }
                  : { temperature: 1.0 };

                const resp = await fetch(url, {
                  method: 'POST',
                  signal: abortCtrl.signal,
                  headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': activeKey,
                    'User-Agent': 'aistudio-build',
                  },
                  body: JSON.stringify({
                    system_instruction: { parts: [{ text: systemText }] },
                    contents: finalContents,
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
                while (true) {
                  const { done, value } = await reader.read();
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
                        parsed?.candidates?.[0]?.content?.parts?.map((p) => p?.text || '').join('') || '';
                      if (text) {
                        chunkCount++;
                        sendEvent({ type: 'chunk', text, model });
                      }
                    } catch {
                      // ignore partial frame
                    }
                  }
                }
                if (chunkCount > 0) {
                  streamed = true;
                  sendEvent({ type: 'done', model });
                  break;
                }
                lastError = new Error(`Streaming vazio em ${model}`);
              } catch (err) {
                clearTimeout(connectTimeoutId);
                lastError = err;
                if (err?.status === 404) {
                  modelUnavailable = true;
                  break;
                }
                if (err?.status && ![429, 500, 502, 503, 504].includes(err.status)) break;
              }
            }
            if (streamed) break;
            if (modelUnavailable) continue;
          }
          if (!streamed) {
            sendEvent({
              type: 'error',
              retryable: true,
              error: formatFriendlyEdgeError(lastError, isOwnerUser),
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

    const { text, modelUsed } = await callGeminiRestWithFailover(
      apiKeys,
      (model) => ({
        system_instruction: { parts: [{ text: systemText }] },
        contents: finalContents,
        generationConfig: model.startsWith('gemini-4')
          ? { thinkingConfig: { thinkingLevel: 'LOW' } }
          : model.startsWith('gemini-3.1')
          ? { thinkingConfig: { thinkingLevel: 'MINIMAL' } }
          : { temperature: 1.05 },
      }),
      5500,
      FAST_VOICE_MODEL_CHAIN
    );

    return jsonResponse({ reply: text, modelUsed });
  } catch (err) {
    return jsonResponse({ error: formatFriendlyEdgeError(err) }, err?.status === 503 ? 503 : 500);
  }
}
