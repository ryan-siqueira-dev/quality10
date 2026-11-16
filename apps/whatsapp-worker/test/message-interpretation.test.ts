import { describe, expect, it, vi } from 'vitest';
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

describe('interpretação de texto antes da foto', () => {
  const proposal = (overrides: Record<string, unknown> = {}) => ({ action: 'upsert', plate: null, vin: null, vinSuffix: null, model: null, color: null, predictedDeliveryAt: '2026-11-06T12:00:00-03:00', notes: 'Lavagem', sourceMessageKeys: ['m1'], uncertain: false, ...overrides });
  const input = { message: { key: 'm1', body: 'ABC1D23 Lavagem', quotedKey: null, timestamp: '2026-11-05T12:00:00Z' }, context: [], timezone: 'America/Sao_Paulo', image: { mimeType: 'image/jpeg', data: 'Zm90bw==' } };
  const response = (vehicle: ReturnType<typeof proposal>) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ vehicles: [vehicle], uncertain: false }) }] } }] }), { status: 200 });
  it('dispensa o download quando a placa está no texto', async () => {
    const loadImage = vi.fn(async () => input.image);
    const fetcher = vi.fn<typeof fetch>(async () => response(proposal({ plate: 'ABC1D23' })));
    await interpretWithGemini({ apiKey: 'test', model: 'test', fetcher }, { ...input, image: undefined, loadImage });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(loadImage).not.toHaveBeenCalled();
  });

  it('baixa a foto uma vez entre a interpretação do texto e a visual', async () => {
    const steps: string[] = [];
    const loadImage = vi.fn(async () => { steps.push('download'); return input.image; });
    const fetcher: typeof fetch = async (_url, init) => {
      const hasImage = String(init?.body).includes('Zm90bw==');
      steps.push(hasImage ? 'imagem' : 'texto');
      return response(proposal(hasImage ? { plate: 'ABC1D23' } : {}));
    };
    const result = await interpretWithGemini({ apiKey: 'test', model: 'test', fetcher }, {
      ...input, message: { ...input.message, body: 'Lavagem' }, image: undefined, loadImage,
    });
    expect(steps).toEqual(['texto', 'download', 'imagem']);
    expect(result.interpretation.vehicles[0]?.plate).toBe('ABC1D23');
  });

  it.each([
    ['ABC1D23', { plate: 'ABC1D23' }],
    ['abc-1d23', { plate: 'abc-1d23' }],
    ['LNNBBDEE6VC016293', { vin: 'LNNBBDEE6VC016293' }],
    ['6293', { vinSuffix: '6293' }],
  ])('não envia foto quando texto contém %s', async (identifier, fields) => {
    const bodies: string[] = [];
    const fetcher: typeof fetch = async (_url, init) => { bodies.push(String(init?.body)); return response(proposal(fields)); };
    await interpretWithGemini({ apiKey: 'test', model: 'test', fetcher }, { ...input, message: { ...input.message, body: identifier } });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toContain('Zm90bw==');
  });
  it('analisa foto somente depois do texto e preserva horário e observação', async () => {
    const bodies: string[] = [];
    const fetcher: typeof fetch = async (_url, init) => { bodies.push(String(init?.body)); return response(bodies.length === 1 ? proposal() : proposal({ plate: 'ABC1D23', notes: null, predictedDeliveryAt: null })); };
    const result = await interpretWithGemini({ apiKey: 'test', model: 'test', fetcher }, { ...input, message: { ...input.message, body: 'Lavagem amanhã ao meio-dia' } });
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).not.toContain('Zm90bw==');
    expect(bodies[1]).toContain('Zm90bw==');
    expect(result.interpretation.vehicles[0]).toMatchObject({ plate: 'ABC1D23', notes: 'Lavagem', predictedDeliveryAt: '2026-11-06T12:00:00-03:00' });
  });
});

it('mantém dados do texto quando a foto não revela veículo', async () => {
  const text = { action: 'upsert', plate: null, vin: null, vinSuffix: null, model: null, color: null, predictedDeliveryAt: null, notes: 'Lavagem', sourceMessageKeys: ['m1'], uncertain: true };
  let calls = 0;
  const fetcher: typeof fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ vehicles: ++calls === 1 ? [text] : [], uncertain: true }) }] } }] }), { status: 200 });
  const result = await interpretWithGemini({ apiKey: 'test', model: 'test', fetcher }, { message: { key: 'm1', body: 'Lavagem', quotedKey: null, timestamp: '2026-11-05T12:00:00Z' }, context: [], timezone: 'America/Sao_Paulo', image: { mimeType: 'image/jpeg', data: 'Zm90bw==' } });
  expect(result.interpretation.vehicles).toMatchObject([{ notes: 'Lavagem', plate: null, vin: null }]);
});

