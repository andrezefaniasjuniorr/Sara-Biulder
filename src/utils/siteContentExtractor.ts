import type React from 'react';
import type { ProjectFiles } from '../types/builder';

export interface ExtractedSiteContext {
  title: string;
  summaryText: string;
  colorsHint: string;
}

function rgbToHex(rgb: string): string | null {
  const m = String(rgb || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!m) return null;
  const r = Number(m[1]);
  const g = Number(m[2]);
  const b = Number(m[3]);
  if ([r, g, b].some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return null;
  return (
    '#' +
    [r, g, b]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Lê o conteúdo visível do Preview (iframe) e dos ficheiros do projeto atual
 * para gerar PDF / Slides / Documento / Excel fiel ao que está na tela.
 */
export function extractCurrentSiteContent(
  iframeRef: React.RefObject<HTMLIFrameElement | null> | null,
  files: ProjectFiles,
  projectName: string
): ExtractedSiteContext {
  const chunks: string[] = [];
  let detectedTitle = projectName || 'Projeto Estúdio SARA';
  const detectedColors = new Set<string>();

  try {
    const doc = iframeRef?.current?.contentDocument;
    if (doc && doc.body) {
      const docTitle = (doc.title || '').trim();
      if (docTitle) detectedTitle = docTitle;

      const win = iframeRef?.current?.contentWindow;
      if (win) {
        const bodyBg = rgbToHex(win.getComputedStyle(doc.body).backgroundColor);
        const bodyText = rgbToHex(win.getComputedStyle(doc.body).color);
        if (bodyBg) detectedColors.add(`fundo ${bodyBg}`);
        if (bodyText) detectedColors.add(`texto ${bodyText}`);

        const primaryBtn = doc.querySelector('button, a.btn, [class*="bg-"]');
        if (primaryBtn) {
          const btnBg = rgbToHex(win.getComputedStyle(primaryBtn).backgroundColor);
          if (btnBg && btnBg !== '#000000' && btnBg !== '#FFFFFF') {
            detectedColors.add(`destaque ${btnBg}`);
          }
        }
      }

      const headings = Array.from(doc.querySelectorAll('h1, h2, h3'))
        .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 20);
      if (headings.length > 0) {
        chunks.push(`SECÇÕES E TÍTULOS NO ECRÃ:\n- ${headings.join('\n- ')}`);
      }

      const tables = Array.from(doc.querySelectorAll('table')).slice(0, 4);
      tables.forEach((tbl, idx) => {
        const rows = Array.from(tbl.querySelectorAll('tr'))
          .slice(0, 12)
          .map((tr) =>
            Array.from(tr.querySelectorAll('th, td'))
              .map((cell) => (cell.textContent || '').replace(/\s+/g, ' ').trim())
              .join(' | ')
          )
          .filter(Boolean);
        if (rows.length > 0) {
          chunks.push(`TABELA ${idx + 1} VISÍVEL NO ECRÃ:\n${rows.join('\n')}`);
        }
      });

      const listItems = Array.from(doc.querySelectorAll('li, p'))
        .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
        .filter((t) => t.length >= 12 && t.length <= 420)
        .slice(0, 35);
      if (listItems.length > 0) {
        chunks.push(`TEXTOS E PONTOS VISÍVEIS NO SITE:\n${listItems.join('\n')}`);
      }

      const rawInnerText = (doc.body.innerText || '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (rawInnerText && chunks.length === 0) {
        chunks.push(`CONTEÚDO DO ECRÃ:\n${rawInnerText.slice(0, 8000)}`);
      }
    }
  } catch {
    // Fallback via ficheiros do projeto abaixo
  }

  // Enriquecer com código/conteúdo dos ficheiros do projeto caso o iframe esteja vazio ou curto
  const joinedLen = chunks.join('\n').length;
  if (joinedLen < 400 && files && Object.keys(files).length > 0) {
    const fileEntries = Object.entries(files).slice(0, 8);
    const codeSnippets = fileEntries.map(([path, content]) => {
      const cleaned = String(content || '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return `[${path}]: ${cleaned.slice(0, 1200)}`;
    });
    chunks.push(`ESTRUTURA E DADOS DO PROJETO (${projectName}):\n${codeSnippets.join('\n\n')}`);
  }

  return {
    title: detectedTitle,
    summaryText:
      chunks.join('\n\n').slice(0, 14000) ||
      `Projeto ativo: ${projectName}. Sem texto extraído no ecrã.`,
    colorsHint: Array.from(detectedColors).join(', '),
  };
}
