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

describe('associateMessages — ordens e vínculos', () => {
  it('anexo→horário: foto antes do texto consome o texto e usa sender_window', () => {
    const photoTs = new Date('2026-10-16T13:00:00-03:00');
    const textTs = new Date('2026-10-16T13:10:00-03:00');
    const result = associateMessages(
      [
        msg({ messageKey: 'p1', ts: photoTs, kind: 'image', mediaPath: 'a.jpg' }),
        msg({ messageKey: 't1', ts: textTs, kind: 'text', body: 'entrega 17h' }),
      ],
      { windowMinutes: 15 },
    );
    const c = result.candidates[0];
    expect(c?.reason).toBe('sender_window');
    expect(c?.deliveryMessageKey).toBe('t1');
    expect(c?.relatedMessageKeys).toEqual(['t1']);
    expect(result.unmatchedMessageKeys).not.toContain('t1');
  });

  it('horário→anexo: texto antes da foto também é associado', () => {
    const textTs = new Date('2026-10-16T13:00:00-03:00');
    const photoTs = new Date('2026-10-16T13:12:00-03:00');
    const result = associateMessages(
      [
        msg({ messageKey: 't1', ts: textTs, kind: 'text', body: 'sai às 18h' }),
        msg({ messageKey: 'p1', ts: photoTs, kind: 'image', mediaPath: 'a.jpg' }),
      ],
      { windowMinutes: 15 },
    );
    expect(result.candidates[0]?.deliveryMessageKey).toBe('t1');
    expect(result.candidates[0]?.reason).toBe('sender_window');
    expect(result.unmatchedMessageKeys).not.toContain('t1');
  });

  it('resposta citada: foto citando texto com horário usa reason quoted', () => {
    const textTs = new Date('2026-10-16T13:00:00-03:00');
    const photoTs = new Date('2026-10-16T13:20:00-03:00');
    const result = associateMessages(
      [
        msg({ messageKey: 't1', ts: textTs, kind: 'text', body: 'entrega 17h' }),
        msg({
          messageKey: 'p1',
          ts: photoTs,
          kind: 'image',
          mediaPath: 'a.jpg',
          quotedMessageKey: 't1',
        }),
      ],
      { windowMinutes: 5 },
    );
    const c = result.candidates[0];
    expect(c?.reason).toBe('quoted');
    expect(c?.deliveryMessageKey).toBe('t1');
    expect(c?.relatedMessageKeys).toEqual(['t1']);
  });

  it('horário no próprio anexo vence sobre texto citado com horário', () => {
    const textTs = new Date('2026-10-16T13:00:00-03:00');
    const photoTs = new Date('2026-10-16T13:20:00-03:00');
    const result = associateMessages(
      [
        msg({ messageKey: 't1', ts: textTs, kind: 'text', body: 'entrega 17h' }),
        msg({
          messageKey: 'p1',
          ts: photoTs,
          kind: 'image',
          body: 'entrega 16h',
          mediaPath: 'a.jpg',
          quotedMessageKey: 't1',
        }),
      ],
      { windowMinutes: 5 },
    );
    const c = result.candidates[0];
    expect(c?.reason).toBe('same_message');
    expect(c?.deliveryMessageKey).toBe('p1');
    expect(c?.predictedDeliveryAt?.toISOString()).toBe(
      new Date('2026-10-16T16:00:00-03:00').toISOString(),
    );
  });

  it('resposta citada sem horário não gera vínculo', () => {
    const textTs = new Date('2026-10-16T13:00:00-03:00');
    const photoTs = new Date('2026-10-16T13:20:00-03:00');
    const result = associateMessages(
      [
        msg({ messageKey: 't1', ts: textTs, kind: 'text', body: 'combinado' }),
        msg({
          messageKey: 'p1',
          ts: photoTs,
          kind: 'image',
          mediaPath: 'a.jpg',
          quotedMessageKey: 't1',
        }),
      ],
      { windowMinutes: 5 },
    );
    expect(result.candidates[0]?.predictedDeliveryAt).toBeNull();
    expect(result.candidates[0]?.reason).toBeNull();
    expect(result.unmatchedMessageKeys).toContain('t1');
  });
});