it('não cadastra identificação que não aparece no texto sem foto', async () => {
  const proposal = { action: 'upsert', plate: 'ABC1D23', vin: null, vinSuffix: null, model: null, color: null, predictedDeliveryAt: null, notes: 'Lavagem', sourceMessageKeys: ['m1'], uncertain: false };
  const fetcher: typeof fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ vehicles: [proposal], uncertain: false }) }] } }] }), { status: 200 });
  const result = await interpretWithGemini({ apiKey: 'test', model: 'test', fetcher }, { message: { key: 'm1', body: 'Lavagem', quotedKey: null, timestamp: '2026-11-05T12:00:00Z' }, context: [], timezone: 'America/Sao_Paulo' });
  expect(result.interpretation.vehicles[0]).toMatchObject({ plate: null, uncertain: true });
});

it.each([['LNNBBDEE6VC016293', 'VC016293'], [null, null]])('aceita resultado visual %s preservando o texto', async (vin, suffix) => {
  const base = { action: 'upsert', plate: null, vin: null, vinSuffix: null, model: null, color: null, predictedDeliveryAt: '2026-11-06T09:00:00-03:00', notes: 'Lavagem', sourceMessageKeys: ['m1'], uncertain: false };
  let calls = 0;
  const fetcher: typeof fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ vehicles: [++calls === 1 ? base : { ...base, vin, vinSuffix: suffix, notes: null, predictedDeliveryAt: null }], uncertain: false }) }] } }] }), { status: 200 });
  const result = await interpretWithGemini({ apiKey: 'test', model: 'test', fetcher }, { message: { key: 'm1', body: 'Lavagem amanhã às 9', quotedKey: null, timestamp: '2026-11-05T12:00:00Z' }, context: [], timezone: 'America/Sao_Paulo', image: { mimeType: 'image/jpeg', data: 'Zm90bw==' } });
  expect(result.interpretation.vehicles[0]).toMatchObject({ vin, vinSuffix: suffix, notes: 'Lavagem', predictedDeliveryAt: '2026-11-06T09:00:00-03:00' });
});

it('não cria carro para imagem considerada irrelevante nas duas etapas', async () => {
  const fetcher: typeof fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"vehicles":[],"uncertain":false}' }] } }] }), { status: 200 });
  const result = await interpretWithGemini({ apiKey: 'test', model: 'test', fetcher }, { message: { key: 'm1', body: 'Obrigado', quotedKey: null, timestamp: '2026-11-05T12:00:00Z' }, context: [], timezone: 'America/Sao_Paulo', image: { mimeType: 'image/jpeg', data: 'Zm90bw==' } });
  expect(result.interpretation.vehicles).toEqual([]);
});

it('não envia o texto ou o histórico na etapa que procura identificação na foto', async () => {
  const requests: string[] = [];
  const fetcher: typeof fetch = async (_url, init) => { requests.push(String(init?.body)); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"vehicles":[],"uncertain":false}' }] } }] }), { status: 200 }); };
  await interpretWithGemini({ apiKey: 'test', model: 'test', fetcher }, { message: { key: 'm1', body: 'Lavar amanhã', quotedKey: 'm0', timestamp: '2026-11-05T12:00:00Z' }, context: [{ key: 'm0', body: 'ABC1D23', quotedKey: null, timestamp: '2026-11-05T11:00:00Z' }], timezone: 'America/Sao_Paulo', image: { mimeType: 'image/jpeg', data: 'Zm90bw==' } });
  expect(requests[1]).toContain('Zm90bw==');
  expect(requests[1]).not.toContain('ABC1D23');
  expect(requests[1]).not.toContain('Lavar amanhã');
});

