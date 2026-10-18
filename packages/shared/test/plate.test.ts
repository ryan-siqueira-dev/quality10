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

  it('valida código de estoque (2 letras + 6 dígitos)', () => {
    expect(parsePlate('VB518313')).toEqual({ plate: 'VB518313', format: 'codigo' });
    expect(parsePlate('tg570126')).toEqual({ plate: 'TG570126', format: 'codigo' });
    expect(parsePlate('TA-011277')).toEqual({ plate: 'TA011277', format: 'codigo' });
    expect(detectPlateFormat('VA001985')).toBe('codigo');
  });

  it('rejeita placas inválidas', () => {
    expect(parsePlate('ABCD123')).toBeNull();
    expect(parsePlate('AB1234')).toBeNull();
    expect(parsePlate('ABC12345')).toBeNull();
    expect(parsePlate('VB51831')).toBeNull();
    expect(parsePlate('V5518313')).toBeNull();
    expect(isValidPlate('1234567')).toBe(false);
  });

  it('formata para exibição', () => {
    expect(formatPlate('ABC1D23')).toBe('ABC-1D23');
    expect(formatPlate('ABC1234')).toBe('ABC-1234');
    expect(formatPlate('VB518313')).toBe('VB518313');
  });
});
