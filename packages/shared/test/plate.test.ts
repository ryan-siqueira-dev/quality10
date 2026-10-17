import { describe, expect, it } from 'vitest';
import { detectPlateFormat, formatPlate, isValidPlate, normalizePlate, parsePlate } from '../src/plate.js';

describe('plate', () => {
  it('normaliza placas com símbolos e minúsculas', () => {
    expect(normalizePlate('abc-1d23')).toBe('ABC1D23');
    expect(normalizePlate('ABC 1234')).toBe('ABC1234');
  });

  it('valida formato Mercosul', () => {
    expect(parsePlate('ABC1D23')).toEqual({ plate: 'ABC1D23', format: 'mercosul' });
    expect(detectPlateFormat('ABC1D23')).toBe('mercosul');
  });

  it('valida formato antigo', () => {
    expect(parsePlate('ABC1234')).toEqual({ plate: 'ABC1234', format: 'antiga' });
    expect(detectPlateFormat('ABC-1234')).toBe('antiga');
  });

  it('rejeita placas inválidas', () => {
    expect(parsePlate('ABCD123')).toBeNull();
    expect(parsePlate('AB1234')).toBeNull();
    expect(parsePlate('ABC12345')).toBeNull();
    expect(isValidPlate('1234567')).toBe(false);
  });

  it('formata para exibição', () => {
    expect(formatPlate('ABC1D23')).toBe('ABC-1D23');
    expect(formatPlate('ABC1234')).toBe('ABC-1234');
  });
});
