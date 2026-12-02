import { getSavedGeminiKey } from './saraAiService';
import {
  isSvgComplexEnough,
  registerResearchedSvg,
  sanitizeSvgNoSara,
} from './technicalSvgEngine';

export interface ResearchedDiagramResult {
  ok: boolean;
  researchedOnline: boolean;
  title: string;
  summary: string;
  svgCode: string;
  imageDataUrl?: string;
  sections: Array<{ heading: string; body: string; practicalExample?: string }>;
  formula?: string;
  simplifiedFormula?: string;
  simplifiedFormulaNote?: string;
  formulaLegend?: string[];
  exampleTitle?: string;
  exampleBody?: string;
  everydayExample?: string;
  quickQuestion?: string;
  sources: Array<{ title: string; uri: string }>;
  modelUsed?: string;
}

function stripUrls(text: unknown): string {
  return sanitizeSvgNoSara(String(text || ''))
    .replace(/https?:\/\/[^\s)>"']+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const inFlightRequests = new Map<string, Promise<ResearchedDiagramResult | null>>();

export async function researchRealDiagramOnline(params: {
  topic: string;
  prompt?: string;
  userIdentity?: unknown;
  signal?: AbortSignal;
}): Promise<ResearchedDiagramResult | null> {
  const cleanTopic = stripUrls(params.topic || params.prompt || '');
  if (!cleanTopic) return null;

  const dedupeKey = cleanTopic.toLowerCase();
  const existing = inFlightRequests.get(dedupeKey);
  if (existing) {
    return existing;
  }

  const run = (async (): Promise<ResearchedDiagramResult | null> => {
    try {
      const apiKey = getSavedGeminiKey();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey) {
        headers['x-gemini-api-key'] = apiKey;
      }

      const resp = await fetch('/api/diagram-research', {
        method: 'POST',
        headers,
        signal: params.signal,
        body: JSON.stringify({
          topic: cleanTopic,
          prompt: params.prompt || cleanTopic,
          userIdentity: params.userIdentity || null,
        }),
      });

      if (!resp.ok) {
        return null;
      }

      const json = (await resp.json()) as Partial<ResearchedDiagramResult>;
      const rawSvg = sanitizeSvgNoSara(String(json?.svgCode || ''));
      const validSvg = isSvgComplexEnough(rawSvg) ? rawSvg : '';
      const validImageDataUrl =
        typeof json?.imageDataUrl === 'string' && json.imageDataUrl.startsWith('data:image/')
          ? json.imageDataUrl
          : undefined;

      if (validSvg) {
        registerResearchedSvg(cleanTopic, validSvg);
        if (json?.title) {
          registerResearchedSvg(stripUrls(json.title), validSvg);
        }
      }

      return {
        ok: Boolean(validSvg || validImageDataUrl),
        researchedOnline: true,
        title: stripUrls(json?.title || cleanTopic) || cleanTopic,
        summary: stripUrls(json?.summary || ''),
        svgCode: validSvg,
        imageDataUrl: validImageDataUrl,
        sections: Array.isArray(json?.sections)
          ? json.sections
              .filter((s) => s && (s.heading || s.body))
              .slice(0, 5)
              .map((s) => ({
                heading: stripUrls(s.heading || ''),
                body: stripUrls(s.body || ''),
                practicalExample: s.practicalExample ? stripUrls(s.practicalExample) : undefined,
              }))
          : [],
        formula: json?.formula ? stripUrls(json.formula) : undefined,
        simplifiedFormula: json?.simplifiedFormula ? stripUrls(json.simplifiedFormula) : undefined,
        simplifiedFormulaNote: json?.simplifiedFormulaNote
          ? stripUrls(json.simplifiedFormulaNote)
          : undefined,
        formulaLegend: Array.isArray(json?.formulaLegend)
          ? json.formulaLegend.map((item) => stripUrls(item)).filter(Boolean)
          : undefined,
        exampleTitle: json?.exampleTitle ? stripUrls(json.exampleTitle) : undefined,
        exampleBody: json?.exampleBody ? stripUrls(json.exampleBody) : undefined,
        everydayExample: json?.everydayExample ? stripUrls(json.everydayExample) : undefined,
        quickQuestion: json?.quickQuestion ? stripUrls(json.quickQuestion) : undefined,
        sources: [],
        modelUsed: json?.modelUsed,
      };
    } catch {
      return null;
    } finally {
      inFlightRequests.delete(dedupeKey);
    }
  })();

  inFlightRequests.set(dedupeKey, run);
  return run;
}
