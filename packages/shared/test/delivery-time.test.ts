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

describe('delivery-time — padrões do grupo real (Lava-Car)', () => {
  const morning = new Date('2026-10-17T08:29:00-03:00');
  const afternoon = new Date('2026-10-17T14:07:00-03:00');

  it('reconhece hora e minuto separados por espaço (padrão dominante)', () => {
    expect(extractDeliveryTimeCandidates('Entrega 16 00')).toEqual([
      { hour: 16, minute: 0, matchedText: '16 00' },
    ]);
    expect(extractDeliveryTimeCandidates('Entrega 17 30')).toEqual([
      { hour: 17, minute: 30, matchedText: '17 30' },
    ]);
    expect(extractDeliveryTimeCandidates('Entrega 16 20')).toEqual([
      { hour: 16, minute: 20, matchedText: '16 20' },
    ]);
  });

  it('reconhece hora cheia após às/as sem minuto', () => {
    expect(extractDeliveryTimeCandidates('Entrega as 17')).toEqual([
      { hour: 17, minute: 0, matchedText: 'as 17' },
    ]);
    expect(extractDeliveryTimeCandidates('Entrega as 14')).toEqual([
      { hour: 14, minute: 0, matchedText: 'as 14' },
    ]);
  });

  it('reconhece ponto-e-vírgula como separador', () => {
    expect(extractDeliveryTimeCandidates('16;00')).toEqual([
      { hour: 16, minute: 0, matchedText: '16;00' },
    ]);
  });

  it('mantém formatos já suportados do chat real', () => {
    expect(extractDeliveryTimeCandidates('Entrega 15:00')[0]).toMatchObject({ hour: 15, minute: 0 });
    expect(extractDeliveryTimeCandidates('Entrega as 17:00')[0]).toMatchObject({ hour: 17, minute: 0 });
    expect(extractDeliveryTimeCandidates('Entrega as 16hrs')[0]).toMatchObject({ hour: 16, minute: 0 });
    expect(extractDeliveryTimeCandidates('17:30')[0]).toMatchObject({ hour: 17, minute: 30 });
    expect(extractDeliveryTimeCandidates('Entrega 17:30 horas')[0]).toMatchObject({ hour: 17, minute: 30 });
  });

  it('não casa códigos de estoque, modelos de carro ou datas como horário', () => {
    expect(extractDeliveryTimeCandidates('Para cliente \nC3 preto \nVB518313')).toEqual([]);
    expect(extractDeliveryTimeCandidates('Para cliente \n2008 branca\nTG579763')).toEqual([]);
    expect(extractDeliveryTimeCandidates('7075 \nCarro de cliente')).toEqual([]);
    expect(extractDeliveryTimeCandidates('Carro pegando duas vagas \nFavor estacionar corretamente')).toEqual([]);
    expect(extractDeliveryTimeCandidates('Aguardando')).toEqual([]);
  });

  it('usa data explícita dd/mm quando presente', () => {
    const result = extractDeliveryTime('Entrega 15/10 as 9 00', new Date('2026-10-10T10:00:00-03:00'), {
      tz: TZ,
    });
    expect(formatInTz(result as Date, 'yyyy-MM-dd HH:mm', TZ)).toBe('2026-10-15 09:00');
  });

  it('interpreta amanhã como dia seguinte, mesmo com horário já passado', () => {
    const result = extractDeliveryTime('Entrega amanhã tarde 14:00', afternoon, { tz: TZ });
    expect(formatInTz(result as Date, 'yyyy-MM-dd HH:mm', TZ)).toBe('2026-10-18 14:00');
  });

  it('interpreta hoje como o mesmo dia, sem roll para amanhã', () => {
    const result = extractDeliveryTime('Entrega hoje 09 00', new Date('2026-10-17T18:00:00-03:00'), {
      tz: TZ,
    });
    expect(formatInTz(result as Date, 'yyyy-MM-dd HH:mm', TZ)).toBe('2026-10-17 09:00');
  });

  it('mantém horário de hoje no mesmo dia quando ainda não passou', () => {
    const result = extractDeliveryTime('Entrega 12 00', morning, { tz: TZ });
    expect(formatInTz(result as Date, 'yyyy-MM-dd HH:mm', TZ)).toBe('2026-10-17 12:00');
  });

  it('ordena candidatos por ordem de aparição (primeiro horário vence)', () => {
    const result = extractDeliveryTime('Entrega 13 00 depois 14 30', morning, { tz: TZ });
    expect(formatInTz(result as Date, 'yyyy-MM-dd HH:mm', TZ)).toBe('2026-10-17 13:00');
  });
});
