import { describe, expect, it } from 'vitest';
import {
  isVehicleList,
  parseVehicleList,
  resolveListEntryDeliveryAt,
} from '../src/vehicle-list.js';

const TZ = 'America/Sao_Paulo';

const LIST = `ENTREGA DE SEXTA

LVUGTBHD6VD030171            30/10/2026    09:00 - OMODA PRATA
LNNBBDEE8VC013802            30/10/2026    10:30 - JAECOO PRATA
LVUGTBHD0VD014595            30/10/2026    16:30 - OMODA BRANCO - ESTA NO SHOWROOM
LVUGTBHD1VD022799 - omoda preto - 17:30

ENTREGA DE SABADO
LNNBBDEE6VC015466            31/10/2026    09:00 - JAECOO CINZA`;

describe('lista de veículos em texto', () => {
  it('extrai um veículo por linha com data, horário, modelo, cor e observações', () => {
    const entries = parseVehicleList(LIST);
    expect(entries.map((entry) => entry.vin)).toEqual([
      'LVUGTBHD6VD030171',
      'LNNBBDEE8VC013802',
      'LVUGTBHD0VD014595',
      'LVUGTBHD1VD022799',
      'LNNBBDEE6VC015466',
    ]);
    expect(entries.every((entry) => entry.checkDigitValid)).toBe(true);
    expect(entries[0]).toMatchObject({
      date: { day: 30, month: 10, year: 2026 },
      time: { hour: 9, minute: 0 },
      model: 'OMODA',
      color: 'PRATA',
      notes: null,
    });
    expect(entries[2]).toMatchObject({ model: 'OMODA', color: 'BRANCO', notes: 'ESTA NO SHOWROOM' });
  });

  it('usa o dia do cabeçalho quando a linha não tem data', () => {
    const entries = parseVehicleList(LIST);
    expect(entries[3]).toMatchObject({
      date: null,
      weekday: 5,
      time: { hour: 17, minute: 30 },
      model: 'OMODA',
      color: 'PRETO',
    });
    expect(entries[4]?.weekday).toBeNull();
  });

  it('resolve a data de entrega no fuso de São Paulo', () => {
    const entries = parseVehicleList(LIST);
    const ts = new Date('2026-10-29T10:00:00-03:00');
    expect(resolveListEntryDeliveryAt(entries[0]!, ts, TZ)?.toISOString()).toBe(
      new Date('2026-10-30T09:00:00-03:00').toISOString(),
    );
    expect(resolveListEntryDeliveryAt(entries[3]!, ts, TZ)?.toISOString()).toBe(
      new Date('2026-10-30T17:30:00-03:00').toISOString(),
    );
  });

  it('linha sem horário fica sem previsão de entrega', () => {
    const [entry] = parseVehicleList('LVUGTBHD6VD030171 - OMODA PRATA');
    expect(entry?.time).toBeNull();
    expect(resolveListEntryDeliveryAt(entry!, new Date(), TZ)).toBeNull();
  });

  it('marca dígito verificador inválido sem descartar a linha', () => {
    const [entry] = parseVehicleList('LVUGTBHD5VD030171 30/10/2026 09:00 - OMODA PRATA');
    expect(entry).toMatchObject({ vin: 'LVUGTBHD5VD030171', checkDigitValid: false });
  });

  it('aceita listas que informam somente a numeração do vidro', () => {
    const entries = parseVehicleList(
      'ENTREGA DE SEXTA\nVD665965 30/10/2026 09:00 - OMODA PRATA\nVC019144 30/10/2026 10:00 - JAECOO CINZA',
    );
    expect(entries).toMatchObject([
      { vin: null, vinSuffix: 'VD665965', checkDigitValid: true },
      { vin: null, vinSuffix: 'VC019144', checkDigitValid: true },
    ]);
  });

  it('texto comum não é lista', () => {
    expect(parseVehicleList('entrega 16h')).toEqual([]);
    expect(parseVehicleList('Lavar até às 17:30')).toEqual([]);
    expect(parseVehicleList(null)).toEqual([]);
    expect(isVehicleList('vc019144 lavar')).toBe(false);
    expect(isVehicleList('LVUGTBHD6VD030171 17h30')).toBe(false);
    expect(isVehicleList('VD665965 17h30')).toBe(false);
    expect(isVehicleList(LIST)).toBe(true);
  });
});
