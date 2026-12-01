import type {
  BuilderAgentTelemetry,
  BuilderProjectContract,
  ChatMessage,
  ProjectFiles,
  SmartIdeaItem,
} from '../types/builder';
import { getSavedGeminiKey } from './saraAiService';
import { ensureCompleteProjectScaffoldAndDeps } from '../utils/builderScaffolder';
import {
  LONG_PROMPT_THRESHOLD,
  buildStructuredPartAnnotatedPrompt,
  splitPromptIntoReadableParts,
  type PromptPartDigest,
} from '../utils/longPromptProcessor';

export interface BuilderV2ImageAnalyzeResponse {
  stage: 'analyze_image';
  visionSummary: string;
  colors: string;
  layout: string;
  buttons: string[];
  texts: string[];
  style: string;
  projectType: string;
  voiceSummary: string;
  agentTelemetry: BuilderAgentTelemetry[];
}

export interface BuilderV2BriefingResponse {
  stage: 'briefing';
  reply: string;
  missingQuestions: string[];
  detectedType?: string;
  detectedColors?: string;
  detectedAudience?: string;
  voiceSummary: string;
  scopeDrift: boolean;
  agentTelemetry: BuilderAgentTelemetry[];
}

export interface BuilderV2StructureResponse {
  stage: 'structure' | 'refine_structure';
  reply: string;
  voiceSummary: string;
  contract: BuilderProjectContract;
  smartIdeas?: SmartIdeaItem[];
  agentTelemetry: BuilderAgentTelemetry[];
}

export interface BuilderV2BuildPartResponse {
  stage: 'build_part';
  partIndex: number;
  partTitle: string;
  files: ProjectFiles;
  summaryDone: string;
  simplifiedNotice?: string;
  autoRepaired: boolean;
  nextPartHint?: string;
  testReport: {
    passed: boolean;
    issues: string[];
    checksPassed: string[];
    summary: string;
  };
  designNotes: string[];
  addedDependencies: string[];
  smartIdeas?: SmartIdeaItem[];
  agentTelemetry: BuilderAgentTelemetry[];
}

export interface BuilderV2ScopeCheckResponse {
  stage: 'scope_check';
  sameProject: boolean;
  detectedIntentSummary: string;
  agentTelemetry: BuilderAgentTelemetry[];
}

async function postBuilderV2<T>(payload: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const customKey = getSavedGeminiKey();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (customKey) headers['x-gemini-api-key'] = customKey;

  const response = await fetch('/api/builder-v2', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || `Falha no motor Builder V2 (HTTP ${response.status})`);
  }
  return data as T;
}

export async function runBuilderV2ImageAnalyze(params: {
  imageBase64: string;
  imageMimeType: string;
  prompt?: string;
  signal?: AbortSignal;
}): Promise<BuilderV2ImageAnalyzeResponse> {
  return postBuilderV2<BuilderV2ImageAnalyzeResponse>(
    {
      stage: 'analyze_image',
      imageBase64: params.imageBase64,
      imageMimeType: params.imageMimeType,
      prompt: params.prompt || '',
    },
    params.signal
  );
}

export async function runBuilderV2Briefing(params: {
  prompt: string;
  history: ChatMessage[];
  activeContract?: BuilderProjectContract | null;
  hasExistingCode: boolean;
  signal?: AbortSignal;
}): Promise<BuilderV2BriefingResponse> {
  return postBuilderV2<BuilderV2BriefingResponse>(
    {
      stage: 'briefing',
      prompt: params.prompt,
      history: params.history.slice(-8).map((m) => ({ sender: m.sender, text: m.text })),
      activeContract: params.activeContract || null,
      hasExistingCode: params.hasExistingCode,
    },
    params.signal
  );
}

export async function runBuilderV2Structure(params: {
  prompt: string;
  briefingPrompt?: string;
  existingContract?: BuilderProjectContract | null;
  isRefinement?: boolean;
  imageBase64?: string;
  imageMimeType?: string;
  imageAnalysisSummary?: string;
  signal?: AbortSignal;
}): Promise<BuilderV2StructureResponse> {
  return postBuilderV2<BuilderV2StructureResponse>(
    {
      stage: params.isRefinement ? 'refine_structure' : 'structure',
      prompt: params.prompt,
      briefingPrompt: params.briefingPrompt || '',
      existingContract: params.existingContract || null,
      imageBase64: params.imageBase64,
      imageMimeType: params.imageMimeType,
      imageAnalysisSummary: params.imageAnalysisSummary || '',
    },
    params.signal
  );
}

