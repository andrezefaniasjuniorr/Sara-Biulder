/**
 * Prepara texto em português para fala natural no Sherpa TTS (Piper/VITS), RHVoice e Edge TTS:
 * - Limpa markdown, emojis, links e símbolos residuais
 * - Expande abreviações, unidades, siglas e números (inteiros, decimais, horas, percentagens)
 * - Garante pontuação de respiração (vírgulas/ponto final)
 * - Parte frases longas em trechos curtos naturais (nunca parágrafos inteiros de uma só vez)
 */

const UNITS = [
  '',
  'um',
  'dois',
  'três',
  'quatro',
  'cinco',
  'seis',
  'sete',
  'oito',
  'nove',
];
const TEENS = [
  'dez',
  'onze',
  'doze',
  'treze',
  'catorze',
  'quinze',
  'dezasseis',
  'dezassete',
  'dezoito',
  'dezanove',
];
const TENS = [
  '',
  '',
  'vinte',
  'trinta',
  'quarenta',
  'cinquenta',
  'sessenta',
  'setenta',
  'oitenta',
  'noventa',
];
const HUNDREDS = [
  '',
  'cento',
  'duzentos',
  'trezentos',
  'quatrocentos',
  'quinhentos',
  'seiscentos',
  'setecentos',
  'oitocentos',
  'novecentos',
];

function under1000ToWords(n: number): string {
  if (n === 0) return '';
  if (n === 100) return 'cem';
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (h > 0) parts.push(HUNDREDS[h]);
  if (rem > 0) {
    if (rem < 10) parts.push(UNITS[rem]);
    else if (rem < 20) parts.push(TEENS[rem - 10]);
    else {
      const t = Math.floor(rem / 10);
      const u = rem % 10;
      parts.push(u > 0 ? `${TENS[t]} e ${UNITS[u]}` : TENS[t]);
    }
  }
  return parts.join(' e ');
}

export function integerToPortugueseWords(rawNum: number): string {
  if (!Number.isFinite(rawNum)) return '';
  const n = Math.trunc(rawNum);
  if (n < 0) return `menos ${integerToPortugueseWords(-n)}`;
  if (n === 0) return 'zero';
  if (n >= 1_000_000) return String(n); // evita frases absurdamente longas em códigos/IDs

  const thousands = Math.floor(n / 1000);
  const rest = n % 1000;
  const parts: string[] = [];

  if (thousands > 0) {
    if (thousands === 1) parts.push('mil');
    else parts.push(`${under1000ToWords(thousands)} mil`);
  }
  if (rest > 0) {
    const restWords = under1000ToWords(rest);
    if (thousands > 0 && (rest < 100 || rest % 100 === 0)) {
      parts.push(`e ${restWords}`);
    } else {
      parts.push(restWords);
    }
  }
  return parts.join(' ');
}

