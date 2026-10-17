import type { PlateFormat } from './types.js';

export interface PlateInterpretation {
  plate: string;
  format: PlateFormat;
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

export function interpretPlateFromText(raw: string): PlateInterpretation | null {
  const clean = normalizeOcrText(raw);
  if (clean.length < 7) return null;

  let best: ScoredAttempt | null = null;
  for (let start = 0; start <= clean.length - 7; start++) {
    const token = clean.slice(start, start + 7);
    const attempts = [buildAntiga(token), buildMercosul(token)].filter(
      (a): a is ScoredAttempt => a !== null && a.fixes <= MAX_FIXES,
    );
    for (const attempt of attempts) {
      if (
        !best ||
        attempt.fixes < best.fixes ||
        (attempt.fixes === best.fixes && attempt.format === 'antiga' && best.format !== 'antiga')
      ) {
        best = attempt;
      }
    }
    if (best && best.fixes === 0) break;
  }

  if (!best) return null;
  return { plate: best.plate, format: best.format };
}