export async function runBuilderV2BuildPart(params: {
  contract: BuilderProjectContract;
  partIndex: number;
  existingFiles: ProjectFiles;
  attemptNumber?: number;
  userAdjustment?: string;
  imageBase64?: string;
  imageMimeType?: string;
  signal?: AbortSignal;
}): Promise<BuilderV2BuildPartResponse> {
  const raw = await postBuilderV2<Omit<BuilderV2BuildPartResponse, 'addedDependencies'>>(
    {
      stage: 'build_part',
      contract: params.contract,
      partIndex: params.partIndex,
      existingFiles: params.existingFiles,
      attemptNumber: params.attemptNumber || 1,
      userAdjustment: params.userAdjustment || '',
      imageBase64: params.imageBase64,
      imageMimeType: params.imageMimeType,
    },
    params.signal
  );

  const merged = { ...params.existingFiles, ...(raw.files || {}) };
  const { files: completeFiles, addedDeps } = ensureCompleteProjectScaffoldAndDeps(
    merged,
    params.contract
  );

  return {
    ...raw,
    files: completeFiles,
    addedDependencies: addedDeps,
  };
}

export async function runBuilderV2ScopeCheck(params: {
  prompt: string;
  contract: BuilderProjectContract;
  signal?: AbortSignal;
}): Promise<BuilderV2ScopeCheckResponse> {
  return postBuilderV2<BuilderV2ScopeCheckResponse>(
    {
      stage: 'scope_check',
      prompt: params.prompt,
      contract: params.contract,
    },
    params.signal
  );
}

export async function digestLongPromptInParts(
  prompt: string,
  onProgress?: (completedParts: number, totalParts: number) => void,
  signal?: AbortSignal
): Promise<{
  enrichedPrompt: string;
  totalChars: number;
  partsRead: number;
  digested: boolean;
}> {
  const fullText = String(prompt || '');
  if (fullText.length <= LONG_PROMPT_THRESHOLD) {
    return {
      enrichedPrompt: fullText,
      totalChars: fullText.length,
      partsRead: 1,
      digested: false,
    };
  }

  const parts = splitPromptIntoReadableParts(fullText);
  const totalParts = parts.length;
  const digests: PromptPartDigest[] = new Array(totalParts);
  let completed = 0;

  const batchSize = 3;
  for (let start = 0; start < totalParts; start += batchSize) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const batch = parts.slice(start, start + batchSize);
    await Promise.all(
      batch.map(async (chunkText, offset) => {
        const partIndex = start + offset;
        try {
          const res = await postBuilderV2<{
            summary?: string;
            requirements?: string[];
            screensOrModules?: string[];
            colorsOrStyle?: string;
          }>(
            {
              stage: 'digest_prompt_part',
              partIndex,
              totalParts,
              chunkText,
            },
            signal
          );
          digests[partIndex] = {
            partIndex,
            totalParts,
            charCount: chunkText.length,
            summary: res.summary || `Parte ${partIndex + 1}/${totalParts} lida integralmente`,
            requirements: Array.isArray(res.requirements) ? res.requirements : [],
            screensOrModules: Array.isArray(res.screensOrModules) ? res.screensOrModules : [],
            colorsOrStyle: res.colorsOrStyle || '',
          };
        } catch (err: any) {
          if (err?.name === 'AbortError' || signal?.aborted) {
            throw err;
          }
          const fallbackLines = chunkText
            .split(/\n+/)
            .map((l) => l.trim())
            .filter(Boolean)
            .slice(0, 12);
          digests[partIndex] = {
            partIndex,
            totalParts,
            charCount: chunkText.length,
            summary: `Parte ${partIndex + 1}/${totalParts} preservada integralmente (${chunkText.length} caracteres).`,
            requirements: fallbackLines,
          };
        } finally {
          completed += 1;
          onProgress?.(completed, totalParts);
        }
      })
    );
  }

  return {
    enrichedPrompt: buildStructuredPartAnnotatedPrompt(fullText, parts, digests),
    totalChars: fullText.length,
    partsRead: totalParts,
    digested: true,
  };
}