describe('identificação e ação na mensagem atual', () => {
  type Input = import('../src/message-interpretation.js').InterpretationInput;
  type Result = import('../src/message-interpretation.js').MessageInterpretation;
  const photo = { mimeType: 'image/jpeg', data: 'Zm90bw==' };
  const message = { key: 'atual', body: 'Pronto', timestamp: '2026-11-05T12:00:00Z', quotedKey: null };
  const input: Input = { message, context: [], timezone: 'America/Sao_Paulo' };
  function proposal(fields: Partial<Result['vehicles'][number]>): Result['vehicles'][number] {
    return { action: 'upsert', plate: null, vin: null, vinSuffix: null, model: null, color: null,
      predictedDeliveryAt: null, notes: null, sourceMessageKeys: ['atual'], uncertain: false, ...fields };
  }
  async function interpret(input: Input, ...responses: Result[]) {
    const fetcher: typeof fetch = async () => {
      const result = responses.shift();
      if (!result) throw new Error('etapa inesperada');
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }] });
    };
    return (await interpretWithGemini({ apiKey: 'test', model: 'test', fetcher }, input)).interpretation;
  }

  it('conserva modelo, cor, finalidade e incerteza da legenda quando a imagem só identifica o carro', async () => {
    const result = await interpret({ ...input, message: { ...message, body: 'Lavar o Jaecoo prata para test drive às 12:00' }, image: photo },
      { vehicles: [proposal({ model: 'Jaecoo', color: 'prata', notes: 'Test drive' })], uncertain: true },
      { vehicles: [proposal({ vinSuffix: 'VC123456' })], uncertain: false });
    expect(result).toMatchObject({ vehicles: [{ model: 'Jaecoo', color: 'prata', notes: 'Test drive', vinSuffix: 'VC123456' }], uncertain: true });
  });

  it('preserva a conclusão para revisão quando a foto apresenta mais de um carro', async () => {
    const result = await interpret({ ...input, image: photo },
      { vehicles: [proposal({ action: 'ready' })], uncertain: false },
      { vehicles: [proposal({ plate: 'ABC1234' }), proposal({ plate: 'EFG1234' })], uncertain: false });
    expect(result).toMatchObject({ vehicles: [{ action: 'ready', plate: null, uncertain: true }], uncertain: true });
  });

  it('recusa a placa de outro assunto do histórico para uma conclusão sem citação', async () => {
    const context = [{ ...message, key: 'anterior', body: 'ABC1234' }];
    const result = await interpret({ ...input, context }, {
      vehicles: [proposal({ action: 'ready', plate: 'ABC1234', sourceMessageKeys: ['anterior', 'atual'] })], uncertain: false,
    });
    expect(result.vehicles[0]).toMatchObject({ action: 'ready', plate: null, uncertain: true });
  });

  it('aceita o final de chassi da mensagem citada na conclusão', async () => {
    const context = [{ ...message, key: 'citação', body: 'chassi: vc123456 — showroom' }];
    const result = await interpret({ ...input, context, message: { ...message, quotedKey: 'citação' } }, {
      vehicles: [proposal({ action: 'ready', vinSuffix: 'vc123456', sourceMessageKeys: ['citação', 'atual'] })], uncertain: false,
    });
    expect(result.vehicles[0]).toMatchObject({ action: 'ready', vinSuffix: 'VC123456', uncertain: false });
  });

  it.each([['12:00', '1200'], ['16h30', '16H30'], ['06/11/2026', '2026']])(
    'busca a identificação na foto quando o suposto chassi vem de %s', async (when, vinSuffix) => {
      const result = await interpret({ ...input, message: { ...message, body: 'Lavagem showroom ' + when }, image: photo },
        { vehicles: [proposal({ vinSuffix })], uncertain: false },
        { vehicles: [proposal({ plate: 'ABC1234' })], uncertain: false });
      expect(result.vehicles[0]).toMatchObject({ plate: 'ABC1234', vinSuffix: null });
    });

  it.each([null, '23456'])('trata o chassi curto da legenda como sufixo mesmo se a IA também indicar %s', async (vinSuffix) => {
    const result = await interpret({ ...input, message: { ...message, body: 'Chassi: VC123456 - lavagem de entrega as 17:00' }, image: photo },
      { vehicles: [proposal({ vin: 'VC123456', vinSuffix })], uncertain: false });
    expect(result.vehicles[0]).toMatchObject({ vin: null, vinSuffix: 'VC123456', uncertain: false });
  });

  it('sinaliza identificações curtas incompatíveis sem escolher uma delas', async () => {
    const result = await interpret({ ...input, message: { ...message, body: 'Chassi VC123456 ou VC654321' } },
      { vehicles: [proposal({ vin: 'VC123456', vinSuffix: 'VC654321' })], uncertain: false });
    expect(result.vehicles[0]).toMatchObject({ vin: 'VC123456', vinSuffix: 'VC654321', uncertain: true });
  });

  it('mantém para revisão uma conclusão quando a placa da foto diverge da citação', async () => {
    const context = [{ ...message, key: 'citação', body: 'ABC1234' }];
    const result = await interpret({ ...input, image: photo, context, message: { ...message, quotedKey: 'citação' } },
      { vehicles: [proposal({ action: 'ready', plate: 'ABC1234' })], uncertain: false },
      { vehicles: [proposal({ plate: 'EFG1234' })], uncertain: false });
    expect(result.vehicles[0]).toMatchObject({ action: 'ready', plate: 'ABC1234', uncertain: true });
  });
});
