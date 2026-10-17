import { describe, expect, it } from 'vitest';
import { extractDeliveryTime, extractDeliveryTimeCandidates } from '../src/delivery-time.js';
import { formatInTz } from '../src/dates.js';

const TZ = 'America/Sao_Paulo';

describe('delivery-time', () => {
  const messageTs = new Date('2026-10-16T14:00:00-03:00');

  it('extrai horários em formatos comuns', () => {
    expect(extractDeliveryTimeCandidates('entrega 16h30')).toEqual([
      { hour: 16, minute: 30, matchedText: '16h30' },
    ]);
    expect(extractDeliveryTimeCandidates('pra as 15h')).toEqual([
      { hour: 15, minute: 0, matchedText: 'as 15h' },
    ]);
    expect(extractDeliveryTimeCandidates('16:45 no máximo')).toEqual([
      { hour: 16, minute: 45, matchedText: '16:45' },
    ]);
  });

  it('retorna null sem horário', () => {
    expect(extractDeliveryTime('carro do joão', messageTs)).toBeNull();
    expect(extractDeliveryTimeCandidates('falta pouco')).toEqual([]);
  });

  it('monta data no fuso configurado', () => {
    const result = extractDeliveryTime('deixa pronto até 17h', messageTs, { tz: TZ });
    expect(result).not.toBeNull();
    expect(formatInTz(result as Date, 'yyyy-MM-dd HH:mm', TZ)).toBe('2026-10-16 17:00');
  });

  it('rola horário passado para o próximo dia', () => {
    const lateMessage = new Date('2026-10-16T18:30:00-03:00');
    const result = extractDeliveryTime('pra 10h da manhã', lateMessage, { tz: TZ });
    expect(formatInTz(result as Date, 'yyyy-MM-dd HH:mm', TZ)).toBe('2026-10-17 10:00');
  });

  it('mantém horário ligeiramente anterior à mensagem no mesmo dia', () => {
    const result = extractDeliveryTime('entrega 13h45', messageTs, { tz: TZ });
    expect(formatInTz(result as Date, 'yyyy-MM-dd HH:mm', TZ)).toBe('2026-10-16 13:45');
  });

  it('ignora horas inválidas', () => {
    expect(extractDeliveryTimeCandidates('as 25h')).toEqual([]);
    expect(extractDeliveryTimeCandidates('às 12:75')).toEqual([]);
  });
});
