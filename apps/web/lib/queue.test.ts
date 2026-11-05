import { describe, expect, it } from 'vitest';
import { dateRangeToIso, hasActiveFilters, parseQueueFilters, restoreQueueFilterQuery, sortQueue } from '@/lib/queue';
import { mapVehicle } from '@/lib/mappers';

function vehicle(id: string, predicted: string | null, received: string) {
  return mapVehicle({
    id,
    plate: 'ABC1D23',
    plate_raw: 'abc1d23',
    plate_status: 'confirmed' as const,
    vin: null,
    vin_suffix: null,
    model: null,
    color: null,
    photo_message_id: null,
    photo_path: null,
    employee_id: null,
    employee_name: null,
    received_at: received,
    predicted_delivery_at: predicted,
    washing_started_at: null,
    completed_at: null,
    status: 'waiting' as const,
    original_message_key: null,
    ocr_confidence: null,
    whatsapp_send_status: null,
    needs_review: false,
    notes: null,
    created_at: received,
    updated_at: received,
  });
}

describe('parseQueueFilters', () => {
  it('extrai filtros da query string', () => {
    const filters = parseQueueFilters({
      status: 'waiting',
      plate: ' abc ',
      dateFrom: '2026-10-01',
      dateTo: '2026-10-15',
    });
    expect(filters.status).toBe('waiting');
    expect(filters.plate).toBe('abc');
    expect(filters.dateFrom).toBe('2026-10-01');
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

describe('restoreQueueFilterQuery', () => {
  it('restaura filtros salvos quando a URL não tem filtros', () => {
    expect(restoreQueueFilterQuery('', 'status=waiting&plate=ABC')).toBe('status=waiting&plate=ABC');
  });
  it('prioriza filtros explícitos da URL e ignora a antiga revisão', () => {
    expect(restoreQueueFilterQuery('status=ready&needsReview=true', 'plate=ABC')).toBe('status=ready');
    expect(restoreQueueFilterQuery('', 'needsReview=true')).toBe('');
    expect(restoreQueueFilterQuery('clearFilters=1', 'plate=ABC')).toBe('');
  });
});

describe('hasActiveFilters', () => {
  it('detecta filtros presentes', () => {
    expect(hasActiveFilters({ plate: 'ABC' })).toBe(true);
    expect(hasActiveFilters({})).toBe(false);
    expect(hasActiveFilters({ plate: '' })).toBe(false);
  });
});

describe('sortQueue', () => {
  it('ordena por previsão de entrega crescente (13:00 antes de 14:30)', () => {
    const rows = [
      vehicle('c', '2026-10-16T14:30:00.000Z', '2026-10-16T10:00:00.000Z'),
      vehicle('a', '2026-10-16T13:00:00.000Z', '2026-10-16T11:00:00.000Z'),
      vehicle('b', '2026-10-16T17:00:00.000Z', '2026-10-16T09:00:00.000Z'),
    ];
    expect(sortQueue(rows).map((r) => r.id)).toEqual(['a', 'c', 'b']);
  });

  it('coloca previsões nulas no fim, desempatando por receivedAt', () => {
    const rows = [
      vehicle('null-old', null, '2026-10-16T08:00:00.000Z'),
      vehicle('with-time', '2026-10-16T18:00:00.000Z', '2026-10-16T12:00:00.000Z'),
      vehicle('null-new', null, '2026-10-16T11:00:00.000Z'),
    ];
    expect(sortQueue(rows).map((r) => r.id)).toEqual([
      'with-time',
      'null-old',
      'null-new',
    ]);
  });

  it('ordena os recebimentos mais recentes primeiro quando selecionado', () => {
    const rows = [
      vehicle('antigo', '2026-10-16T13:00:00.000Z', '2026-10-16T08:00:00.000Z'),
      vehicle('recente', null, '2026-10-16T11:00:00.000Z'),
    ];
    expect(sortQueue(rows, 'recent').map((r) => r.id)).toEqual(['recente', 'antigo']);
  });

  it('não altera o array de entrada', () => {
    const rows = [
      vehicle('b', '2026-10-16T14:30:00.000Z', '2026-10-16T10:00:00.000Z'),
      vehicle('a', '2026-10-16T13:00:00.000Z', '2026-10-16T11:00:00.000Z'),
    ];
    sortQueue(rows);
    expect(rows.map((r) => r.id)).toEqual(['b', 'a']);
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
