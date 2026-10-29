import { describe, expect, it } from 'vitest';
import {
  GeminiOcrEngine,
  detectImageMime,
  extractGeminiText,
  parseModelJson,
  resolvePlate,
} from '../src/ocr/gemini.js';
import { FallbackOcrEngine, MockOcrEngine, type OcrResult } from '../src/ocr/engine.js';

function geminiResponse(text: string): unknown {
  return { candidates: [{ content: { parts: [{ text }] } }] };
}

function mockFetch(payload: unknown, init?: { ok?: boolean; status?: number }): typeof fetch {
  return (async () => ({
    ok: init?.ok ?? true,
    status: init?.status ?? 200,
    json: async () => payload,
  })) as unknown as typeof fetch;
}

describe('detectImageMime', () => {
  it('reconhece JPEG (padrão do WhatsApp)', () => {
    expect(detectImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
  });

  it('reconhece PNG e WEBP', () => {
    expect(detectImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      'image/png',
    );
    const webp = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    expect(detectImageMime(webp)).toBe('image/webp');
  });

  it('usa JPEG quando desconhecido', () => {
    expect(detectImageMime(Buffer.from([0x00, 0x01, 0x02]))).toBe('image/jpeg');
  });
});

describe('resolvePlate', () => {
  it('aceita placa Mercosul e antiga válidas', () => {
    expect(resolvePlate('ABC1D23')).toEqual({ plate: 'ABC1D23', format: 'mercosul' });
    expect(resolvePlate('ABC1234')).toEqual({ plate: 'ABC1234', format: 'antiga' });
  });

  it('normaliza separadores', () => {
    expect(resolvePlate('ABC-1D23')).toEqual({ plate: 'ABC1D23', format: 'mercosul' });
    expect(resolvePlate('abc 1d23')).toEqual({ plate: 'ABC1D23', format: 'mercosul' });
  });

  it('corrige um caractere trocado via interpretação tolerante', () => {
    // "ABC1D2O" tem O no lugar do 0 (erro clássico de OCR) → vira ABC1D20 (1 correção).
    expect(resolvePlate('ABC1D2O')?.plate).toBe('ABC1D20');
  });

  it('força o formato indicado pelo modelo (corrige I↔1 na 5ª casa Mercosul)', () => {
    // Caso real (foto 1): o modelo leu "TPJ5144" mas identificou o formato como mercosul
    // pela faixa azul → a 5ª casa deve ser letra, virando TPJ5I44.
    expect(resolvePlate('TPJ5144', 'mercosul')).toEqual({ plate: 'TPJ5I44', format: 'mercosul' });
    // Uma antiga genuína continua antiga quando o modelo indica antiga.
    expect(resolvePlate('ABC1234', 'antiga')).toEqual({ plate: 'ABC1234', format: 'antiga' });
    // Sem formato, mantém o comportamento estrito (não força nada).
    expect(resolvePlate('TPJ5144')).toEqual({ plate: 'TPJ5144', format: 'antiga' });
  });

  it('rejeita ruído sem padrão de placa', () => {
    expect(resolvePlate('BREITKOPF')).toBeNull();
    expect(resolvePlate('BREITKOPF', 'mercosul')).toBeNull();
    expect(resolvePlate('')).toBeNull();
  });
});

describe('parseModelJson', () => {
  it('interpreta a saída JSON do modelo, incluindo o formato', () => {
    expect(parseModelJson('{"plate":"TPJ5I44","format":"mercosul","confidence":95}')).toMatchObject({
      plate: 'TPJ5I44',
      confidence: 95,
      format: 'mercosul',
    });
  });

  it('remove cercas de markdown', () => {
    const text = '```json\n{"plate":"TPJ5I44","confidence":92}\n```';
    expect(parseModelJson(text)).toMatchObject({ plate: 'TPJ5I44', confidence: 92, format: null });
  });

  it('trata placa nula e confiança zero', () => {
    expect(parseModelJson('{"plate":null,"confidence":0}')).toMatchObject({
      plate: null,
      confidence: 0,
      format: null,
    });
    expect(parseModelJson('{"plate":"","confidence":0}')).toMatchObject({
      plate: null,
      confidence: 0,
      format: null,
    });
  });

  it('cai para nulo em JSON inválido e aceita confiança como string', () => {
    expect(parseModelJson('não é json')).toMatchObject({ plate: null, confidence: 0, format: null });
    expect(parseModelJson('{"plate":"ABC1D23","confidence":"88"}')).toMatchObject({
      plate: 'ABC1D23',
      confidence: 88,
      format: null,
    });
  });
});

describe('extractGeminiText', () => {
  it('concatena o texto das partes da resposta', () => {
    const payload = {
      candidates: [{ content: { parts: [{ text: '{"plate":' }, { text: '"X"}' }] } }],
    };
    expect(extractGeminiText(payload)).toBe('{"plate":"X"}');
  });

  it('retorna vazio para respostas malformadas', () => {
    expect(extractGeminiText(null)).toBe('');
    expect(extractGeminiText({})).toBe('');
    expect(extractGeminiText({ candidates: [] })).toBe('');
  });

  it('ignora partes de raciocínio (thinking) do modelo', () => {
    const payload = {
      candidates: [
        {
          content: {
            parts: [
              { text: 'deixa eu olhar a placa...', thought: true },
              { text: '{"plate":"TPJ5I44"}', thought: false },
            ],
          },
        },
      ],
    };
    expect(extractGeminiText(payload)).toBe('{"plate":"TPJ5I44"}');
  });
});

describe('GeminiOcrEngine.recognize', () => {
  const image = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

  it('retorna placa válida com confiança normalizada', async () => {
    const engine = new GeminiOcrEngine({
      apiKey: 'test-key',
      fetchImpl: mockFetch(geminiResponse('{"plate":"TPJ5I44","confidence":95}')),
    });
    const result = await engine.recognize(image);
    expect(result).toMatchObject({
      plate: 'TPJ5I44',
      confidence: 0.95,
      format: 'mercosul',
      engine: 'gemini',
    });
  });

  it('corrige a 5ª casa Mercosul quando o modelo indica o formato (caso real)', async () => {
    // O modelo às vezes lê o "I" da 5ª casa como "1", mas identifica a faixa azul
    // (format: mercosul). A resolução por formato deve restaurar a letra.
    const engine = new GeminiOcrEngine({
      apiKey: 'test-key',
      fetchImpl: mockFetch(
        geminiResponse('{"plate":"TPJ5144","format":"mercosul","confidence":98}'),
      ),
    });
    const result = await engine.recognize(image);
    expect(result).toMatchObject({ plate: 'TPJ5I44', format: 'mercosul', confidence: 0.98 });
  });

  it('retorna placa nula quando o modelo não vê placa', async () => {
    const engine = new GeminiOcrEngine({
      apiKey: 'test-key',
      fetchImpl: mockFetch(geminiResponse('{"plate":null,"confidence":0}')),
    });
    const result = await engine.recognize(image);
    expect(result.plate).toBeNull();
    expect(result.confidence).toBe(0);
  });

  it('descarta leitura que não tem formato de placa', async () => {
    const engine = new GeminiOcrEngine({
      apiKey: 'test-key',
      fetchImpl: mockFetch(geminiResponse('{"plate":"BREITKOPF","confidence":90}')),
    });
    const result = await engine.recognize(image);
    expect(result.plate).toBeNull();
    expect(result.confidence).toBe(0);
    expect(result.rawText).toContain('BREITKOPF');
  });

  it('lança erro imediatamente em resposta HTTP não transitória', async () => {
    const engine = new GeminiOcrEngine({
      apiKey: 'test-key',
      fetchImpl: mockFetch({}, { ok: false, status: 400 }),
    });
    await expect(engine.recognize(image)).rejects.toThrow('gemini_http_400');
  });

  it('repete em erro transitório (429) e recupera', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      if (calls === 1) return { ok: false, status: 429, json: async () => ({}) };
      return {
        ok: true,
        status: 200,
        json: async () => geminiResponse('{"plate":"TPJ5I44","confidence":95}'),
      };
    }) as unknown as typeof fetch;
    const engine = new GeminiOcrEngine({
      apiKey: 'test-key',
      retryBackoffMs: 0,
      fetchImpl,
    });
    const result = await engine.recognize(image);
    expect(result.plate).toBe('TPJ5I44');
    expect(calls).toBe(2);
  });

  it('desiste após esgotar as tentativas em erro transitório', async () => {
    const engine = new GeminiOcrEngine({
      apiKey: 'test-key',
      maxAttempts: 2,
      retryBackoffMs: 0,
      fetchImpl: mockFetch({}, { ok: false, status: 429 }),
    });
    await expect(engine.recognize(image)).rejects.toThrow('gemini_http_429');
  });
});

