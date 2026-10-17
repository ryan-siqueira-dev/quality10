import { describe, expect, it } from 'vitest';
import { MockOcrEngine, type OcrResult } from '@quality10/shared/node';
import { buildApp } from '../src/app.js';
import type { OcrServiceEnv } from '../src/config.js';

const env: OcrServiceEnv = {
  OCR_PORT: 8787,
  OCR_HOST: '127.0.0.1',
  OCR_ENGINE: 'mock',
  OCR_MAX_BYTES: 1024 * 1024,
};

function mockResult(partial: Partial<OcrResult> = {}): OcrResult {
  return {
    plate: 'ABC1D23',
    confidence: 0.92,
    format: 'mercosul',
    rawText: 'ABC1D23',
    candidates: [{ label: 'original', confidence: 0.92, text: 'ABC1D23' }],
    engine: 'mock',
    ...partial,
  };
}

describe('ocr-service', () => {
  it('responde health', async () => {
    const app = buildApp({ env, engine: new MockOcrEngine() });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', engine: 'mock' });
    await app.close();
  });

  it('reconhece placa via POST /ocr/plate', async () => {
    const app = buildApp({ env, engine: new MockOcrEngine(() => mockResult()) });
    const res = await app.inject({
      method: 'POST',
      url: '/ocr/plate',
      payload: { imageBase64: Buffer.from('fake-image').toString('base64') },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.plate).toBe('ABC1D23');
    expect(body.confidence).toBe(0.92);
    expect(body.engine).toBe('mock');
    await app.close();
  });

  it('retorna plate null quando o motor não reconhece', async () => {
    const app = buildApp({
      env,
      engine: new MockOcrEngine(() => mockResult({ plate: null, confidence: 0, format: null })),
    });
    const res = await app.inject({
      method: 'POST',
      url: '/ocr/plate',
      payload: { imageBase64: Buffer.from('x').toString('base64') },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().plate).toBeNull();
    await app.close();
  });

  it('rejeita corpo inválido', async () => {
    const app = buildApp({ env, engine: new MockOcrEngine() });
    const res = await app.inject({ method: 'POST', url: '/ocr/plate', payload: {} });
    expect(res.statusCode).toBe(400);
    await app.close();
  });

  it('rejeita imagem acima do limite', async () => {
    const app = buildApp({ env, engine: new MockOcrEngine() });
    const res = await app.inject({
      method: 'POST',
      url: '/ocr/plate',
      payload: { imageBase64: Buffer.alloc(env.OCR_MAX_BYTES + 1).toString('base64') },
    });
    expect(res.statusCode).toBe(413);
    await app.close();
  });

  it('responde 500 quando o motor falha', async () => {
    const app = buildApp({
      env,
      engine: new MockOcrEngine(() => {
        throw new Error('boom');
      }),
    });
    const res = await app.inject({
      method: 'POST',
      url: '/ocr/plate',
      payload: { imageBase64: Buffer.from('x').toString('base64') },
    });
    expect(res.statusCode).toBe(500);
    await app.close();
  });
});
