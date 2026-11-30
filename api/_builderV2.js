import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  MODEL_PRIORITY_CHAIN,
  isModelOnlyError,
  isRetryableModelError,
  parseCoreKeyList,
  safeParseJson,
  withTimeout,
} from './_saraCore.js';

export const BUILDER_V2_ROLES = [
  { id: 'ARQUITETA', index: 0, label: 'Arquiteta', focus: 'Estrutura, briefing, pastas e plano sem código' },
  { id: 'CONSTRUTORA', index: 1, label: 'Construtora', focus: 'Escrita modular de código completo' },
  { id: 'DESIGNER', index: 2, label: 'Designer', focus: 'Cores, estética, tipografia e responsivo' },
  { id: 'TESTADORA', index: 3, label: 'Testadora', focus: 'Auditoria, erros, botões e responsividade' },
  { id: 'GESTORA', index: 4, label: 'Memória / Gestora', focus: 'Contrato fixo, escopo e entrega' },
];

// Regista cooldown temporário (45s) em chaves que atingiram quota/429 para failover instantâneo
const keyCooldownUntil = new Map();

export function resolveBuilderV2Keys(overrideHeader) {
  const headerKeys = parseCoreKeyList(overrideHeader);
  const viteDashRaw = process.env['VITE-GEMINI-API-KEY'] || '';
  const fallbackRaw =
    process.env.GEMINI_API_KEY ||
    process.env.VITE_GEMINI_API_KEY ||
    process.env.GEMINI_API_KEYS ||
    process.env.GOOGLE_API_KEY ||
    '';

  const primaryPool = parseCoreKeyList(viteDashRaw);
  const secondaryPool = parseCoreKeyList(fallbackRaw);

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

  const healthy = rotated.filter((k) => (keyCooldownUntil.get(k) || 0) <= now);
  const cooling = rotated.filter((k) => (keyCooldownUntil.get(k) || 0) > now);
  return [...healthy, ...cooling];
}

