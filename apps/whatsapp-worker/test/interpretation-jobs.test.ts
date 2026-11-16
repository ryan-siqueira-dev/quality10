import { describe, expect, it, vi } from 'vitest';
import { processInterpretationJob } from '../src/interpretation-jobs.js';
import type { InterpretationInput, MessageInterpretation } from '../src/message-interpretation.js';

const input: InterpretationInput = { message: { key: 'm1', body: 'ABC1D23', quotedKey: null, timestamp: '2026-11-04T12:00:00Z' }, context: [], timezone: 'America/Sao_Paulo' };
const result: MessageInterpretation = { vehicles: [], uncertain: false };

describe('processamento de interpretação', () => {
  it('guarda resultado somente após validar fontes', async () => {
    const repo = { load: vi.fn().mockResolvedValue(input), complete: vi.fn().mockResolvedValue(undefined), retry: vi.fn().mockResolvedValue(undefined) };
    await processInterpretationJob(repo, { id: 'j1', messageId: 'm1', attempts: 1 }, async () => result);
    expect(repo.complete).toHaveBeenCalledWith('j1', 1, result);
    expect(repo.retry).not.toHaveBeenCalled();
  });
  it('reagenda falhas e rejeita fontes inventadas', async () => {
    const repo = { load: vi.fn().mockResolvedValue(input), complete: vi.fn().mockResolvedValue(undefined), retry: vi.fn().mockResolvedValue(undefined) };
    await processInterpretationJob(repo, { id: 'j1', messageId: 'm1', attempts: 2 }, async () => ({ uncertain: false, vehicles: [{ action: 'ready', plate: null, vin: null, vinSuffix: null, model: null, color: null, predictedDeliveryAt: null, notes: null, sourceMessageKeys: ['inventada'], uncertain: false }] }));
    expect(repo.complete).not.toHaveBeenCalled();
    expect(repo.retry).toHaveBeenCalledWith('j1', 2, expect.any(String));
  });
});

import { mapInterpretationMessage } from '../src/interpretation-repository.js';
it('preserva o remetente ao montar o contexto da mensagem', () => {
  expect(mapInterpretationMessage({ message_key: 'm1', message_ts: '2026-11-04T12:00:00Z', body: 'Olá', quoted_message_key: null, sender_name: 'Pessoa', sender_id: 'id' })).toMatchObject({ senderName: 'Pessoa', senderId: 'id' });
});

it('processa uma tarefa de cada grupo sem deixar o segundo esperando o primeiro esvaziar', async () => {
  const { processInterpretationGroups } = await import('../src/interpretation-jobs.js');
  const repo = { claim: vi.fn(async (jid: string) => ({ id: jid, messageId: 'm1', attempts: 1 })), load: vi.fn().mockResolvedValue(input), complete: vi.fn().mockResolvedValue(undefined), retry: vi.fn().mockResolvedValue(undefined) };
  await processInterpretationGroups(repo, ['main@g.us', 'test@g.us'], async () => result);
  expect(repo.claim.mock.calls.map(([jid]) => jid)).toEqual(['main@g.us', 'test@g.us']);
  expect(repo.complete.mock.calls.map(([id]) => id)).toEqual(['main@g.us', 'test@g.us']);
});

it('tenta o segundo grupo mesmo quando a consulta do primeiro falha', async () => {
  const { processInterpretationGroups } = await import('../src/interpretation-jobs.js');
  const repo = { claim: vi.fn(async (jid: string) => { if (jid === 'main@g.us') throw new Error('claim_failed'); return { id: jid, messageId: 'm1', attempts: 1 }; }), load: vi.fn().mockResolvedValue(input), complete: vi.fn().mockResolvedValue(undefined), retry: vi.fn().mockResolvedValue(undefined) };
  await expect(processInterpretationGroups(repo, ['main@g.us', 'test@g.us'], async () => result)).rejects.toThrow('claim_failed');
  expect(repo.complete).toHaveBeenCalledWith('test@g.us', 1, result);
});

