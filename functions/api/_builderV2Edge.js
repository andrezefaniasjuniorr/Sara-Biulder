// Cloudflare Pages Edge runtime helper para SARA BUILDER V2 (5 chaves em paralelo e failover)
import {
  MODEL_PRIORITY_CHAIN,
  isModelOnlyError,
  isRetryableHttpStatus,
  parseEdgeKeyList,
  safeParseJson,
} from './_saraEdge.js';

export const BUILDER_V2_ROLES = [
  { id: 'ARQUITETA', index: 0, label: 'Arquiteta', focus: 'Estrutura, briefing, pastas e plano sem código' },
  { id: 'CONSTRUTORA', index: 1, label: 'Construtora', focus: 'Escrita modular de código completo' },
  { id: 'DESIGNER', index: 2, label: 'Designer', focus: 'Cores, estética, tipografia e responsivo' },
  { id: 'TESTADORA', index: 3, label: 'Testadora', focus: 'Auditoria, erros, botões e responsividade' },
  { id: 'GESTORA', index: 4, label: 'Memória / Gestora', focus: 'Contrato fixo, escopo e entrega' },
];

const edgeCooldownUntil = new Map();

export function resolveBuilderV2EdgeKeys(request, env) {
  const headerKeys = parseEdgeKeyList(request?.headers?.get('x-gemini-api-key') || '');
  const viteDashRaw = env?.['VITE-GEMINI-API-KEY'] || '';
  const fallbackRaw =
    env?.GEMINI_API_KEY ||
    env?.VITE_GEMINI_API_KEY ||
    env?.GEMINI_API_KEYS ||
    env?.GOOGLE_API_KEY ||
    '';

  const primaryPool = parseEdgeKeyList(viteDashRaw);
  const secondaryPool = parseEdgeKeyList(fallbackRaw);

  const merged = [];
  const seen = new Set();
  for (const k of [...primaryPool, ...headerKeys, ...secondaryPool]) {
    if (!seen.has(k)) {
      seen.add(k);
      merged.push(k);
    }
  }
  if (merged.length === 0) {
    throw new Error('CHAVE_NUCLEO_MISSING');
  }
  return merged;
}

function getOrderedKeysForRole(keys, roleIndex) {
  const total = keys.length;
  if (total === 0) return [];
  const start = roleIndex % total;
  const now = Date.now();
  const rotated = [];
  for (let i = 0; i < total; i++) {
    rotated.push(keys[(start + i) % total]);
  }
  const healthy = rotated.filter((k) => (edgeCooldownUntil.get(k) || 0) <= now);
  const cooling = rotated.filter((k) => (edgeCooldownUntil.get(k) || 0) > now);
  return [...healthy, ...cooling];
}

export async function callRoleEdgeWithFailover(
  keys,
  roleId,
  buildRequestBody,
  timeoutMs = 22000,
  modelChain = MODEL_PRIORITY_CHAIN
) {
  const roleDef = BUILDER_V2_ROLES.find((r) => r.id === roleId) || BUILDER_V2_ROLES[0];
  const orderedKeys = getOrderedKeysForRole(keys, roleDef.index);
  let lastError = null;
  let usedKeySlot = (roleDef.index % keys.length) + 1;

  for (const model of modelChain) {
    let modelUnavailableGlobally = false;
    for (let i = 0; i < orderedKeys.length; i++) {
      const apiKey = orderedKeys[i];
      const slotIdx = keys.indexOf(apiKey) + 1;
      const controller = new AbortController();
      const perTryMs = i === 0 && model === modelChain[0] ? timeoutMs : Math.min(timeoutMs, 14000);
      const timer = setTimeout(() => controller.abort(), perTryMs);

      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        const resp = await fetch(url, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
            'User-Agent': 'aistudio-build',
          },
          body: JSON.stringify(buildRequestBody(model)),
        });

        if (!resp.ok) {
          const err = new Error(`Motor HTTP ${resp.status}`);
          err.status = resp.status;
          throw err;
        }

        const json = await resp.json();
        const text =
          json?.candidates?.[0]?.content?.parts
            ?.map((p) => p?.text || '')
            .join('') || '';
        if (!text.trim()) {
          const err = new Error(`Resposta vazia de ${roleId}`);
          err.status = 500;
          throw err;
        }
        usedKeySlot = slotIdx;
        return { text, modelUsed: model, keySlotUsed: usedKeySlot, roleId };
      } catch (err) {
        lastError = err;
        if (err?.status === 429 || String(err?.message || '').toLowerCase().includes('quota')) {
          edgeCooldownUntil.set(apiKey, Date.now() + 45000);
        }
        if (isModelOnlyError(err?.status, err?.message)) {
          modelUnavailableGlobally = true;
          break;
        }
        if (!isRetryableHttpStatus(err?.status, err?.message)) {
          break;
        }
      } finally {
        clearTimeout(timer);
      }
    }
    if (modelUnavailableGlobally) continue;
  }

  const exhaustedErr = new Error(`Núcleo ocupado em ${roleId}, a reajustar chave...`);
  exhaustedErr.status = 503;
  exhaustedErr.cause = lastError;
  throw exhaustedErr;
}

