import type { PlateFormat } from './types.js';

export interface PlateInterpretation {
  plate: string;
  format: PlateFormat;
  fixes: number;
}

export interface PlateMatch extends PlateInterpretation {
  windowStart: number;
  windowEnd: number;
}

const DIGIT_FIX: Record<string, string> = {
  O: '0',
  I: '1',
  L: '1',
  Z: '2',
  S: '5',
  B: '8',
  G: '6',
  A: '4',
  T: '7',
  Q: '0',
};
const LETTER_FIX: Record<string, string> = {
  '0': 'O',
  '1': 'I',
  '4': 'A',
  '5': 'S',
  '8': 'B',
  '6': 'G',
  '2': 'Z',
  '7': 'T',
  '3': 'B',
};

const MAX_FIXES = 2;

function fixLetter(ch: string): { value: string; fixed: boolean } {
  if (/[A-Z]/.test(ch)) return { value: ch, fixed: false };
  const mapped = LETTER_FIX[ch];
  return mapped ? { value: mapped, fixed: true } : { value: ch, fixed: true };
}

function fixDigit(ch: string): { value: string; fixed: boolean } {
  if (/[0-9]/.test(ch)) return { value: ch, fixed: false };
  const mapped = DIGIT_FIX[ch];
  return mapped ? { value: mapped, fixed: true } : { value: ch, fixed: true };
}

export function normalizeOcrText(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[\s.\-_/\\|]+/g, '')
    .replace(/[^A-Z0-9]/g, '');
}

interface ScoredAttempt {
  plate: string;
  format: PlateFormat;
  fixes: number;
}

function buildMercosul(token: string): ScoredAttempt | null {
  const l0 = fixLetter(token[0] as string);
  const l1 = fixLetter(token[1] as string);
  const l2 = fixLetter(token[2] as string);
  const d0 = fixDigit(token[3] as string);
  const l3 = fixLetter(token[4] as string);
  const d1 = fixDigit(token[5] as string);
  const d2 = fixDigit(token[6] as string);
  const plate = `${l0.value}${l1.value}${l2.value}${d0.value}${l3.value}${d1.value}${d2.value}`;
  if (!/^[A-Z]{3}[0-9][A-Z][0-9]{2}$/.test(plate)) return null;
  return {
    plate,
    format: 'mercosul',
    fixes: [l0, l1, l2, d0, l3, d1, d2].filter((p) => p.fixed).length,
  };
}

function buildAntiga(token: string): ScoredAttempt | null {
  const l0 = fixLetter(token[0] as string);
  const l1 = fixLetter(token[1] as string);
  const l2 = fixLetter(token[2] as string);
  const d0 = fixDigit(token[3] as string);
  const d1 = fixDigit(token[4] as string);
  const d2 = fixDigit(token[5] as string);
  const d3 = fixDigit(token[6] as string);
  const plate = `${l0.value}${l1.value}${l2.value}${d0.value}${d1.value}${d2.value}${d3.value}`;
  if (!/^[A-Z]{3}[0-9]{4}$/.test(plate)) return null;
  return {
    plate,
    format: 'antiga',
    fixes: [l0, l1, l2, d0, d1, d2, d3].filter((p) => p.fixed).length,
  };
}

function buildCodigo(token: string): ScoredAttempt | null {
  const l0 = fixLetter(token[0] as string);
  const l1 = fixLetter(token[1] as string);
  const d0 = fixDigit(token[2] as string);
  const d1 = fixDigit(token[3] as string);
  const d2 = fixDigit(token[4] as string);
  const d3 = fixDigit(token[5] as string);
  const d4 = fixDigit(token[6] as string);
  const d5 = fixDigit(token[7] as string);
  const plate = `${l0.value}${l1.value}${d0.value}${d1.value}${d2.value}${d3.value}${d4.value}${d5.value}`;
  if (!/^[A-Z]{2}[0-9]{6}$/.test(plate)) return null;
  return {
    plate,
    format: 'codigo',
    fixes: [l0, l1, d0, d1, d2, d3, d4, d5].filter((p) => p.fixed).length,
  };
}

