import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { z } from 'zod';
import { makeOcrEngine, type OcrEngine, type OcrResult } from '@quality10/shared/node';
import { loadEnv, type OcrServiceEnv } from './config.js';

const BASE64_WHITESPACE_ALLOWANCE = 1024;
const JSON_ENVELOPE_ALLOWANCE = 1024;

export interface BuildAppOptions {
  env?: OcrServiceEnv;
  engine?: OcrEngine;
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const env = options.env ?? loadEnv();
  const engine = options.engine ?? makeOcrEngine(env.OCR_ENGINE);
  const maxEncodedImageLength = Math.ceil(env.OCR_MAX_BYTES / 3) * 4;
  const requestBodyLimit =
    maxEncodedImageLength + BASE64_WHITESPACE_ALLOWANCE + JSON_ENVELOPE_ALLOWANCE;
  const recognizeBodySchema = z.object({
    imageBase64: z
      .string()
      .min(1)
      .max(maxEncodedImageLength + BASE64_WHITESPACE_ALLOWANCE),
  });
  const app = Fastify({ logger: false, bodyLimit: requestBodyLimit });

  app.setErrorHandler((error: FastifyError, _request, reply) => {
    if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE' || error.statusCode === 413) {
      return reply.code(413).send({ error: 'image_too_large', maxBytes: env.OCR_MAX_BYTES });
    }
    if (error.statusCode !== undefined && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ error: 'invalid_body' });
    }
    return reply.code(500).send({ error: 'internal_error' });
  });

  app.get('/health', () => ({
    status: 'ok' as const,
    engine: engine.name,
  }));

  app.post('/ocr/plate', async (request, reply) => {
    const parsed = recognizeBodySchema.safeParse(request.body);
    if (!parsed.success) {
      const imageTooLarge = parsed.error.issues.some(
        (issue) => issue.path[0] === 'imageBase64' && issue.code === 'too_big',
      );
      if (imageTooLarge) {
        return reply.code(413).send({ error: 'image_too_large', maxBytes: env.OCR_MAX_BYTES });
      }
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