function expandNumbersAndTimesPt(text: string): string {
  let s = text;

  // Horas: 14:30 -> catorze horas e trinta minutos | 09:00 -> nove horas
  s = s.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g, (_m, hh, mm) => {
    const h = Number(hh);
    const m = Number(mm);
    const hWord =
      h === 1 ? 'uma hora' : h === 2 ? 'duas horas' : `${integerToPortugueseWords(h)} horas`;
    if (m === 0) return hWord;
    const mWord = m === 1 ? 'um minuto' : `${integerToPortugueseWords(m)} minutos`;
    return `${hWord} e ${mWord}`;
  });

  // Percentagens decimais ou inteiras: 12,5% / 20%
  s = s.replace(/\b(\d{1,3})([.,](\d{1,2}))?\s*%/g, (_m, intPart, _decAll, decPart) => {
    const iWord = integerToPortugueseWords(Number(intPart));
    if (decPart) {
      const dDigits = decPart
        .split('')
        .map((d: string) => integerToPortugueseWords(Number(d)))
        .join(' ');
      return `${iWord} vírgula ${dDigits} por cento`;
    }
    return `${iWord} por cento`;
  });

  // Valores monetários com MZN/MT/USD/EUR
  s = s.replace(/\b(\d{1,6})([.,](\d{1,2}))?\s*(MZN|MT)\b/gi, (_m, intP, _dAll, decP) => {
    const v = Number(intP);
    const unit = v === 1 ? 'metical' : 'meticais';
    const base = `${integerToPortugueseWords(v)} ${unit}`;
    return decP && Number(decP) > 0
      ? `${base} e ${integerToPortugueseWords(Number(decP))} centavos`
      : base;
  });
  s = s.replace(/\b(\d{1,6})([.,](\d{1,2}))?\s*USD\b/gi, (_m, intP, _dAll, decP) => {
    const v = Number(intP);
    const unit = v === 1 ? 'dólar' : 'dólares';
    const base = `${integerToPortugueseWords(v)} ${unit}`;
    return decP && Number(decP) > 0
      ? `${base} e ${integerToPortugueseWords(Number(decP))} cêntimos`
      : base;
  });
  s = s.replace(/\b(\d{1,6})([.,](\d{1,2}))?\s*(EUR|€)\b/gi, (_m, intP, _dAll, decP) => {
    const v = Number(intP);
    const unit = v === 1 ? 'euro' : 'euros';
    const base = `${integerToPortugueseWords(v)} ${unit}`;
    return decP && Number(decP) > 0
      ? `${base} e ${integerToPortugueseWords(Number(decP))} cêntimos`
      : base;
  });

  // Números inteiros ou decimais com unidade comum: 20km, 3,14kg, 10min, 36,5°C
  s = s.replace(
    /(?<![\d.])(\d{1,5})(?:[.,](\d{1,3}))?\s*(km|kg|cm|mm|mg|ml|min|seg|ms|gb|mb|kb|°c|ºc)\b/gi,
    (_m, intP, decP, unitRaw) => {
      const n = Number(intP);
      const u = unitRaw.toLowerCase();
      const hasDec = Boolean(decP);
      const plural = hasDec || n !== 1;
      const map: Record<string, string> = {
        km: plural ? 'quilómetros' : 'quilómetro',
        kg: plural ? 'quilogramas' : 'quilograma',
        cm: plural ? 'centímetros' : 'centímetro',
        mm: plural ? 'milímetros' : 'milímetro',
        mg: plural ? 'miligramas' : 'miligrama',
        ml: plural ? 'mililitros' : 'mililitro',
        min: plural ? 'minutos' : 'minuto',
        seg: plural ? 'segundos' : 'segundo',
        ms: plural ? 'milissegundos' : 'milissegundo',
        gb: plural ? 'gigabytes' : 'gigabyte',
        mb: plural ? 'megabytes' : 'megabyte',
        kb: plural ? 'quilobytes' : 'quilobyte',
        '°c': plural ? 'graus célsius' : 'grau célsius',
        'ºc': plural ? 'graus célsius' : 'grau célsius',
      };
      const iWord = integerToPortugueseWords(n);
      const numWords = decP
        ? `${iWord} vírgula ${
            decP.length === 1 || decP.startsWith('0')
              ? decP
                  .split('')
                  .map((d: string) => integerToPortugueseWords(Number(d)))
                  .join(' ')
              : integerToPortugueseWords(Number(decP))
          }`
        : iWord;
      return `${numWords} ${map[u] || u}`;
    }
  );

  // Números decimais: 3,14 ou 2.5 (sem tocar em versões longas ou IPs)
  s = s.replace(/(?<![\d.])(\d{1,5})[.,](\d{1,3})(?![\d.])/g, (_m, intP, decP) => {
    const iWord = integerToPortugueseWords(Number(intP));
    const dWord =
      decP.length === 1 || decP.startsWith('0')
        ? decP
            .split('')
            .map((d: string) => integerToPortugueseWords(Number(d)))
            .join(' ')
        : integerToPortugueseWords(Number(decP));
    return `${iWord} vírgula ${dWord}`;
  });

  // Anos e inteiros até 999.999 isolados
  s = s.replace(/(?<![\w/.-])(\d{1,6})(?![\w/.-])/g, (_m, numStr) => {
    const n = Number(numStr);
    if (!Number.isFinite(n) || n > 999_999) return numStr;
    return integerToPortugueseWords(n);
  });

  return s;
}

const ABBREVIATION_RULES: Array<[RegExp, string]> = [
  [/\bDr\.\s*/gi, 'doutor '],
  [/\bDra\.\s*/gi, 'doutora '],
  [/\bSr\.\s*/gi, 'senhor '],
  [/\bSra\.\s*/gi, 'senhora '],
  [/\bProf\.\s*/gi, 'professor '],
  [/\bProfa\.\s*/gi, 'professora '],
  [/\bEng\.\s*/gi, 'engenheiro '],
  [/\bp\.\s*ex\./gi, 'por exemplo'],
  [/\bEx\.\s*/gi, 'por exemplo, '],
  [/\bObs\.\s*/gi, 'observação, '],
  [/\betc\./gi, 'etcétera'],
  [/\bn\.?\s*[º°]/gi, 'número '],
  [/\bp[aá]gs?\./gi, 'páginas'],
  [/\bvs\./gi, 'versus'],
  [/\baprox\./gi, 'aproximadamente'],
  [/\bmáx\./gi, 'máximo'],
  [/\bmín\./gi, 'mínimo'],
  [/\bseg\./gi, 'segundos'],
  [/\bmin\./gi, 'minutos'],
];

