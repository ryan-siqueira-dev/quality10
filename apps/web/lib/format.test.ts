import { describe, expect, it } from 'vitest';
import {
  deliveryTone,
  eventLabel,
  formatDateTime,
  formatMinutesTotal,
  formatMonthKey,
  statusLabel,
  waitLabel,
} from '@/lib/format';
import { availableTransitions, canTransition } from '@/lib/transitions';

describe('formatMinutesTotal', () => {
  it('formata minutos e horas', () => {
    expect(formatMinutesTotal(45)).toBe('45min');
    expect(formatMinutesTotal(0)).toBe('0min');
    expect(formatMinutesTotal(60)).toBe('1h 00min');
    expect(formatMinutesTotal(125)).toBe('2h 05min');
    expect(formatMinutesTotal(-10)).toBe('0min');
  });
});

describe('waitLabel', () => {
  it('calcula tempo de espera entre recebimento e agora', () => {
    const received = new Date('2026-10-16T10:00:00-03:00');
    const now = new Date('2026-10-16T12:30:00-03:00');
    expect(waitLabel(received, now)).toBe('2h 30min');
  });
});

describe('formatDateTime', () => {
  it('formata no fuso America/Sao_Paulo e trata nulos', () => {
    expect(formatDateTime(new Date('2026-10-16T15:00:00-03:00'))).toBe('16/10/2026 15:00');
    expect(formatDateTime(new Date('2026-10-16T18:00:00Z'))).toBe('16/10/2026 15:00');
    expect(formatDateTime(null)).toBe('—');
  });
});

describe('statusLabel', () => {
  it('traduz os status', () => {
    expect(statusLabel('waiting')).toBe('Aguardando');
    expect(statusLabel('washing')).toBe('Aguardando');
    expect(statusLabel('ready')).toBe('Pronto');
    expect(statusLabel('processing_error')).toBe('Erro de processamento');
  });
});

describe('deliveryTone', () => {
  const now = new Date('2026-10-16T12:00:00-03:00');

  it('marca atrasados e prazos próximos', () => {
    expect(deliveryTone(new Date('2026-10-16T11:00:00-03:00'), 'waiting', now, 30)).toBe('late');
    expect(deliveryTone(new Date('2026-10-16T12:15:00-03:00'), 'washing', now, 30)).toBe('soon');
    expect(deliveryTone(new Date('2026-10-16T18:00:00-03:00'), 'waiting', now, 30)).toBe('ok');
  });

  it('ignora veículos prontos ou sem previsão', () => {
    expect(deliveryTone(new Date('2026-10-16T11:00:00-03:00'), 'ready', now, 30)).toBe('none');
    expect(deliveryTone(null, 'waiting', now, 30)).toBe('none');
  });
});

describe('formatMonthKey', () => {
  it('converte chave de mês em rótulo curto', () => {
    expect(formatMonthKey('2026-10')).toBe('out/2026');
    expect(formatMonthKey('inválida')).toBe('inválida');
  });
});

describe('eventLabel', () => {
  it('descreve eventos de status e placa', () => {
    expect(eventLabel('status_changed', { from: 'waiting', to: 'ready' })).toBe(
      'Status alterado: Aguardando → Pronto',
    );
    expect(eventLabel('plate_corrected', { from: 'ABC1234', to: 'ABC1D23' })).toBe(
      'Placa corrigida: ABC1234 → ABC1D23',
    );
    expect(eventLabel('evento_desconhecido', {})).toBe('evento_desconhecido');
  });
});

describe('canTransition', () => {
  it('permite transições válidas e bloqueia retorno de pronto', () => {
    expect(canTransition('waiting', 'washing')).toBe(false);
    expect(canTransition('waiting', 'ready')).toBe(true);
    expect(canTransition('washing', 'ready')).toBe(true);
    expect(canTransition('ready', 'waiting')).toBe(true);
    expect(canTransition('ready', 'ready')).toBe(false);
    expect(canTransition('processing_error', 'washing')).toBe(false);
    expect(availableTransitions('waiting')).not.toContain('washing');
    expect(availableTransitions('washing')).toContain('ready');
  });
});