const FORMAT_RANK: Record<PlateFormat, number> = { antiga: 0, mercosul: 1, codigo: 2 };

function pickBetter<T extends ScoredAttempt>(
  current: T | null,
  attempt: T,
  preferFormat?: PlateFormat,
): T {
  if (!current) return attempt;
  // Quando o chamador indica o formato (ex.: placa Mercosul identificada pela faixa
  // azul), preferimos esse formato mesmo que a alternativa precise de menos correções —
  // desempata o caso clássico em que o OCR troca a letra da 5ª casa por um dígito.
  if (preferFormat && attempt.format !== current.format) {
    const attemptPreferred = attempt.format === preferFormat;
    const currentPreferred = current.format === preferFormat;
    if (attemptPreferred !== currentPreferred) {
      return attemptPreferred ? attempt : current;
    }
  }
  if (attempt.fixes < current.fixes) return attempt;
  if (
    attempt.fixes === current.fixes &&
    FORMAT_RANK[attempt.format] < FORMAT_RANK[current.format]
  ) {
    return attempt;
  }
  return current;
}

interface TokenMatch extends ScoredAttempt {
  windowStart: number;
  windowEnd: number;
}

function interpretToken(token: string, preferFormat?: PlateFormat): TokenMatch | null {
  let best: TokenMatch | null = null;
  for (let start = 0; start <= token.length - 7; start++) {
    const attempts: TokenMatch[] = [];
    const token7 = token.slice(start, start + 7);
    for (const built of [buildAntiga(token7), buildMercosul(token7)]) {
      if (built) attempts.push({ ...built, windowStart: start, windowEnd: start + 7 });
    }
    if (start <= token.length - 8) {
      const built = buildCodigo(token.slice(start, start + 8));
      if (built) attempts.push({ ...built, windowStart: start, windowEnd: start + 8 });
    }
    for (const attempt of attempts.filter((a) => a.fixes <= MAX_FIXES)) {
      best = pickBetter(best, attempt, preferFormat);
    }
    if (best && best.fixes === 0 && (!preferFormat || best.format === preferFormat)) break;
  }
  return best;
}

export function findPlateMatch(raw: string, preferFormat?: PlateFormat): PlateMatch | null {
  // 1) palavras separadas: evita que a remoção de espaços cole trechos ("preto"+"VB518313")
  //    e fabrica uma placa falsa a partir da fronteira entre palavras.
  const tokens = raw
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((t) => t.length > 0);
  let offset = 0;
  let best: { match: TokenMatch; offset: number } | null = null;
  for (const token of tokens) {
    const tokenOffset = offset;
    offset += token.length;
    if (token.length < 7) continue;
    const match = interpretToken(token, preferFormat);
    if (match) {
      const candidate = { match, offset: tokenOffset };
      if (!best || pickBetter(best.match, match, preferFormat) === match) best = candidate;
      if (best.match.fixes === 0 && (!preferFormat || best.match.format === preferFormat)) break;
    }
  }
  if (best) {
    return {
      plate: best.match.plate,
      format: best.match.format,
      fixes: best.match.fixes,
      windowStart: best.offset + best.match.windowStart,
      windowEnd: best.offset + best.match.windowEnd,
    };
  }

  // 2) fallback: janela deslizante sobre o texto normalizado (OCR grudado, sem espaços)
  const clean = normalizeOcrText(raw);
  if (clean.length < 7) return null;
  const match = interpretToken(clean, preferFormat);
  if (!match) return null;
  return {
    plate: match.plate,
    format: match.format,
    fixes: match.fixes,
    windowStart: match.windowStart,
    windowEnd: match.windowEnd,
  };
}

export function interpretPlateFromText(raw: string): PlateInterpretation | null {
  const match = findPlateMatch(raw);
  if (!match) return null;
  return { plate: match.plate, format: match.format, fixes: match.fixes };
}
