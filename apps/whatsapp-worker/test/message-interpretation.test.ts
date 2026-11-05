import { describe, expect, it } from 'vitest';
import { parseInterpretation, decideVehicleChanges } from '../src/message-interpretation.js';

describe('interpretação estruturada', () => {
  it('rejeita dados fora do contrato', () => {
    expect(() => parseInterpretation({ vehicles: [{ action: 'delete' }] })).toThrow();
  });

  it('preserva valores existentes e separa divergências para revisão', () => {
    expect(decideVehicleChanges(
      { predictedDeliveryAt: '2026-11-06T19:30:00.000Z', model: null },
      { predictedDeliveryAt: '2026-11-06T13:00:00.000Z', model: 'Jaecoo 7' },
    )).toEqual({ patch: { model: 'Jaecoo 7' }, conflicts: { predictedDeliveryAt: '2026-11-06T13:00:00.000Z' } });
  });

  it('não produz alterações para dados ausentes ou idênticos', () => {
    expect(decideVehicleChanges({ model: 'Jaecoo' }, { model: 'Jaecoo', color: null })).toEqual({ patch: {}, conflicts: {} });
  });
});

import { buildInterpretationRequest, parseGeminiResponse } from '../src/message-interpretation.js';

describe('interpretação multimodal', () => {
  it('inclui contexto, citação e imagem sem presumir conteúdo', () => {
    const request = buildInterpretationRequest({
      message: { key: 'm2', body: 'Pronto', quotedKey: 'm1', timestamp: '2026-11-04T13:00:00Z', senderName: 'Pessoa do grupo' },
      context: [{ key: 'm1', body: 'ABC1D23', quotedKey: null, timestamp: '2026-11-04T12:00:00Z' }],
      image: { mimeType: 'image/jpeg', data: 'Zm90bw==' },
      timezone: 'America/Sao_Paulo',
    });
    expect(request.generationConfig.responseJsonSchema).toBeDefined();
    expect(JSON.stringify(request)).toContain('Pessoa do grupo');
    expect(JSON.stringify(request)).toContain('m1');
    expect(JSON.stringify(request)).toContain('Zm90bw==');
    expect(JSON.stringify(request)).toContain('America/Sao_Paulo');
  });

  it('solicita leitura detalhada de chassi em fotos', () => {
    const request = buildInterpretationRequest({
      message: { key: 'foto', body: 'Entrega amanhã às 9', quotedKey: null, timestamp: '2026-11-05T20:14:03Z' },
      context: [], image: { mimeType: 'image/jpeg', data: 'Zm90bw==' }, timezone: 'America/Sao_Paulo',
    });
    expect(request.generationConfig).toMatchObject({ mediaResolution: 'MEDIA_RESOLUTION_HIGH' });
    expect(request.contents[0]?.parts[0]).toMatchObject({ text: expect.stringMatching(/para-brisa/i) });
  });

  it('valida resposta Gemini e rejeita saída não estruturada', () => {
    expect(parseGeminiResponse({ candidates: [{ content: { parts: [{ text: '{"vehicles":[],"uncertain":false}' }] } }] })).toEqual({ vehicles: [], uncertain: false });
    expect(() => parseGeminiResponse({ candidates: [] })).toThrow();
  });
});

import { interpretWithGemini } from '../src/message-interpretation.js';

describe('cliente Gemini', () => {
  it('valida a resposta e informa uso sem acessar a rede no teste', async () => {
    const fakeFetch: typeof fetch = async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: '{"vehicles":[],"uncertain":false}' }] } }],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 },
    }), { status: 200 });
    const result = await interpretWithGemini({ apiKey: 'test', model: 'test-model', fetcher: fakeFetch }, {
      message: { key: 'm1', body: 'Obrigado', quotedKey: null, timestamp: '2026-11-04T12:00:00Z' },
      context: [], timezone: 'America/Sao_Paulo',
    });
    expect(result.interpretation).toEqual({ vehicles: [], uncertain: false });
    expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 20, reasoningTokens: 0 });
  });

  it('propaga falhas HTTP para permitir retentativa', async () => {
    const fakeFetch: typeof fetch = async () => new Response('', { status: 503 });
    await expect(interpretWithGemini({ apiKey: 'test', model: 'test-model', fetcher: fakeFetch }, {
      message: { key: 'm1', body: null, quotedKey: null, timestamp: '2026-11-04T12:00:00Z' }, context: [], timezone: 'America/Sao_Paulo',
    })).rejects.toThrow('gemini_http_503');
  });
});

import { validateProposalSources } from '../src/message-interpretation.js';

describe('evidências da interpretação', () => {
  it('aceita apenas referências ao contexto fornecido que incluam a mensagem atual', () => {
    expect(validateProposalSources(['m1', 'm2'], 'm2', ['m1', 'm2'])).toBe(true);
    expect(validateProposalSources(['m1'], 'm2', ['m1', 'm2'])).toBe(false);
    expect(validateProposalSources(['m2', 'inventada'], 'm2', ['m1', 'm2'])).toBe(false);
  });
});

it('contabiliza tokens de raciocínio separadamente ao medir custo', async () => {
  const fakeFetch: typeof fetch = async () => new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: '{"vehicles":[],"uncertain":false}' }] } }],
    usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 50 },
  }), { status: 200 });
  const result = await interpretWithGemini({ apiKey: 'test', model: 'test-model', fetcher: fakeFetch }, {
    message: { key: 'm1', body: null, quotedKey: null, timestamp: '2026-11-04T12:00:00Z' }, context: [], timezone: 'America/Sao_Paulo',
  });
  expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 20, reasoningTokens: 50 });
});
