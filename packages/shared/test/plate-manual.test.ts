import { describe, expect, it } from 'vitest';
import {
  detectPlateFormat,
  formatPlate,
  isLikelyPlateToken,
  isValidPlate,
  normalizePlate,
  parsePlate,
} from '../src/plate.js';
import { plateCorrectionSchema, plateInputSchema } from '../src/schemas.js';

describe('normalizePlate/parsePlate — correção manual de placas', () => {
  it('normalizePlate remove separadores e caixa alta', () => {
    expect(normalizePlate('abc-1d23')).toBe('ABC1D23');
    expect(normalizePlate('ABC 1234')).toBe('ABC1234');
    expect(normalizePlate('abc.def1234')).toBe('ABCDEF1234');
    expect(normalizePlate('***')).toBe('');
    expect(normalizePlate('')).toBe('');
  });

  it('parsePlate aceita Mercosul e antiga com ou sem separador', () => {
    expect(parsePlate('ABC1D23')).toEqual({ plate: 'ABC1D23', format: 'mercosul' });
    expect(parsePlate('abc-1d23')).toEqual({ plate: 'ABC1D23', format: 'mercosul' });
    expect(parsePlate('ABC1234')).toEqual({ plate: 'ABC1234', format: 'antiga' });
    expect(parsePlate('abc 1234')).toEqual({ plate: 'ABC1234', format: 'antiga' });
  });

  it('parsePlate rejeita padrões que não são placa', () => {
    expect(parsePlate('')).toBeNull();
    expect(parsePlate('ABC123')).toBeNull();
    expect(parsePlate('ABC12345')).toBeNull();
    expect(parsePlate('ABCD123')).toBeNull();
    expect(parsePlate('AB1234')).toBeNull();
    expect(parsePlate('ABC12A3')).toBeNull();
    expect(parsePlate('1234567')).toBeNull();
    expect(isValidPlate('ABCD123')).toBe(false);
    expect(detectPlateFormat('XYZ')).toBeNull();
  });

  it('formatPlate formata placas válidas e devolve normalizado o resto', () => {
    expect(formatPlate('ABC1D23')).toBe('ABC-1D23');
    expect(formatPlate('abc1234')).toBe('ABC-1234');
    expect(formatPlate('ABC-1234')).toBe('ABC-1234');
    expect(formatPlate('xyz')).toBe('XYZ');
  });

  it('isLikelyPlateToken segue a validação de parsePlate', () => {
    expect(isLikelyPlateToken('ABC1D23')).toBe(true);
    expect(isLikelyPlateToken('ABC1234')).toBe(true);
    expect(isLikelyPlateToken('carro')).toBe(false);
  });
});

describe('plateInputSchema — entrada manual do formulário', () => {
  it('aceita ambos os formatos e normaliza a saída', () => {
    expect(plateInputSchema.parse('ABC1D23')).toBe('ABC1D23');
    expect(plateInputSchema.parse('abc-1d23')).toBe('ABC1D23');
    expect(plateInputSchema.parse('abc 1234')).toBe('ABC1234');
    expect(plateInputSchema.parse('  abc1234  ')).toBe('ABC1234');
    expect(plateInputSchema.parse('abc.1234')).toBe('ABC1234');
  });

  it('aceita código de estoque no lugar da placa', () => {
    expect(plateInputSchema.parse('vb518313')).toBe('VB518313');
    expect(plateInputSchema.parse('tg 570126')).toBe('TG570126');
    expect(plateInputSchema.safeParse('V').success).toBe(false);
    expect(plateInputSchema.safeParse('VB51831').success).toBe(false);
  });

  it('rejeita entradas fora do padrão', () => {
    expect(plateInputSchema.safeParse('ab1234').success).toBe(false);
    expect(plateInputSchema.safeParse('ABC12345').success).toBe(false);
    expect(plateInputSchema.safeParse('ABCD1234').success).toBe(false);
    expect(plateInputSchema.safeParse('ABC12A3').success).toBe(false);
    expect(plateInputSchema.safeParse('').success).toBe(false);
    expect(plateInputSchema.safeParse('1234567').success).toBe(false);
    expect(plateInputSchema.parse('ABC--1234')).toBe('ABC1234');
    expect(plateInputSchema.safeParse('A'.repeat(40)).success).toBe(false);
    expect(plateInputSchema.safeParse(1234567 as unknown as string).success).toBe(false);
  });

  it('plateCorrectionSchema valida o objeto de correção', () => {
    const parsed = plateCorrectionSchema.parse({ plate: 'abc-1234' });
    expect(parsed.plate).toBe('ABC1234');
    expect(plateCorrectionSchema.safeParse({}).success).toBe(false);
    expect(plateCorrectionSchema.safeParse({ plate: 'nope' }).success).toBe(false);
  });
});
