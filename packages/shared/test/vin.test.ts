import { describe, expect, it } from 'vitest';
import {
  identifiersFromText,
  parseVin,
  parseVinSuffix,
  parseReportedChassis,
  sharesIdentifier,
  vinCheckDigitValid,
  vinFromReading,
} from '../src/vin.js';

const VIN_OK = 'LVUGTBHD6VD030171';

describe('chassi informado', () => {
  it('preserva códigos de 9 a 16 caracteres sem tratá-los como VIN completo', () => {
    expect(parseReportedChassis(' vd0662334 ')).toBe('VD0662334');
    expect(parseVin('VD0662334')).toBeNull();
    expect(parseReportedChassis(VIN_OK)).toBe(VIN_OK);
    expect(parseReportedChassis('VD665965')).toBeNull();
    expect(parseReportedChassis('VD066233I')).toBeNull();
    expect(parseReportedChassis('LVUGTBHD6VD0301711')).toBeNull();
  });
});

describe('chassi (VIN)', () => {
  it('aceita chassi com dígito verificador válido (ISO 3779)', () => {
    expect(vinCheckDigitValid(VIN_OK)).toBe(true);
    expect(parseVin(` ${VIN_OK.toLowerCase()} `)).toEqual({ vin: VIN_OK, checkDigitValid: true });
  });

  it('marca dígito verificador inválido e rejeita letras I, O e Q', () => {
    expect(parseVin('LVUGTBHD5VD030171')).toEqual({ vin: 'LVUGTBHD5VD030171', checkDigitValid: false });
    expect(parseVin('LVUGTBHDOVD030171')).toBeNull();
    expect(parseVin('LVUGTBHD6VD03017')).toBeNull();
  });

  it('reconhece o sufixo de 8 caracteres do adesivo do vidro', () => {
    expect(parseVinSuffix('VD665965')).toBe('VD665965');
    expect(parseVinSuffix('*VD665965*')).toBe('VD665965');
    expect(parseVinSuffix('12345678')).toBeNull();
    expect(parseVinSuffix('VD66596')).toBeNull();
  });

  it('só aceita leitura de OCR com chassi completo válido ou sufixo', () => {
    expect(vinFromReading(VIN_OK)).toEqual({ vin: VIN_OK, vinSuffix: 'VD030171' });
    expect(vinFromReading('LVUGTBHD5VD030171')).toEqual({ vin: null, vinSuffix: null });
    expect(vinFromReading('*VD665965*')).toEqual({ vin: null, vinSuffix: 'VD665965' });
    expect(vinFromReading(null)).toEqual({ vin: null, vinSuffix: null });
  });

  it('extrai identificadores de legendas e mensagens', () => {
    expect(
      identifiersFromText('Lavação de preparação para aplicação de película - vc019144'),
    ).toEqual({ plate: null, vin: null, vinSuffix: 'VC019144' });
    expect(identifiersFromText(`chassi ${VIN_OK}`)).toEqual({
      plate: null,
      vin: VIN_OK,
      vinSuffix: 'VD030171',
    });
    expect(identifiersFromText('Lavar até às 17:30')).toEqual({
      plate: null,
      vin: null,
      vinSuffix: null,
    });
    expect(identifiersFromText('carro ABC1D23 entrega 16h')).toEqual({
      plate: 'ABC1D23',
      vin: null,
      vinSuffix: null,
    });
  });

  it('não trata o código do vidro como placa', () => {
    expect(identifiersFromText('vidro VD665965')).toEqual({
      plate: null,
      vin: null,
      vinSuffix: 'VD665965',
    });
  });

  it('considera o mesmo veículo quando chassi, sufixo ou placa coincidem', () => {
    const suffixOnly = { plate: null, vin: null, vinSuffix: 'VD030171' };
    const full = identifiersFromText(VIN_OK);
    expect(sharesIdentifier(suffixOnly, full)).toBe(true);
    expect(sharesIdentifier(suffixOnly, identifiersFromText('VD665965'))).toBe(false);
  });
});
