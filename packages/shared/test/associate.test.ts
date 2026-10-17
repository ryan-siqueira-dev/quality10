import { describe, expect, it } from 'vitest';
import { associateMessages, type IncomingMessage } from '../src/associate.js';

function msg(partial: Partial<IncomingMessage> & { messageKey: string; ts: Date }): IncomingMessage {
  return {
    senderId: '5511999990000@s.whatsapp.net',
    senderName: 'João',
    chatJid: 'group@g.us',
    kind: 'text',
    body: null,
    mediaPath: null,
    quotedMessageKey: null,
    ...partial,
  };
}

describe('associateMessages', () => {
  it('associa foto e horário na mesma mensagem', () => {
    const ts = new Date('2026-10-16T13:00:00-03:00');
    const result = associateMessages(
      [msg({ messageKey: 'm1', ts, kind: 'image', body: 'entrega 16h', mediaPath: 'a.jpg' })],
      { windowMinutes: 15 },
    );
    expect(result.candidates).toHaveLength(1);
    const c = result.candidates[0];
    expect(c?.reason).toBe('same_message');
    expect(c?.predictedDeliveryAt).not.toBeNull();
    expect(c?.photoMessageKey).toBe('m1');
    expect(result.unmatchedMessageKeys).toEqual([]);
  });

  it('associa horário enviado depois da foto na janela do remetente', () => {
    const photoTs = new Date('2026-10-16T13:00:00-03:00');
    const textTs = new Date('2026-10-16T13:10:00-03:00');
    const result = associateMessages(
      [
        msg({ messageKey: 'p1', ts: photoTs, kind: 'image', mediaPath: 'a.jpg' }),
        msg({ messageKey: 't1', ts: textTs, kind: 'text', body: 'pra 17h' }),
      ],
      { windowMinutes: 15 },
    );
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.reason).toBe('sender_window');
    expect(result.candidates[0]?.deliveryMessageKey).toBe('t1');
  });

  it('associa horário enviado antes da foto', () => {
    const textTs = new Date('2026-10-16T13:00:00-03:00');
    const photoTs = new Date('2026-10-16T13:05:00-03:00');
    const result = associateMessages(
      [
        msg({ messageKey: 't1', ts: textTs, kind: 'text', body: 'o carro do ze entrega 18h' }),
        msg({ messageKey: 'p1', ts: photoTs, kind: 'image', mediaPath: 'a.jpg' }),
      ],
      { windowMinutes: 15 },
    );
    expect(result.candidates[0]?.deliveryMessageKey).toBe('t1');
  });

  it('usa resposta citada como vínculo preferencial', () => {
    const photoTs = new Date('2026-10-16T13:00:00-03:00');
    const replyTs = new Date('2026-10-16T13:20:00-03:00');
    const result = associateMessages(
      [
        msg({ messageKey: 'p1', ts: photoTs, kind: 'image', mediaPath: 'a.jpg' }),
        msg({
          messageKey: 'r1',
          ts: replyTs,
          kind: 'text',
          body: 'sai às 19h',
          quotedMessageKey: 'p1',
        }),
      ],
      { windowMinutes: 5 },
    );
    expect(result.candidates[0]?.reason).toBe('quoted');
    expect(result.candidates[0]?.deliveryMessageKey).toBe('r1');
    expect(result.candidates[0]?.ambiguous).toBe(false);
  });

  it('prefere correspondência de placa dentro da janela', () => {
    const photoTs = new Date('2026-10-16T13:00:00-03:00');
    const result = associateMessages(
      [
        msg({
          messageKey: 'p1',
          ts: photoTs,
          kind: 'image',
          mediaPath: 'a.jpg',
          plateHint: 'ABC1D23',
        }),
        msg({ messageKey: 't1', ts: photoTs, kind: 'text', body: 'outro carro 15h' }),
        msg({
          messageKey: 't2',
          ts: new Date('2026-10-16T13:02:00-03:00'),
          kind: 'text',
          body: 'ABC1D23 fica pra 16h',
        }),
      ],
      { windowMinutes: 15 },
    );
    expect(result.candidates[0]?.reason).toBe('plate_match');
    expect(result.candidates[0]?.deliveryMessageKey).toBe('t2');
    expect(result.candidates[0]?.ambiguous).toBe(true);
  });

  it('não associa mensagens de remetentes diferentes sem placa/citação', () => {
    const ts = new Date('2026-10-16T13:00:00-03:00');
    const result = associateMessages(
      [
        msg({ messageKey: 'p1', ts, kind: 'image', mediaPath: 'a.jpg' }),
        msg({
          messageKey: 't1',
          ts: new Date('2026-10-16T13:05:00-03:00'),
          kind: 'text',
          body: 'entrega 16h',
          senderName: 'Maria',
          senderId: '5511888880000@s.whatsapp.net',
        }),
      ],
      { windowMinutes: 15 },
    );
    expect(result.candidates[0]?.predictedDeliveryAt).toBeNull();
    expect(result.unmatchedMessageKeys).toContain('t1');
  });

  it('marca ambiguidade quando há múltiplos horários candidatos', () => {
    const ts = new Date('2026-10-16T13:00:00-03:00');
    const result = associateMessages(
      [
        msg({ messageKey: 'p1', ts, kind: 'image', body: '16h ou 17h', mediaPath: 'a.jpg' }),
      ],
      { windowMinutes: 15 },
    );
    expect(result.candidates[0]?.ambiguous).toBe(true);
  });

  it('mantém foto sem horário como candidata sem previsão', () => {
    const ts = new Date('2026-10-16T13:00:00-03:00');
    const result = associateMessages(
      [msg({ messageKey: 'p1', ts, kind: 'image', mediaPath: 'a.jpg' })],
      { windowMinutes: 15 },
    );
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.predictedDeliveryAt).toBeNull();
  });
});