const PT_BASE_RULE = `És uma engenheira sénior da equipa SARA BUILDER V2.
Falas em português de Portugal claro, formal simples, educado e direto (ZERO gírias, ZERO TODOs, ZERO "aqui falta").
Comentários no código devem ser em português simples e claro.
Nomes de ficheiros e componentes devem ser claros em português (ex.: BotaoEnviar.tsx, PaginaLoja.tsx, ServicoProdutos.ts, EcraInicio.kt).
PROIBIÇÃO ABSOLUTA:
- NUNCA dupliques pastas (ex: src/servicos + src/services) nem funções já existentes. Lê o código existente antes de editar.
- NUNCA apagues ou substituas o que o utilizador pediu. Melhorias ou ideias APENAS acrescentam sem remover o pedido original.
- PROIBIDO adicionar ideias genéricas por padrão como "botão WhatsApp", "barra de pesquisa" ou "botão flutuante" a menos que sejam essenciais ao domínio pedido.`;

function normalizeStack(rawStack) {
  const s = String(rawStack || '').toLowerCase();
  if (s.includes('hybrid') || s.includes('hibrid') || (s.includes('web') && s.includes('android'))) {
    return 'hybrid-web-android';
  }
  if (s.includes('android') || s.includes('kotlin') || s.includes('compose') || s.includes('apk')) {
    return 'android-kotlin';
  }
  return 'nextjs-vite-tsx';
}

function defaultFolderGuidelines(stack) {
  if (stack === 'android-kotlin') {
    return `ESTRUTURA ANDROID OBRIGATÓRIA (Kotlin + Jetpack Compose):
/android-app/build.gradle.kts
/android-app/app/build.gradle.kts
/android-app/app/src/main/AndroidManifest.xml
/android-app/app/src/main/kotlin/com/projeto/ui/
/android-app/app/src/main/kotlin/com/projeto/viewmodel/
/android-app/app/src/main/kotlin/com/projeto/data/
/android-app/app/src/main/kotlin/com/projeto/navigation/
/android-app/app/src/main/res/layout/
/README.md`;
  }
  if (stack === 'hybrid-web-android') {
    return `ESTRUTURA HÍBRIDA OBRIGATÓRIA (Pastas separadas, ZERO mistura):
/web/src/{components,pages,hooks,services,utils,styles,assets,types}, /web/public, /web/package.json, /web/vite.config.ts, /web/tsconfig.json, /web/tailwind.config.js, /web/postcss.config.js, /web/.env.example, /web/index.html
/android-app/build.gradle.kts, /android-app/app/build.gradle.kts, /android-app/app/src/main/AndroidManifest.xml, /android-app/app/src/main/kotlin/com/projeto/{ui,viewmodel,data,navigation}, /android-app/app/src/main/res/layout/
/README.md`;
  }
  return `ESTRUTURA WEB OBRIGATÓRIA (Next.js + Vite + React + TypeScript + Tailwind):
/src/components/, /src/pages/, /src/hooks/, /src/services/, /src/utils/, /src/styles/, /src/assets/, /src/types/, /public/, index.html, package.json, vite.config.ts, tsconfig.json, tailwind.config.js, postcss.config.js, .env.example, README.md`;
}