describe('associateMessages — janela temporal', () => {
  it('não associa texto fora da janela', () => {
    const photoTs = new Date('2026-10-16T13:00:00-03:00');
    const textTs = new Date('2026-10-16T13:20:00-03:00');
    const result = associateMessages(
      [
        msg({ messageKey: 'p1', ts: photoTs, kind: 'image', mediaPath: 'a.jpg' }),
        msg({ messageKey: 't1', ts: textTs, kind: 'text', body: 'entrega 16h' }),
      ],
      { windowMinutes: 15 },
    );
    expect(result.candidates[0]?.predictedDeliveryAt).toBeNull();
    expect(result.candidates[0]?.deliveryMessageKey).toBeNull();
    expect(result.unmatchedMessageKeys).toContain('t1');
  });

  it('inclui texto exatamente no limite da janela', () => {
    const photoTs = new Date('2026-10-16T13:00:00-03:00');
    const textTs = new Date('2026-10-16T13:15:00-03:00');
    const result = associateMessages(
      [
        msg({ messageKey: 'p1', ts: photoTs, kind: 'image', mediaPath: 'a.jpg' }),
        msg({ messageKey: 't1', ts: textTs, kind: 'text', body: 'entrega 16h' }),
      ],
      { windowMinutes: 15 },
    );
    expect(result.candidates[0]?.deliveryMessageKey).toBe('t1');
    expect(result.candidates[0]?.reason).toBe('sender_window');
  });

  it('marca ambiguidade e escolhe o texto mais próximo quando há vários na janela', () => {
    const photoTs = new Date('2026-10-16T13:00:00-03:00');
    const result = associateMessages(
      [
        msg({ messageKey: 'p1', ts: photoTs, kind: 'image', mediaPath: 'a.jpg' }),
        msg({
          messageKey: 't1',
          ts: new Date('2026-10-16T13:05:00-03:00'),
          kind: 'text',
          body: 'entrega 15h',
        }),
        msg({
          messageKey: 't2',
          ts: new Date('2026-10-16T13:10:00-03:00'),
          kind: 'text',
          body: 'entrega 16h',
        }),
      ],
      { windowMinutes: 15 },
    );
    const c = result.candidates[0];
    expect(c?.deliveryMessageKey).toBe('t1');
    expect(c?.ambiguous).toBe(true);
    expect(c?.reason).toBe('sender_window');
  });

  it('considera a mesma pessoa quando o nome normaliza igual e não há senderId', () => {
    const photoTs = new Date('2026-10-16T13:00:00-03:00');
    const result = associateMessages(
      [
        msg({
          messageKey: 'p1',
          ts: photoTs,
          kind: 'image',
          mediaPath: 'a.jpg',
          senderId: null,
          senderName: 'JOÃO',
        }),
        msg({
          messageKey: 't1',
          ts: new Date('2026-10-16T13:10:00-03:00'),
          kind: 'text',
          body: 'entrega 17h',
          senderId: null,
          senderName: ' joão ',
        }),
      ],
      { windowMinutes: 15 },
    );
    expect(result.candidates[0]?.deliveryMessageKey).toBe('t1');
    expect(result.candidates[0]?.reason).toBe('sender_window');
  });
});

describe('associateMessages — correspondência de placa', () => {
  it('prefere texto cuja placa do corpo bate com a placa do corpo da foto', () => {
    const photoTs = new Date('2026-10-16T13:00:00-03:00');
    const result = associateMessages(
      [
        msg({
          messageKey: 'p1',
          ts: photoTs,
          kind: 'image',
          body: 'placa ABC1234',
          mediaPath: 'a.jpg',
        }),
        msg({
          messageKey: 't1',
          ts: new Date('2026-10-16T13:02:00-03:00'),
          kind: 'text',
          body: 'XYZ9999 pra 15h',
        }),
        msg({
          messageKey: 't2',
          ts: new Date('2026-10-16T13:10:00-03:00'),
          kind: 'text',
          body: 'ABC1234 pra 16h',
        }),
      ],
      { windowMinutes: 15 },
    );
    const c = result.candidates[0];
    expect(c?.reason).toBe('plate_match');
    expect(c?.deliveryMessageKey).toBe('t2');
    expect(c?.ambiguous).toBe(true);
  });

  it('placa da foto vem do plateHint quando presente', () => {
    const photoTs = new Date('2026-10-16T13:00:00-03:00');
    const result = associateMessages(
      [
        msg({
          messageKey: 'p1',
          ts: photoTs,
          kind: 'image',
          body: 'foto do carro ABC1234',
          mediaPath: 'a.jpg',
          plateHint: 'ABC1D23',
          ocrConfidence: 0.88,
        }),
      ],
      { windowMinutes: 15 },
    );
    const c = result.candidates[0];
    expect(c?.plate).toBe('ABC1D23');
    expect(c?.plateConfidence).toBe(0.88);
  });

  it('candidato sem horário e sem placa continua válido para revisão', () => {
    const ts = new Date('2026-10-16T13:00:00-03:00');
    const result = associateMessages(
      [msg({ messageKey: 'p1', ts, kind: 'image', mediaPath: 'a.jpg' })],
      { windowMinutes: 15 },
    );
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      photoMessageKey: 'p1',
      deliveryMessageKey: null,
      predictedDeliveryAt: null,
      plate: null,
      ambiguous: false,
      reason: null,
    });
  });
});