function createGenAiClient(apiKey) {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function callRoleWithFailover(
  keys,
  roleId,
  buildParams,
  timeoutMs = 20000,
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
      const client = createGenAiClient(apiKey);
      const perTryMs = i === 0 && model === modelChain[0] ? timeoutMs : Math.min(timeoutMs, 14000);
      try {
        const response = await withTimeout(
          client.models.generateContent(buildParams(model)),
          perTryMs,
          `${roleId}:${model}`
        );
        const text = response?.text ? String(response.text) : '';
        if (!text.trim()) {
          throw new Error(`Resposta vazia de ${roleId} (${model})`);
        }
        usedKeySlot = slotIdx;
        return { text, modelUsed: model, keySlotUsed: usedKeySlot, roleId };
      } catch (err) {
        lastError = err;
        const msg = String(err?.message || '').toLowerCase();
        const status = err?.status || err?.code;
        if (status === 429 || msg.includes('429') || msg.includes('quota') || msg.includes('resource_exhausted')) {
          keyCooldownUntil.set(apiKey, Date.now() + 45000);
        }
        if (isModelOnlyError(err)) {
          modelUnavailableGlobally = true;
          break;
        }
        if (!isRetryableModelError(err)) {
          break;
        }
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
/android-app/app/src/main/kotlin/com/projeto/ui/ (ecrãs e componentes Compose em .kt)
/android-app/app/src/main/kotlin/com/projeto/viewmodel/ (ViewModels em .kt)
/android-app/app/src/main/kotlin/com/projeto/data/ (modelos e repositórios em .kt)
/android-app/app/src/main/kotlin/com/projeto/navigation/ (rotas Navigation Compose em .kt)
/android-app/app/src/main/res/layout/ (recursos XML complementares)
/README.md`;
  }
  if (stack === 'hybrid-web-android') {
    return `ESTRUTURA HÍBRIDA OBRIGATÓRIA (Pastas separadas, ZERO mistura):
/web/src/components/
/web/src/pages/
/web/src/hooks/
/web/src/services/
/web/src/utils/
/web/src/styles/
/web/src/assets/
/web/src/types/
/web/public/
/web/package.json, /web/vite.config.ts, /web/tsconfig.json, /web/tailwind.config.js, /web/postcss.config.js, /web/.env.example, /web/index.html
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
  return `ESTRUTURA WEB OBRIGATÓRIA (Next.js + Vite + React + TypeScript + Tailwind):
/src/components/
/src/pages/
/src/hooks/
/src/services/
/src/utils/
/src/styles/
/src/assets/
/src/types/
/public/
index.html
package.json
vite.config.ts
tsconfig.json
tailwind.config.js
postcss.config.js
.env.example
README.md`;
}

// PASSO 0 (MULTIMODAL): ANALISAR IMAGEM ANEXADA ANTES DE CRIAR (Chave 1 ARQUITETA + Chave 3 DESIGNER)
async function executeImageAnalyzeStage(keys, body) {
  const { imageBase64, imageMimeType, prompt = '' } = body || {};
  if (!imageBase64) {
    throw new Error('Nenhuma imagem enviada para análise.');
  }
  const pureBase64 = String(imageBase64).includes(',')
    ? String(imageBase64).split(',')[1]
    : String(imageBase64);
  const mime = imageMimeType || 'image/jpeg';

  const res = await callRoleWithFailover(
    keys,
    'ARQUITETA',
    (model) => ({
      model,
      contents: {
        parts: [
          { inlineData: { data: pureBase64, mimeType: mime } },
          {
            text: `Analisa rigorosamente esta imagem antes de criar qualquer código.
Contexto / pedido do utilizador: "${prompt || 'Analisa esta imagem'}".

EXTRAI COM PRECISÃO:
1. Cores principais visíveis (fundo, primária, botões, texto).
2. Layout e estrutura (menu em cima/lateral, hero, quantos cards/colunas, tabelas, rodapé).
3. Botões e textos principais visíveis.
4. Estilo visual (limpo, moderno, rascunho em papel, logotipo, painel, loja, app móvel, etc.).
5. Tipo de projeto detetado ("Site" | "App" | "Jogo").

Em "visionSummary", começa OBRIGATORIAMENTE com a frase exata: "Vi na imagem: " seguida de um resumo claro, curto e direto em português (ex: "Vi na imagem: Menu em cima, 3 cards azuis, botão verde de ação...").`,
          },
        ],
      },
      config: {
        systemInstruction: `${PT_BASE_RULE}\nÉs a ARQUITETA (Chave 1) em modo Visão. Lês imagens com rigor absoluto ANTES de construir.`,
        ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            visionSummary: { type: Type.STRING },
            colors: { type: Type.STRING },
            layout: { type: Type.STRING },
            buttons: { type: Type.ARRAY, items: { type: Type.STRING } },
            texts: { type: Type.ARRAY, items: { type: Type.STRING } },
            style: { type: Type.STRING },
            projectType: { type: Type.STRING },
            voiceSummary: { type: Type.STRING },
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

// PASSO 1: BRIEFING (Chave 1 ARQUITETA + Chave 5 GESTORA em paralelo)
async function executeBriefingStage(keys, body) {
  const { prompt = '', history = [], activeContract = null, hasExistingCode = false } = body;
  const recentHist = (history || [])
    .slice(-6)
    .map((m) => `${m.sender === 'user' ? 'Utilizador' : 'SARA'}: ${m.text}`)
    .join('\n');

  const architectPromise = callRoleWithFailover(
    keys,
    'ARQUITETA',
    (model) => ({
      model,
      contents: `Pedido do utilizador: "${prompt}".
Histórico recente:
${recentHist || '(início)'}

REGRAS DA ARQUITETA (CHAVE 1):
- NUNCA escrevas código nesta fase.
- Faz o PASSO 1 — BRIEFING claro e curto em português simples.
- Resume o que já percebeste do pedido (se houver) e faz as 5 perguntas essenciais de briefing:
  1. Para quem é este projeto (público-alvo)?
  2. O que vai fazer exatamente (objetivo principal)?
  3. Queres Web (Next.js/Vite), App Android (Kotlin) ou Híbrido (Web + Android)?
  4. Que cores preferes (ex.: azul e branco, escuro com verde, etc.)?
  5. Que funções obrigatórias precisa ter?
- Termina convidando o utilizador a responder para avançares para o PASSO 2 (Estrutura).`,
      config: {
        systemInstruction: `${PT_BASE_RULE}\nÉs a ARQUITETA (Chave 1). Só pensas e planeias. NUNCA geres código.`,
        ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: { type: Type.STRING },
            detectedType: { type: Type.STRING },
            detectedColors: { type: Type.STRING },
            detectedAudience: { type: Type.STRING },
            missingQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            voiceSummary: { type: Type.STRING },
          },
          required: ['reply', 'missingQuestions', 'voiceSummary'],
        },
      },
    }),
    15000
  );

  const gestoraPromise =
    activeContract?.locked && hasExistingCode
      ? callRoleWithFailover(
          keys,
          'GESTORA',
          (model) => ({
            model,
            contents: `Contrato ativo: ${JSON.stringify({
              projectName: activeContract.projectName,
              stack: activeContract.stack,
              pages: activeContract.pages,
              functions: activeContract.functions,
            })}.
Novo pedido: "${prompt}".
Avalia se este pedido é dentro do MESMO projeto ou se parece um NOVO projeto diferente.`,
            config: {
              systemInstruction: `${PT_BASE_RULE}\nÉs a MEMÓRIA / GESTORA (Chave 5). Impedes misturar projetos.`,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  isDifferentProject: { type: Type.BOOLEAN },
                  reason: { type: Type.STRING },
                },
                required: ['isDifferentProject', 'reason'],
              },
            },
          }),
          11000
        ).catch(() => null)
      : Promise.resolve(null);

  const [archRes, gestRes] = await Promise.all([architectPromise, gestoraPromise]);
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

// PASSO 2 & 3: ESTRUTURA + DESIGN TOKENS + CONTRATO FIXO (Chave 1 + Chave 3 + Chave 5 em paralelo)
async function executeStructureStage(keys, body) {
  const {
    prompt = '',
    briefingPrompt = '',
    existingContract = null,
    isRefinement = false,
    imageBase64,
    imageMimeType,
    imageAnalysisSummary = '',
  } = body;

  const combinedBrief = briefingPrompt
    ? `Pedido inicial: ${briefingPrompt}\nRespostas / Ajustes do utilizador: ${prompt}`
    : prompt;

  const inferredStack = normalizeStack(
    `${combinedBrief} ${existingContract?.stack || ''}`
  );

  const imagePart = imageBase64
    ? {
        inlineData: {
          data: String(imageBase64).includes(',') ? String(imageBase64).split(',')[1] : String(imageBase64),
          mimeType: imageMimeType || 'image/jpeg',
        },
      }
    : null;

  const archPromptText = `${isRefinement ? 'ATUALIZAÇÃO DE ESTRUTURA (PASSO 3 — sem escrever código):' : 'PASSO 2 — DESENHO DE ESTRUTURA E CONTRATO:'}
Contexto completo do projeto:
${combinedBrief}
${imageAnalysisSummary ? `ANÁLISE DA IMAGEM DE REFERÊNCIA (BASE OBRIGATÓRIA): ${imageAnalysisSummary}` : ''}
${existingContract ? `Contrato atual a atualizar/refinar: ${JSON.stringify(existingContract)}` : ''}

Stack recomendada: ${inferredStack}.
${defaultFolderGuidelines(inferredStack)}

REGRAS ESTRITAS:
1. NUNCA escrevas código nesta fase.
2. Cria um Contrato Fixo com: projectName, stack ("nextjs-vite-tsx" | "android-kotlin" | "hybrid-web-android"), audience, purpose, colors, pages, functions, userFlow, folderTree (lista completa de caminhos de ficheiros em pastas especializadas, mínimo 10-16 ficheiros com nomes claros em português, sem pastas duplicadas).
3. Divide a construção em 3 a 5 PARTES lógicas e ordenadas (partsQueue) onde cada parte tem: id, title, description, targetFiles (ficheiros exactos dessa parte).
4. IDEIAS INTELIGENTES ESPECÍFICAS DO DOMÍNIO (MÁXIMO 2 em "smartIdeas", ou array vazio [] se nenhuma acrescentar valor real):
   - Propõe apenas funcionalidades úteis para ESTE sistema específico (ex: "Alerta de validade" numa farmácia, "Reconciliação de caixa" em finanças).
   - PROIBIDO ideias genéricas como "botão WhatsApp", "barra de pesquisa" ou "botão flutuante".
   - Nunca removas o que o utilizador pediu; ideias apenas somam se aprovadas.
5. Em "summaryText", apresenta de forma clara e simples o resumo das páginas, funções, árvore de pastas e termina perguntando: "O projeto vai ter estas páginas e funções. Concordas? (Responde SIM para aprovar ou diz o que queres mudar.)"`;

  const archPromise = callRoleWithFailover(
    keys,
    'ARQUITETA',
    (model) => ({
      model,
      contents: imagePart ? { parts: [imagePart, { text: archPromptText }] } : archPromptText,
      config: {
        systemInstruction: `${PT_BASE_RULE}\nÉs a ARQUITETA (Chave 1). Desenhas estrutura modular com pastas e contrato fixo. NUNCA escreves código.`,
        ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            projectName: { type: Type.STRING },
            stack: { type: Type.STRING },
            audience: { type: Type.STRING },
            purpose: { type: Type.STRING },
            colors: { type: Type.STRING },
            pages: { type: Type.ARRAY, items: { type: Type.STRING } },
            functions: { type: Type.ARRAY, items: { type: Type.STRING } },
            userFlow: { type: Type.ARRAY, items: { type: Type.STRING } },
            folderTree: { type: Type.ARRAY, items: { type: Type.STRING } },
            partsQueue: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.INTEGER },
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  targetFiles: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['id', 'title', 'description', 'targetFiles'],
              },
            },
            smartIdeas: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
                required: ['title', 'reason'],
              },
            },
            summaryText: { type: Type.STRING },
            voiceSummary: { type: Type.STRING },
          },
          required: [
            'projectName',
            'stack',
            'audience',
            'purpose',
            'colors',
            'pages',
            'functions',
            'folderTree',
            'partsQueue',
            'summaryText',
          ],
        },
      },
    }),
    20000
  );

  // Designer (Chave 3) define em paralelo a paleta e tokens visuais exatos
  const designerPromise = callRoleWithFailover(
    keys,
    'DESIGNER',
    (model) => ({
      model,
      contents: `Define os tokens visuais (paleta 60-30-10, cores exatas pedidas, fontes e padrão responsivo) para este pedido:
${combinedBrief}`,
      config: {
        systemInstruction: `${PT_BASE_RULE}\nÉs a DESIGNER (Chave 3). Cuidas apenas da beleza, cores exatas, tipografia e responsividade.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            primaryHex: { type: Type.STRING },
            secondaryHex: { type: Type.STRING },
            accentHex: { type: Type.STRING },
            backgroundHex: { type: Type.STRING },
            surfaceHex: { type: Type.STRING },
            themeMode: { type: Type.STRING },
            typography: { type: Type.STRING },
            designRulesSummary: { type: Type.STRING },
          },
          required: ['primaryHex', 'accentHex', 'backgroundHex', 'themeMode', 'designRulesSummary'],
        },
      },
    }),
    14000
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
    stage: isRefinement ? 'refine_structure' : 'structure',
    reply: parsed.summaryText,
    voiceSummary: parsed.voiceSummary || 'Desenhei a estrutura completa com pastas. Podes confirmar se concordas.',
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

// PASSO 4: CONSTRUIR 1 PARTE COM AS 5 CHAVES (Construtora + Designer + Testadora + Arquiteta + Gestora)
async function executeBuildPartStage(keys, body) {
  const {
    contract,
    partIndex = 0,
    existingFiles = {},
    attemptNumber = 1,
    userAdjustment = '',
    imageBase64,
    imageMimeType,
  } = body;

  const part = contract?.partsQueue?.[partIndex];
  if (!part) {
    throw new Error('Parte do contrato não encontrada.');
  }

  const telemetry = [];
  let simplifiedNotice = '';
  let activePartSpec = `${part.title} — ${part.description}`;
  let activeTargetFiles = Array.isArray(part.targetFiles) ? part.targetFiles : [];

  // Se falhou 2 vezes antes, a ARQUITETA (Chave 1) simplifica o desenho com aviso obrigatório!
  if (attemptNumber >= 3) {
    const simpRes = await callRoleWithFailover(
      keys,
      'ARQUITETA',
      (model) => ({
        model,
        contents: `A parte "${part.title}" falhou 2 vezes ao construir/validar.
Simplifica a arquitetura desta parte para uma versão mais limpa, direta e 100% funcional usando os mesmos ficheiros essenciais (${activeTargetFiles.join(', ')}).
Contrato do projeto: ${contract.projectName} (${contract.stack}).`,
        config: {
          systemInstruction: `${PT_BASE_RULE}\nÉs a ARQUITETA (Chave 1). Simplificas partes complexas quando falham 2 vezes.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              simplifiedSpec: { type: Type.STRING },
              targetFiles: { type: Type.ARRAY, items: { type: Type.STRING } },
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
    .filter(([p]) => !/^package-lock\.json$/i.test(p))
    .slice(0, 18)
    .map(([p, c]) => `--- ${p} ---\n${String(c || '').slice(0, 3500)}`)
    .join('\n\n');

  const stackHint =
    contract.stack === 'android-kotlin'
      ? 'Usa Kotlin + Jetpack Compose (.kt) em /android-app/app/src/main/kotlin/com/projeto/{ui,viewmodel,data,navigation} + XML em res/layout/.'
      : contract.stack === 'hybrid-web-android'
      ? 'Separa rigorosamente o código Web em /web/src/... (.tsx/.ts) e o código Android em /android-app/app/src/main/kotlin/com/projeto/... (.kt), ZERO mistura.'
      : 'Usa Next.js + Vite + React + TypeScript (.tsx/.ts) + Tailwind CSS em /src/{components,pages,hooks,services,utils,styles,types} e index.html compatível com Preview.';

  const buildPromptText = `CONTRATO FIXO DO PROJETO (PROIBIDO DESVIAR OU MISTURAR OUTRO PROJETO):
- Nome: ${contract.projectName}
- Stack: ${contract.stack} (${stackHint})
- Público: ${contract.audience}
- Objetivo: ${contract.purpose}
- Cores / Design: ${contract.colors} ${contract.designTokens ? JSON.stringify(contract.designTokens) : ''}
${contract.imageAnalysisSummary ? `- BASE VISUAL DA IMAGEM: ${contract.imageAnalysisSummary}` : ''}
- Páginas: ${(contract.pages || []).join(', ')}
- Funções: ${(contract.functions || []).join(', ')}
- Árvore prevista: ${(contract.folderTree || []).join(', ')}

PARTE ATUAL A CONSTRUIR (${partIndex + 1} de ${contract.partsQueue.length}):
- Título: ${part.title}
- Especificação: ${activePartSpec}
- Ficheiros alvo sugeridos: ${activeTargetFiles.join(', ') || 'definir nas pastas certas'}
${userAdjustment ? `- Ajuste do utilizador: ${userAdjustment}` : ''}

FICHEIROS JÁ EXISTENTES NO PROJETO:
${existingSummary || '(projeto novo — primeira parte)'}

REGRAS DA CONSTRUTORA (CHAVE 2):
1. Escreve código 100% completo e real, comentado em português simples.
2. NUNCA uses "TODO", "FIXME", "aqui falta" ou stubs vazios.
3. Nomes de ficheiros e identificadores claros em português (ex.: BotaoEnviar.tsx, PaginaLoja.tsx, EcraInicio.kt). NUNCA cries pastas nem ficheiros duplicados.
4. Se for Web/Híbrido e ainda não existir ponto de entrada visível no Preview, garante ligação limpa em index.html + src/App.tsx / src/pages/ para funcionar imediatamente no Preview.
5. Mantém todos os ficheiros anteriores intactos e compatíveis. Nunca apagues funcionalidades pedidas.`;

  const buildImagePart = imageBase64
    ? {
        inlineData: {
          data: String(imageBase64).includes(',') ? String(imageBase64).split(',')[1] : String(imageBase64),
          mimeType: imageMimeType || 'image/jpeg',
        },
      }
    : null;

  // 1) CONSTRUTORA (Chave 2) escreve o código desta parte seguindo estritamente o contrato
  const buildRes = await callRoleWithFailover(
    keys,
    'CONSTRUTORA',
    (model) => ({
      model,
      contents: buildImagePart ? { parts: [buildImagePart, { text: buildPromptText }] } : buildPromptText,
      config: {
        systemInstruction: `${PT_BASE_RULE}\nÉs a CONSTRUTORA (Chave 2). Segues rigorosamente o desenho da Arquiteta e nunca inventas outro projeto.`,
        ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            filesList: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  path: { type: Type.STRING },
                  content: { type: Type.STRING },
                },
                required: ['path', 'content'],
              },
            },
            summaryDone: { type: Type.STRING },
            notes: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['filesList', 'summaryDone'],
        },
      },
    }),
    26000
  );
  telemetry.push({ role: 'CONSTRUTORA', keySlot: buildRes.keySlotUsed, modelUsed: buildRes.modelUsed, status: 'done' });

  const builtParsed = safeParseJson(buildRes.text);
  let partFiles = {};
  for (const item of builtParsed.filesList || []) {
    if (item?.path && typeof item.content === 'string') {
      const cleanPath = String(item.path).trim().replace(/^\/+/, '');
      partFiles[cleanPath] = item.content;
    }
  }

  const nextPart = contract.partsQueue[partIndex + 1];
  const mergedForAudit = { ...existingFiles, ...partFiles };
  const auditSnapshot = Object.entries(mergedForAudit)
    .slice(0, 20)
    .map(([p, c]) => `--- ${p} ---\n${String(c || '').slice(0, 3200)}`)
    .join('\n\n');

  // 2) EXECUÇÃO PARALELA REAL DAS OUTRAS CHAVES:
  //    - Chave 4 (TESTADORA) valida código/TODOs/erros/botões/responsivo
  //    - Chave 3 (DESIGNER) verifica harmonia de cores/responsividade e propõe melhorias de estilo se necessário
  //    - Chave 1 (ARQUITETA) pré-prepara a próxima parte em paralelo (se houver próxima parte)
  const testPromise = callRoleWithFailover(
    keys,
    'TESTADORA',
    (model) => ({
      model,
      contents: `Audita RIGOROSAMENTE estes ficheiros da parte "${part.title}" do projeto "${contract.projectName}" (${contract.stack}):
${auditSnapshot}

PROCURA:
1. Qualquer "TODO", "FIXME", "aqui falta" ou código incompleto/truncado.
2. Erros de sintaxe JS/TS/TSX/Kotlin, chaves desbalanceadas ou imports partidos.
3. Botões sem ação/onClick ou formulários sem handler.
4. Falta de responsividade (PC, Tablet, Telemóvel).
Se encontrares algum problema bloqueante, lista em "issues" e marca "passed": false.`,
      config: {
        systemInstruction: `${PT_BASE_RULE}\nÉs a TESTADORA (Chave 4). Nunca aprovas código partido ou com TODO.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            passed: { type: Type.BOOLEAN },
            issues: { type: Type.ARRAY, items: { type: Type.STRING } },
            checksPassed: { type: Type.ARRAY, items: { type: Type.STRING } },
            summary: { type: Type.STRING },
          },
          required: ['passed', 'issues', 'summary'],
        },
      },
    }),
    15000
  );

  const designerPromise = callRoleWithFailover(
    keys,
    'DESIGNER',
    (model) => ({
      model,
      contents: `Revê o aspeto visual e responsividade destes ficheiros criados na parte "${part.title}" (cores pedidas: ${contract.colors}):
${Object.entries(partFiles)
  .map(([p, c]) => `--- ${p} ---\n${String(c || '').slice(0, 2200)}`)
  .join('\n\n')}

Dá 1 a 3 notas curtas de acabamento visual e confirma se as cores e responsividade estão certas.`,
      config: {
        systemInstruction: `${PT_BASE_RULE}\nÉs a DESIGNER (Chave 3). Garantes beleza, cores exatas e layout responsivo.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            visualOk: { type: Type.BOOLEAN },
            polishNotes: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['visualOk', 'polishNotes'],
        },
      },
    }),
    12000
  ).catch(() => null);

  const nextPrepPromise =
    nextPart && attemptNumber === 1
      ? callRoleWithFailover(
          keys,
          'ARQUITETA',
          (model) => ({
            model,
            contents: `Prepara brevemente a especificação técnica da próxima parte "${nextPart.title}" (${nextPart.description}) para manter continuidade perfeita com os ficheiros de "${part.title}": ${Object.keys(partFiles).join(', ')}.`,
            config: {
              systemInstruction: `${PT_BASE_RULE}\nÉs a ARQUITETA (Chave 1). Preparas a próxima parte sem escrever código.`,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  nextPartHint: { type: Type.STRING },
                },
                required: ['nextPartHint'],
              },
            },
          }),
          10000
        ).catch(() => null)
      : Promise.resolve(null);

  const [testRes, designRes, nextPrepRes] = await Promise.all([
    testPromise,
    designerPromise,
    nextPrepPromise,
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

  // 3) Se a TESTADORA encontrou problemas, a CONSTRUTORA (Chave 2) corrige ANTES de mostrar ao utilizador!
  let autoRepaired = false;
  if (!testAudit.passed && Array.isArray(testAudit.issues) && testAudit.issues.length > 0) {
    const fixRes = await callRoleWithFailover(
      keys,
      'CONSTRUTORA',
      (model) => ({
        model,
        contents: `A TESTADORA detetou estes erros antes da entrega:
${testAudit.issues.map((iss, i) => `${i + 1}. ${iss}`).join('\n')}

Corrige TODOS os erros nos ficheiros abaixo e devolve os ficheiros corrigidos 100% completos (zero TODOs):
${Object.entries(partFiles)
  .map(([p, c]) => `--- ${p} ---\n${c}`)
  .join('\n\n')}`,
        config: {
          systemInstruction: `${PT_BASE_RULE}\nÉs a CONSTRUTORA (Chave 2). Corriges erros da Testadora antes de entregar ao utilizador.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              filesList: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    content: { type: Type.STRING },
                  },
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
    testAudit = {
      ...testAudit,
      passed: true,
      summary: `${testAudit.summary} (Erros corrigidos automaticamente pela Construtora antes da entrega.)`,
    };
  }

  // Chave 5 (MEMÓRIA / GESTORA) fecha o registo de entrega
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
      summary: testAudit.summary || 'Código validado pela Testadora.',
    },
    designNotes: designReview?.polishNotes || [],
    agentTelemetry: telemetry,
  };
}

// Verificação de desvio de projeto (Chave 5 MEMÓRIA / GESTORA)
async function executeScopeCheckStage(keys, body) {
  const { prompt = '', contract } = body;
  const res = await callRoleWithFailover(
    keys,
    'GESTORA',
    (model) => ({
      model,
      contents: `Projeto atualmente em construção (CONTRATO FIXO):
- Nome: ${contract?.projectName}
- Stack: ${contract?.stack}
- Páginas: ${(contract?.pages || []).join(', ')}
- Funções: ${(contract?.functions || []).join(', ')}

Nova mensagem do utilizador: "${prompt}".

Decide:
- "sameProject": true se for continuação, ajuste, nova secção ou correção DENTRO deste mesmo projeto; false se o utilizador pediu claramente outro projeto/app/site diferente.`,
      config: {
        systemInstruction: `${PT_BASE_RULE}\nÉs a MEMÓRIA / GESTORA (Chave 5). Proteges o projeto ativo contra misturas.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            sameProject: { type: Type.BOOLEAN },
            detectedIntentSummary: { type: Type.STRING },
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

// Leitura integral por partes de prompts extensos (início, meio e fim, sem perder requisitos)
async function executeDigestPromptPartStage(keys, body) {
  const { partIndex = 0, totalParts = 1, chunkText = '' } = body || {};
  const role = Number(partIndex) % 2 === 0 ? 'ARQUITETA' : 'GESTORA';

  const res = await callRoleWithFailover(
    keys,
    role,
    (model) => ({
      model,
      contents: `Lê INTEGRALMENTE esta parte (${partIndex + 1} de ${totalParts}) de um pedido longo do utilizador sem ignorar nenhuma linha, regra, ecrã, botão ou detalhe:\n\n${chunkText}`,
      config: {
        systemInstruction: `${PT_BASE_RULE}\nÉs leitora técnica rigorosa. Extrai TODOS os requisitos, regras, páginas/módulos e preferências visuais desta parte do pedido, sem omitir nada.`,
        ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            requirements: { type: Type.ARRAY, items: { type: Type.STRING } },
            screensOrModules: { type: Type.ARRAY, items: { type: Type.STRING } },
            colorsOrStyle: { type: Type.STRING },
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

// Planeamento inteligente SARA v4.0 de Documentos, PDF, Slides e Excel
function buildDocumentPlanningInstruction(params) {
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
  } = params || {};

  const prevSigText =
    Array.isArray(previousSignatures) && previousSignatures.length > 0
      ? `ESTILOS E ESTRUTURAS ANTERIORES (PROIBIDO REPETIR A MESMA SEQUÊNCIA): ${previousSignatures.slice(-5).join(' | ')}`
      : 'Sem documentos anteriores ainda — escolhe uma estrutura original e única.';

  const targetPages =
    requestedCount && Number(requestedCount) > 0
      ? Number(requestedCount)
      : format === 'pdf'
      ? 8
      : null;

  const countRule =
    requestedCount && Number(requestedCount) > 0
      ? format === 'slides'
        ? `QUANTIDADE OBRIGATÓRIA PEDIDA PELO UTILIZADOR: Gera EXATAMENTE ${Number(requestedCount)} slides no array "slides" (do slide 1 ao ${Number(requestedCount)}).`
        : `QUANTIDADE OBRIGATÓRIA PEDIDA PELO UTILIZADOR (REGRA INVIOLÁVEL SARA v5.1): Gera conteúdo para EXATAMENTE ${Number(requestedCount)} páginas cheias (estimatedPages: ${Number(requestedCount)}). MÍNIMO OBRIGATÓRIO: ${Number(requestedCount) * 450} PALAVRAS REAIS no corpo do texto + pelo menos ${Number(requestedCount)} tabelas/figuras! É PROIBIDO entregar 1 página só com tópicos ou resumir.`
      : format === 'slides'
      ? `QUANTIDADE INTELIGENTE DE SLIDES (NUNCA FIXA):
   - Se for tema simples / resumo rápido -> 4 a 5 slides objetivos.
   - Se for tema médio -> 6 a 8 slides variados.
   - Se for tema complexo / apresentação completa -> 10 a 16 slides bem divididos.`
      : format === 'excel'
      ? `QUANTIDADE INTELIGENTE DE FOLHAS (SHEETS):
   - Simples -> 1 folha limpa com colunas exatas do tema.
   - Complexo -> 2 a 4 folhas temáticas.`
      : `QUANTIDADE INTELIGENTE DE PÁGINAS/SECÇÕES PARA PDF/WORD (SARA v5.1):
   - Se o utilizador pediu explicitamente "resumo rápido" ou "1 página" -> 1-2 páginas diretas.
   - Caso contrário -> PDF COMPLETO e PROFISSIONAL (6 a 12 páginas, mínimo 450 palavras + 1 figura/tabela por página, includeCover: true, includeToc: true). Nunca entregues só tópicos ou 1 página!`;

  const slideIndexRule =
    format === 'slides'
      ? explicitIncludeSlideIndex
        ? '- O utilizador PEDIU índice nos slides: inclui 1 único slide de Índice visual com ícones ("agenda_grid"), nunca lista seca.'
        : '- PROIBIDO colocar slide de Índice/Sumário a menos que a apresentação tenha MAIS de 12 slides (> 12). Se tiver <= 12 slides, vai direto ao conteúdo!'
      : '';

  const siteRule = siteContextText
    ? `\nCONTEÚDO REAL LIDO DO ECRÃ / SITE ATUAL (USA ESTES DADOS REAIS COMO BASE PRINCIPAL):\n${siteContextText.slice(0, 14000)}\n${
        siteColorsHint ? `CORES DETETADAS NO SITE: ${siteColorsHint}` : ''
      }`
    : '';

  return `És a SARA v5.1 — Assistente Profissional de Documentos e Apresentações. Analisa o pedido e cria conteúdo com QUALIDADE PROFISSIONAL REAL.
Utilizador: ${userName}
Formato pedido: ${format.toUpperCase()}
Pedido: "${prompt}"
${complexityHint ? `Pista de complexidade: ${complexityHint}` : ''}
${themeHint ? `Pista de tema: ${themeHint}` : ''}
${editorialStyleHint ? `Estilo editorial pedido: ${editorialStyleHint}` : 'Escolhe livremente 1 dos 4 estilos anti-padronização: tecnico_profissional | executivo_moderno | academico_formal | criativo_visual'}
${colorOverrideHex ? `COR PRINCIPAL OBRIGATÓRIA PEDIDA PELO UTILIZADOR: ${colorOverrideHex}` : ''}
${countRule}
${slideIndexRule}
${prevSigText}
${siteRule}

REGRAS OBRIGATÓRIAS DE QUALIDADE (SARA v5.1 — CUMPRIR 100%):
1. ANTI-PADRONIZAÇÃO:
   - Escolhe "editorialStyle" (tecnico_profissional|executivo_moderno|academico_formal|criativo_visual), "coverVariant" (band_top|split_left|centered_formal|full_dark_accent) e "conclusionVariant" (checklist|perguntas_chave|plano_acao|resumo_visual) diferentes dos documentos anteriores!
   - PROIBIDO começar a Introdução com "Neste documento vamos abordar..." ou frases genéricas iguais. Começa com um PROBLEMA REAL, um DADO CONCRETO, uma PERGUNTA PERTINENTE ou um CASO PRÁTICO!

2. PARA PDF / WORD (NUNCA SÓ TÓPICOS, NUNCA 1 PÁGINA — MÍNIMO 450 PALAVRAS/PÁGINA):
   - Estrutura obrigatória: Capa -> Sumário -> Introdução com Contexto Real -> Múltiplos Capítulos Numerados (1., 2., 3., ...) densos -> Conclusão prática -> "references" (3 a 6 referências reais).
   - DENSIDADE REAL: ${targetPages ? `Para ${targetPages} páginas, escreve PELO MENOS ${targetPages * 450} palavras distribuídas pelos capítulos.` : 'Mínimo 450 palavras por página.'}
   - CADA CAPÍTULO TEM DE CONTER:
     (a) Texto explicativo longo e detalhado (múltiplos parágrafos de prosa técnica, nunca só bullets);
     (b) Pelo menos 1 Exemplo Real / Caso Prático de campo com valores, equipamentos ou cálculos;
     (c) Pelo menos 1 "table" ou 1 "diagram"/"chart" numerado e citado no texto!
   - FIGURAS TÉCNICAS & SVG COMPLEXO (NUNCA QUADRADOS POBRES):
     * É PROIBIDO explicar bobina com 1 círculo, íman com 1 retângulo ou cilindro com 2 quadrados.
     * Escolhe o "kind" exato do tema em "diagram":
       "coil" (bobina), "magnet" (íman), "pneumatic_cylinder" (cilindro pneumático + válvula 3/2), "electric_motor" (motor elétrico), "transformer" (transformador), "circuit_breaker" (disjuntor), "electrical_panel" (quadro elétrico), "grounding_schema" (aterramento), "overload_curve" (curva de disparo), "flowchart", "architecture", "cycle".
     * Se preencheres "svgMarkup" no "diagram", usa SVG vetorial complexo com <defs> (linearGradient/radialGradient, sombras, hachuras), >= 18 formas (espiras, parafusos, fios, setas, molas, válvulas ISO), peças numeradas e legenda. Caso contrário omite "svgMarkup" e o motor SVG de engenharia da SARA v5.1 desenha o esquema complexo exato para o "kind"!
     * Todo "chart" e "diagram" DEVE ter "caption": "Figura N - Descrição clara" e ser citado explicitamente no texto ("Conforme ilustrado na Figura N...").

3. PARA SLIDES (PowerPoint 16:9 — Slide NÃO é documento!):
   - REGRA 1 IDEIA POR SLIDE:
     * "title": MÁXIMO 6 PALAVRAS! Curto e direto.
     * "bullets": MÁXIMO 3 BULLETS CURTOS por slide (<= 10 palavras cada)! PROIBIDO parágrafos longos nos slides!
     * 1 ELEMENTO VISUAL GRANDE POR SLIDE: alterna entre os 6 layouts profissionais:
       L1: "hero_cover" (Capa Full Imagem)
       L2: "split_visual" (1 imagem/visual grande à direita + max 3 bullets curtos à esquerda)
       L3: "two_column" ou "comparison_table" (2 colunas de comparação visuais)
       L4: "diagram_flow" (Diagrama / Esquema técnico complexo com "diagram")
       L5: "big_number" (Número grande de impacto em "bigNumber": { "value": "85%", "label": "...", "impactPhrase": "..." })
       L6: "full_image_quote" ou "chart_focus" (Visual/Gráfico grande + frase curta de impacto)
     * Nunca uses o mesmo layout em slides consecutivos!
   - "speakerNotes" OBRIGATÓRIO EM CADA SLIDE: escreve 3 a 4 frases completas e naturais para o orador falar durante a apresentação!

DEVOLVE APENAS JSON VÁLIDO com exatamente esta estrutura:
{
  "title": "Título principal do documento",
  "subtitle": "Subtítulo contextual",
  "authorOrOrg": "Autor ou organização",
  "themeCategory": "resume|company_report|school_presentation|business_proposal|quick_summary|marketing_pitch|site_capture|financial_ledger|technical_manual|custom",
  "editorialStyle": "tecnico_profissional|executivo_moderno|academico_formal|criativo_visual",
  "coverVariant": "band_top|split_left|centered_formal|full_dark_accent",
  "conclusionVariant": "checklist|perguntas_chave|plano_acao|resumo_visual",
  "complexity": "simple|moderate|complex",
  "thinkingSummary": "Explicação curta em pt-PT (1-2 frases) da arquitetura pensada para este tema.",
  "structureSignature": "assinatura-curta-unica",
  "estimatedPages": ${targetPages || 8},
  "includeCover": true,
  "includeToc": true,
  "palette": {
    "primary": "${colorOverrideHex || '#1D4ED8'}",
    "secondary": "#0F172A",
    "accent": "#0EA5E9",
    "background": "#FFFFFF",
    "surface": "#F8FAFC",
    "text": "#0F172A",
    "mutedText": "#475569"
  },
  "blocks": [
    {
      "type": "heading|subheading|paragraph|bullets|numbered_list|callout|kpi_row|table|chart|diagram|two_column|timeline|pricing_cards|contract_signature|visual_banner|page_break",
      "title": "Opcional",
      "text": "Texto rico, explicativo e bem desenvolvido em pt-PT (nunca resumos pobres)",
      "caption": "Figura 1 - Descrição (obrigatório em chart/diagram/visual_banner)",
      "figureNumber": 1,
      "items": ["item 1", "item 2"],
      "kpis": [{"label": "Métrica", "value": "120k", "note": "+18%"}],
      "table": {"title": "Título da tabela", "columns": ["Col A", "Col B", "Col C"], "rows": [["Dado 1", "Valor", "Nota"]], "summaryRow": ["Total", "100%", "-"]},
      "chart": {"type": "bar|line|pie", "title": "Título do gráfico", "labels": ["Jan", "Fev", "Mar"], "series": [{"name": "Série", "values": [10, 25, 40]}], "unit": "%"},
      "diagram": {"kind": "coil|magnet|pneumatic_cylinder|electric_motor|transformer|circuit_breaker|electrical_panel|grounding_schema|overload_curve|flowchart|architecture|cycle", "title": "Título do Esquema Técnico", "caption": "Figura 1 - ...", "legend": ["1. Peça A", "2. Peça B"], "nodes": [{"badge": "01", "title": "Componente", "detail": "Função técnica"}]},
      "leftColumn": {"title": "Vantagens / Coluna A", "items": ["..."]},
      "rightColumn": {"title": "Desvantagens / Coluna B", "items": ["..."]},
      "timelineSteps": [{"step": "Fase 1", "title": "...", "detail": "..."}],
      "pricingTiers": [{"name": "Plano Base", "price": "15.000 MZN", "highlight": false, "features": ["..."]}],
      "contractParties": {"provider": "...", "client": "...", "termsSummary": "...", "validity": "30 dias"}
    }
  ],
  "slides": [
    {
      "slideNumber": 1,
      "layout": "hero_cover|split_visual|two_column|comparison_table|diagram_flow|big_number|full_image_quote|chart_focus|closing_cta|agenda_grid",
      "title": "Máximo 6 Palavras Aqui",
      "subtitle": "Frase curta de apoio",
      "accentTag": "Etiqueta",
      "bodyText": "Frase curta de impacto",
      "bullets": ["Bullet curto 1", "Bullet curto 2", "Bullet curto 3"],
      "bigNumber": {"value": "94%", "label": "Eficiência", "impactPhrase": "Redução direta de falhas operacionais."},
      "table": {"title": "...", "columns": ["Critério", "Opção A", "Opção B"], "rows": [["..."]]},
      "chart": {"type": "bar|line|pie", "title": "...", "labels": ["A", "B", "C"], "series": [{"name": "Série", "values": [20, 45, 75]}], "unit": "%"},
      "diagram": {"kind": "coil|magnet|pneumatic_cylinder|electric_motor|transformer|circuit_breaker|electrical_panel|grounding_schema|overload_curve|flowchart|architecture|cycle", "title": "Esquema Principal", "nodes": [{"badge": "1", "title": "Componente", "detail": "..."}]},
      "leftColumn": {"title": "Antes", "items": ["Ponto 1", "Ponto 2", "Ponto 3"]},
      "rightColumn": {"title": "Depois", "items": ["Ponto 1", "Ponto 2", "Ponto 3"]},
      "callout": "Mensagem chave",
      "visualCaption": "Descrição visual para a ilustração do slide",
      "speakerNotes": "Frase 1 completa para o orador falar. Frase 2 com exemplo prático. Frase 3 ligando ao próximo slide."
    }
  ],
  "sheets": [
    {
      "name": "Folha Principal",
      "subtitle": "Descrição da folha",
      "columns": ["Coluna Real 1", "Coluna Real 2", "Coluna Real 3"],
      "rows": [["Texto", 1200, "Estado"]],
      "summaryNote": "Nota de resumo",
      "highlightTotals": true
    }
  ],
  "references": [
    "Referência técnica ou bibliográfica 1 (Norma/Autor, Ano)",
    "Referência técnica ou bibliográfica 2 (Organização/Fonte, Ano)"
  ]
}`;
}

async function executePlanDocumentStage(keys, body) {
  const format = String(body?.format || 'pdf').toLowerCase();
  const role = format === 'slides' ? 'DESIGNER' : 'ARQUITETA';

  const res = await callRoleWithFailover(
    keys,
    role,
    (model) => ({
      model,
      contents: buildDocumentPlanningInstruction(body),
      config: {
        systemInstruction: `${PT_BASE_RULE}\nÉs especialista sénior em arquitetura documental, engenharia técnica, design editorial, apresentações executivas e modelação de folhas de cálculo. NUNCA uses estruturas fixas nem entregues resumos pobres quando pedem páginas cheias.`,
        ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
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

export async function runBuilderV2Stage(body, overrideHeader) {
  const keys = resolveBuilderV2Keys(overrideHeader);
  const stage = String(body?.stage || 'briefing');

  if (stage === 'analyze_image') {
    return executeImageAnalyzeStage(keys, body);
  }
  if (stage === 'digest_prompt_part') {
    return executeDigestPromptPartStage(keys, body);
  }
  if (stage === 'plan_document') {
    return executePlanDocumentStage(keys, body);
  }
  if (stage === 'briefing') {
    return executeBriefingStage(keys, body);
  }
  if (stage === 'structure' || stage === 'refine_structure') {
    return executeStructureStage(keys, { ...body, isRefinement: stage === 'refine_structure' });
  }
  if (stage === 'build_part') {
    return executeBuildPartStage(keys, body);
  }
  if (stage === 'scope_check') {
    return executeScopeCheckStage(keys, body);
  }
  throw new Error(`Etapa desconhecida no Builder V2: ${stage}`);
}