const ACRONYM_RULES: Array<[RegExp, string]> = [
  [/\bIA\b/g, 'inteligência artificial'],
  [/\bTTS\b/g, 'síntese de voz'],
  [/\bPDF\b/g, 'pê dê éfe'],
  [/\bGPS\b/g, 'gê pê ésse'],
  [/\bUSB\b/g, 'u ésse bê'],
  [/\bWi-?Fi\b/gi, 'uai fai'],
  [/\bSMS\b/g, 'ésse ême ésse'],
  [/\bURL\b/g, 'endereço'],
  [/\bHTML\b/g, 'agá tê ême éle'],
  [/\bCSS\b/g, 'cê ésse ésse'],
  [/\bPC\b/g, 'computador'],
  [/\bTV\b/g, 'televisão'],
  [/\bOK\b/gi, 'okay'],
  [/\bMZN\b/g, 'meticais'],
];

/**
 * Converte texto já filtrado para português falado suave e fluido.
 * Preserva vírgulas/pontos de respiração e nunca gera símbolos estranhos para o sintetizador.
 */
export function prepareSpeechTextNaturalPt(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';

  let s = rawText
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/gu, '')
    .replace(/[*_~#^`\\|•▪▸►◆◇✓✔✗✘★☆➤➔→←↑↓]/g, ' ');

  for (const [re, rep] of ABBREVIATION_RULES) {
    s = s.replace(re, rep);
  }
  s = expandNumbersAndTimesPt(s);
  for (const [re, rep] of ACRONYM_RULES) {
    s = s.replace(re, rep);
  }

  // Normaliza pontuação de respiração (pausa curta com vírgula, longa com ponto)
  s = s
    .replace(/[;:]\s*/g, ', ')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/[()[\]{}]/g, ', ')
    .replace(/,{2,}/g, ',')
    .replace(/,\s*\./g, '.')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:!?])([^\s])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .replace(/^[,.\s]+/, '')
    .trim();

  if (s && !/[.!?]$/.test(s)) {
    s = `${s}.`;
  }
  return s;
}

/**
 * Parte texto preparado em frases curtas naturais (<= maxLen) para síntese imediata
 * sem pausas longas nem parágrafos inteiros enviados de uma vez.
 */
export function splitIntoShortNaturalPhrases(rawText: string, maxLen = 128): string[] {
  const prepared = prepareSpeechTextNaturalPt(rawText);
  if (!prepared) return [];
  if (prepared.length <= maxLen) return [prepared];

  const baseSentences = prepared
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const out: string[] = [];

  for (const sent of baseSentences) {
    if (sent.length <= maxLen) {
      out.push(sent);
      continue;
    }

    // Parte frase longa em vírgulas primeiro
    const clauses = sent
      .split(/(?<=,)\s+/)
      .map((c) => c.trim())
      .filter(Boolean);

    let buf = '';
    const flush = () => {
      const clean = buf.replace(/,\s*$/, '').trim();
      if (clean) {
        out.push(/[.!?]$/.test(clean) ? clean : `${clean}.`);
      }
      buf = '';
    };

    for (const c of clauses) {
      if (c.length > maxLen) {
        if (buf) flush();
        // Divide em conectivos naturais (" e ", " mas ", " porque ", " que ", " para ")
        const tokens = c.split(/(\s+(?:e|mas|porque|porém|que|para|quando|onde)\s+)/i);
        let sub = '';
        for (const tk of tokens) {
          if ((sub + tk).trim().length > maxLen && sub.trim()) {
            const done = sub.replace(/,\s*$/, '').trim();
            out.push(/[.!?]$/.test(done) ? done : `${done},`);
            sub = tk.trimStart();
          } else {
            sub += tk;
          }
        }
        const tail = sub.trim();
        if (tail) {
          if (tail.length > maxLen) {
            const words = tail.split(/\s+/);
            let wb = '';
            for (const w of words) {
              if ((wb + ' ' + w).trim().length > maxLen && wb) {
                out.push(`${wb.trim()},`);
                wb = w;
              } else {
                wb = wb ? `${wb} ${w}` : w;
              }
            }
            if (wb) out.push(/[.!?]$/.test(wb) ? wb : `${wb}.`);
          } else {
            out.push(/[.!?]$/.test(tail) ? tail : `${tail}.`);
          }
        }
        continue;
      }

      if ((buf + ' ' + c).trim().length > maxLen && buf) {
        flush();
      }
      buf = buf ? `${buf} ${c}` : c;
    }
    if (buf) flush();
  }

  return out.filter((p) => p.replace(/[^a-zA-ZÀ-ú0-9]/g, '').length > 0);
}