describe('FallbackOcrEngine', () => {
  const image = Buffer.from('img');
  const resultWithPlate: OcrResult = {
    plate: 'ABC1D23',
    confidence: 0.9,
    format: 'mercosul',
    rawText: 'ABC1D23',
    candidates: [],
    engine: 'primary',
  };
  const nullResult: OcrResult = {
    plate: null,
    confidence: 0,
    format: null,
    rawText: '',
    candidates: [],
    engine: 'primary',
  };

  it('usa o primário quando ele funciona', async () => {
    const engine = new FallbackOcrEngine(
      new MockOcrEngine(() => resultWithPlate),
      new MockOcrEngine(() => nullResult),
    );
    const result = await engine.recognize(image);
    expect(result.engine).toBe('primary');
    expect(result.plate).toBe('ABC1D23');
  });

  it('cai para o reserva quando o primário lança erro', async () => {
    const engine = new FallbackOcrEngine(
      new MockOcrEngine(() => {
        throw new Error('indisponível');
      }),
      new MockOcrEngine(() => ({ ...resultWithPlate, engine: 'fallback' })),
    );
    const result = await engine.recognize(image);
    expect(result.engine).toBe('fallback');
  });

  it('não troca uma leitura vazia do primário pelo ruído do reserva', async () => {
    const engine = new FallbackOcrEngine(
      new MockOcrEngine(() => nullResult),
      new MockOcrEngine(() => ({ ...resultWithPlate, engine: 'fallback' })),
    );
    const result = await engine.recognize(image);
    expect(result.engine).toBe('primary');
    expect(result.plate).toBeNull();
  });
});

