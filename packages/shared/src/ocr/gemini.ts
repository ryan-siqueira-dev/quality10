import { findPlateMatch } from '../plate-interpret.js';
import { parsePlate } from '../plate.js';
import type { PlateFormat } from '../types.js';
import type { OcrEngine, OcrResult } from './engine.js';

export interface GeminiOcrOptions {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface GeminiPlateReading {
  plate: string | null;
  confidence: number;
}

const DEFAULT_MODEL = 'gemini-2.5-flash';
const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com';
const DEFAULT_TIMEOUT_MS = 30_000;

// O modelo recebe a foto inteira e localiza a placa sozinho (sem recorte prévio).
// Pedimos JSON para a leitura ser determinística (temperature 0) e fácil de validar.
const GEMINI_PROMPT = [
  'You read Brazilian vehicle license plates from photos.',
  'Find the vehicle license plate in this image.',
  'Brazilian plates are either Mercosul format (3 letters, 1 digit, 1 letter, 2 digits, e.g. ABC1D23)',
  'or old format (3 letters, 4 digits, e.g. ABC1234).',
  'Return only JSON: {"plate": <plate with no separators, uppercase letters/digits>, "confidence": <integer 0-100>}.',
  'If the plate is clearly legible, confidence must be 90-100.',
  'If no plate is visible or you cannot read it reliably, return {"plate": null, "confidence": 0}.',
].join(' ');

/** Detecta o MIME da imagem pelos bytes mágicos; WhatsApp envia majoritariamente JPEG. */
export function detectImageMime(buffer: Buffer): string {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'image/webp';
  }
  return 'image/jpeg';
}

/**
 * Valida a placa devolvida pelo modelo. Tentativa estrita primeiro (formato exato),
 * depois a interpretação tolerante (até 2 correções de caracteres) usada pelo Tesseract.
 */
export function resolvePlate(raw: string): { plate: string; format: PlateFormat } | null {
  const strict = parsePlate(raw);
  if (strict) return strict;
  const match = findPlateMatch(raw);
  return match ? { plate: match.plate, format: match.format } : null;
}

/** Extrai o texto concatenado das partes da resposta do Gemini, sem depender do formato exato. */
export function extractGeminiText(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null) return '';
  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return '';
  const first = candidates[0] as { content?: { parts?: unknown } };
  const parts = first?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((part) => {
      const text = (part as { text?: unknown }).text;
      return typeof text === 'string' ? text : '';
    })
    .join('');
}

/**
 * Interpreta o JSON devolvido pelo modelo. Parsing defensivo (sem zod) porque a saída
 * de um LLM pode vir com cercas de markdown ou campos ausentes/fora de tipo.
 */
export function parseModelJson(text: string): GeminiPlateReading {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return { plate: null, confidence: 0 };
  }
  if (typeof parsed !== 'object' || parsed === null) return { plate: null, confidence: 0 };
  const record = parsed as { plate?: unknown; confidence?: unknown };
  const plate =
    typeof record.plate === 'string' && record.plate.trim().length > 0 ? record.plate : null;
  const rawConfidence =
    typeof record.confidence === 'number'
      ? record.confidence
      : typeof record.confidence === 'string'
        ? Number(record.confidence)
        : 0;
  const confidence = Number.isFinite(rawConfidence) ? rawConfidence : 0;
  return { plate, confidence };
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export class GeminiOcrEngine implements OcrEngine {
  readonly name = 'gemini';

  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GeminiOcrOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? DEFAULT_MODEL;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async recognize(image: Buffer): Promise<OcrResult> {
    const mimeType = detectImageMime(image);
    const body = {
      contents: [
        {
          role: 'user',
          parts: [
            { text: GEMINI_PROMPT },
            { inlineData: { mimeType, data: image.toString('base64') } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
      },
    };

    const url = `${this.baseUrl}/v1beta/models/${this.model}:generateContent`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`gemini_http_${response.status}`);
      }
      const payload: unknown = await response.json();
      const rawText = extractGeminiText(payload);
      return this.toOcrResult(rawText, parseModelJson(rawText));
    } finally {
      clearTimeout(timer);
    }
  }

  private toOcrResult(rawText: string, reading: GeminiPlateReading): OcrResult {
    const resolved = reading.plate ? resolvePlate(reading.plate) : null;
    if (!resolved) {
      return {
        plate: null,
        confidence: 0,
        format: null,
        rawText,
        candidates: [],
        engine: this.name,
      };
    }
    return {
      plate: resolved.plate,
      confidence: Math.round(clamp01(reading.confidence / 100) * 100) / 100,
      format: resolved.format,
      rawText,
      candidates: [],
      engine: this.name,
    };
  }

  terminate(): Promise<void> {
    return Promise.resolve();
  }
}
