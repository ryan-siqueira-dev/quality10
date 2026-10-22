import { z } from 'zod';
import { PLATE_FORMATS, type PlateFormat } from '@quality10/shared';
import {
  FallbackOcrEngine,
  GeminiOcrEngine,
  MockOcrEngine,
  TesseractOcrEngine,
  type OcrEngine,
  type OcrResult,
} from '@quality10/shared/node';

const serviceResponseSchema = z.object({
  plate: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  format: z.enum(PLATE_FORMATS).nullable(),
  rawText: z.string(),
  engine: z.string(),
});

export class ServiceOcrEngine implements OcrEngine {
  readonly name = 'service';

  constructor(private readonly serviceUrl: string) {}

  async recognize(image: Buffer): Promise<OcrResult> {
    const response = await fetch(`${this.serviceUrl.replace(/\/$/, '')}/ocr/plate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ imageBase64: image.toString('base64') }),
    });
    if (!response.ok) {
      throw new Error(`ocr_service_http_${response.status}`);
    }
    const payload: unknown = await response.json();
    const parsed = serviceResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new Error('ocr_service_invalid_response');
    }
    const format: PlateFormat | null = parsed.data.format;
    return {
      plate: parsed.data.plate,
      confidence: parsed.data.confidence,
      format,
      rawText: parsed.data.rawText,
      candidates: [],
      engine: parsed.data.engine,
    };
  }

  terminate(): Promise<void> {
    return Promise.resolve();
  }
}

export interface OcrEngineOptions {
  ocrMode: 'internal' | 'service' | 'gemini';
  ocrServiceUrl: string;
  geminiApiKey?: string | null;
  geminiModel?: string;
}

export function createOcrEngine(options: OcrEngineOptions): OcrEngine {
  if (options.ocrMode === 'service') {
    return new ServiceOcrEngine(options.ocrServiceUrl);
  }
  if (options.ocrMode === 'gemini') {
    if (options.geminiApiKey) {
      // Gemini lê a placa; se a API estiver fora do ar, o Tesseract evita perder a foto.
      return new FallbackOcrEngine(
        new GeminiOcrEngine({ apiKey: options.geminiApiKey, model: options.geminiModel }),
        new TesseractOcrEngine(),
      );
    }
    // Sem API key não dá para chamar o Gemini — mantém o Tesseract para não travar o worker.
    return new TesseractOcrEngine();
  }
  return new TesseractOcrEngine();
}

export { MockOcrEngine };