describe('GeminiOcrEngine chassi (VIN)', () => {
  const image = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

  it('lê placa e chassi completo válido na mesma resposta', async () => {
    const engine = new GeminiOcrEngine({
      apiKey: 'test-key',
      fetchImpl: mockFetch(
        geminiResponse(
          '{"plate":"TPJ5I44","format":"mercosul","confidence":95,"vin":"LVUGTBHD6VD030171","vin_confidence":93}',
        ),
      ),
    });
    const result = await engine.recognize(image);
    expect(result).toMatchObject({
      plate: 'TPJ5I44',
      vin: 'LVUGTBHD6VD030171',
      vinSuffix: 'VD030171',
      vinConfidence: 0.93,
    });
  });

  it('descarta chassi com dígito verificador inválido, sem inventar', async () => {
    const engine = new GeminiOcrEngine({
      apiKey: 'test-key',
      fetchImpl: mockFetch(geminiResponse('{"plate":null,"confidence":0,"vin":"LVUGTBHD5VD030171","vin_confidence":90}')),
    });
    const result = await engine.recognize(image);
    expect(result).toMatchObject({ plate: null, vin: null, vinSuffix: null, vinConfidence: 0 });
  });

  it('aceita só o sufixo de 8 caracteres do adesivo do vidro', async () => {
    const engine = new GeminiOcrEngine({
      apiKey: 'test-key',
      fetchImpl: mockFetch(geminiResponse('{"plate":null,"confidence":0,"vin":"*VD665965*","vin_confidence":91}')),
    });
    const result = await engine.recognize(image);
    expect(result).toMatchObject({ vin: null, vinSuffix: 'VD665965', vinConfidence: 0.91 });
  });

  it('parseModelJson devolve chassi nulo quando o modelo não informa', () => {
    expect(parseModelJson('{"plate":"ABC1D23","confidence":90}')).toMatchObject({
      vin: null,
      vinConfidence: 0,
    });
  });
});
