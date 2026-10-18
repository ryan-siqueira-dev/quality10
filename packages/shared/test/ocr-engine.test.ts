import { describe, expect, it } from 'vitest';
import { findPlateMatch } from '../src/plate-interpret.js';
import { collectOcrWords, scorePlateMatch, wordsForWindow } from '../src/ocr/engine.js';

describe('findPlateMatch (janela do match)', () => {
  it('retorna offsets da janela no texto normalizado (caminho por palavra)', () => {
    const match = findPlateMatch('CARRO ABC1D23 PRONTO');
    expect(match).toEqual({
      plate: 'ABC1D23',
      format: 'mercosul',
      fixes: 0,
      windowStart: 5,
      windowEnd: 12,
    });
  });

  it('retorna janela de 8 caracteres para código', () => {
    const match = findPlateMatch('PRETO VB518313');
    expect(match).toEqual({
      plate: 'VB518313',
      format: 'codigo',
      fixes: 0,
      windowStart: 5,
      windowEnd: 13,
    });
  });

  it('retorna janela do fallback quando nenhuma palavra tem 7+ caracteres', () => {
    const match = findPlateMatch('ABC12-34');
    expect(match).toEqual({
      plate: 'ABC1234',
      format: 'antiga',
      fixes: 0,
      windowStart: 0,
      windowEnd: 7,
    });
  });

  it('propaga correções na janela', () => {
    const match = findPlateMatch('CARRO ABCI D23');
    expect(match).toMatchObject({ plate: 'ABC1D23', fixes: 1, windowStart: 5, windowEnd: 12 });
  });

  it('retorna null quando não há match', () => {
    expect(findPlateMatch('SEM PLACA VISIVEL')).toBeNull();
    expect(findPlateMatch('123')).toBeNull();
  });
});

describe('collectOcrWords', () => {
  it('percorre blocks/paragraphs/lines/words e normaliza confiança', () => {
    const words = collectOcrWords([
      {
        paragraphs: [
          {
            lines: [
              {
                words: [
                  { text: 'CARRO', confidence: 90 },
                  { text: '', confidence: 80 },
                ],
              },
              { words: [{ text: 'ABC1D23', confidence: 75 }] },
            ],
          },
        ],
      },
    ]);
    expect(words).toEqual([
      { text: 'CARRO', confidence: 0.9 },
      { text: 'ABC1D23', confidence: 0.75 },
    ]);
  });

  it('retorna lista vazia para blocks nulos ou ausentes', () => {
    expect(collectOcrWords(null)).toEqual([]);
    expect(collectOcrWords(undefined)).toEqual([]);
    expect(collectOcrWords([{}])).toEqual([]);
    expect(collectOcrWords([{ paragraphs: null }])).toEqual([]);
  });

  it('usa média de confiança dos símbolos quando confiança da palavra é zero', () => {
    expect(
      collectOcrWords([
        {
          paragraphs: [
            {
              lines: [
                {
                  words: [
                    {
                      text: 'SXL6123',
                      confidence: 0,
                      symbols: [{ confidence: 70 }, { confidence: 90 }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ]),
    ).toEqual([{ text: 'SXL6123', confidence: 0.8 }]);
  });
});

describe('wordsForWindow', () => {
  it('seleciona as palavras cujo texto normalizado sobrepõe a janela', () => {
    const match = findPlateMatch('CARRO ABC1D23 PRONTO');
    const words = [
      { text: 'CARRO', confidence: 0.9 },
      { text: 'ABC1D23', confidence: 0.8 },
      { text: 'PRONTO', confidence: 0.7 },
    ];
    expect(wordsForWindow(match!, words)).toEqual([{ text: 'ABC1D23', confidence: 0.8 }]);
  });

  it('inclui palavras parcialmente cobertas pela janela', () => {
    const match = findPlateMatch('CARRO ABC1D23 PRONTO');
    const words = [
      { text: 'CARROA', confidence: 0.9 },
      { text: 'BC1D23PRONTO', confidence: 0.6 },
    ];
    const hits = wordsForWindow(match!, words);
    expect(hits.map((w) => w.text)).toEqual(['CARROA', 'BC1D23PRONTO']);
  });

  it('ignora palavras fora da janela', () => {
    const match = findPlateMatch('CARRO ABC1D23 PRONTO');
    const words = [{ text: 'OUTRA', confidence: 0.5 }];
    expect(wordsForWindow(match!, words)).toEqual([]);
  });
});

describe('scorePlateMatch', () => {
  const mercosulMatch = {
    plate: 'ABC1D23',
    format: 'mercosul' as const,
    fixes: 0,
    windowStart: 5,
    windowEnd: 12,
  };

  it('usa a confiança da palavra da janela (não a global)', () => {
    const score = scorePlateMatch(mercosulMatch, [{ text: 'ABC1D23', confidence: 0.8 }], 0.3);
    expect(score).toBeCloseTo(0.8, 5);
  });

  it('média as confianças quando a janela cobre várias palavras', () => {
    const words = [
      { text: 'CARRO', confidence: 0.5 },
      { text: 'ABC1', confidence: 0.9 },
      { text: 'D23', confidence: 0.7 },
      { text: 'PRONTO', confidence: 0.5 },
    ];
    const score = scorePlateMatch(mercosulMatch, words, 0.1);
    expect(score).toBeCloseTo(0.8, 5);
  });

  it('aplica penalidade de 0.1 por correção', () => {
    const match = { ...mercosulMatch, fixes: 1 };
    const score = scorePlateMatch(match, [{ text: 'ABC1D23', confidence: 0.8 }], 0.3);
    expect(score).toBeCloseTo(0.72, 5);
  });

  it('não penaliza formato quando não há correções (fixes=0)', () => {
    const match = { ...mercosulMatch, format: 'antiga' as const, fixes: 0 };
    const score = scorePlateMatch(match, [{ text: 'ABC1234', confidence: 0.8 }], 0.3);
    expect(score).toBeCloseTo(0.8, 5);
  });

  it('aplica peso menor para formato antigo quando há correções', () => {
    const match = { ...mercosulMatch, format: 'antiga' as const, fixes: 1 };
    const score = scorePlateMatch(match, [{ text: 'ABC1234', confidence: 0.8 }], 0.3);
    // 0.8 * 0.98 (formato antigo com fixes) * 0.9 (penalidade 1 fix) = 0.7056
    expect(score).toBeCloseTo(0.7056, 4);
  });

  it('um crop limpo de placa antiga sem fixes passa do limite de aceite 0.75', () => {
    const match = { ...mercosulMatch, format: 'antiga' as const, fixes: 0 };
    const score = scorePlateMatch(match, [{ text: 'ABC1234', confidence: 0.78 }], 0.3);
    expect(score).toBeGreaterThanOrEqual(0.75);
  });

  it('usa a confiança global como fallback quando nenhuma palavra sobrepõe', () => {
    const score = scorePlateMatch(mercosulMatch, [], 0.42);
    expect(score).toBeCloseTo(0.42, 5);
  });

  it('mantém o resultado dentro de [0, 1]', () => {
    const match = { ...mercosulMatch, fixes: 0 };
    expect(scorePlateMatch(match, [{ text: 'ABC1D23', confidence: 1.5 }], 0)).toBeLessThanOrEqual(
      1,
    );
    expect(scorePlateMatch(match, [{ text: 'ABC1D23', confidence: -1 }], 0)).toBeGreaterThanOrEqual(
      0,
    );
  });
});
