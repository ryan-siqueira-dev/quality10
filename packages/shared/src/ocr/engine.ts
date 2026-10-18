import { createWorker, type Worker } from 'tesseract.js';
import { findPlateMatch, normalizeOcrText, type PlateMatch } from '../plate-interpret.js';
import { preprocessCandidates } from './preprocess.js';
import type { PlateFormat } from '../types.js';

export interface OcrCandidateResult {
  text: string;
  confidence: number;
  label: string;
}

export interface OcrWord {
  text: string;
  confidence: number;
}

export interface OcrResult {
  plate: string | null;
  confidence: number;
  format: PlateFormat | null;
  rawText: string;
  candidates: OcrCandidateResult[];
  engine: string;
}

export interface OcrEngine {
  readonly name: string;
  recognize(image: Buffer): Promise<OcrResult>;
  terminate(): Promise<void>;
}

interface TesseractWordLike {
  text?: string;
  confidence?: number;
}

interface TesseractLineLike {
  words?: TesseractWordLike[] | null;
}

interface TesseractParagraphLike {
  lines?: TesseractLineLike[] | null;
}

interface TesseractBlockLike {
  paragraphs?: TesseractParagraphLike[] | null;
}

export function collectOcrWords(
  blocks: readonly TesseractBlockLike[] | null | undefined,
): OcrWord[] {
  const words: OcrWord[] = [];
  for (const block of blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        for (const word of line.words ?? []) {
          if (typeof word.text === 'string' && word.text.length > 0) {
            words.push({ text: word.text, confidence: (word.confidence ?? 0) / 100 });
          }
        }
      }
    }
  }
  return words;
}

export function wordsForWindow(match: PlateMatch, words: readonly OcrWord[]): OcrWord[] {
  const hits: OcrWord[] = [];
  let offset = 0;
  for (const word of words) {
    const length = normalizeOcrText(word.text).length;
    const start = offset;
    const end = offset + length;
    offset = end;
    if (length > 0 && end > match.windowStart && start < match.windowEnd) {
      hits.push(word);
    }
  }
  return hits;
}

export function scorePlateMatch(
  match: PlateMatch,
  words: readonly OcrWord[],
  fallbackConfidence: number,
): number {
  const overlapping = wordsForWindow(match, words);
  const base =
    overlapping.length > 0
      ? overlapping.reduce((sum, word) => sum + word.confidence, 0) / overlapping.length
      : fallbackConfidence;
  const formatWeight = match.format === 'mercosul' ? 1 : 0.98;
  const penalty = 1 - 0.1 * match.fixes;
  const score = base * formatWeight * penalty;
  return Math.max(0, Math.min(1, score));
}

const WHITELIST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export class TesseractOcrEngine implements OcrEngine {
  readonly name = 'tesseract.js';
  private workerPromise: Promise<Worker> | null = null;

  private getWorker(): Promise<Worker> {
    if (!this.workerPromise) {
      this.workerPromise = (async () => {
        const worker = await createWorker('eng');
        await worker.setParameters({ tessedit_char_whitelist: WHITELIST });
        return worker;
      })();
    }
    return this.workerPromise;
  }

  async recognize(image: Buffer): Promise<OcrResult> {
    const worker = await this.getWorker();
    const candidates = await preprocessCandidates(image);
    const results: OcrCandidateResult[] = [];
    let best: { plate: string; format: PlateFormat; confidence: number } | null = null;
    let bestRaw = '';

    for (const candidate of candidates) {
      let text = '';
      let confidence = 0;
      let words: OcrWord[] = [];
      try {
        const { data } = await worker.recognize(candidate.buffer, {}, { text: true, blocks: true });
        text = data.text ?? '';
        confidence = (data.confidence ?? 0) / 100;
        words = collectOcrWords(data.blocks);
      } catch {
        continue;
      }
      results.push({ text, confidence, label: candidate.label });
      if (text.trim().length > 0 && text.trim().length > bestRaw.trim().length) {
        bestRaw = text;
      }
      const match = findPlateMatch(text);
      if (match) {
        const score = scorePlateMatch(match, words, confidence);
        if (!best || score > best.confidence) {
          best = { plate: match.plate, format: match.format, confidence: score };
        }
      }
    }

    if (!best) {
      return {
        plate: null,
        confidence: 0,
        format: null,
        rawText: bestRaw,
        candidates: results,
        engine: this.name,
      };
    }

    return {
      plate: best.plate,
      confidence: Math.round(best.confidence * 100) / 100,
      format: best.format,
      rawText: bestRaw,
      candidates: results,
      engine: this.name,
    };
  }

  async terminate(): Promise<void> {
    if (this.workerPromise) {
      const worker = await this.workerPromise;
      await worker.terminate();
      this.workerPromise = null;
    }
  }
}

export class MockOcrEngine implements OcrEngine {
  readonly name = 'mock';
  constructor(
    private readonly handler: (image: Buffer) => Promise<OcrResult> | OcrResult = () => ({
      plate: null,
      confidence: 0,
      format: null,
      rawText: '',
      candidates: [],
      engine: 'mock',
    }),
  ) {}

  recognize(image: Buffer): Promise<OcrResult> {
    return Promise.resolve(this.handler(image));
  }

  terminate(): Promise<void> {
    return Promise.resolve();
  }
}

export function makeOcrEngine(kind: 'tesseract' | 'mock' = 'tesseract'): OcrEngine {
  return kind === 'mock' ? new MockOcrEngine() : new TesseractOcrEngine();
}
