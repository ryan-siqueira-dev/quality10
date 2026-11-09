import { describe, expect, it } from 'vitest';
import { vehicleIdentifier } from './format';

describe('vehicleIdentifier', () => {
  it('exibe o código de chassi informado inteiro, sem cortar para oito caracteres', () => {
    expect(vehicleIdentifier({ plate: null, vin: 'VD0662334', vinSuffix: 'D0662334' })).toBe('VD0662334');
  });
  it('usa a placa formatada quando existe', () => {
    expect(
      vehicleIdentifier({ plate: 'ABC1D23', vin: 'LVUGTBHD6VD030171', vinSuffix: 'VD030171' }),
    ).toBe('ABC-1D23');
  });

  it('usa toda a identificação fornecida quando não há placa', () => {
    expect(
      vehicleIdentifier({ plate: null, vin: 'LVUGTBHD6VD030171', vinSuffix: 'VD030171' }),
    ).toBe('LVUGTBHD6VD030171');
    expect(vehicleIdentifier({ plate: null, vin: null, vinSuffix: 'VD665965' })).toBe(
      'VD665965',
    );
  });

  it('informa quando não há nenhuma identificação', () => {
    expect(vehicleIdentifier({ plate: null, vin: null, vinSuffix: null })).toBe('Sem identificação');
  });
});
