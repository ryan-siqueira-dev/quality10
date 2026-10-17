import { describe, expect, it } from 'vitest';
import { interpretPlateFromText, normalizeOcrText } from '../src/plate-interpret.js';
import { normalizeSenderName, stripAccents } from '../src/normalize.js';
import { stableMessageKey } from '../src/message-key.js';

describe('plate-interpret', () => {
  it('normaliza texto de OCR', () => {
    expect(normalizeOcrText(' abc-1 d23 ')).toBe('ABC1D23');
  });

  it('reconhece placa Mercosul em texto ruidoso', () => {
    const result = interpretPlateFromText('ABC1D23');
    expect(result).toEqual({ plate: 'ABC1D23', format: 'mercosul' });
  });

  it('corrige confusões comuns entre letras e dígitos', () => {
    expect(interpretPlateFromText('ABCI D23')).toEqual({ plate: 'ABC1D23', format: 'mercosul' });
    expect(interpretPlateFromText('ABCI234')).toEqual({ plate: 'ABC1234', format: 'antiga' });
    expect(interpretPlateFromText('ABC1234')).toEqual({ plate: 'ABC1234', format: 'antiga' });
    expect(interpretPlateFromText('ABC1D23')).toEqual({ plate: 'ABC1D23', format: 'mercosul' });
  });

  it('extrai placa de texto com ruído ao redor', () => {
    expect(interpretPlateFromText('CARRO XYZ ABC1D23 PRONTO')?.plate).toBe('ABC1D23');
  });

  it('não inventa placa quando falha', () => {
    expect(interpretPlateFromText('SEM PLACA VISIVEL')).toBeNull();
    expect(interpretPlateFromText('123')).toBeNull();
    expect(interpretPlateFromText('ABCDEFG')).toBeNull();
  });
});

describe('normalize', () => {
  it('remove acentos e normaliza nomes', () => {
    expect(stripAccents('João Antônio')).toBe('Joao Antonio');
    expect(normalizeSenderName('  JOÃO ')).toBe('joao');
  });

  it('gera chave estável para importação', () => {
    const base = {
      senderName: 'João',
      senderId: null,
      ts: new Date('2026-10-16T13:02:00-03:00'),
      body: 'entrega 16h',
      mediaName: 'IMG-1.jpg',
    };
    const a = stableMessageKey(base);
    const b = stableMessageKey({ ...base, senderName: 'JOÃO' });
    expect(a).toBe(b);
    expect(a).toHaveLength(40);
    const c = stableMessageKey({ ...base, body: 'outra coisa' });
    expect(c).not.toBe(a);
  });
});
