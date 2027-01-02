import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { ThinkingLevel } from '@google/genai';
import {
  FAST_VOICE_MODEL_CHAIN,
  MODEL_PRIORITY_CHAIN,
  SARA_JARVIS_STREAM_PROTOCOL,
  SARA_STREAM_PROTOCOL,
  buildJarvisEnvelopeParts,
  buildStreamParts,
  getSaraJarvisStreamPrompt,
  getSaraStreamPrompt,
  enrichJarvisActionsNode,
  fetchHudLiveFeedNode,
  formatFriendlyAiError,
  getGeminiClient,
  isAuthCredentialError,
  isRetryableModelError,
  prepareJarvisContextNode,
  runBuilderGenerate,
  runDiagramResearchNode,
  runFinalTestAudit,
  runJarvisAssistant,
  runMissionPlan,
  runSaraConversation,
  searchYouTubeTrackNode,
  shouldEnableGoogleSearchForPrompt,
  streamSaraConversation,
  synthesizeSpeechNode,
  transcribeAudioNode,
  withTimeout,
} from './api/_saraCore.js';
import { runBuilderV2Stage } from './api/_builderV2.js';
import {
  OWNER_EMAIL,
  clearBackendImageError,
  getBackendImageKey,
  isValidImageCoreKey,
  maskImageKey,
  mintHmacAdminToken,
  recordBackendImageError,
  setBackendImageKey,
  verifyAdminRequestAuth,
  verifyFirebaseOwnerIdToken,
  verifyOwnerPasswordCredentials,
} from './api/_coreImageVault.js';
import {
  computeRouteMozambique,
  reverseGeocodeMozambique,
  searchPlacesMozambique,
} from './api/_openMapMz.js';
import {
  deleteFromDiskStorage,
  ensureStorageStructure,
  inspectDocumentDependencies,
  readStorageIndex,
  resolveSafeStorageFile,
  saveToDiskStorage,
} from './api/_docStorage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'microphone=(self), camera=(self)');
    next();
  });
  app.use(express.json({ limit: '25mb' }));

  const handleStreamBuild = async (req: express.Request, res: express.Response) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, any>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const headerKey = req.headers['x-gemini-api-key'];
      const customKey = typeof headerKey === 'string' ? headerKey : undefined;
      const ai = getGeminiClient(customKey);
      const parts = buildStreamParts(req.body);

      let streamed = false;
      let lastError: any = null;

      for (const model of MODEL_PRIORITY_CHAIN) {
        const streamStart = Date.now();
        try {
          sendEvent({ type: 'status', model });
          const streamResp = await withTimeout(
            ai.models.generateContentStream({
              model,
              contents: { parts },
              config: {
                systemInstruction: getSaraStreamPrompt(req.body?.userIdentity) || SARA_STREAM_PROTOCOL,
                ...(model.startsWith('gemini-4')
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
              },
            }),
            9500,
            model
          );

          const iterator = streamResp[Symbol.asyncIterator]();
          let chunkCount = 0;

          while (true) {
            const nextStep = await withTimeout(iterator.next(), 12000, `${model}-chunk`);
            if (nextStep.done) break;
            const text = nextStep.value?.text || '';
            if (text) {
              chunkCount++;
              sendEvent({ type: 'chunk', text, model });
            }
          }

          if (chunkCount > 0) {
            streamed = true;
            console.log(`[Stream OK] ${model} enviou ${chunkCount} chunks em ${Date.now() - streamStart}ms`);
            sendEvent({ type: 'done', model });
            break;
          }
          lastError = new Error(`Streaming vazio no modelo ${model}`);
        } catch (err: any) {
          lastError = err;
          console.warn(`[Stream Failover] ${model} falhou:`, err?.message?.slice(0, 140));
          if (!isRetryableModelError(err)) break;
        }
      }

      if (!streamed) {
        sendEvent({
          type: 'error',
          error: formatFriendlyAiError(lastError),
        });
      }
    } catch (err: any) {
      sendEvent({
        type: 'error',
        error: formatFriendlyAiError(err),
      });
    } finally {
      res.end();
    }
  };

  const handleBuildGenerate = async (req: express.Request, res: express.Response) => {
    try {
      const headerKey = req.headers['x-gemini-api-key'];
      const customKey = typeof headerKey === 'string' ? headerKey : undefined;
      const ai = getGeminiClient(customKey);
      const result = await runBuilderGenerate(ai, req.body);
      res.json(result);
    } catch (err: any) {
      console.error('Erro /api/build:', err);
      res.status(err?.status === 403 ? 403 : 500).json({
        error: formatFriendlyAiError(err),
      });
    }
  };

  const handleMissionPlan = async (req: express.Request, res: express.Response) => {
    try {
      const headerKey = req.headers['x-gemini-api-key'];
      const customKey = typeof headerKey === 'string' ? headerKey : undefined;
      const ai = getGeminiClient(customKey);
      const result = await runMissionPlan(ai, req.body);
      res.json(result);
    } catch (err: any) {
      console.error('Erro /api/mission-plan:', err);
      res.status(500).json({
        error: formatFriendlyAiError(err),
      });
    }
  };

  const handleFinalTest = async (req: express.Request, res: express.Response) => {
    try {
      const headerKey = req.headers['x-gemini-api-key'];
      const customKey = typeof headerKey === 'string' ? headerKey : undefined;
      const ai = getGeminiClient(customKey);
      const result = await runFinalTestAudit(ai, req.body);
      res.json(result);
    } catch (err: any) {
      console.error('Erro /api/final-test:', err);
      res.status(500).json({ error: formatFriendlyAiError(err) });
    }
  };

  const handleSaraChat = async (req: express.Request, res: express.Response) => {
    try {
      const headerKey = req.headers['x-gemini-api-key'];
      const customKey = typeof headerKey === 'string' ? headerKey : undefined;
      const ai = getGeminiClient(customKey);

      if (req.body?.stream === true && req.body?.kickoff !== true) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();
        const sendEvent = (payload: Record<string, any>) => {
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        };
        try {
          const { modelUsed } = await streamSaraConversation(
            ai,
            req.body,
            (text: string, model: string) => sendEvent({ type: 'chunk', text, model }),
            (model: string) => sendEvent({ type: 'status', model })
          );
          sendEvent({ type: 'done', model: modelUsed });
        } catch (err: any) {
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
        return;
      }

      const result = await runSaraConversation(ai, req.body);
      res.json(result);
    } catch (err: any) {
      console.error('Erro /api/sara:', err);
      const authFail = isAuthCredentialError(err);
      res.status(authFail ? 401 : err?.status === 403 ? 403 : 500).json({
        error: formatFriendlyAiError(err, Boolean(req.body?.userIdentity?.isOwner)),
        retryable: !authFail,
        code: authFail ? 'AUTH_INVALID' : undefined,
      });
    }
  };

  // Rotas principais (alinhadas com Vercel /api/*.js e Cloudflare /functions/api/*.js) + aliases legados
  app.post('/api/build-stream', handleStreamBuild);
  app.post('/api/builder/stream', handleStreamBuild);

  app.post('/api/build', handleBuildGenerate);
  app.post('/api/builder/generate', handleBuildGenerate);

  app.post('/api/mission-plan', handleMissionPlan);
  app.post('/api/mission/plan', handleMissionPlan);

  app.post('/api/final-test', handleFinalTest);
  app.post('/api/sara/final-test', handleFinalTest);

  app.post('/api/builder-v2', async (req, res) => {
    try {
      const headerKey = req.headers['x-gemini-api-key'];
      const customKey = typeof headerKey === 'string' ? headerKey : undefined;
      const result = await runBuilderV2Stage(req.body, customKey);
      res.json(result);
    } catch (err: any) {
      console.error('Erro /api/builder-v2:', err);
      res.status(err?.status === 503 ? 503 : 500).json({
        error: formatFriendlyAiError(err),
      });
    }
  });

  const handleJarvisStream = async (req: express.Request, res: express.Response) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, any>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const headerKey = req.headers['x-gemini-api-key'];
      const customKey = typeof headerKey === 'string' ? headerKey : undefined;
      const ai = getGeminiClient(customKey);
      const preparedBody = await prepareJarvisContextNode(req.body);
      const contents = buildJarvisEnvelopeParts(preparedBody);

      let streamed = false;
      let lastError: any = null;

      const hasDirectAudio = Boolean(
        req.body?.audioBase64 && String(req.body.audioBase64).length > 100
      );
      const rawPromptStr = String(req.body?.prompt || '');
      const isComplexPrompt = Boolean(
        preparedBody?.documentAttachment ||
          rawPromptStr.length > 420 ||
          /\b(explica\s+em\s+detalhe|calcula\s+passo\s+a\s+passo|analisa\s+profund|arquitetura\s+completa|c[oó]digo\s+completo|demonstra[cç][aã]o\s+matem[aá]tica|prova\s+formal)\b/i.test(
            rawPromptStr
          )
      );

      let streamContents: any = contents;
      if (hasDirectAudio) {
        const cleanB64 = String(req.body.audioBase64)
          .replace(/^data:audio\/[^;]+;base64,/i, '')
          .replace(/\s+/g, '');
        const audioMime = String(req.body?.audioMimeType || 'audio/wav')
          .split(';')[0]
          .trim()
          .toLowerCase();
        const audioInstr =
          '\n[ÁUDIO DIRETO DO UTILIZADOR]: Ouve o áudio anexado e responde logo em português (pt-PT). ' +
          'Primeiro emite <JARVIS_TRANSCRIPT>transcrição exata do que foi dito</JARVIS_TRANSCRIPT>. ' +
          'Se for silêncio, ruído ou não tiver sentido, emite <JARVIS_TRANSCRIPT></JARVIS_TRANSCRIPT><JARVIS_REPLY></JARVIS_REPLY> e mais nada. ' +
          'Se for dirigido a ti: emite primeiro <JARVIS_SPEAK>resposta falada completa e humana em frases curtas encadeadas (Voz Longo por defeito: resposta direta, explicação do porquê, exemplo prático e pergunta natural de continuação quando fizer sentido; se o tema for simples, vai direto ao ponto sem enrolar; se houver fórmula central, lê-a por extenso com pausa antes e depois e sem símbolos crus; NÃO leias tabelas nem painéis inteiros; sem markdown, símbolos nem emojis)</JARVIS_SPEAK>, depois <JARVIS_CHAT>resumo curto</JARVIS_CHAT>, depois <JARVIS_REPLY>resposta completa e clara para o ecrã</JARVIS_REPLY>, depois <JARVIS_ACTIONS>[ações JSON: show_explanation com 3-5 colunas + fórmula + legenda + exemplo numérico + everydayExample + quickQuestion, show_math, show_svg/show_3d, ou generate_image quando pedir imagem]</JARVIS_ACTIONS> e <JARVIS_MOOD>speaking</JARVIS_MOOD>.';
        if (Array.isArray(contents)) {
          streamContents = [
            ...contents,
            {
              role: 'user',
              parts: [
                { inlineData: { mimeType: audioMime || 'audio/wav', data: cleanB64 } },
                { text: audioInstr },
              ],
            },
          ];
        } else {
          streamContents = [
            {
              role: 'user',
              parts: [
                { inlineData: { mimeType: audioMime || 'audio/wav', data: cleanB64 } },
                { text: `${String(contents || '')}${audioInstr}` },
              ],
            },
          ];
        }
      }

      const useGoogleSearch =
        !hasDirectAudio && shouldEnableGoogleSearchForPrompt(req.body?.prompt);
      const chain = isComplexPrompt ? MODEL_PRIORITY_CHAIN : FAST_VOICE_MODEL_CHAIN;
      const baseSystemInstr =
        getSaraJarvisStreamPrompt(req.body?.userIdentity) || SARA_JARVIS_STREAM_PROTOCOL;
      const fastBrevityHint =
        '\n[FALA DETALHADA E HUMANA + ECRÃ RICO]: Em <JARVIS_SPEAK>, por defeito fala com detalhe natural (Voz Longo): dá a resposta direta, explica o porquê, traz um exemplo prático e termina com um próximo passo ou pergunta natural de continuação quando fizer sentido (ex.: "Queres que eu mostre um exemplo?"). Usa frases curtas encadeadas com vírgulas e pontos para pausas suaves, contrações naturais, números por extenso quando ajudar, sem markdown, sem símbolos nem emojis, e sem exagero teatral. Se o tema for simples, não enroles; se for técnico, pessoal ou pedido de ajuda, desenvolve com calma. Não leias tabelas nem painéis inteiros. Quando uma fórmula for CENTRAL (ex.: Lei de Ohm), lê-a com pausa antes e depois por extenso sem símbolos crus (ex.: "V igual a R vezes I, onde V é a tensão, R a resistência e I a corrente"; com cálculo: "I igual a V sobre R, duzentos e vinte sobre quarenta e quatro, igual a cinco amperes"). Em <JARVIS_REPLY> e <JARVIS_ACTIONS> entrega sempre painéis/colunas (show_explanation), passos KaTeX (show_math), diagramas (show_svg/show_3d) ou generate_image quando pedirem imagem.';

      for (const model of chain) {
        const streamStart = Date.now();
        try {
          sendEvent({ type: 'status', model });
          const useMinimal = model.startsWith('gemini-3.1');
          const streamResp = await withTimeout(
            ai.models.generateContentStream({
              model,
              contents: streamContents,
              config: {
                systemInstruction: `${baseSystemInstr}${fastBrevityHint}`,
                ...(useGoogleSearch ? { tools: [{ googleSearch: {} }] } : {}),
                ...(model.startsWith('gemini-4')
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : useMinimal
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
                  : { temperature: 0.85 }),
              },
            }),
            hasDirectAudio ? 14000 : 10000,
            model
          );

          const iterator = streamResp[Symbol.asyncIterator]();
          let chunkCount = 0;
          let fullText = '';

          while (true) {
            const nextStep = await withTimeout(iterator.next(), 12000, `${model}-chunk`);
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
                if (
                  Array.isArray(rawActions) &&
                  rawActions.some((a) => a?.type === 'play_music' || a?.type === 'play_video')
                ) {
                  const enriched = await enrichJarvisActionsNode(rawActions);
                  sendEvent({ type: 'enriched_actions', actions: enriched });
                }
              } catch {
                // fallback handled on client
              }
            }
            console.log(
              `[Jarvis Stream OK] ${model} enviou ${chunkCount} chunks em ${Date.now() - streamStart}ms`
            );
            sendEvent({ type: 'done', model });
            break;
          }
          lastError = new Error(`Streaming vazio no modelo ${model}`);
        } catch (err: any) {
          lastError = err;
          console.warn(`[Jarvis Stream Failover] ${model} falhou:`, err?.message?.slice(0, 140));
          if (isAuthCredentialError(err) || !isRetryableModelError(err)) break;
        }
      }

      if (!streamed) {
        const isOwner = Boolean(req.body?.userIdentity?.isOwner);
        const authFail = isAuthCredentialError(lastError);
        sendEvent({
          type: 'error',
          retryable: !authFail,
          code: authFail ? 'AUTH_INVALID' : undefined,
          error: formatFriendlyAiError(lastError, isOwner),
        });
      }
    } catch (err: any) {
      const isOwner = Boolean(req.body?.userIdentity?.isOwner);
      const authFail = isAuthCredentialError(err);
      sendEvent({
        type: 'error',
        retryable: !authFail,
        code: authFail ? 'AUTH_INVALID' : undefined,
        error: formatFriendlyAiError(err, isOwner),
      });
    } finally {
      res.end();
    }
  };

  const handleJarvisRequest = async (req: express.Request, res: express.Response) => {
    try {
      if (req.body?.action === 'warmup') {
        return res.json({ ok: true, warm: true, ts: Date.now() });
      }
      if (req.body?.action === 'youtube_search') {
        const track = await searchYouTubeTrackNode(
          req.body?.query || '',
          req.body?.kind || 'music'
        );
        return res.json({ track });
      }
      if (req.body?.action === 'hud_live_feed') {
        const feed = await fetchHudLiveFeedNode();
        return res.json(feed);
      }
      if (req.body?.action === 'transcribe_audio') {
        const headerKey = req.headers['x-gemini-api-key'];
        const customKey = typeof headerKey === 'string' ? headerKey : undefined;
        const result = await transcribeAudioNode(req.body || {}, customKey);
        return res.json(result);
      }
      if (req.body?.action === 'tts_speak') {
        const headerKey = req.headers['x-gemini-api-key'];
        const customKey = typeof headerKey === 'string' ? headerKey : undefined;
        const result = await synthesizeSpeechNode(req.body || {}, customKey);
        return res.json(result);
      }
      const headerKey = req.headers['x-gemini-api-key'];
      const customKey = typeof headerKey === 'string' ? headerKey : undefined;
      const ai = getGeminiClient(customKey);
      const result = await runJarvisAssistant(ai, req.body);
      res.json(result);
    } catch (err: any) {
      if (req.body?.action === 'transcribe_audio') {
        const authFail = isAuthCredentialError(err);
        const status = authFail
          ? 401
          : Number(err?.status) >= 400 && Number(err?.status) < 600
          ? Number(err.status)
          : 500;
        const apiError = String(
          err?.rawApiError || err?.message || 'Erro desconhecido ao transcrever.'
        );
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
        const apiError = String(
          err?.rawApiError || err?.message || 'Erro desconhecido ao gerar voz.'
        );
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
      res.status(authFail ? 401 : err?.status === 403 ? 403 : 500).json({
        error: formatFriendlyAiError(err, isOwner),
        retryable: !authFail,
        code: authFail ? 'AUTH_INVALID' : undefined,
      });
    }
  };

  app.post('/api/sara', handleSaraChat);
  app.post('/api/jarvis', handleJarvisRequest);
  app.post('/api/jarvis-stream', handleJarvisStream);

  app.post('/api/transcribe', async (req, res) => {
    try {
      const headerKey = req.headers['x-gemini-api-key'];
      const customKey = typeof headerKey === 'string' ? headerKey : undefined;
      const result = await transcribeAudioNode(req.body || {}, customKey);
      return res.json(result);
    } catch (err: any) {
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
  });

  app.post('/api/diagram-research', async (req, res) => {
    try {
      const headerKey = req.headers['x-gemini-api-key'];
      const customKey = typeof headerKey === 'string' ? headerKey : undefined;
      const ai = getGeminiClient(customKey);
      const result = await runDiagramResearchNode(ai, req.body);
      return res.json(result);
    } catch (err: any) {
      console.error('Erro /api/diagram-research:', err);
      return res.status(err?.status === 503 ? 503 : 500).json({
        error: formatFriendlyAiError(err, Boolean(req.body?.userIdentity?.isOwner)),
      });
    }
  });

  // Endpoints de Mapa Aberto Gratuito do Núcleo SARA (foco Moçambique, zero chaves, zero verificação)
  app.post('/api/maps/reverse-geocode', async (req, res) => {
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ error: 'Coordenadas inválidas.' });
    }
    const result = await reverseGeocodeMozambique(lat, lng);
    return res.json(result);
  });

  app.post('/api/maps/search-places', async (req, res) => {
    const result = await searchPlacesMozambique(
      req.body?.query,
      Number(req.body?.lat),
      Number(req.body?.lng)
    );
    return res.json(result);
  });

  app.post('/api/maps/route', async (req, res) => {
    const { status, payload } = await computeRouteMozambique(
      req.body?.origin,
      req.body?.destination
    );
    return res.status(status).json(payload);
  });

  app.get('/api/maps/approx-location', async (req, res) => {
    try {
      const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      const isPublicIp =
        forwarded &&
        !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1|localhost)/i.test(forwarded);
      const endpoint = isPublicIp
        ? `https://ipwho.is/${encodeURIComponent(forwarded)}?lang=pt`
        : 'https://ipwho.is/?lang=pt';
      const ipRes = await fetch(endpoint, { headers: { Accept: 'application/json' } });
      if (!ipRes.ok) {
        return res.status(503).json({ error: 'Localização aproximada indisponível.' });
      }
      const json = (await ipRes.json()) as {
        success?: boolean;
        latitude?: number;
        longitude?: number;
        city?: string;
        country?: string;
      };
      if (
        json?.success !== false &&
        typeof json.latitude === 'number' &&
        typeof json.longitude === 'number' &&
        Number.isFinite(json.latitude) &&
        Number.isFinite(json.longitude)
      ) {
        return res.json({
          lat: Number(json.latitude.toFixed(6)),
          lng: Number(json.longitude.toFixed(6)),
          city: json.city || '',
          country: json.country || '',
          approximate: true,
        });
      }
      return res.status(503).json({ error: 'Sem localização aproximada disponível.' });
    } catch {
      return res.status(503).json({ error: 'Sem ligação de rede para localização aproximada.' });
    }
  });

  // Endpoints privados do Admin para a Chave do Núcleo SARA (imagens)
  app.post('/api/admin/auth', async (req, res) => {
    const firebaseIdToken = String(req.body?.firebaseIdToken || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (firebaseIdToken) {
      const fbOk = await verifyFirebaseOwnerIdToken(firebaseIdToken);
      if (fbOk) {
        return res.json({ ok: true, token: mintHmacAdminToken(OWNER_EMAIL) });
      }
    }

    const passwordOk = await verifyOwnerPasswordCredentials(email, password);
    if (!passwordOk) {
      return res.status(401).json({ ok: false, error: 'Credenciais de administrador inválidas.' });
    }

    return res.json({ ok: true, token: mintHmacAdminToken(OWNER_EMAIL) });
  });

  app.get('/api/admin/core-image-key', async (req, res) => {
    const auth = await verifyAdminRequestAuth(req.headers.authorization);
    if (!auth) {
      return res.status(401).json({
        ok: false,
        code: 'ADMIN_AUTH_REQUIRED',
        error: 'Acesso restrito ao administrador.',
      });
    }
    const current = await getBackendImageKey();
    return res.json({
      ok: true,
      configured: isValidImageCoreKey(current.imageKey),
      maskedKey: maskImageKey(current.imageKey),
      updatedAt: current.updatedAt || null,
      lastError: current.lastError || null,
      lastErrorStatus: current.lastErrorStatus ?? null,
      lastErrorAt: current.lastErrorAt || null,
      lastModel: current.lastModel || null,
    });
  });

  app.post('/api/admin/core-image-key', async (req, res) => {
    const auth = await verifyAdminRequestAuth(req.headers.authorization);
    if (!auth) {
      return res.status(401).json({
        ok: false,
        code: 'ADMIN_AUTH_REQUIRED',
        error: 'Acesso restrito ao administrador.',
      });
    }
    const key = String(req.body?.key || '').trim();
    if (!isValidImageCoreKey(key)) {
      return res.status(400).json({
        ok: false,
        error: 'Formato inválido. Insere uma Chave de Imagem SARA válida (começa por hf_).',
      });
    }
    const saved = await setBackendImageKey(key, auth.firebaseToken || undefined);
    return res.json({ ok: true, ...saved });
  });

  app.delete('/api/admin/core-image-key', async (req, res) => {
    const auth = await verifyAdminRequestAuth(req.headers.authorization);
    if (!auth) {
      return res.status(401).json({
        ok: false,
        code: 'ADMIN_AUTH_REQUIRED',
        error: 'Acesso restrito ao administrador.',
      });
    }
    const cleared = await setBackendImageKey('', auth.firebaseToken || undefined);
    return res.json({ ok: true, ...cleared });
  });

  app.get('/api/keepalive', (_req, res) => {
    return res.status(200).json({ ok: true, ts: Date.now() });
  });

  // Endpoints SARA v4.0 — Verificação de Dependências & Storage Organizado (storage/docs, slides, images, uploads, index.json)
  ensureStorageStructure();

  app.get('/api/documents/dependencies', async (req, res) => {
    try {
      const force = req.query?.refresh === '1';
      const status = await inspectDocumentDependencies(force);
      return res.json(status);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Erro ao verificar dependências.' });
    }
  });

  app.get('/api/storage/index', (_req, res) => {
    try {
      const items = readStorageIndex();
      return res.json({ ok: true, items });
    } catch (err: any) {
      return res.status(500).json({ ok: false, items: [], error: err?.message || 'Erro ao ler storage/index.json.' });
    }
  });

  app.post('/api/storage/save', (req, res) => {
    try {
      const result = saveToDiskStorage(req.body || {});
      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Erro ao salvar no storage.' });
    }
  });

  app.get('/api/storage/file', (req, res) => {
    const caminho = String(req.query?.caminho || req.query?.path || '').trim();
    const abs = resolveSafeStorageFile(caminho);
    if (!abs) {
      return res.status(404).json({ ok: false, error: 'Ficheiro não encontrado no storage.' });
    }
    return res.sendFile(abs);
  });

  app.delete('/api/storage/item', (req, res) => {
    try {
      const id = String(req.query?.id || req.body?.id || '').trim();
      const deleteLast = req.query?.last === '1' || Boolean(req.body?.deleteLast);
      const result = deleteFromDiskStorage({ id, deleteLast });
      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Erro ao apagar do storage.' });
    }
  });

  app.get('/api/image/status', async (_req, res) => {
    return res.json({
      ok: true,
      available: true,
    });
  });

  app.post('/api/image/generate', async (req, res) => {
    const prompt = String(req.body?.prompt || '').trim();
    const userGenericError = 'Não consegui gerar agora, tenta de novo em alguns segundos.';
    const qualityPromptSuffix =
      'ultra detailed, sharp focus, high quality, 8k, professional lighting, no blur, no distortion';
    const hfTopProviders = [
      {
        url: 'https://router.huggingface.co/together/black-forest-labs/FLUX.1-dev',
        label: 'together/black-forest-labs/FLUX.1-dev',
        buildPayloads: (fullPromptText: string) => [
          {
            inputs: fullPromptText,
            parameters: {
              width: 1280,
              height: 1280,
              seed,
              num_inference_steps: 28,
              guidance_scale: 3.5,
            },
          },
          {
            prompt: fullPromptText,
            width: 1280,
            height: 1280,
            steps: 28,
            seed,
            response_format: 'b64_json',
          },
        ],
      },
      {
        url: 'https://router.huggingface.co/fal-ai/black-forest-labs/FLUX.1-schnell',
        label: 'fal-ai/black-forest-labs/FLUX.1-schnell',
        buildPayloads: (fullPromptText: string) => [
          {
            prompt: fullPromptText,
            image_size: { width: 1280, height: 1280 },
            seed,
            num_inference_steps: 4,
            output_format: 'jpeg',
          },
          {
            inputs: fullPromptText,
            parameters: {
              width: 1280,
              height: 1280,
              seed,
              num_inference_steps: 4,
            },
          },
        ],
      },
    ];

    const styleSuffixes: Record<string, string> = {
      realistic: 'ultra realistic, professional photography, detailed skin, cinematic lighting, 4k',
      drawing: 'beautiful digital illustration, vibrant colors, detailed art, clean lines',
      pixar3d:
        '3D pixar style, cute character, big expressive eyes, soft lighting, high quality 3D render',
    };

    const rawStyle = String(req.body?.style || '').trim().toLowerCase();
    const styleKey =
      rawStyle === 'drawing' || rawStyle === 'desenho'
        ? 'drawing'
        : rawStyle === 'pixar3d' || rawStyle === '3d_pixar' || rawStyle === 'pixar'
        ? 'pixar3d'
        : 'realistic';

    const rawSeed = Number(req.body?.seed);
    const seed =
      Number.isFinite(rawSeed) && rawSeed > 0
        ? Math.trunc(rawSeed)
        : Math.floor(Math.random() * 2000000000) + 1;

    const rawMode = String(req.body?.mode || '').trim().toLowerCase();
    const mode: 'top' | 'fast' | 'auto' =
      rawMode === 'top' || rawMode === 'hf'
        ? 'top'
        : rawMode === 'fast' || rawMode === 'pollinations'
        ? 'fast'
        : 'auto';

    if (!prompt || prompt.length > 1000) {
      return res.status(400).type('text/plain').send(userGenericError);
    }

    const isSafeRemoteImageUrl = (rawUrl: string): boolean => {
      try {
        const parsed = new URL(rawUrl.trim());
        if (parsed.protocol !== 'https:') return false;
        const host = parsed.hostname.toLowerCase();
        if (!host || host === 'localhost' || host.endsWith('.local')) return false;
        if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) {
          return false;
        }
        if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
          return false;
        }
        return true;
      } catch {
        return false;
      }
    };

    const detectImageMimeFromBuffer = (
      buf: Buffer,
      headerContentType?: string | null
    ): string | null => {
      if (!buf || buf.length === 0) return null;
      if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
        return 'image/jpeg';
      }
      const headStr = buf.subarray(0, 32).toString('latin1');
      if (headStr.includes('JFIF') || headStr.includes('Exif')) {
        return 'image/jpeg';
      }
      if (
        buf.length >= 4 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47
      ) {
        return 'image/png';
      }
      if (headStr.startsWith('GIF8')) {
        return 'image/gif';
      }
      if (headStr.startsWith('RIFF') && headStr.slice(8, 12) === 'WEBP') {
        return 'image/webp';
      }
      const normalizedType = String(headerContentType || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (normalizedType.startsWith('image/')) {
        return normalizedType;
      }
      return null;
    };

    const translatePromptToEnglish = async (rawPrompt: string): Promise<string> => {
      const clean = rawPrompt.trim();
      if (!clean) return '';
      const tController = new AbortController();
      const tTimer = setTimeout(() => tController.abort(), 4500);
      try {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=${encodeURIComponent(clean)}`;
        const tRes = await fetch(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: tController.signal,
        });
        if (tRes.ok) {
          const data = (await tRes.json()) as any;
          if (Array.isArray(data?.[0])) {
            const translated = data[0]
              .map((part: any) => (Array.isArray(part) && typeof part[0] === 'string' ? part[0] : ''))
              .join('')
              .trim();
            if (translated) return translated;
          }
        }
      } catch {
        // fallback below
      } finally {
        clearTimeout(tTimer);
      }
      return clean;
    };

    const parsePollinationsError = (status: number, rawBody: string, headers: Headers) => {
      let parsed: any = null;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        parsed = null;
      }
      const errMsg = String(parsed?.error?.message || parsed?.message || rawBody || '').trim();
      const errCode = String(parsed?.error?.code || '').trim().toUpperCase();
      const retryHdr = Number(headers.get('retry-after'));
      const retryMatch = errMsg.match(/retry\s+after\s+(\d+)\s*s/i);
      const retryAfterSec = Number.isFinite(retryHdr) && retryHdr > 0
        ? Math.ceil(retryHdr)
        : retryMatch
        ? Number(retryMatch[1])
        : null;

      if (status === 402 || errCode === 'FREE_LIMIT' || /free\s+limit\s+reached|payment/i.test(errMsg)) {
        return {
          code: 'QUOTA_LIMIT',
          retryAfterSec,
          userMessage: retryAfterSec
            ? `Limite gratuito de imagens atingido neste momento (HTTP 402). Aguarda ${retryAfterSec}s e toca em Tentar outra vez.`
            : 'Limite gratuito de imagens atingido neste momento (HTTP 402). Aguarda alguns segundos e tenta outra vez.',
          detail: `HTTP ${status} (${errCode || 'FREE_LIMIT'}) — ${errMsg.slice(0, 220)}`,
        };
      }
      if (status === 429) {
        return {
          code: 'RATE_LIMIT',
          retryAfterSec,
          userMessage: retryAfterSec
            ? `Muitos pedidos de imagem seguidos (HTTP 429). Aguarda ${retryAfterSec}s e tenta outra vez.`
            : 'Muitos pedidos de imagem seguidos (HTTP 429). Tenta outra vez em breve.',
          detail: `HTTP 429 — ${errMsg.slice(0, 220)}`,
        };
      }
      if (status === 401 || status === 403) {
        return {
          code: 'AUTH_BLOCKED',
          retryAfterSec: null,
          userMessage: `Serviço de imagem bloqueou o pedido ou exige chave (HTTP ${status}).`,
          detail: `HTTP ${status} — ${errMsg.slice(0, 220)}`,
        };
      }
      return {
        code: status === 504 ? 'TIMEOUT' : 'UPSTREAM_ERROR',
        retryAfterSec: null,
        userMessage: `Não foi possível gerar a imagem agora (HTTP ${status}). Tenta outra vez.`,
        detail: `HTTP ${status}${errMsg ? ` — ${errMsg.slice(0, 220)}` : ' — Resposta sem imagem.'}`,
      };
    };

    const tryGeneratePollinations = async (
      fullPromptText: string,
      opts?: { model?: 'flux' | 'sana'; width?: number; height?: number; timeoutMs?: number }
    ) => {
      const pModel = opts?.model || 'flux';
      const w = opts?.width || 1024;
      const h = opts?.height || 1024;
      const timeoutMs = opts?.timeoutMs || 20000;
      const modelLabel = `pollinations.ai/${pModel} (${styleKey}, ${w}x${h})`;
      const pollinationsUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(fullPromptText)}?width=${w}&height=${h}&seed=${seed}&model=${pModel}&nologo=true`;
      const startedAt = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const upstream = await fetch(pollinationsUrl, {
          method: 'GET',
          headers: { Accept: 'image/*' },
          signal: controller.signal,
        });
        const buf = Buffer.from(await upstream.arrayBuffer());
        clearTimeout(timer);
        const elapsedMs = Date.now() - startedAt;
        const detectedMime = detectImageMimeFromBuffer(buf, upstream.headers.get('content-type'));
        if (detectedMime) {
          const usedModel = upstream.headers.get('x-model-used') || pModel;
          return {
            ok: true as const,
            buffer: buf,
            mime: detectedMime,
            modelLabel: `pollinations.ai/${usedModel} (${w}x${h})`,
            elapsedMs,
          };
        }
        const status = upstream.status || 503;
        const rawErr = buf.toString('utf8', 0, 500).trim();
        const parsedErr = parsePollinationsError(status, rawErr, upstream.headers);
        return {
          ok: false as const,
          status,
          code: parsedErr.code,
          retryAfterSec: parsedErr.retryAfterSec,
          userMessage: parsedErr.userMessage,
          detail: parsedErr.detail,
          modelLabel,
          elapsedMs,
        };
      } catch (err: any) {
        clearTimeout(timer);
        const elapsedMs = Date.now() - startedAt;
        const isTimeout = err?.name === 'AbortError';
        const status = isTimeout ? 504 : 503;
        return {
          ok: false as const,
          status,
          code: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
          retryAfterSec: null,
          userMessage: isTimeout
            ? `Tempo esgotado ao gerar imagem (${Math.round(timeoutMs / 1000)}s). Tenta outra vez.`
            : `Erro de ligação ao serviço de imagem: ${err?.message || 'falha de rede'}.`,
          detail: isTimeout ? `Timeout após ${Math.round(timeoutMs / 1000)}s` : err?.message || 'Erro de rede',
          modelLabel,
          elapsedMs,
        };
      }
    };

    const tryGenerateHuggingFaceTop = async (fullPromptText: string) => {
      const vault = await getBackendImageKey();
      const imageKey = String(vault?.imageKey || '').trim();
      if (!imageKey) {
        return {
          ok: false as const,
          status: 401,
          detail: 'Chave de Imagem SARA não configurada no painel de Admin.',
          modelLabel: hfTopProviders[0].label,
        };
      }

      let lastStatus = 503;
      let lastDetail = 'Erro desconhecido ao gerar em Qualidade Top.';
      let lastModelLabel = hfTopProviders[0].label;

      for (const provider of hfTopProviders) {
        lastModelLabel = provider.label;
        const payloads = provider.buildPayloads(fullPromptText);

        for (let i = 0; i < payloads.length; i += 1) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 25000);
          try {
            const upstream = await fetch(provider.url, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${imageKey}`,
                'Content-Type': 'application/json',
                Accept: 'image/*, application/json',
              },
              body: JSON.stringify(payloads[i]),
              signal: controller.signal,
            });
            const buf = Buffer.from(await upstream.arrayBuffer());
            clearTimeout(timer);

            const detectedMime = detectImageMimeFromBuffer(buf, upstream.headers.get('content-type'));
            if (detectedMime) {
              return { ok: true as const, buffer: buf, mime: detectedMime, modelLabel: provider.label };
            }

            const rawText = buf.toString('utf8');
            let parsed: any = null;
            try {
              parsed = JSON.parse(rawText);
            } catch {
              parsed = null;
            }

            if (parsed && typeof parsed === 'object') {
              const b64 =
                parsed?.data?.[0]?.b64_json ||
                parsed?.images?.[0]?.b64_json ||
                parsed?.b64_json ||
                null;
              if (typeof b64 === 'string' && b64.length > 50) {
                const decoded = Buffer.from(b64.replace(/^data:image\/[^;]+;base64,/, ''), 'base64');
                const b64Mime = detectImageMimeFromBuffer(decoded, 'image/jpeg') || 'image/jpeg';
                return { ok: true as const, buffer: decoded, mime: b64Mime, modelLabel: provider.label };
              }

              const remoteUrl =
                parsed?.images?.[0]?.url ||
                parsed?.image?.url ||
                parsed?.data?.[0]?.url ||
                parsed?.url ||
                null;
              if (typeof remoteUrl === 'string' && isSafeRemoteImageUrl(remoteUrl)) {
                const imgController = new AbortController();
                const imgTimer = setTimeout(() => imgController.abort(), 30000);
                try {
                  const imgRes = await fetch(remoteUrl, {
                    method: 'GET',
                    headers: { Accept: 'image/*' },
                    signal: imgController.signal,
                  });
                  const imgBuf = Buffer.from(await imgRes.arrayBuffer());
                  clearTimeout(imgTimer);
                  const imgMime = detectImageMimeFromBuffer(imgBuf, imgRes.headers.get('content-type'));
                  if (imgMime) {
                    return { ok: true as const, buffer: imgBuf, mime: imgMime, modelLabel: provider.label };
                  }
                } catch {
                  clearTimeout(imgTimer);
                }
              }
            }

            lastStatus = upstream.status || 503;
            const snippet = rawText.trim().slice(0, 220);
            lastDetail = `HTTP ${lastStatus}${snippet ? ` — ${snippet}` : ''}`;

            if (/model\s+not\s+supported/i.test(rawText)) {
              break;
            }
            if (lastStatus !== 400 && lastStatus !== 422) {
              break;
            }
          } catch (err: any) {
            clearTimeout(timer);
            lastStatus = err?.name === 'AbortError' ? 504 : 503;
            lastDetail =
              err?.name === 'AbortError' ? 'Timeout após 60s' : err?.message || 'Erro de rede';
            break;
          }
        }
      }

      return {
        ok: false as const,
        status: lastStatus,
        detail: lastDetail,
        modelLabel: lastModelLabel,
      };
    };

    const reqStartMs = Date.now();
    const sendImageSuccess = async (
      buffer: Buffer,
      mime: string,
      modelLabel: string,
      fallbackUsed: boolean
    ) => {
      const totalMs = Date.now() - reqStartMs;
      await clearBackendImageError(modelLabel);
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Image-Model', modelLabel);
      res.setHeader('X-Image-Elapsed-Ms', String(totalMs));
      res.setHeader('X-Image-Fallback-Used', fallbackUsed ? '1' : '0');
      return res.status(200).send(buffer);
    };

    const sendImageErrorJson = async (payload: {
      status: number;
      code: string;
      userMessage: string;
      detail: string;
      modelLabel: string;
      retryAfterSec?: number | null;
      stage: string;
    }) => {
      const totalMs = Date.now() - reqStartMs;
      await recordBackendImageError(payload.detail, payload.status, payload.modelLabel);
      return res.status(payload.status >= 400 && payload.status < 600 ? payload.status : 503).json({
        ok: false,
        code: payload.code,
        status: payload.status,
        error: payload.userMessage,
        detail: payload.detail,
        model: payload.modelLabel,
        stage: payload.stage,
        retryAfterSec: payload.retryAfterSec ?? null,
        elapsedMs: totalMs,
      });
    };

    const englishPrompt = await translatePromptToEnglish(prompt);
    const styleSuffix = styleSuffixes[styleKey] || styleSuffixes.realistic;
    const fullPrompt = `${englishPrompt}, ${styleSuffix}, ${qualityPromptSuffix}`;

    if (mode === 'top') {
      const topResult = await tryGenerateHuggingFaceTop(fullPrompt);
      if (topResult.ok) {
        return sendImageSuccess(topResult.buffer, topResult.mime, topResult.modelLabel, false);
      }
      const isMissingKey = topResult.status === 401;
      return sendImageErrorJson({
        status: topResult.status || 503,
        code: isMissingKey ? 'MISSING_KEY' : 'TOP_ERROR',
        userMessage: isMissingKey
          ? 'Qualidade Top requer a Chave de Imagem configurada no painel Admin.'
          : `Qualidade Top falhou (${topResult.detail}). Tenta outra vez.`,
        detail: topResult.detail,
        modelLabel: topResult.modelLabel,
        stage: 'top_provider',
      });
    }

    // 1) Tentativa principal Pollinations (1024x1024, timeout 20s)
    const fastResult = await tryGeneratePollinations(fullPrompt, {
      model: 'flux',
      width: 1024,
      height: 1024,
      timeoutMs: 20000,
    });
    if (fastResult.ok) {
      return sendImageSuccess(fastResult.buffer, fastResult.mime, fastResult.modelLabel, false);
    }

    // 2) Se falhou SEM ser limite por rede (402/429), tenta modelo alternativo leve (sana 768x768) UMA vez
    if (
      mode === 'auto' &&
      fastResult.code !== 'QUOTA_LIMIT' &&
      fastResult.code !== 'RATE_LIMIT' &&
      fastResult.code !== 'AUTH_BLOCKED'
    ) {
      const altResult = await tryGeneratePollinations(fullPrompt, {
        model: 'sana',
        width: 768,
        height: 768,
        timeoutMs: 16000,
      });
      if (altResult.ok) {
        return sendImageSuccess(altResult.buffer, altResult.mime, altResult.modelLabel, true);
      }
      const topFallback = await tryGenerateHuggingFaceTop(fullPrompt);
      if (topFallback.ok) {
        return sendImageSuccess(topFallback.buffer, topFallback.mime, topFallback.modelLabel, true);
      }
      return sendImageErrorJson({
        status: altResult.status || fastResult.status,
        code: altResult.code || fastResult.code,
        userMessage: altResult.userMessage || fastResult.userMessage || userGenericError,
        detail: `Flux: ${fastResult.detail} | Sana: ${altResult.detail} | Top: ${topFallback.detail}`,
        modelLabel: `${fastResult.modelLabel} -> ${altResult.modelLabel}`,
        retryAfterSec: altResult.retryAfterSec ?? fastResult.retryAfterSec,
        stage: 'fallback',
      });
    }

    // 3) Em 402/429/bloqueio, tenta HF Top apenas se existir chave configurada
    if (mode === 'auto') {
      const vault = await getBackendImageKey();
      if (String(vault?.imageKey || '').trim()) {
        const topFallback = await tryGenerateHuggingFaceTop(fullPrompt);
        if (topFallback.ok) {
          return sendImageSuccess(topFallback.buffer, topFallback.mime, topFallback.modelLabel, true);
        }
        return sendImageErrorJson({
          status: topFallback.status || fastResult.status,
          code: fastResult.code,
          userMessage: `${fastResult.userMessage} (Alternativo falhou: HTTP ${topFallback.status}.)`,
          detail: `Pollinations: ${fastResult.detail} | Qualidade Top: ${topFallback.detail}`,
          modelLabel: `${fastResult.modelLabel} -> ${topFallback.modelLabel}`,
          retryAfterSec: fastResult.retryAfterSec,
          stage: 'fallback',
        });
      }
    }

    return sendImageErrorJson({
      status: fastResult.status || 503,
      code: fastResult.code || 'IMAGE_ERROR',
      userMessage: fastResult.userMessage || userGenericError,
      detail: fastResult.detail,
      modelLabel: fastResult.modelLabel,
      retryAfterSec: fastResult.retryAfterSec,
      stage: 'primary',
    });
  });

  // Ficheiros locais do motor Sherpa-ONNX offline (WASM + modelo pt_PT-dii-high.onnx)
  // Servidos diretamente com MIME exato e sem cair no fallback SPA index.html.
  const sherpaPublicDir = path.resolve(__dirname, 'public/sherpa-tts');
  app.use(
    '/sherpa-tts',
    express.static(sherpaPublicDir, {
      fallthrough: false,
      maxAge: '30d',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.wasm')) {
          res.setHeader('Content-Type', 'application/wasm');
        } else if (filePath.endsWith('.onnx')) {
          res.setHeader('Content-Type', 'application/octet-stream');
        } else if (filePath.endsWith('.js')) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        }
        res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
      },
    })
  );

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SARA BIULDER ativo em http://0.0.0.0:${PORT}`);
  });
}

startServer();
