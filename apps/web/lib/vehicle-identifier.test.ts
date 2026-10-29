import { describe, expect, it } from 'vitest';
import { vehicleIdentifier } from './format';

describe('vehicleIdentifier', () => {
  it('usa a placa formatada quando existe', () => {
    expect(
      vehicleIdentifier({ plate: 'ABC1D23', vin: 'LVUGTBHD6VD030171', vinSuffix: 'VD030171' }),
    ).toBe('ABC-1D23');
  });

  it('usa o sufixo do chassi, o mesmo que aparece no vidro, quando não há placa', () => {
    expect(
      vehicleIdentifier({ plate: null, vin: 'LVUGTBHD6VD030171', vinSuffix: 'VD030171' }),
    ).toBe('Chassi final VD030171');
    expect(vehicleIdentifier({ plate: null, vin: null, vinSuffix: 'VD665965' })).toBe(
      'Chassi final VD665965',
    );
  });

  it('informa quando não há nenhuma identificação', () => {
    expect(vehicleIdentifier({ plate: null, vin: null, vinSuffix: null })).toBe('Sem identificação');
  });
});
