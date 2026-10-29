import { describe, expect, it } from 'vitest';
import { associateMessages, type IncomingMessage } from '../src/associate.js';

function msg(partial: Partial<IncomingMessage> & Pick<IncomingMessage, 'messageKey' | 'kind'>): IncomingMessage {
  return {
    senderId: null,
    senderName: 'Carol',
    chatJid: 'group@g.us',
    ts: new Date('2026-10-29T14:00:00-03:00'),
    body: null,
    mediaPath: null,
    quotedMessageKey: null,
    ...partial,
  };
}

describe('associação com listas de veículos', () => {
  it('lista de texto não vira horário de entrega de uma foto', () => {
    const result = associateMessages(
      [
        msg({
          messageKey: 'list',
          kind: 'text',
          body: 'LVUGTBHD6VD030171 30/10/2026 09:00 - OMODA PRATA\nLNNBBDEE8VC013802 30/10/2026 10:30 - JAECOO PRATA',
          ts: new Date('2026-10-29T14:00:00-03:00'),
        }),
        msg({ messageKey: 'photo', kind: 'image', body: null, ts: new Date('2026-10-29T14:02:00-03:00') }),
      ],
      { windowMinutes: 15 },
    );
    expect(result.candidates[0]).toMatchObject({ predictedDeliveryAt: null, reason: null });
    expect(result.unmatchedMessageKeys).toContain('list');
  });

  it('foto com sufixo do chassi casa com o texto de horário de mesmo sufixo', () => {
    const result = associateMessages(
      [
        msg({ messageKey: 'text', kind: 'text', body: 'vc019144 17h30', ts: new Date('2026-10-29T14:00:00-03:00') }),
        msg({
          messageKey: 'photo',
          kind: 'image',
          body: 'Lavação de preparação para aplicação de película - vc019144',
          ts: new Date('2026-10-29T14:08:00-03:00'),
        }),
      ],
      { windowMinutes: 15, tz: 'America/Sao_Paulo' },
    );
    expect(result.candidates[0]).toMatchObject({
      reason: 'plate_match',
      vinSuffix: 'VC019144',
      deliveryMessageKey: 'text',
    });
    expect(result.candidates[0]?.predictedDeliveryAt?.toISOString()).toBe(
      new Date('2026-10-29T17:30:00-03:00').toISOString(),
    );
  });

  it('expõe o chassi da legenda no candidato', () => {
    const [candidate] = associateMessages(
      [
        msg({
          messageKey: 'photo',
          kind: 'image',
          body: 'LVUGTBHD6VD030171 entrega 16h',
        }),
      ],
      { windowMinutes: 15 },
    ).candidates;
    expect(candidate).toMatchObject({ vin: 'LVUGTBHD6VD030171', vinSuffix: 'VD030171' });
  });
});
