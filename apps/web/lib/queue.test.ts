import { describe, expect, it } from 'vitest';
import { dateRangeToIso, hasActiveFilters, parseQueueFilters } from '@/lib/queue';

describe('parseQueueFilters', () => {
  it('extrai filtros da query string', () => {
    const filters = parseQueueFilters({
      status: 'waiting',
      plate: ' abc ',
      dateFrom: '2026-10-01',
      dateTo: '2026-10-15',
      needsReview: 'true',
    });
    expect(filters.status).toBe('waiting');
    expect(filters.plate).toBe('abc');
    expect(filters.dateFrom).toBe('2026-10-01');
    expect(filters.needsReview).toBe(true);
  });

  it('descarta filtros inválidos sem lançar erro', () => {
    const filters = parseQueueFilters({ status: 'inexistente', dateFrom: '16/10/2026' });
    expect(filters).toEqual({});
    expect(hasActiveFilters(filters)).toBe(false);
  });

  it('ignora lista de valores repetidos usando o primeiro', () => {
    const filters = parseQueueFilters({ plate: ['ABC1D23', 'XYZ9A99'] });
    expect(filters.plate).toBe('ABC1D23');
  });
});

describe('hasActiveFilters', () => {
  it('detecta filtros presentes', () => {
    expect(hasActiveFilters({ plate: 'ABC' })).toBe(true);
    expect(hasActiveFilters({})).toBe(false);
    expect(hasActiveFilters({ plate: '' })).toBe(false);
  });
});

describe('dateRangeToIso', () => {
  it('converte datas do dia no fuso America/Sao_Paulo', () => {
    const range = dateRangeToIso('2026-10-16', '2026-10-16');
    expect(range.start).toBe('2026-10-16T03:00:00.000Z');
    expect(range.end).toBe('2026-10-17T03:00:00.000Z');
  });

  it('retorna vazio quando não há datas', () => {
    expect(dateRangeToIso(undefined, undefined)).toEqual({});
  });
});
