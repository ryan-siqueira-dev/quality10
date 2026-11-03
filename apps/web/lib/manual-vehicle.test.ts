import { describe, expect, it } from 'vitest';
import { parseManualVehicle } from './manual-vehicle';

const base = { plate: '', vin: '', employeeId: null, employeeName: null, predicted: '', notes: '', timezone: 'America/Sao_Paulo' };

describe('cadastro manual de veículo', () => {
  it('exige placa ou chassi', () => {
    expect(parseManualVehicle(base).error).toBeTruthy();
  });
  it('normaliza placa e aceita os dados opcionais', () => {
    const result = parseManualVehicle({ ...base, plate: 'abc-1d23', notes: ' Teste ', predicted: '2026-11-03T16:30' });
    expect(result.data).toMatchObject({ plate: 'ABC1D23', vin: null, notes: 'Teste', predictedDeliveryAt: '2026-11-03T19:30:00.000Z' });
  });
  it('aceita chassi válido e rejeita identificadores inválidos', () => {
    expect(parseManualVehicle({ ...base, vin: 'LVUGTBHD6VD030171' }).data?.vin).toBe('LVUGTBHD6VD030171');
    expect(parseManualVehicle({ ...base, vin: 'LVUGTBHD0VD030171' }).error).toBeTruthy();
    expect(parseManualVehicle({ ...base, plate: 'abc' }).error).toBeTruthy();
  });
});
