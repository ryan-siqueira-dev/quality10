import { describe, expect, it } from 'vitest';
import { photoDeliveryTime } from './manual-photo';

describe('horário de entrega de foto manual', () => {
  it('usa o mesmo fuso e virada de dia do WhatsApp', () => {
    const now = new Date('2026-11-03T18:00:00Z');
    expect(photoDeliveryTime('16:30', now, 'America/Sao_Paulo')).toBe('2026-11-03T19:30:00.000Z');
    expect(photoDeliveryTime('12:00', now, 'America/Sao_Paulo')).toBe('2026-11-04T15:00:00.000Z');
  });
  it('rejeita horários inválidos', () => {
    expect(photoDeliveryTime('25:00', new Date(), 'America/Sao_Paulo')).toBeNull();
  });
});
