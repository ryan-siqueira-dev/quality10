import { createWorker, type Worker } from 'tesseract.js';
import { interpretPlateFromText } from '../plate-interpret.js';
import { preprocessCandidates } from './preprocess.js';
import type { PlateFormat } from '../types.js';

export interface OcrCandidateResult {
  text: string;
  confidence: number;
  label: string;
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
      try {
        const { data } = await worker.recognize(candidate.buffer);
        text = data.text ?? '';
        confidence = (data.confidence ?? 0) / 100;
      } catch {
        continue;
      }
      results.push({ text, confidence, label: candidate.label });
      if (text.trim().length > 0 && text.trim().length > bestRaw.trim().length) {
        bestRaw = text;
      }
      const interpreted = interpretPlateFromText(text);
      if (interpreted) {
        const score = confidence * (interpreted.format === 'mercosul' ? 1 : 0.98);
        if (!best || score > best.confidence) {
          best = { plate: interpreted.plate, format: interpreted.format, confidence: score };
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
