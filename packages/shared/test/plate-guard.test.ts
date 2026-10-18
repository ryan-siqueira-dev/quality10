import { describe, expect, it } from 'vitest';
import { interpretPlateFromText, normalizeOcrText } from '../src/plate-interpret.js';

describe('interpretPlateFromText — nunca fabricar resultado sem padrão válido', () => {
  it('retorna null para entradas vazias ou curtas', () => {
    expect(interpretPlateFromText('')).toBeNull();
    expect(interpretPlateFromText('   ')).toBeNull();
    expect(interpretPlateFromText('ABC123')).toBeNull();
    expect(interpretPlateFromText('123')).toBeNull();
  });

  it('retorna null quando nenhum pedaço de 7 caracteres vira placa', () => {
    expect(interpretPlateFromText('1234567')).toBeNull();
    expect(interpretPlateFromText('!!!!!!!')).toBeNull();
    expect(interpretPlateFromText('HHHHHHH')).toBeNull();
    expect(interpretPlateFromText('SEM PLACA VISIVEL')).toBeNull();
  });

  it('retorna null quando as correções necessárias passam do limite', () => {
    // 4 correções no formato antigo (I→1, O→0) e 3 no Mercosul: excede MAX_FIXES=2
    expect(interpretPlateFromText('ABCIOIO')).toBeNull();
    // 3 correções de letra→dígitos (0→O, 0→O, I→1)
    expect(interpretPlateFromText('00C12I4')).toBeNull();
    // dígitos lidos como letras nas 3 primeiras posições (1→I três vezes)
    expect(interpretPlateFromText('1114567')).toBeNull();
  });

  it('aceita exatamente 2 correções', () => {
    // 0→O e 0→O nas posições de letra do formato antigo
    expect(interpretPlateFromText('00C1234')).toEqual({ plate: 'OOC1234', format: 'antiga', fixes: 2 });
  });

  it('corrige confusão O/0 em posição de dígito', () => {
    // O final lido como 0 → ABC1230 (antiga, 1 correção)
    expect(interpretPlateFromText('ABC123O')).toEqual({ plate: 'ABC1230', format: 'antiga', fixes: 1 });
  });

  it('preserva O como letra em posição de letra', () => {
    expect(interpretPlateFromText('ABO1234')).toEqual({ plate: 'ABO1234', format: 'antiga', fixes: 0 });
    expect(interpretPlateFromText('ABC1O23')).toEqual({ plate: 'ABC1O23', format: 'mercosul', fixes: 0 });
  });

  it('corrige confusão I/1 e 1/I nas posições corretas', () => {
    // I em posição de dígito → 1; vira Mercosul ABC1I34 com 1 correção
    expect(interpretPlateFromText('ABCII34')).toEqual({ plate: 'ABC1I34', format: 'mercosul', fixes: 1 });
    // 1 em posição de letra → I
    expect(interpretPlateFromText('AB11234')).toEqual({ plate: 'ABI1234', format: 'antiga', fixes: 1 });
  });

  it('prefere a hipótese com menos correções, seja o formato antiga ou Mercosul', () => {
    // antiga OBC1234 (1 correção) vence mercosul OBC1Z34 (2 correções)
    expect(interpretPlateFromText('0BC1234')).toEqual({ plate: 'OBC1234', format: 'antiga', fixes: 1 });
    // mercosul ABC1I34 (1 correção) vence antiga ABC1134 (2 correções)
    expect(interpretPlateFromText('ABCII34')).toEqual({ plate: 'ABC1I34', format: 'mercosul', fixes: 1 });
  });

  it('encontra a placa em janelas deslizantes dentro de texto maior', () => {
    expect(interpretPlateFromText('CARRO XYZ ABC1D23 PRONTO')).toEqual({
      plate: 'ABC1D23',
      format: 'mercosul',
      fixes: 0,
    });
    expect(interpretPlateFromText('anexo ABC1D23 aqui')).toEqual({
      plate: 'ABC1D23',
      format: 'mercosul',
      fixes: 0,
    });
  });

  it('para no primeiro resultado sem correções', () => {
    // ABC1230 aparece primeiro no texto e é aceito sem correções no formato antigo
    const result = interpretPlateFromText('ABC1230 XYZ1234');
    expect(result).toEqual({ plate: 'ABC1230', format: 'antiga', fixes: 0 });
  });

  it('normalizeOcrText remove separadores e ruído comum de OCR', () => {
    expect(normalizeOcrText(' abc-1 d23 ')).toBe('ABC1D23');
    expect(normalizeOcrText('ABC.1D23')).toBe('ABC1D23');
    expect(normalizeOcrText('A|B_C/1 D2 3')).toBe('ABC1D23');
    expect(normalizeOcrText('abc1d23')).toBe('ABC1D23');
    expect(normalizeOcrText('!!!')).toBe('');
  });
});
