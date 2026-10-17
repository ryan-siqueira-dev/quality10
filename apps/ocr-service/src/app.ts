import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  makeOcrEngine,
  type OcrEngine,
  type OcrResult,
} from '@quality10/shared/node';
import { loadEnv, type OcrServiceEnv } from './config.js';

const recognizeBodySchema = z.object({
  imageBase64: z.string().min(1).max(20_000_000),
});

export interface BuildAppOptions {
  env?: OcrServiceEnv;
  engine?: OcrEngine;
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const env = options.env ?? loadEnv();
  const engine = options.engine ?? makeOcrEngine(env.OCR_ENGINE);
  const app = Fastify({ logger: false });

  app.get('/health', () => ({
    status: 'ok' as const,
    engine: engine.name,
  }));

  app.post('/ocr/plate', async (request, reply) => {
    const parsed = recognizeBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.issues });
    }

    let image: Buffer;
    const compact = parsed.data.imageBase64.replace(/\s+/g, '');
    if (compact.length === 0) {
      return reply.code(400).send({ error: 'empty_image' });
    }
    if (compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) {
      return reply.code(400).send({ error: 'invalid_base64' });
    }
    try {
      image = Buffer.from(compact, 'base64');
    } catch {
      return reply.code(400).send({ error: 'invalid_base64' });
    }

    if (image.length === 0) {
      return reply.code(400).send({ error: 'empty_image' });
    }
    if (image.length > env.OCR_MAX_BYTES) {
      return reply.code(413).send({ error: 'image_too_large', maxBytes: env.OCR_MAX_BYTES });
    }

    try {
      const result: OcrResult = await engine.recognize(image);
      return {
        plate: result.plate,
        confidence: result.confidence,
        format: result.format,
        rawText: result.rawText,
        engine: result.engine,
        candidates: result.candidates.map((c) => ({
          label: c.label,
          confidence: c.confidence,
          textLength: c.text.length,
        })),
      };
    } catch (error) {
      request.log.error(error);
      return reply.code(500).send({ error: 'ocr_failed' });
    }
  });

  return app;
}
