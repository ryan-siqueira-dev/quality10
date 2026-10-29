import { findPlateMatch } from '../plate-interpret.js';
import { parsePlate } from '../plate.js';
import type { PlateFormat } from '../types.js';
import { vinFromReading } from '../vin.js';
import type { OcrEngine, OcrResult } from './engine.js';

export interface GeminiOcrOptions {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxAttempts?: number;
  retryBackoffMs?: number;
  fetchImpl?: typeof fetch;
}

export interface GeminiPlateReading {
  plate: string | null;
  confidence: number;
  format: PlateFormat | null;
  vin: string | null;
  vinConfidence: number;
}

const DEFAULT_MODEL = 'gemini-2.5-flash';
const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com';
const DEFAULT_TIMEOUT_MS = 30_000;

// O modelo recebe a foto inteira e localiza a placa e o chassi sozinho (sem recorte prévio).
// Pedimos JSON para a leitura ser determinística (temperature 0) e fácil de validar.
const GEMINI_PROMPT = [
  'You are an expert at reading Brazilian vehicle identifiers from photos.',
  'TASK 1 - license plate: find the vehicle license plate and transcribe it EXACTLY.',
  'Identify the plate type by its APPEARANCE:',
  '- MERCOSUL (most common today): has a blue "BRASIL / MERCOSUL" strip along the top.',
  '  Characters: 3 letters, 1 digit, 1 letter, 2 digits (pattern L-L-L-N-L-N-N).',
  '  The 5th character is ALWAYS a letter.',
  '- OLD (antiga): no blue strip. Characters: 3 letters, 4 digits (pattern L-L-L-N-N-N-N).',
  'Transcribe each character carefully. These look alike: letter I vs digit 1; letter O vs digit 0;',
  'letter S vs digit 5; letter B vs digit 8; letter G vs digit 6; letter Z vs digit 2.',
  'Never put a windshield sticker or a VIN in the plate field.',
  'TASK 2 - chassis number (VIN): a 17-character identifier (letters except I, O, Q, plus digits)',
  'printed on a label or engraved, or shown on a windshield sticker.',
  'A windshield sticker usually shows only the LAST 8 characters of the VIN, for example VD665965,',
  'often surrounded by asterisks (ignore the asterisks). Return the full VIN when it is fully legible;',
  'otherwise return the last 8 characters when only those are legible.',
  'Never guess a character: if it is not clearly legible, return null.',
  'Return only JSON: {"plate": <uppercase, no spaces/dashes, or null>, "format": "mercosul"|"antiga"|null,',
  '"confidence": <integer 0-100 for the plate>, "vin": <uppercase string or null>,',
  '"vin_confidence": <integer 0-100 for the vin>}.',
  'If the plate is not readable, return {"plate": null, "format": null, "confidence": 0}.',
  'If no chassis is readable, return "vin": null and "vin_confidence": 0.',
  'If a value is clearly legible, its confidence must be 90-100.',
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
 * Valida a placa devolvida pelo modelo. Quando o modelo identifica o formato pela
 * faixa azul (confiável), forçamos essa interpretação — corrige o erro clássico de
 * o OCR trocar a letra da 5ª casa Mercosul por um dígito (ex.: TPJ5I44 → TPJ5144).
 * Sem formato, cai para a validação estrita e depois a interpretação tolerante.
 */
export function resolvePlate(
  raw: string,
  preferFormat?: PlateFormat | null,
): { plate: string; format: PlateFormat } | null {
  if (preferFormat) {
    const match = findPlateMatch(raw, preferFormat);
    if (match && match.format === preferFormat) {
      return { plate: match.plate, format: match.format };
    }
  }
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
    .filter((part) => (part as { thought?: unknown }).thought !== true)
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
  const empty: GeminiPlateReading = {
    plate: null,
    confidence: 0,
    format: null,
    vin: null,
    vinConfidence: 0,
  };
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return empty;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return empty;
  }
  const record = parsed as {
    plate?: unknown;
    confidence?: unknown;
    format?: unknown;
    vin?: unknown;
    vin_confidence?: unknown;
  };
  const plate =
    typeof record.plate === 'string' && record.plate.trim().length > 0 ? record.plate : null;
  const rawConfidence =
    typeof record.confidence === 'number'
      ? record.confidence
      : typeof record.confidence === 'string'
        ? Number(record.confidence)
        : 0;
  const confidence = Number.isFinite(rawConfidence) ? rawConfidence : 0;
  const rawFormat = typeof record.format === 'string' ? record.format.toLowerCase() : null;
  const format =
    rawFormat === 'mercosul' || rawFormat === 'antiga' || rawFormat === 'codigo' ? rawFormat : null;
  const vin = typeof record.vin === 'string' && record.vin.trim().length > 0 ? record.vin : null;
  const rawVinConfidence =
    typeof record.vin_confidence === 'number'
      ? record.vin_confidence
      : typeof record.vin_confidence === 'string'
        ? Number(record.vin_confidence)
        : 0;
  const vinConfidence = Number.isFinite(rawVinConfidence) ? rawVinConfidence : 0;
  return { plate, confidence, format, vin, vinConfidence };
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 429 (rate limit) e 5xx são transitórios: vale tentar de novo antes de desistir,
// para não cair no fallback (Tesseract) por um instante de sobrecarga da API.
function isTransientGeminiError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const match = /^gemini_http_(\d{3})$/.exec(error.message);
  if (!match) return false;
  const status = Number(match[1]);
  return status === 429 || status >= 500;
}

const MAX_ATTEMPTS = 3;
const RETRY_BACKOFF_MS = 500;

export class GeminiOcrEngine implements OcrEngine {
  readonly name = 'gemini';

  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly retryBackoffMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GeminiOcrOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? DEFAULT_MODEL;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxAttempts = Math.max(1, options.maxAttempts ?? MAX_ATTEMPTS);
    this.retryBackoffMs = options.retryBackoffMs ?? RETRY_BACKOFF_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async recognize(image: Buffer): Promise<OcrResult> {
    let lastError: unknown;
    for (let attempt = 0; attempt < this.maxAttempts; attempt++) {
      try {
        return await this.recognizeOnce(image);
      } catch (error) {
        lastError = error;
        if (!isTransientGeminiError(error) || attempt === this.maxAttempts - 1) throw error;
        await sleep(this.retryBackoffMs * (attempt + 1));
      }
    }
    throw lastError;
  }

  private async recognizeOnce(image: Buffer): Promise<OcrResult> {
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
    const vin = vinFromReading(reading.vin);
    const hasVin = vin.vin !== null || vin.vinSuffix !== null;
    const vinFields = {
      vin: vin.vin,
      vinSuffix: vin.vinSuffix,
      vinConfidence: hasVin ? Math.round(clamp01(reading.vinConfidence / 100) * 100) / 100 : 0,
    };
    const resolved = reading.plate ? resolvePlate(reading.plate, reading.format) : null;
    if (!resolved) {
      return {
        plate: null,
        confidence: 0,
        format: null,
        rawText,
        candidates: [],
        engine: this.name,
        ...vinFields,
      };
    }
    return {
      plate: resolved.plate,
      confidence: Math.round(clamp01(reading.confidence / 100) * 100) / 100,
      format: resolved.format,
      rawText,
      candidates: [],
      engine: this.name,
      ...vinFields,
    };
  }

  terminate(): Promise<void> {
    return Promise.resolve();
  }
}
