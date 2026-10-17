import { z } from 'zod';

const envSchema = z.object({
  OCR_PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  OCR_HOST: z.string().default('127.0.0.1'),
  OCR_ENGINE: z.enum(['tesseract', 'mock']).default('tesseract'),
  OCR_MAX_BYTES: z.coerce.number().int().min(1024).max(30 * 1024 * 1024).default(10 * 1024 * 1024),
});

export type OcrServiceEnv = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): OcrServiceEnv {
  return envSchema.parse(source);
}
