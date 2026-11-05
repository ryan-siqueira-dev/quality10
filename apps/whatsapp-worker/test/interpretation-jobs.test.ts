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
  expect(mapInterpretationMessage({ message_key: 'm1', chat_jid: 'g@g.us', message_ts: '2026-11-04T12:00:00Z', body: 'Olá', quoted_message_key: null, media_path: null, kind: 'text', sender_name: 'Pessoa', sender_id: 'id' })).toMatchObject({ senderName: 'Pessoa', senderId: 'id' });
});