const operation = (action: 'upsert' | 'ready', changes = {}) => ({
  action, plate: null, vin: null, vinSuffix: null, model: null, color: null,
  predictedDeliveryAt: null, notes: null, sourceMessageKeys: ['m1'], uncertain: false, ...changes,
});

async function runGroupMessage(message: InterpretationInput, vehicles: MessageInterpretation['vehicles']) {
  const interpret = vi.fn(async () => ({ vehicles, uncertain: false }));
  const repo = { load: vi.fn().mockResolvedValue(message), complete: vi.fn(), retry: vi.fn() };
  await processInterpretationJob(repo, { id: 'j1', messageId: 'm1', attempts: 1 }, interpret);
  expect(repo.retry).not.toHaveBeenCalled();
  return { result: repo.complete.mock.calls[0]?.[2] as MessageInterpretation, interpret };
}

describe('mensagens operacionais do grupo', () => {
  const photo = { mimeType: 'image/jpeg', data: 'Zm90bw==' };

  it('usa a foto citada pelo Pronto sem copiar chassi ou horário do histórico', async () => {
    const message = { ...input.message, body: 'PRONTO ✅', quotedKey: 'foto' };
    const { result, interpret } = await runGroupMessage({ ...input, message, context: [{ ...message, key: 'foto' }] }, []);
    expect(result).toEqual({ uncertain: false, vehicles: [operation('ready', { sourceMessageKeys: ['m1', 'foto'] })] });
    expect(interpret).not.toHaveBeenCalled();
  });

  it('encaminha o Pronto isolado para identificação sem escolher o último carro', async () => {
    const { result } = await runGroupMessage({ ...input, message: { ...input.message, body: 'Pronto' } }, [operation('ready', { plate: 'ABC1234' })]);
    expect(result.vehicles).toEqual([operation('ready')]);
  });

  it('cadastra o pedido “finalizar para entrega” com o sufixo informado', async () => {
    const message = { ...input.message, body: '0789 finalizar para entrega' };
    const { result, interpret } = await runGroupMessage({ ...input, message, image: photo }, [operation('ready')]);
    expect(result.vehicles).toEqual([operation('upsert', { vinSuffix: '0789', notes: 'finalizar para entrega' })]);
    expect(interpret).not.toHaveBeenCalled();
  });

  it.each(['Teste drive feito', 'Teste drive pronto'])('trata a legenda “%s” como conclusão do veículo da foto', async (body) => {
    const message = { ...input.message, body };
    const loadImage = vi.fn(async () => photo);
    const { result, interpret } = await runGroupMessage({ ...input, message, loadImage }, [operation('upsert', { plate: 'ABC1234' })]);
    expect(interpret).toHaveBeenCalledOnce();
    expect(loadImage).not.toHaveBeenCalled();
    expect(result.vehicles).toEqual([operation('ready', { plate: 'ABC1234' })]);
  });

  it('mantém uma conclusão ambígua para revisão quando a foto mostra dois carros', async () => {
    const message = { ...input.message, body: 'Pronto' };
    const { result } = await runGroupMessage({ ...input, message, image: photo }, [operation('upsert', { plate: 'ABC1234' }), operation('upsert', { plate: 'DEF1234' })]);
    expect(result).toEqual({ uncertain: true, vehicles: [operation('ready', { uncertain: true })] });
  });

  it('preserva os minutos quando a legenda da foto contém somente a hora da entrega', async () => {
    const message = { ...input.message, body: '10:30' };
    const { result } = await runGroupMessage({ ...input, message, image: photo }, [operation('upsert', { predictedDeliveryAt: '2026-11-04T10:00:00-03:00' })]);
    expect(result.vehicles[0]?.predictedDeliveryAt).toBe('2026-11-04T13:30:00.000Z');
  });

  it('deixa perguntas de andamento para a interpretação contextual', async () => {
    const message = { ...input.message, body: 'Teste drive pronto?' };
    const { result, interpret } = await runGroupMessage({ ...input, message }, []);
    expect(interpret).toHaveBeenCalledOnce();
    expect(result.vehicles).toHaveLength(0);
  });
});
