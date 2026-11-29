export const LONG_PROMPT_THRESHOLD = 12000;
export const DEFAULT_PROMPT_PART_SIZE = 10000;

export interface PromptPartDigest {
  partIndex: number;
  totalParts: number;
  charCount: number;
  summary: string;
  requirements: string[];
  screensOrModules?: string[];
  colorsOrStyle?: string;
}

export function formatDotThousands(value: number): string {
  const safe = Math.max(0, Math.floor(Number(value) || 0));
  return String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Divide prompts extensos (20k, 50k, 100k+ caracteres) em partes legíveis respeitando
 * quebras de parágrafo/linha sem perder um único caractere do início ao fim.
 */
export function splitPromptIntoReadableParts(
  prompt: string,
  maxChunkChars: number = DEFAULT_PROMPT_PART_SIZE
): string[] {
  const text = String(prompt || '');
  if (!text) return [];
  if (text.length <= maxChunkChars) return [text];

  const parts: string[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const remaining = text.length - cursor;
    if (remaining <= maxChunkChars) {
      parts.push(text.slice(cursor));
      break;
    }

    const windowEnd = cursor + maxChunkChars;
    const minBreak = cursor + Math.floor(maxChunkChars * 0.55);

    let splitAt = text.lastIndexOf('\n\n', windowEnd);
    if (splitAt < minBreak) splitAt = text.lastIndexOf('\n', windowEnd);
    if (splitAt < minBreak) splitAt = text.lastIndexOf('. ', windowEnd);
    if (splitAt < minBreak) splitAt = text.lastIndexOf(' ', windowEnd);
    if (splitAt < minBreak) splitAt = windowEnd;
    else splitAt += 1;

    parts.push(text.slice(cursor, splitAt));
    cursor = splitAt;
  }

  return parts;
}

/**
 * Consolida o mapa completo de requisitos extraído de todas as partes (início, meio e fim)
 * juntamente com o texto integral organizado por partes para que a IA leia 100% do pedido.
 */
export function buildStructuredPartAnnotatedPrompt(
  originalPrompt: string,
  parts: string[],
  digests: PromptPartDigest[]
): string {
  if (parts.length <= 1) return originalPrompt;

  const mapLines = digests
    .sort((a, b) => a.partIndex - b.partIndex)
    .map((d) => {
      const reqs =
        d.requirements.length > 0
          ? d.requirements.map((r) => `  • ${r}`).join('\n')
          : `  • ${d.summary}`;
      const modulesLine =
        d.screensOrModules && d.screensOrModules.length > 0
          ? `\n  Módulos/Ecrãs: ${d.screensOrModules.join(', ')}`
          : '';
      const styleLine = d.colorsOrStyle ? `\n  Estilo/Cores: ${d.colorsOrStyle}` : '';
      return `[PARTE ${d.partIndex + 1}/${d.totalParts} — ${formatDotThousands(d.charCount)} chars]: ${d.summary}\n${reqs}${modulesLine}${styleLine}`;
    })
    .join('\n\n');

  const annotatedOriginal = parts
    .map((chunk, idx) => `--- [INÍCIO PARTE ${idx + 1}/${parts.length}] ---\n${chunk}\n--- [FIM PARTE ${idx + 1}/${parts.length}] ---`)
    .join('\n\n');

  return `LEITURA INTEGRAL DE PROMPT LONGO (${formatDotThousands(originalPrompt.length)} caracteres divididos em ${parts.length} partes — LIDO 100% DO INÍCIO AO FIM):
REGRA CRÍTICA: Tens de cumprir TODOS os requisitos de TODAS as ${parts.length} partes (início, meio e fim), sem resumir nem ignorar o final.

=== MAPA CONSOLIDADO DE TODAS AS PARTES (PARTES 1 A ${parts.length}) ===
${mapLines}

=== TEXTO INTEGRAL DO UTILIZADOR (TODAS AS ${parts.length} PARTES) ===
${annotatedOriginal}`;
}