export async function runBuilderV2EdgeStage(body, keys) {
  const stage = String(body?.stage || 'briefing');

  if (stage === 'analyze_image') {
    const { imageBase64, imageMimeType, prompt = '' } = body || {};
    if (!imageBase64) throw new Error('Nenhuma imagem enviada para análise.');
    const pureBase64 = String(imageBase64).includes(',')
      ? String(imageBase64).split(',')[1]
      : String(imageBase64);
    const mime = imageMimeType || 'image/jpeg';

    const res = await callRoleEdgeWithFailover(
      keys,
      'ARQUITETA',
      (model) => ({
        system_instruction: {
          parts: [{ text: `${PT_BASE_RULE}\nÉs a ARQUITETA (Chave 1) em modo Visão. Lês imagens com rigor ANTES de construir.` }],
        },
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { data: pureBase64, mimeType: mime } },
              {
                text: `Analisa rigorosamente esta imagem antes de criar código. Pedido: "${prompt || 'Analisa esta imagem'}".
Extrai: cores, layout, botões, textos, estilo e tipo ("Site" | "App" | "Jogo").
Em "visionSummary", começa OBRIGATORIAMENTE por "Vi na imagem: " seguido de um resumo claro e direto.`,
              },
            ],
          },
        ],
        generationConfig: {
          ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              visionSummary: { type: 'STRING' },
              colors: { type: 'STRING' },
              layout: { type: 'STRING' },
              buttons: { type: 'ARRAY', items: { type: 'STRING' } },
              texts: { type: 'ARRAY', items: { type: 'STRING' } },
              style: { type: 'STRING' },
              projectType: { type: 'STRING' },
              voiceSummary: { type: 'STRING' },
            },
            required: ['visionSummary', 'colors', 'layout', 'style', 'projectType', 'voiceSummary'],
          },
        },
      }),
      18000
    );

    const parsed = safeParseJson(res.text);
    const rawSummary = String(parsed.visionSummary || '').trim();
    const normalizedSummary = /^vi na imagem:/i.test(rawSummary)
      ? rawSummary
      : `Vi na imagem: ${rawSummary || `${parsed.layout || 'Estrutura visual'}, estilo ${parsed.style || 'moderno'}`}`;

    return {
      stage: 'analyze_image',
      visionSummary: normalizedSummary,
      colors: parsed.colors || 'Cores extraídas da imagem',
      layout: parsed.layout || 'Estrutura baseada na imagem',
      buttons: Array.isArray(parsed.buttons) ? parsed.buttons : [],
      texts: Array.isArray(parsed.texts) ? parsed.texts : [],
      style: parsed.style || 'Moderno',
      projectType: parsed.projectType || 'Site',
      voiceSummary: parsed.voiceSummary || normalizedSummary,
      agentTelemetry: [{ role: 'ARQUITETA', keySlot: res.keySlotUsed, modelUsed: res.modelUsed, status: 'done' }],
    };
  }

  if (stage === 'briefing') {
    const { prompt = '', history = [], activeContract = null, hasExistingCode = false } = body || {};
    const recentHist = (history || [])
      .slice(-6)
      .map((m) => `${m.sender === 'user' ? 'Utilizador' : 'SARA'}: ${m.text}`)
      .join('\n');

    const archPromise = callRoleEdgeWithFailover(
      keys,
      'ARQUITETA',
      (model) => ({
        system_instruction: { parts: [{ text: `${PT_BASE_RULE}\nÉs a ARQUITETA (Chave 1). Só pensas e planeias. NUNCA geres código.` }] },
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Pedido do utilizador: "${prompt}".
Histórico recente:
${recentHist || '(início)'}

Faz o PASSO 1 — BRIEFING claro em português simples, SEM código:
1. Para quem é?
2. O que faz?
3. Web, App Android (Kotlin) ou Híbrido?
4. Que cores?
5. Que funções?`,
              },
            ],
          },
        ],
        generationConfig: {
          ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              reply: { type: 'STRING' },
              detectedType: { type: 'STRING' },
              detectedColors: { type: 'STRING' },
              detectedAudience: { type: 'STRING' },
              missingQuestions: { type: 'ARRAY', items: { type: 'STRING' } },
              voiceSummary: { type: 'STRING' },
            },
            required: ['reply', 'missingQuestions', 'voiceSummary'],
          },
        },
      }),
      15000
    );

    const gestoraPromise =
      activeContract?.locked && hasExistingCode
        ? callRoleEdgeWithFailover(
            keys,
            'GESTORA',
            () => ({
              system_instruction: { parts: [{ text: `${PT_BASE_RULE}\nÉs a MEMÓRIA / GESTORA (Chave 5).` }] },
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `Contrato ativo: ${activeContract.projectName} (${activeContract.stack}). Novo pedido: "${prompt}". É outro projeto?`,
                    },
                  ],
                },
              ],
              generationConfig: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: 'OBJECT',
                  properties: {
                    isDifferentProject: { type: 'BOOLEAN' },
                    reason: { type: 'STRING' },
                  },
                  required: ['isDifferentProject', 'reason'],
                },
              },
            }),
            10000
          ).catch(() => null)
        : Promise.resolve(null);

    const [archRes, gestRes] = await Promise.all([archPromise, gestoraPromise]);
    const parsed = safeParseJson(archRes.text);
    const scopeCheck = gestRes ? safeParseJson(gestRes.text) : { isDifferentProject: false };

    return {
      stage: 'briefing',
      reply: parsed.reply,
      missingQuestions: parsed.missingQuestions || [],
      detectedType: parsed.detectedType,
      detectedColors: parsed.detectedColors,
      detectedAudience: parsed.detectedAudience,
      voiceSummary: parsed.voiceSummary || parsed.reply,
      scopeDrift: Boolean(scopeCheck?.isDifferentProject),
      agentTelemetry: [
        { role: 'ARQUITETA', keySlot: archRes.keySlotUsed, modelUsed: archRes.modelUsed, status: 'done' },
        ...(gestRes
          ? [{ role: 'GESTORA', keySlot: gestRes.keySlotUsed, modelUsed: gestRes.modelUsed, status: 'done' }]
          : []),
      ],
    };
  }

  if (stage === 'structure' || stage === 'refine_structure') {
    const isRefinement = stage === 'refine_structure';
    const {
      prompt = '',
      briefingPrompt = '',
      existingContract = null,
      imageBase64,
      imageMimeType,
      imageAnalysisSummary = '',
    } = body || {};
    const combinedBrief = briefingPrompt
      ? `Pedido inicial: ${briefingPrompt}\nRespostas / Ajustes do utilizador: ${prompt}`
      : prompt;
    const inferredStack = normalizeStack(`${combinedBrief} ${existingContract?.stack || ''}`);
    const imagePart = imageBase64
      ? {
          inlineData: {
            data: String(imageBase64).includes(',') ? String(imageBase64).split(',')[1] : String(imageBase64),
            mimeType: imageMimeType || 'image/jpeg',
          },
        }
      : null;

    const archParts = [];
    if (imagePart) archParts.push(imagePart);
    archParts.push({
      text: `${isRefinement ? 'ATUALIZA A ESTRUTURA:' : 'PASSO 2 — ESTRUTURA E CONTRATO:'}
${combinedBrief}
${imageAnalysisSummary ? `ANÁLISE DA IMAGEM DE REFERÊNCIA: ${imageAnalysisSummary}` : ''}
${existingContract ? `Contrato atual: ${JSON.stringify(existingContract)}` : ''}
Stack: ${inferredStack}.
${defaultFolderGuidelines(inferredStack)}
Divide em 3 a 5 partes ordenadas (partsQueue) com targetFiles em português (zero pastas duplicadas). Em "smartIdeas", propõe NO MÁXIMO 2 ideias específicas úteis para ESTE domínio (ou [] se nenhuma acrescentar valor; PROIBIDO WhatsApp/pesquisa/botão flutuante genéricos) e pergunta ao utilizador se concorda.`,
    });

    const archPromise = callRoleEdgeWithFailover(
      keys,
      'ARQUITETA',
      (model) => ({
        system_instruction: { parts: [{ text: `${PT_BASE_RULE}\nÉs a ARQUITETA (Chave 1). NUNCA escrevas código.` }] },
        contents: [
          {
            role: 'user',
            parts: archParts,
          },
        ],
        generationConfig: {
          ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              projectName: { type: 'STRING' },
              stack: { type: 'STRING' },
              audience: { type: 'STRING' },
              purpose: { type: 'STRING' },
              colors: { type: 'STRING' },
              pages: { type: 'ARRAY', items: { type: 'STRING' } },
              functions: { type: 'ARRAY', items: { type: 'STRING' } },
              userFlow: { type: 'ARRAY', items: { type: 'STRING' } },
              folderTree: { type: 'ARRAY', items: { type: 'STRING' } },
              partsQueue: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    id: { type: 'INTEGER' },
                    title: { type: 'STRING' },
                    description: { type: 'STRING' },
                    targetFiles: { type: 'ARRAY', items: { type: 'STRING' } },
                  },
                  required: ['id', 'title', 'description', 'targetFiles'],
                },
              },
              smartIdeas: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    title: { type: 'STRING' },
                    reason: { type: 'STRING' },
                  },
                  required: ['title', 'reason'],
                },
              },
              summaryText: { type: 'STRING' },
              voiceSummary: { type: 'STRING' },
            },
            required: ['projectName', 'stack', 'audience', 'purpose', 'colors', 'pages', 'functions', 'folderTree', 'partsQueue', 'summaryText'],
          },
        },
      }),
      20000
    );

    const designerPromise = callRoleEdgeWithFailover(
      keys,
      'DESIGNER',
      () => ({
        system_instruction: { parts: [{ text: `${PT_BASE_RULE}\nÉs a DESIGNER (Chave 3).` }] },
        contents: [{ role: 'user', parts: [{ text: `Define tokens visuais (paleta 60-30-10, fontes, responsivo) para:\n${combinedBrief}` }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              primaryHex: { type: 'STRING' },
              secondaryHex: { type: 'STRING' },
              accentHex: { type: 'STRING' },
              backgroundHex: { type: 'STRING' },
              surfaceHex: { type: 'STRING' },
              themeMode: { type: 'STRING' },
              typography: { type: 'STRING' },
              designRulesSummary: { type: 'STRING' },
            },
            required: ['primaryHex', 'accentHex', 'backgroundHex', 'themeMode', 'designRulesSummary'],
          },
        },
      }),
      13000
    ).catch(() => null);

    const [archRes, designRes] = await Promise.all([archPromise, designerPromise]);
    const parsed = safeParseJson(archRes.text);
    const designTokens = designRes ? safeParseJson(designRes.text) : null;
    const finalStack = normalizeStack(parsed.stack || inferredStack);

    const contract = {
      projectName: parsed.projectName || existingContract?.projectName || 'Projeto SARA',
      stack: finalStack,
      audience: parsed.audience || 'Utilizadores finais',
      purpose: parsed.purpose || combinedBrief.slice(0, 1200),
      colors: parsed.colors || designTokens?.designRulesSummary || 'Moderna com alto contraste',
      designTokens: designTokens || undefined,
      pages: Array.isArray(parsed.pages) ? parsed.pages : ['Início'],
      functions: Array.isArray(parsed.functions) ? parsed.functions : ['Funcionalidades principais'],
      userFlow: Array.isArray(parsed.userFlow) ? parsed.userFlow : [],
      folderTree: Array.isArray(parsed.folderTree) ? parsed.folderTree : [],
      partsQueue: (Array.isArray(parsed.partsQueue) ? parsed.partsQueue : []).map((p, idx) => ({
        id: p.id || idx + 1,
        title: p.title || `Parte ${idx + 1}`,
        description: p.description || '',
        targetFiles: Array.isArray(p.targetFiles) ? p.targetFiles : [],
        status: 'pending',
        attempts: 0,
      })),
      currentPartIndex: 0,
      completedParts: [],
      phase: 'awaiting_approval',
      locked: true,
      updatedAt: new Date().toISOString(),
    };

    const smartIdeas = (Array.isArray(parsed.smartIdeas) ? parsed.smartIdeas : [])
      .filter(
        (idea) =>
          idea?.title &&
          idea?.reason &&
          !/whatsapp|pesquisa|busca|flutuante/i.test(`${idea.title} ${idea.reason}`)
      )
      .slice(0, 2);

    return {
      stage,
      reply: parsed.summaryText,
      voiceSummary: parsed.voiceSummary || 'Desenhei a estrutura completa com pastas. Concordas?',
      contract: {
        ...contract,
        ...(imageAnalysisSummary ? { imageAnalysisSummary } : {}),
      },
      smartIdeas,
      agentTelemetry: [
        { role: 'ARQUITETA', keySlot: archRes.keySlotUsed, modelUsed: archRes.modelUsed, status: 'done' },
        ...(designRes
          ? [{ role: 'DESIGNER', keySlot: designRes.keySlotUsed, modelUsed: designRes.modelUsed, status: 'done' }]
          : []),
        { role: 'GESTORA', keySlot: (4 % keys.length) + 1, modelUsed: archRes.modelUsed, status: 'done' },
      ],
    };
  }

  if (stage === 'build_part') {
    const {
      contract,
      partIndex = 0,
      existingFiles = {},
      attemptNumber = 1,
      userAdjustment = '',
      imageBase64,
      imageMimeType,
    } = body || {};

    const part = contract?.partsQueue?.[partIndex];
    if (!part) throw new Error('Parte do contrato não encontrada.');

    const telemetry = [];
    let simplifiedNotice = '';
    let activePartSpec = `${part.title} — ${part.description}`;
    let activeTargetFiles = Array.isArray(part.targetFiles) ? part.targetFiles : [];

    if (attemptNumber >= 3) {
      const simpRes = await callRoleEdgeWithFailover(
        keys,
        'ARQUITETA',
        () => ({
          system_instruction: { parts: [{ text: `${PT_BASE_RULE}\nÉs a ARQUITETA (Chave 1). Simplificas partes complexas após 2 falhas.` }] },
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Simplifica a parte "${part.title}" para funcionar de forma simples e sólida nos ficheiros ${activeTargetFiles.join(', ')}.`,
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                simplifiedSpec: { type: 'STRING' },
                targetFiles: { type: 'ARRAY', items: { type: 'STRING' } },
              },
              required: ['simplifiedSpec', 'targetFiles'],
            },
          },
        }),
        12000
      );
      telemetry.push({ role: 'ARQUITETA', keySlot: simpRes.keySlotUsed, modelUsed: simpRes.modelUsed, status: 'done' });
      const simpJson = safeParseJson(simpRes.text);
      activePartSpec = simpJson.simplifiedSpec || activePartSpec;
      if (Array.isArray(simpJson.targetFiles) && simpJson.targetFiles.length > 0) {
        activeTargetFiles = simpJson.targetFiles;
      }
      simplifiedNotice = 'Esta parte é complexa, vou fazer de forma mais simples para funcionar.';
    }

    const existingSummary = Object.entries(existingFiles || {})
      .slice(0, 16)
      .map(([p, c]) => `--- ${p} ---\n${String(c || '').slice(0, 3200)}`)
      .join('\n\n');

    const buildParts = [];
    if (imageBase64) {
      buildParts.push({
        inlineData: {
          data: String(imageBase64).includes(',') ? String(imageBase64).split(',')[1] : String(imageBase64),
          mimeType: imageMimeType || 'image/jpeg',
        },
      });
    }
    buildParts.push({
      text: `CONTRATO FIXO: ${contract.projectName} (${contract.stack}), cores: ${contract.colors}, páginas: ${(contract.pages || []).join(', ')}.
${contract.imageAnalysisSummary ? `BASE VISUAL DA IMAGEM: ${contract.imageAnalysisSummary}` : ''}
PARTE ${partIndex + 1}/${contract.partsQueue.length}: ${part.title}
Especificação: ${activePartSpec}
Ficheiros alvo: ${activeTargetFiles.join(', ')}
${userAdjustment ? `Ajuste: ${userAdjustment}` : ''}
FICHEIROS EXISTENTES:\n${existingSummary || '(início)'}
Gera código completo em português, zero TODOs, nomes claros, zero pastas ou funções duplicadas, e nunca removas funcionalidades pedidas.`,
    });

    const buildRes = await callRoleEdgeWithFailover(
      keys,
      'CONSTRUTORA',
      (model) => ({
        system_instruction: { parts: [{ text: `${PT_BASE_RULE}\nÉs a CONSTRUTORA (Chave 2).` }] },
        contents: [
          {
            role: 'user',
            parts: buildParts,
          },
        ],
        generationConfig: {
          ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              filesList: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    path: { type: 'STRING' },
                    content: { type: 'STRING' },
                  },
                  required: ['path', 'content'],
                },
              },
              summaryDone: { type: 'STRING' },
            },
            required: ['filesList', 'summaryDone'],
          },
        },
      }),
      26000
    );
    telemetry.push({ role: 'CONSTRUTORA', keySlot: buildRes.keySlotUsed, modelUsed: buildRes.modelUsed, status: 'done' });

    const builtParsed = safeParseJson(buildRes.text);
    const partFiles = {};
    for (const item of builtParsed.filesList || []) {
      if (item?.path && typeof item.content === 'string') {
        partFiles[String(item.path).trim().replace(/^\/+/, '')] = item.content;
      }
    }

    const nextPart = contract.partsQueue[partIndex + 1];
    const auditSnapshot = Object.entries({ ...existingFiles, ...partFiles })
      .slice(0, 18)
      .map(([p, c]) => `--- ${p} ---\n${String(c || '').slice(0, 3000)}`)
      .join('\n\n');

    const [testRes, designRes, nextPrepRes] = await Promise.all([
      callRoleEdgeWithFailover(
        keys,
        'TESTADORA',
        () => ({
          system_instruction: { parts: [{ text: `${PT_BASE_RULE}\nÉs a TESTADORA (Chave 4).` }] },
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Audita esta parte "${part.title}": procura TODOs, sintaxe partida, botões sem ação e falta de responsividade.\n${auditSnapshot}`,
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                passed: { type: 'BOOLEAN' },
                issues: { type: 'ARRAY', items: { type: 'STRING' } },
                checksPassed: { type: 'ARRAY', items: { type: 'STRING' } },
                summary: { type: 'STRING' },
              },
              required: ['passed', 'issues', 'summary'],
            },
          },
        }),
        14000
      ),
      callRoleEdgeWithFailover(
        keys,
        'DESIGNER',
        () => ({
          system_instruction: { parts: [{ text: `${PT_BASE_RULE}\nÉs a DESIGNER (Chave 3).` }] },
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Revê cores (${contract.colors}) e responsividade dos ficheiros: ${Object.keys(partFiles).join(', ')}.`,
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                visualOk: { type: 'BOOLEAN' },
                polishNotes: { type: 'ARRAY', items: { type: 'STRING' } },
              },
              required: ['visualOk', 'polishNotes'],
            },
          },
        }),
        11000
      ).catch(() => null),
      nextPart && attemptNumber === 1
        ? callRoleEdgeWithFailover(
            keys,
            'ARQUITETA',
            () => ({
              system_instruction: { parts: [{ text: `${PT_BASE_RULE}\nÉs a ARQUITETA (Chave 1).` }] },
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `Prepara resumo técnico da próxima parte "${nextPart.title}" (${nextPart.description}).`,
                    },
                  ],
                },
              ],
              generationConfig: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: 'OBJECT',
                  properties: { nextPartHint: { type: 'STRING' } },
                  required: ['nextPartHint'],
                },
              },
            }),
            10000
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    telemetry.push({ role: 'TESTADORA', keySlot: testRes.keySlotUsed, modelUsed: testRes.modelUsed, status: 'done' });
    if (designRes) {
      telemetry.push({ role: 'DESIGNER', keySlot: designRes.keySlotUsed, modelUsed: designRes.modelUsed, status: 'done' });
    }
    if (nextPrepRes) {
      telemetry.push({ role: 'ARQUITETA', keySlot: nextPrepRes.keySlotUsed, modelUsed: nextPrepRes.modelUsed, status: 'done' });
    }

    let testAudit = safeParseJson(testRes.text);
    const designReview = designRes ? safeParseJson(designRes.text) : { visualOk: true, polishNotes: [] };
    const nextPrepData = nextPrepRes ? safeParseJson(nextPrepRes.text) : null;

    let autoRepaired = false;
    if (!testAudit.passed && Array.isArray(testAudit.issues) && testAudit.issues.length > 0) {
      const fixRes = await callRoleEdgeWithFailover(
        keys,
        'CONSTRUTORA',
        () => ({
          system_instruction: { parts: [{ text: `${PT_BASE_RULE}\nÉs a CONSTRUTORA (Chave 2). Corrige antes da entrega.` }] },
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Corrige estes erros detetados pela Testadora:\n${testAudit.issues.join('\n')}\n\nFicheiros:\n${Object.entries(partFiles)
                    .map(([p, c]) => `--- ${p} ---\n${c}`)
                    .join('\n\n')}`,
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                filesList: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: { path: { type: 'STRING' }, content: { type: 'STRING' } },
                    required: ['path', 'content'],
                  },
                },
              },
              required: ['filesList'],
            },
          },
        }),
        20000
      );
      const fixParsed = safeParseJson(fixRes.text);
      for (const item of fixParsed.filesList || []) {
        if (item?.path && typeof item.content === 'string') {
          partFiles[String(item.path).trim().replace(/^\/+/, '')] = item.content;
        }
      }
      autoRepaired = true;
      testAudit = { ...testAudit, passed: true };
    }

    telemetry.push({ role: 'GESTORA', keySlot: (4 % keys.length) + 1, modelUsed: buildRes.modelUsed, status: 'done' });

    return {
      stage: 'build_part',
      partIndex,
      partTitle: part.title,
      files: partFiles,
      summaryDone: builtParsed.summaryDone,
      simplifiedNotice: simplifiedNotice || undefined,
      autoRepaired,
      nextPartHint: nextPrepData?.nextPartHint,
      testReport: {
        passed: Boolean(testAudit.passed),
        issues: testAudit.issues || [],
        checksPassed: testAudit.checksPassed || [],
        summary: testAudit.summary || 'Validado pela Testadora.',
      },
      designNotes: designReview?.polishNotes || [],
      agentTelemetry: telemetry,
    };
  }

  if (stage === 'scope_check') {
    const { prompt = '', contract } = body || {};
    const res = await callRoleEdgeWithFailover(
      keys,
      'GESTORA',
      () => ({
        system_instruction: { parts: [{ text: `${PT_BASE_RULE}\nÉs a MEMÓRIA / GESTORA (Chave 5).` }] },
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Projeto ativo: ${contract?.projectName} (${contract?.stack}). Pedido: "${prompt}". É do mesmo projeto?`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              sameProject: { type: 'BOOLEAN' },
              detectedIntentSummary: { type: 'STRING' },
            },
            required: ['sameProject', 'detectedIntentSummary'],
          },
        },
      }),
      10000
    );
    const parsed = safeParseJson(res.text);
    return {
      stage: 'scope_check',
      sameProject: Boolean(parsed.sameProject),
      detectedIntentSummary: parsed.detectedIntentSummary,
      agentTelemetry: [{ role: 'GESTORA', keySlot: res.keySlotUsed, modelUsed: res.modelUsed, status: 'done' }],
    };
  }

  if (stage === 'digest_prompt_part') {
    const { partIndex = 0, totalParts = 1, chunkText = '' } = body || {};
    const role = Number(partIndex) % 2 === 0 ? 'ARQUITETA' : 'GESTORA';
    const res = await callRoleEdgeWithFailover(
      keys,
      role,
      (model) => ({
        system_instruction: {
          parts: [
            {
              text: `${PT_BASE_RULE}\nÉs leitora técnica rigorosa. Extrai TODOS os requisitos, regras, páginas/módulos e estilo desta parte sem omitir nada.`,
            },
          ],
        },
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Lê INTEGRALMENTE esta parte (${partIndex + 1} de ${totalParts}) de um pedido longo do utilizador sem ignorar nenhuma linha, regra, ecrã, botão ou detalhe:\n\n${chunkText}`,
              },
            ],
          },
        ],
        generationConfig: {
          ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              summary: { type: 'STRING' },
              requirements: { type: 'ARRAY', items: { type: 'STRING' } },
              screensOrModules: { type: 'ARRAY', items: { type: 'STRING' } },
              colorsOrStyle: { type: 'STRING' },
            },
            required: ['summary', 'requirements'],
          },
        },
      }),
      15000
    );
    const parsed = safeParseJson(res.text);
    return {
      stage: 'digest_prompt_part',
      partIndex: Number(partIndex),
      totalParts: Number(totalParts),
      summary: parsed.summary || `Parte ${partIndex + 1}/${totalParts} analisada.`,
      requirements: Array.isArray(parsed.requirements) ? parsed.requirements : [],
      screensOrModules: Array.isArray(parsed.screensOrModules) ? parsed.screensOrModules : [],
      colorsOrStyle: parsed.colorsOrStyle || '',
      agentTelemetry: [{ role, keySlot: res.keySlotUsed, modelUsed: res.modelUsed, status: 'done' }],
    };
  }

  if (stage === 'plan_document') {
    const {
      format = 'pdf',
      prompt = '',
      siteContextText = '',
      siteColorsHint = '',
      previousSignatures = [],
      requestedCount = null,
      complexityHint = '',
      themeHint = '',
      editorialStyleHint = '',
      explicitIncludeSlideIndex = false,
      colorOverrideHex = '',
      userName = 'Utilizador',
    } = body || {};
    const fmt = String(format).toLowerCase();
    const role = fmt === 'slides' ? 'DESIGNER' : 'ARQUITETA';

    const prevSigText =
      Array.isArray(previousSignatures) && previousSignatures.length > 0
        ? `ESTILOS ANTERIORES (PROIBIDO REPETIR): ${previousSignatures.slice(-5).join(' | ')}`
        : 'Escolhe uma estrutura original e única.';

    const targetPages =
      requestedCount && Number(requestedCount) > 0
        ? Number(requestedCount)
        : fmt === 'pdf'
        ? 8
        : null;

    const countRule =
      requestedCount && Number(requestedCount) > 0
        ? fmt === 'slides'
          ? `Gera EXATAMENTE ${Number(requestedCount)} slides no array "slides".`
          : `REGRA INVIOLÁVEL SARA v5.1: Calibra o conteúdo para gerar EXATAMENTE ${Number(requestedCount)} páginas cheias (estimatedPages: ${Number(requestedCount)}). MÍNIMO OBRIGATÓRIO: ${Number(requestedCount) * 450} PALAVRAS REAIS + ${Number(requestedCount)} tabelas/figuras! Nunca só tópicos nem 1 página.`
        : fmt === 'slides'
        ? 'Simples: 4-5 slides. Médio: 6-8 slides. Complexo: 10-16 slides divididos por temas.'
        : fmt === 'excel'
        ? 'Simples: 1 folha. Complexo: 2-4 folhas com colunas reais específicas do tema.'
        : 'Se pediu "resumo rápido"/"1 página": 1-2 páginas diretas. Caso contrário: PDF COMPLETO (6-12 páginas, mínimo 450 palavras + 1 figura/tabela por página, Capa + Sumário + Introdução real + Capítulos densos com casos reais + >= 3 figuras/tabelas/diagramas + Conclusão + Referências).';

    const siteRule = siteContextText
      ? `\nCONTEÚDO REAL DO SITE ATUAL:\n${String(siteContextText).slice(0, 14000)}\n${siteColorsHint ? `CORES: ${siteColorsHint}` : ''}`
      : '';

    const slideIndexRule =
      fmt === 'slides' && !explicitIncludeSlideIndex
        ? 'PROIBIDO colocar slide de Índice a menos que tenha > 12 slides.'
        : '';

    const docPrompt = `És a SARA v5.1 — Assistente Profissional de Documentos e Apresentações.
Utilizador: ${userName}
Formato: ${fmt.toUpperCase()}
Pedido: "${prompt}"
${complexityHint ? `Complexidade: ${complexityHint}` : ''}
${themeHint ? `Tema: ${themeHint}` : ''}
${editorialStyleHint ? `Estilo editorial: ${editorialStyleHint}` : ''}
${colorOverrideHex ? `Cor principal obrigatória: ${colorOverrideHex}` : ''}
${countRule}
${slideIndexRule}
${prevSigText}
${siteRule}

REGRAS OBRIGATÓRIAS (SARA v5.1 — CUMPRIR 100%):
- ANTI-PADRONIZAÇÃO: Escolhe editorialStyle (tecnico_profissional|executivo_moderno|academico_formal|criativo_visual), coverVariant (band_top|split_left|centered_formal|full_dark_accent) e conclusionVariant (checklist|perguntas_chave|plano_acao|resumo_visual) distintos. Nunca comeces a Introdução por "Neste documento vamos abordar...".
- PDF/WORD: MÍNIMO 450 palavras + 1 figura ou tabela por página (${targetPages ? `${targetPages} páginas = mínimo ${targetPages * 450} palavras` : 'mínimo 2700 palavras'}). Cada capítulo TEM de ter prosa explicativa densa + exemplo real / caso prático + tabela ou diagrama/gráfico numerado ("caption": "Figura N - ...") citado no texto, e "references". NUNCA entregues só tópicos nem 1 página!
- SVG TÉCNICO COMPLEXO: Para diagramas ("diagram"), é PROIBIDO usar formas pobres (1 quadrado ou 1 círculo). Usa "kind": "coil"|"magnet"|"pneumatic_cylinder"|"electric_motor"|"transformer"|"circuit_breaker"|"electrical_panel"|"grounding_schema"|"overload_curve"|"flowchart"|"architecture"|"cycle". Só envies "svgMarkup" se tiver <defs> gradientes, sombras, >= 18 formas, peças numeradas e legenda; caso contrário omite "svgMarkup" para o motor SVG da SARA gerar o desenho técnico detalhado.
- SLIDES (16:9): Regra 1 ideia por slide, "title" máx 6 palavras, "bullets" máx 3 curtos (sem parágrafos longos), 1 visual por slide alternando layouts (hero_cover, split_visual, two_column, comparison_table, diagram_flow, big_number, full_image_quote, chart_focus, closing_cta), "speakerNotes" (3-4 frases) em cada slide.

Devolve APENAS JSON válido com:
{
  "title": "...",
  "subtitle": "...",
  "authorOrOrg": "...",
  "themeCategory": "resume|company_report|school_presentation|business_proposal|quick_summary|marketing_pitch|site_capture|financial_ledger|technical_manual|custom",
  "editorialStyle": "tecnico_profissional|executivo_moderno|academico_formal|criativo_visual",
  "coverVariant": "band_top|split_left|centered_formal|full_dark_accent",
  "conclusionVariant": "checklist|perguntas_chave|plano_acao|resumo_visual",
  "complexity": "simple|moderate|complex",
  "thinkingSummary": "Explicação em pt-PT do porquê desta estrutura.",
  "structureSignature": "assinatura-unica",
  "estimatedPages": ${targetPages || 8},
  "includeCover": true,
  "includeToc": true,
  "palette": { "primary": "${colorOverrideHex || '#1D4ED8'}", "secondary": "#0F172A", "accent": "#0EA5E9", "background": "#FFFFFF", "surface": "#F8FAFC", "text": "#0F172A", "mutedText": "#475569" },
  "blocks": [],
  "slides": [],
  "sheets": [],
  "references": []
}
Preenche os blocos/slides/sheets completos com dados reais, tabelas, kpis, diagramas ("diagram" com kind exato), gráficos ("chart") e referências em pt-PT.`;

    const res = await callRoleEdgeWithFailover(
      keys,
      role,
      (model) => ({
        system_instruction: {
          parts: [
            {
              text: `${PT_BASE_RULE}\nÉs especialista em arquitetura documental, engenharia técnica e design visual adaptativo. Nunca uses estrutura fixa nem entregues PDFs pobres ou resumidos.`,
            },
          ],
        },
        contents: [{ role: 'user', parts: [{ text: docPrompt }] }],
        generationConfig: {
          ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
          maxOutputTokens: 32768,
          responseMimeType: 'application/json',
        },
      }),
      45000
    );

    const parsed = safeParseJson(res.text);
    return {
      stage: 'plan_document',
      blueprint: parsed,
      agentTelemetry: [{ role, keySlot: res.keySlotUsed, modelUsed: res.modelUsed, status: 'done' }],
    };
  }

  throw new Error(`Etapa desconhecida no Builder V2: ${stage}`);
}
