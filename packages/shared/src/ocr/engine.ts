import { createWorker, PSM, type Worker } from 'tesseract.js';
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
  /** Chassi completo (17 caracteres) com dígito verificador válido. Só motores que leem chassi. */
  vin?: string | null;
  /** Últimos 8 caracteres do chassi, quando só eles são legíveis (adesivo do vidro). */
  vinSuffix?: string | null;
  vinConfidence?: number;
}

export interface OcrEngine {
  readonly name: string;
  recognize(image: Buffer): Promise<OcrResult>;
  terminate(): Promise<void>;
}

interface TesseractWordLike {
  text?: string;
  confidence?: number;
  symbols?: Array<{ confidence?: number }>;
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
            const wordConfidence = (word.confidence ?? 0) / 100;
            const symbolConfidences = (word.symbols ?? [])
              .map((symbol) => symbol.confidence)
              .filter((confidence): confidence is number => typeof confidence === 'number');
            const symbolConfidence =
              symbolConfidences.length > 0
                ? symbolConfidences.reduce((sum, confidence) => sum + confidence, 0) /
                  symbolConfidences.length /
                  100
                : 0;
            // O Tesseract pode reportar word/page confidence=0 embora os símbolos
            // individuais estejam confiantes (observado em placas inclinadas).
            words.push({
              text: word.text,
              confidence: wordConfidence > 0 ? wordConfidence : symbolConfidence,
            });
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
  // Sem correções (fixes=0), um crop limpo de placa antiga/mercósul não deve ser
  // penalizado por formato — o desconto de 2% só quebra o limite de aceite (0.75)
  // sem benefício real. Mantemos o formato como desempate apenas quando há fixes.
  const formatWeight = match.fixes === 0 ? 1 : match.format === 'mercosul' ? 1 : 0.98;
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
        // Cortes-ancla e regiões de placa são uma única linha/caractere;
        // PSM 7 evita que o Tesseract tente segmentá-las como página inteira.
        const isBluePlateCrop = candidate.label.startsWith('blueplate_');
        const isPlateCrop =
          isBluePlateCrop ||
          candidate.label.startsWith('anchor_') ||
          candidate.label.startsWith('plate_');
        await worker.setParameters({
          tessedit_pageseg_mode: isBluePlateCrop
            ? PSM.SINGLE_BLOCK
            : isPlateCrop
              ? PSM.SINGLE_LINE
              : PSM.AUTO,
        });
        const { data } = await worker.recognize(candidate.buffer, {}, { text: true, blocks: true });
        text = data.text ?? '';
        confidence = (data.confidence ?? 0) / 100;
        words = collectOcrWords(data.blocks);
      } catch {
        continue;
      }
      const candidateConfidence =
        confidence > 0 || words.length === 0
          ? confidence
          : words.reduce((sum, word) => sum + word.confidence, 0) / words.length;
      results.push({ text, confidence: candidateConfidence, label: candidate.label });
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

/**
 * Tenta o motor primário e, apenas se ele lançar erro (indisponível/rede/auth),
 * recorre ao motor de reserva. Um resultado sem placa do primário NÃO ativa o
 * reserva, para não trocar uma leitura honesta por ruído do motor mais fraco.
 */
export class FallbackOcrEngine implements OcrEngine {
  readonly name: string;

  constructor(
    private readonly primary: OcrEngine,
    private readonly fallback: OcrEngine,
  ) {
    this.name = `${primary.name}+${fallback.name}`;
  }

  async recognize(image: Buffer): Promise<OcrResult> {
    try {
      return await this.primary.recognize(image);
    } catch {
      return await this.fallback.recognize(image);
    }
  }

  async terminate(): Promise<void> {
    await Promise.all([this.primary.terminate(), this.fallback.terminate()]);
  }
}

export function makeOcrEngine(kind: 'tesseract' | 'mock' = 'tesseract'): OcrEngine {
  return kind === 'mock' ? new MockOcrEngine() : new TesseractOcrEngine();
}
