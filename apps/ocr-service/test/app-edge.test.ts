import { describe, expect, it } from 'vitest';
import { MockOcrEngine, type OcrResult } from '@quality10/shared/node';
import { buildApp } from '../src/app.js';
import type { OcrServiceEnv } from '../src/config.js';

const env: OcrServiceEnv = {
  OCR_PORT: 8787,
  OCR_HOST: '127.0.0.1',
  OCR_ENGINE: 'mock',
  OCR_MAX_BYTES: 1024,
};

function mockResult(partial: Partial<OcrResult> = {}): OcrResult {
  return {
    plate: 'ABC1D23',
    confidence: 0.9,
    format: 'mercosul',
    rawText: 'ABC1D23',
    candidates: [{ label: 'original', confidence: 0.9, text: 'ABC1D23' }],
    engine: 'mock',
    ...partial,
  };
}

describe('ocr-service — casos de borda', () => {
  it('rejeita base64 vazio ou só com espaços', async () => {
    const app = buildApp({ env, engine: new MockOcrEngine() });
    const res = await app.inject({
      method: 'POST',
      url: '/ocr/plate',
      payload: { imageBase64: '   ' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('empty_image');
    await app.close();
  });

  it('rejeita base64 malformado', async () => {
    const app = buildApp({ env, engine: new MockOcrEngine() });
    for (const imageBase64 of ['====', '%%%', 'ab$c']) {
      const res = await app.inject({
        method: 'POST',
        url: '/ocr/plate',
        payload: { imageBase64 },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('invalid_base64');
    }
    await app.close();
  });

  it('rejeita corpo sem imageBase64, vazio ou com tipo errado', async () => {
    const app = buildApp({ env, engine: new MockOcrEngine() });
    const bodies = [{}, { imageBase64: '' }, { imageBase64: 123 }, { imageBase64: null }];
    for (const payload of bodies) {
      const res = await app.inject({ method: 'POST', url: '/ocr/plate', payload });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('invalid_body');
    }
    await app.close();
  });

  it('entrega ao motor exatamente os bytes decodificados', async () => {
    const bytes = Buffer.from([0x01, 0x02, 0xff, 0x00, 0x7f]);
    let received: Buffer | null = null;
    const app = buildApp({
      env,
      engine: new MockOcrEngine((image) => {
        received = image;
        return mockResult();
      }),
    });
    const res = await app.inject({
      method: 'POST',
      url: '/ocr/plate',
      payload: { imageBase64: bytes.toString('base64') },
    });
    expect(res.statusCode).toBe(200);
    expect(received).toEqual(bytes);
    await app.close();
  });

  it('aceita imagem no limite exato de bytes e rejeita acima', async () => {
    const app = buildApp({ env, engine: new MockOcrEngine(() => mockResult()) });
    const ok = await app.inject({
      method: 'POST',
      url: '/ocr/plate',
      payload: { imageBase64: Buffer.alloc(env.OCR_MAX_BYTES).toString('base64') },
    });
    expect(ok.statusCode).toBe(200);

    const tooBig = await app.inject({
      method: 'POST',
      url: '/ocr/plate',
      payload: { imageBase64: Buffer.alloc(env.OCR_MAX_BYTES + 1).toString('base64') },
    });
    expect(tooBig.statusCode).toBe(413);
    expect(tooBig.json()).toEqual({ error: 'image_too_large', maxBytes: env.OCR_MAX_BYTES });

    const schemaTooBig = await app.inject({
      method: 'POST',
      url: '/ocr/plate',
      payload: { imageBase64: Buffer.alloc(2048).toString('base64') },
    });
    expect(schemaTooBig.statusCode).toBe(413);
    expect(schemaTooBig.json()).toEqual({ error: 'image_too_large', maxBytes: env.OCR_MAX_BYTES });

    const farTooBig = await app.inject({
      method: 'POST',
      url: '/ocr/plate',
      payload: { imageBase64: Buffer.alloc(4096).toString('base64') },
    });
    expect(farTooBig.statusCode).toBe(413);
    expect(farTooBig.json()).toEqual({ error: 'image_too_large', maxBytes: env.OCR_MAX_BYTES });
    await app.close();
  });

  it('aceita imagem maior que o limite padrão de corpo do Fastify', async () => {
    const largeEnv = { ...env, OCR_MAX_BYTES: 2 * 1024 * 1024 };
    const app = buildApp({ env: largeEnv, engine: new MockOcrEngine(() => mockResult()) });
    const res = await app.inject({
      method: 'POST',
      url: '/ocr/plate',
      payload: { imageBase64: Buffer.alloc(1024 * 1024).toString('base64') },
    });
    expect(res.statusCode).toBe(200);
    await app.close();
  });

  it('rejeita base64 com caracteres inválidos', async () => {
    let called = false;
    const app = buildApp({
      env,
      engine: new MockOcrEngine(() => {
        called = true;
        return mockResult();
      }),
    });
    for (const bad of ['ab$c', 'abc', '====', 'ab==cd==']) {
      const res = await app.inject({
        method: 'POST',
        url: '/ocr/plate',
        payload: { imageBase64: bad },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid_base64' });
    }
    expect(called).toBe(false);
    await app.close();
  });

  it('aceita base64 válido com espaços e quebras de linha', async () => {
    const app = buildApp({ env, engine: new MockOcrEngine(() => mockResult()) });
    const encoded = Buffer.from('imagem').toString('base64');
    const res = await app.inject({
      method: 'POST',
      url: '/ocr/plate',
      payload: { imageBase64: `  ${encoded.slice(0, 4)}\n${encoded.slice(4)}  ` },
    });
    expect(res.statusCode).toBe(200);
    await app.close();
  });
});
